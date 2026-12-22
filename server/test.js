// node test.js  (train first)
const fs = require('fs'), path = require('path'), assert = require('assert');
const { answer } = require('./model');
const m = JSON.parse(fs.readFileSync(path.join(__dirname, 'weights/facts.json'), 'utf8'));
const top = q => answer(m, q)?.[0].text;
const cases = [['what is sweet?', 'An apple is sweet.'], ['capital of India', 'New Delhi is the capital of India.'],
  ['capital of Japan', 'Tokyo is the capital of Japan.'], ['highest mountain', 'Mount Everest is the highest mountain in the world.'],
  ['capital of Narnia', undefined], ['who is the president', undefined]];
let bad = 0;
for (const [q, want] of cases) { try { assert.strictEqual(top(q), want); console.log('ok  ', q); } catch { bad++; console.log('FAIL', q, '->', top(q)); } }
process.exit(bad ? 1 : 0);
