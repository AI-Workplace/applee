// Applee API.   npm run server   ->   http://localhost:3000
// Environment: PORT, HOST, PACE_MS (pause between steps, 0 = none), CORS_ORIGIN (default *),
//              RATE_LIMIT (chat requests per minute per address, default 60), QUIET (hide request log)
const http = require('http'), fs = require('fs'), path = require('path');
const { prepare, answer } = require('./src/engine');

const MAX_BODY = 10_000, MAX_QUESTION = 500;
const wait = ms => new Promise(r => setTimeout(r, ms));
const short = s => (s.length > 48 ? s.slice(0, 47) + '…' : s).replace(/\s+/g, ' ');
const pct = x => Math.round(x * 100);

function createServer({ weightsDir = path.join(__dirname, 'weights'), pace = Number(process.env.PACE_MS ?? 300),
  rateLimit = Number(process.env.RATE_LIMIT || 60), origin = process.env.CORS_ORIGIN || '*', quiet = !!process.env.QUIET } = {}) {

  const cache = new Map(), hits = new Map(); // loaded models, and recent requests per address

  function load(name) { // re-reads the file only when it changes on disk
    if (!/^[\w-]+$/.test(name)) return null;
    const file = path.join(weightsDir, name + '.json');
    try {
      const t = fs.statSync(file).mtimeMs, c = cache.get(name);
      if (c?.t === t) return c.m;
      const m = prepare(JSON.parse(fs.readFileSync(file, 'utf8')));
      cache.set(name, { t, m }); return m;
    } catch (e) { cache.delete(name); return null; }
  }
  const models = () => (fs.existsSync(weightsDir) ? fs.readdirSync(weightsDir) : []).filter(f => f.endsWith('.json')).map(f => load(f.slice(0, -5))).filter(Boolean)
    .map(m => ({ name: m.name, items: m.items.length, words: m.vocab.length, recall: m.recall, trainedAt: m.trainedAt, examples: m.examples }));

  function limited(ip) { // true when this address has asked too often in the last minute
    const now = Date.now(), recent = (hits.get(ip) || []).filter(t => now - t < 60_000);
    recent.push(now); hits.set(ip, recent);
    return recent.length > rateLimit;
  }

  function reply(m, q) { // what to say, and the steps taken to get there
    const { hits: found, alternatives, analysis: a } = answer(m, q);
    const steps = [`Read your question: “${short(q)}”`];
    a.fixed.forEach(([w, c]) => steps.push(`Corrected “${w}” to “${c}”`));
    steps.push(a.used.length ? `Found ${a.used.length} ${a.used.length === 1 ? 'word' : 'words'} the model knows: ${a.shown.join(', ')}` : 'None of your words are in this model’s vocabulary');
    if (a.unknown.length) steps.push(`Ignored words it hasn’t learned: ${a.unknown.join(', ')}`);
    if (!found.length) return { steps: [...steps, 'No trained answer covered enough of the question'], confidence: 0,
      text: `I haven’t learned that in “${m.name}”. Add it to server/data/${m.name}.txt and run: npm run train -- ${m.name}` };
    steps.push(`Ran the network over ${m.items.length} answers`, `Best match: ${pct(found[0].overlap)}% word overlap, ${pct(found[0].prob)}% network score`);
    alternatives.filter(h => h.overlap > 0.2).forEach(h => steps.push(`Also considered: “${short(h.item.answer)}” (${pct(h.overlap)}% overlap)`));
    return { steps, text: found.map(h => h.item.answer).join('\n\n'), confidence: pct(found[0].overlap) };
  }

  async function chat(res, r, stream) {
    if (!stream) return json(res, 200, r);
    let closed = false; res.on('close', () => { closed = true; });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    const emit = (ev, data) => { if (!closed) res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); };
    for (const s of r.steps) { emit('step', s); await wait(pace); } // paced so the screen can show each step
    for (const w of r.text.split(/(?<=\s)/)) { if (closed) return; emit('token', w); await wait(Math.min(pace, 30)); }
    emit('done', { confidence: r.confidence }); res.end();
  }
  const json = (res, code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };

  return http.createServer((req, res) => {
    const started = Date.now(), ip = req.socket.remoteAddress, url = new URL(req.url, 'http://x');
    if (!quiet) res.on('finish', () => console.log(`${new Date().toISOString()} ${ip} ${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`));
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, models: models().length });
    if (req.method === 'GET' && url.pathname === '/models') return json(res, 200, models());
    if (req.method === 'POST' && url.pathname === '/chat') {
      if (limited(ip)) return json(res, 429, { error: 'Too many questions. Please wait a moment.' }, { 'Retry-After': '30' });
      let body = '', tooBig = false;
      req.on('data', d => { body += d; if (body.length > MAX_BODY) { tooBig = true; body = ''; } });
      return req.on('end', () => {
        if (tooBig) return json(res, 413, { error: 'That message is too long.' });
        let b; try { b = JSON.parse(body); } catch { return json(res, 400, { error: 'The request was not valid JSON.' }); }
        const q = String(b.message ?? '').trim();
        if (!q) return json(res, 400, { error: 'Type a question first.' });
        if (q.length > MAX_QUESTION) return json(res, 400, { error: `Please keep questions under ${MAX_QUESTION} characters.` });
        const m = load(String(b.model ?? ''));
        if (!m) return json(res, 404, { error: 'That model has no weights yet. Run: npm run train' });
        chat(res, reply(m, q), url.searchParams.get('stream') !== '0');
      });
    }
    json(res, 404, { error: 'Not found' });
  });
}

module.exports = { createServer };

if (require.main === module) {
  const PORT = Number(process.env.PORT || 3000), HOST = process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.listen(PORT, HOST, () => console.log(`Applee API on http://${HOST}:${PORT}`));
  const stop = () => { console.log('Shutting down'); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
