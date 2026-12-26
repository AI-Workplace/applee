// npm run testset -- [name] [--split dev|test] [--seeds N] [--failures]
// Scores models trained on all of data/<name>.txt against eval_sets/<name>.<split>.json. Nothing is saved.
// "dev" is for tuning. "test" is sealed: use it only to make a final decision, and never tune on what it shows.
'use strict';
const fs = require('fs'), path = require('path');
const { parseData } = require('./src/core/text');
const { trainModel } = require('./src/ml/trainer');
const { prepare, METHODS, DEFAULT_METHOD } = require('./src/ml/engine');
const { checkSets, evaluate } = require('./src/ml/evaluate');
const { summarize, wilson } = require('./src/core/metrics');
const { parseArgs } = require('./src/cli');

const { positional, num, flags } = parseArgs(process.argv.slice(2), ['failures']);
const split = flags.split || 'dev', seeds = num('seeds', 1);
const fail = msg => { console.error(msg); process.exit(1); };
if (!['dev', 'test'].includes(split)) fail('--split must be dev or test');
if (!Number.isInteger(seeds) || seeds < 1) fail('--seeds must be a whole number of at least 1');
if (flags.failures && split === 'test') fail('The test set is sealed: --failures works with --split dev only.');

const dir = path.join(__dirname, 'eval_sets'), read = file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const names = fs.readdirSync(dir).filter(f => f.endsWith(`.${split}.json`)).map(f => f.split('.')[0]).filter(n => !positional[0] || n === positional[0]);
if (!names.length) fail('No question sets found');

const models = names.map(name => {
  const items = parseData(fs.readFileSync(path.join(__dirname, 'data', name + '.txt'), 'utf8'));
  const problems = checkSets(items, { dev: read(`${name}.dev.json`), test: read(`${name}.test.json`) });
  if (problems.length) fail(`${name}:\n  ${problems.join('\n  ')}`);
  return { name, items, set: read(`${name}.${split}.json`) };
});

const runs = Array.from({ length: seeds }, (_, i) => models.map(({ name, items, set }) => {
  const m = prepare(JSON.parse(JSON.stringify(trainModel(name, items, { seed: i + 1 }))));
  return { name, m, set, result: evaluate(m, set) };
}));

const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
// one number per seed, shown as the mean, plus the range when seeds differ
const show = values => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length, lo = Math.min(...values), hi = Math.max(...values);
  return lo === hi ? String(lo) : `${mean.toFixed(1)} (${lo}-${hi})`;
};
const line = (label, pick) => {
  const groups = runs.map(run => run.filter(pick));
  const n = sum(groups[0], r => r.result.ranks.length), off = sum(groups[0], r => r.result.offTopic.n);
  const col = f => show(groups.map(g => sum(g, f)));
  console.log(`  ${label.padEnd(11)} right ${col(r => r.result.server.right)}/${n}   wrong ${col(r => r.result.server.wrong)}/${n}   refused ${col(r => r.result.server.refused)}/${n}   off-topic answered ${col(r => r.result.offTopic.answered)}/${off}`);
};

console.log(`\nSplit: ${split}   seeds: ${seeds}   method: ${DEFAULT_METHOD}\n\nWhat the server would do`);
names.forEach(name => line(name, r => r.name === name));
line('all', () => true);

const all = runs[0], total = sum(all, r => r.result.ranks.length), off = sum(all, r => r.result.offTopic.n);
const range = (k, n) => wilson(k, n).map(x => Math.round(x * 100)).join('-') + '%';
console.log(`  95% interval, seed 1: right ${range(sum(all, r => r.result.server.right), total)}, off-topic answered ${range(sum(all, r => r.result.offTopic.answered), off)}`);

console.log('\nRanking on paraphrases, no thresholds, all models pooled, seed 1\n  method        R@1   R@3   MRR');
for (const method of METHODS) {
  const s = summarize(all.flatMap(r => evaluate(r.m, r.set, method).ranks));
  console.log(`  ${(method + (method === DEFAULT_METHOD ? ' *' : '')).padEnd(12)}${[s.recall1, s.recall3, s.mrr].map(x => x.toFixed(2).padStart(6)).join('')}`);
}

if (flags.failures) for (const r of all) for (const f of r.result.failures) console.log(`[${r.name}] ${f.outcome}: "${f.q}"${f.got ? ` -> ${f.got.split('\n')[0]}` : ''}`);
