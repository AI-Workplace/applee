'use strict';
// The API documentation and the real routes must agree: every documented route has to exist.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { build } = require('../src/bootstrap');

const spec = fs.readFileSync(path.join(__dirname, '../../docs/openapi.yaml'), 'utf8');
const documented = [];
let current = null;
for (const line of spec.split('\n')) {
  const p = /^ {2}(\/\S*):\s*$/.exec(line), m = /^ {4}(get|post):\s*$/.exec(line);
  if (p) current = p[1]; else if (m && current) documented.push([m[1].toUpperCase(), current]);
}

test('every documented route exists', async () => {
  assert.ok(documented.length >= 16, 'the spec should list the routes');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'applee-docs-'));
  const app = build({ weightsDir: tmp, dataDir: tmp, logLevel: 'silent', paceMs: 0, platform: true }, {});
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    for (const [method, route] of documented) {
      const res = await fetch(base + route.replace('{name}', 'demo').replace('{id}', 'abc-00000000'), { method, body: method === 'POST' ? '{}' : undefined });
      const body = await res.clone().json().catch(() => ({}));
      assert.notStrictEqual(body.error?.code, 'not_found', `${method} ${route} is documented but not served`);
    }
  } finally { app.server.close(); }
});
