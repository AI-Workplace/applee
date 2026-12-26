'use strict';
// A quality gate: if a change makes the model worse on phrasings it never trained on, this test fails.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { parseData } = require('../src/core/text'), { splitHoldout } = require('../src/ml/split'), { trainModel } = require('../src/ml/trainer');
const { prepare, analyze, rank, answer, DEFAULT_METHOD } = require('../src/ml/engine'), { summarize } = require('../src/core/metrics');

const { train, test: held } = splitHoldout(parseData(fs.readFileSync(path.join(__dirname, '../data/geography.txt'), 'utf8')));
const m = prepare(JSON.parse(JSON.stringify(trainModel('geography', train, {}))));

test('held-out phrasings: the right answer is ranked first almost always', () => {
  const s = summarize(held.map(t => { const p = rank(m, analyze(m, t.query)).findIndex(h => h.index === t.index); return p < 0 ? Infinity : p + 1; }));
  assert.ok(held.length >= 20, 'there should be a real test set'); assert.ok(s.mrr >= 0.95, `MRR ${s.mrr.toFixed(3)} (${DEFAULT_METHOD})`); assert.ok(s.recall3 >= 0.95);
});

test('the server answers most held-out questions and almost never answers wrongly', () => {
  const t = { right: 0, wrong: 0 };
  held.forEach(q => { const h = answer(m, q.query).hits[0]; if (h) t[h.index === q.index ? 'right' : 'wrong']++; });
  assert.ok(t.right / held.length >= 0.75, `answered correctly ${t.right}/${held.length}`); assert.ok(t.wrong / held.length <= 0.05, `answered wrongly ${t.wrong}`);
});

test('clearly unrelated questions are refused', () => { for (const q of ['who painted the mona lisa', 'how do airplanes fly', 'what is quantum computing']) assert.strictEqual(answer(m, q).hits.length, 0, q); });
