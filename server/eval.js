// npm run eval -- [name] [--epochs N] [--hidden N]
// Trains each model in memory while holding out one phrasing of each question, then scores every retriever
// on (a) those unseen phrasings and (b) messy versions of the training questions. Nothing is saved.
'use strict';
const fs = require('fs'), path = require('path');
const { parseData, perturb } = require('./src/core/text');
const { splitHoldout } = require('./src/ml/split');
const { trainModel } = require('./src/ml/trainer');
const { prepare, analyze, rank, answer, METHODS, DEFAULT_METHOD } = require('./src/ml/engine');
const { summarize } = require('./src/core/metrics');
const { mulberry32 } = require('./src/core/util');
const { parseArgs } = require('./src/cli');

const { positional, num } = parseArgs(process.argv.slice(2));
const dir = path.join(__dirname, 'data'), OFF_TOPIC = ['who painted the mona lisa', 'how do airplanes fly', 'what is quantum computing', 'when did the war end', 'capital of narnia', 'tallest mountain on mars', 'who is the president'];
const f2 = x => x.toFixed(2).padStart(5), row = (name, s) => `  ${(name + (name === DEFAULT_METHOD ? ' *' : '')).padEnd(10)}${f2(s.recall1)}${f2(s.recall3)}${f2(s.mrr)}`;

for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.txt') && (!positional[0] || f === positional[0] + '.txt'))) {
  const name = file.slice(0, -4), { train, test } = splitHoldout(parseData(fs.readFileSync(path.join(dir, file), 'utf8')));
  if (train.length < 2) continue;
  const m = prepare(JSON.parse(JSON.stringify(trainModel(name, train, { epochs: num('epochs', 150), hidden: num('hidden', 32) }))));
  const rng = mulberry32(1234);
  const messy = train.flatMap((it, index) => (it.questions.length ? it.questions : it.keys).flatMap(q => Array.from({ length: 5 }, () => ({ query: perturb(q, rng), index }))));
  const rankOf = (method, { query, index }) => { const pos = rank(m, analyze(m, query), method).findIndex(h => h.index === index); return pos < 0 ? Infinity : pos + 1; };
  const score = (method, set) => summarize(set.map(t => rankOf(method, t)));

  console.log(`\n${name}: ${train.length} answers, ${test.length} held-out phrasings, ${messy.length} messy questions`);
  console.log('  (* = used by the server)   R@1 = right answer first, R@3 = in the top three, MRR = mean reciprocal rank');
  if (test.length) { console.log('  held-out phrasings   R@1  R@3  MRR'); METHODS.forEach(k => console.log(row(k, score(k, test)))); }
  console.log('  messy questions      R@1  R@3  MRR'); METHODS.forEach(k => console.log(row(k, score(k, messy))));
  // what the server does after its thresholds: answer correctly, answer wrongly, or refuse
  const set = test.length ? test : messy, tally = { right: 0, wrong: 0, refused: 0 };
  set.forEach(t => { const h = answer(m, t.query).hits[0]; tally[!h ? 'refused' : h.index === t.index ? 'right' : 'wrong']++; });
  const p = k => `${(100 * tally[k] / set.length).toFixed(0)}% ${k}`;
  console.log(`  server on ${test.length ? 'held-out' : 'messy'} questions: ${p('right')}, ${p('wrong')}, ${p('refused')}; off-topic answered by mistake: ${OFF_TOPIC.filter(q => answer(m, q).hits.length).length} of ${OFF_TOPIC.length}`);
}
