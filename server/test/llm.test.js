'use strict';
// The optional language model, with a stand-in service so that no Python is needed.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { build } = require('../src/bootstrap');

const listen = server => new Promise(r => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)));

async function serve(run, { status = 200, llm = true, ...overrides } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'applee-l-')), asked = [];
  const service = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      if (req.url === '/health') return res.end(JSON.stringify({ base_model: 'tiny', method: 'QLoRA', trained_at: '2026-12-26T00:00:00+00:00' }));
      asked.push(JSON.parse(body).message);
      res.statusCode = status; res.end(JSON.stringify(status === 200 ? { text: 'A generated answer.' } : { error: 'x' }));
    });
  });
  const url = await listen(service);
  const app = build({ weightsDir: path.join(dir, 'weights'), dataDir: path.join(dir, 'data'), paceMs: 0, logLevel: 'silent', llmUrl: llm ? url : '', ...overrides }, {});
  const base = await listen(app.server);
  const ask = (route, body) => fetch(base + route, body && { method: 'POST', body: JSON.stringify(body) });
  try { await run({ ask, asked, service }); } finally { for (const s of [app.server, service]) { s.closeAllConnections(); s.close(); } }
}
const question = { message: 'hello?', model: 'llm-finetuned' };

test('without LLM_URL there is no language model', () => serve(async ({ ask, asked }) => {
  assert.deepStrictEqual(await (await ask('/v1/models')).json(), []);
  assert.strictEqual((await ask('/v1/chat', question)).status, 404);
  assert.deepStrictEqual(asked, []);
}, { llm: false }));

test('the language model is listed and answers, marked as generated', () => serve(async ({ ask, asked }) => {
  const [card] = await (await ask('/v1/models')).json();
  assert.deepStrictEqual([card.name, card.generated, card.method], ['llm-finetuned', true, 'QLoRA']);
  assert.strictEqual((await (await ask('/v1/models/llm-finetuned')).json()).baseModel, 'tiny');
  const whole = await (await ask('/v1/chat?stream=0', question)).json();
  assert.deepStrictEqual([whole.text, whole.generated], ['A generated answer.', true]);
  const stream = await (await ask('/v1/chat', question)).text();
  assert.match(stream, /event: done\ndata: \{"confidence":0,"answered":true,"generated":true\}/);
  assert.deepStrictEqual(asked, ['hello?', 'hello?']);
}));

test('a busy or broken service gives a clear error', async () => {
  for (const [status, code] of [[503, 'llm_busy'], [500, 'llm_unavailable']]) {
    await serve(async ({ ask }) => {
      const res = await ask('/v1/chat', question);
      assert.deepStrictEqual([res.status, (await res.json()).error.code], [503, code]);
    }, { status });
  }
});

test('a stopped service is reported, not a crash', () => serve(async ({ ask, service }) => {
  service.closeAllConnections(); await new Promise(r => service.close(r));
  assert.deepStrictEqual(await (await ask('/v1/models')).json(), []);
  assert.strictEqual((await ask('/v1/chat', question)).status, 503);
}));
