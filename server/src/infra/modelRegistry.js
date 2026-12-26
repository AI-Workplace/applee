'use strict';
// Every trained model is kept as a numbered version. One version per name is "deployed", which means it is served.
//   <dir>/<name>/registry.json   <dir>/<name>/v1.json   v2.json ...
const fs = require('fs'), path = require('path');
const { writeAtomic, readJson } = require('./files');

const NAME = /^[\w-]+$/;

class ModelRegistry {
  constructor(dir) { this.dir = dir; }
  indexFile(name) { return path.join(this.dir, name, 'registry.json'); }
  get(name) {
    if (!NAME.test(name)) return null;
    this.adopt(name);
    return readJson(this.indexFile(name));
  }
  names() {
    if (!fs.existsSync(this.dir)) return [];
    const found = fs.readdirSync(this.dir, { withFileTypes: true }).map(e => (e.isDirectory() ? e.name : e.name.replace(/\.json$/, ''))).filter(n => NAME.test(n));
    return [...new Set(found)].filter(n => this.get(n)).sort();
  }
  file(name, version) {
    return this.get(name)?.versions.some(v => v.version === version) ? path.join(this.dir, name, `v${version}.json`) : null;
  }
  deployedFile(name) {
    const r = this.get(name);
    return r ? path.join(this.dir, name, `v${r.deployed}.json`) : null;
  }
  save(r) { writeAtomic(this.indexFile(r.name), JSON.stringify(r, null, 2)); return r; }

  /** Moves a freshly trained file in as the next version. Asking twice for the same job returns the same version. */
  register(name, modelFile) {
    const model = readJson(modelFile);
    if (!model?.card) throw new Error('The trained model file is missing or damaged.');
    // reads the index directly: get() would try to adopt an old model, which calls register() again
    const r = (NAME.test(name) && readJson(this.indexFile(name))) || { name, deployed: null, history: [], versions: [] };
    const { jobId = null, datasetVersion = null, trainedAt, selfCheck, items, words, hyperparameters } = model.card;
    const same = jobId && r.versions.find(v => v.jobId === jobId);
    if (same) { fs.rmSync(modelFile, { force: true }); return same; }
    const entry = { version: (r.versions.at(-1)?.version || 0) + 1, jobId, datasetVersion, trainedAt, selfCheck, items, words, hyperparameters };
    fs.mkdirSync(path.join(this.dir, name), { recursive: true });
    fs.renameSync(modelFile, path.join(this.dir, name, `v${entry.version}.json`));
    r.versions.push(entry);
    if (r.deployed === null) { r.deployed = entry.version; r.history = [entry.version]; } // the first one goes live by itself
    this.save(r);
    return entry;
  }

  deploy(name, version) {
    const r = this.get(name);
    if (!r?.versions.some(v => v.version === version)) return null;
    if (r.deployed !== version) { r.deployed = version; r.history.push(version); this.save(r); }
    return r;
  }

  /** Back to what was deployed before. Returns null if there is nothing earlier. */
  rollback(name) {
    const r = this.get(name);
    if (!r || r.history.length < 2) return null;
    r.history.pop(); r.deployed = r.history.at(-1);
    return this.save(r);
  }

  // A model saved before the registry existed (<dir>/<name>.json) becomes version 1.
  adopt(name) {
    const old = path.join(this.dir, name + '.json');
    if (fs.existsSync(old) && !fs.existsSync(this.indexFile(name))) this.register(name, old);
  }
}
module.exports = { ModelRegistry };
