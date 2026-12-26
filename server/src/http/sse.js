'use strict';
// Server-sent events: the answer is sent as a stream of small events, so the screen can show progress.
const wait = ms => new Promise(r => setTimeout(r, ms));

async function streamReply(res, r, paceMs) {
  let closed = false; res.on('close', () => { closed = true; });
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  const emit = (ev, data) => { if (!closed) res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); };
  for (const s of r.steps) { emit('step', s); if (paceMs) await wait(paceMs); } // paced so the screen can show each step
  for (const w of r.text.split(/(?<=\s)/)) { if (closed) return; emit('token', w); if (paceMs) await wait(Math.min(paceMs, 30)); }
  emit('done', { confidence: r.confidence, answered: r.answered, ...(r.generated ? { generated: true } : {}) }); res.end();
}
module.exports = { streamReply };
