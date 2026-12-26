'use strict';
// Used by evaluate.py: trains the app's own system on the same questions as the language model, then asks it.
// Reads {"train": [{q, a}], "questions": [q]} on stdin and prints {"answers": [answer or null]}.
const { trainModel } = require('../server/src/ml/trainer');
const { prepare, answer } = require('../server/src/ml/engine');

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', () => {
  const { train, questions } = JSON.parse(input), grouped = new Map();
  for (const row of train) grouped.set(row.a, [...(grouped.get(row.a) || []), row.q]);
  const items = [...grouped].map(([a, qs]) => ({ keys: [...qs, a], answer: a, questions: qs }));
  const model = prepare(JSON.parse(JSON.stringify(trainModel('llm-baseline', items, { seed: 1 }))));
  process.stdout.write(JSON.stringify({ answers: questions.map(q => answer(model, q).hits[0]?.item.answer ?? null) }));
});
