// Applee API.  npm start  ->  http://localhost:3000
// Environment: PORT, HOST, PACE_MS (pause between steps, 0 = none), CORS_ORIGIN (default *)
const http = require('http'), fs = require('fs'), path = require('path');
const { words, answer } = require('./model');
const PORT = Number(process.env.PORT || 3000), HOST = process.env.HOST || '127.0.0.1', PACE = Number(process.env.PACE_MS ?? 300), TOKEN_MS = Math.min(PACE, 30);
const dir = path.join(__dirname, 'weights');
const wait = ms => new Promise(r => setTimeout(r, ms));
const cache = new Map();

function load(name) { // reads weights from disk, re-reading only when the file changes
  if (!/^[\w-]+$/.test(name)) return null;
  const file = path.join(dir, name + '.json');
  try {
    const t = fs.statSync(file).mtimeMs, c = cache.get(name);
    if (c?.t === t) return c.m;
    const m = JSON.parse(fs.readFileSync(file, 'utf8')); cache.set(name, { t, m }); return m;
  } catch { return null; }
}
const models = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')) : []).map(f => {
  const m = load(f.slice(0, -5)); return m && { name: m.name, sentences: m.list.length, words: m.vocab.length, recall: m.recall, trainedAt: m.trainedAt };
}).filter(Boolean);

function reply(q, name) { // decides what to say, and the steps taken to get there
  const m = load(name);
  if (!q) return { steps: [], text: 'Type a question first.' };
  if (!m) return { steps: [], text: 'That model has no weights yet. Run: npm run train' };
  const known = [...new Set(words(q))].filter(w => m.vocab.includes(w));
  const steps = [`Read your question: “${q.slice(0, 60)}”`,
    known.length ? `Found ${known.length} ${known.length === 1 ? 'word' : 'words'} the model knows: ${known.join(', ')}` : 'None of your words are in this model’s vocabulary'];
  const hits = known.length ? answer(m, q) : null;
  if (!hits) return { steps: [...steps, 'No trained sentence covered enough of the question'], text: `I haven’t learned that in “${name}”. Add it to data/${name}.txt and run: npm run train -- ${name}` };
  steps.push(`Ran the network over ${m.list.length} trained sentences`,
    `Best match: ${Math.round(hits[0].match * 100)}% word overlap, ${Math.round(hits[0].prob * 100)}% network score`);
  return { steps, text: hits.map(h => h.text).join(' '), confidence: Math.round(hits[0].match * 100) };
}

async function chat(res, q, name) {
  let closed = false; res.on('close', () => closed = true);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  const emit = (ev, data) => { if (!closed) res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); };
  const r = reply(q, name);
  for (const s of r.steps) { emit('step', s); await wait(PACE); } // paced so the screen can show each step
  for (const w of r.text.split(/(?<= )/)) { if (closed) return; emit('token', w); await wait(TOKEN_MS); }
  emit('done', { confidence: r.confidence || 0 }); res.end();
}

const ORIGIN = process.env.CORS_ORIGIN || '*';

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', ORIGIN);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.method === 'GET' && req.url === '/health') return json(200, { ok: true, models: models().length });
  if (req.method === 'GET' && req.url === '/models') return json(200, models());
  if (req.method === 'POST' && req.url === '/chat') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 1e4) { json(413, { error: 'Message too long' }); req.destroy(); } });
    return req.on('end', () => {
      let b; try { b = JSON.parse(body); } catch { return json(400, { error: 'Bad request' }); }
      chat(res, String(b.message || '').trim(), String(b.model || ''));
    });
  }
  json(404, { error: 'Not found' });
}).listen(PORT, HOST, () => console.log(`Applee API on http://${HOST}:${PORT}`));
