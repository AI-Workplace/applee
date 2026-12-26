'use strict';
// Training jobs, kept as files so they survive a restart. One job runs at a time, each in its own process.
//   queued -> running -> succeeded | failed | cancelled
// A worker that dies is retried. A worker that reports bad input (exit code 2) is not, because it would fail again.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { writeAtomic, readJson } = require('./files');

const JOB_ID = /^[a-z0-9]+-[a-f0-9]{8}$/;
const FINISHED = new Set(['succeeded', 'failed', 'cancelled']);

// jobs written before users existed belong to the local user
const withOwner = job => job && { owner: 'local', ...job };

class JobQueue extends EventEmitter {
  /** @param {{ dir: string, accounts: InstanceType<typeof import('./accounts').Accounts>, workerPath: string, logger: any, metrics: any, maxAttempts?: number, pollMs?: number }} opts */
  constructor({ dir, accounts, workerPath, logger, metrics, maxAttempts = 3, pollMs = 200 }) {
    super();
    this.dir = dir; this.accounts = accounts; this.workerPath = workerPath;
    this.log = logger; this.maxAttempts = maxAttempts; this.pollMs = pollMs;
    this.setMaxListeners(0); // one listener for every open progress stream
    this.finishedCount = metrics.counter('applee_training_jobs_total', 'Training jobs by final status');
    /** @type {{ job: any, child: import('child_process').ChildProcess, timer: NodeJS.Timeout, sent: number } | null} */
    this.running = null;
    this.started = false;
  }

  path(id, suffix = '.json') { return path.join(this.dir, id + suffix); }
  get(id) { return JOB_ID.test(id) ? withOwner(readJson(this.path(id))) : null; }
  list() {
    if (!fs.existsSync(this.dir)) return [];
    return fs.readdirSync(this.dir).filter(f => f.endsWith('.json') && JOB_ID.test(f.slice(0, -5))).sort().map(f => withOwner(readJson(path.join(this.dir, f)))).filter(Boolean);
  }
  save(job) { fs.mkdirSync(this.dir, { recursive: true }); writeAtomic(this.path(job.id), JSON.stringify(job, null, 2)); this.emit('update:' + job.id, job); }

  create(owner, dataset, version, options) {
    const id = `${Date.now().toString(36).padStart(9, '0')}-${crypto.randomBytes(4).toString('hex')}`; // sorts by creation time
    const job = { id, owner, dataset, version, options, status: 'queued', attempts: 0, maxAttempts: this.maxAttempts, createdAt: new Date().toISOString(), startedAt: null, finishedAt: null, error: null, result: null };
    this.save(job); this.pump();
    return this.get(id);
  }

  /** Epoch-by-epoch numbers of the current (or last) attempt. */
  progress(job) {
    let text;
    try { text = fs.readFileSync(this.path(job.id, `.${job.attempts}.progress`), 'utf8'); } catch { return []; }
    return text.split('\n').slice(0, -1).map(l => JSON.parse(l)); // the last piece is empty or half written
  }

  /** Call once when the server starts: jobs that were running when it stopped go back in the queue. */
  start() {
    this.started = true;
    for (const job of this.list()) {
      if (job.status !== 'running') continue;
      this.log.warn('recovering a job that was interrupted', { job: job.id, attempts: job.attempts });
      this.retryOrFail(job, 'The server stopped during training.');
    }
    this.pump();
  }

  /** Clean shutdown: the running job goes back in the queue and is not charged an attempt. */
  stop() {
    this.started = false;
    if (this.running) {
      const { job, child, timer } = this.running;
      this.running = null; clearInterval(timer); child.removeAllListeners(); child.kill('SIGKILL');
      job.attempts--; job.status = 'queued'; this.save(job);
    }
    this.emit('stop');
  }

  cancel(id) {
    const job = this.get(id);
    if (!job || FINISHED.has(job.status)) return null;
    if (this.running?.job.id === id) {
      const { child, timer } = this.running;
      this.running = null; clearInterval(timer); child.removeAllListeners(); child.kill('SIGKILL');
    }
    this.finish(job, 'cancelled', null);
    this.pump();
    return job;
  }

  retry(id) {
    const job = this.get(id);
    if (!job || !['failed', 'cancelled'].includes(job.status)) return null;
    Object.assign(job, { status: 'queued', attempts: 0, error: null, result: null, finishedAt: null });
    this.save(job); this.pump();
    return this.get(id);
  }

  finish(job, status, error, result = null) {
    Object.assign(job, { status, error, result, finishedAt: new Date().toISOString() });
    this.finishedCount.inc({ status }); this.save(job);
    this.log.info('job finished', { job: job.id, status, attempts: job.attempts });
  }

  retryOrFail(job, reason) {
    if (job.attempts >= job.maxAttempts) return this.finish(job, 'failed', `${reason} Gave up after ${job.attempts} attempts.`);
    job.status = 'queued'; job.error = reason; this.save(job);
  }

  pump() {
    if (!this.started || this.running) return;
    const job = this.list().find(j => j.status === 'queued');
    if (!job) return;
    const dataFile = this.accounts.space(job.owner).datasets.file(job.dataset, job.version);
    if (!dataFile) { this.finish(job, 'failed', 'That dataset version no longer exists.'); return this.pump(); }
    Object.assign(job, { status: 'running', attempts: job.attempts + 1, startedAt: new Date().toISOString() });
    const progressFile = this.path(job.id, `.${job.attempts}.progress`), outFile = this.path(job.id, `.${job.attempts}.out`);
    fs.rmSync(progressFile, { force: true }); fs.rmSync(outFile, { force: true });
    this.save(job);

    const spec = { jobId: job.id, name: job.dataset, version: job.version, options: job.options, dataFile, progressFile, outFile, parentPid: process.pid };
    const child = spawn(process.execPath, [this.workerPath, JSON.stringify(spec)], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', d => { stderr = (stderr + d).slice(-2000); });
    const running = { job, child, sent: 0, timer: setInterval(() => this.publishProgress(), this.pollMs) };
    this.running = running;
    const done = (code, signal) => {
      if (this.running !== running) return;
      this.publishProgress();
      clearInterval(running.timer); this.running = null; child.removeAllListeners();
      try { this.settle(job, code, signal, stderr, outFile); } catch (e) { this.finish(job, 'failed', `Could not save the model: ${e.message}`); }
      this.pump();
    };
    child.on('close', done); // 'close' comes after stderr has been read
    child.on('error', e => { stderr += e.message; done(null, null); });
  }

  settle(job, code, signal, stderr, outFile) {
    if (code === 0 && fs.existsSync(outFile)) {
      // only the server publishes, never the worker
      const v = this.accounts.space(job.owner).registry.register(job.dataset, outFile);
      return this.finish(job, 'succeeded', null, { modelVersion: v.version, selfCheck: v.selfCheck, items: v.items, words: v.words });
    }
    if (code === 2) return this.finish(job, 'failed', stderr.trim() || 'The training data was rejected.');
    this.log.warn('training worker died', { job: job.id, code, signal, stderr: stderr.slice(-500) });
    this.retryOrFail(job, `The training process stopped unexpectedly (${signal || 'exit code ' + code}).`);
  }

  publishProgress() {
    const r = this.running;
    if (!r) return;
    const all = this.progress(r.job);
    if (all.length > r.sent) { this.emit('progress:' + r.job.id, all.slice(r.sent)); r.sent = all.length; }
  }
}
module.exports = { JobQueue, JOB_ID, FINISHED };
