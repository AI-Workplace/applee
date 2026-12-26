// npm run compare -- [--split dev|test] [--seeds N]
// Compares the current system, BM25, the current network and the tiny transformer. Takes a few minutes.
// Cutoffs are always chosen on the dev set. --split only decides which set they are then scored on.
'use strict';
const fs = require('fs'), path = require('path');
const { parseData, perturb } = require('./src/core/text');
const { splitHoldout } = require('./src/ml/split');
const { trainModel } = require('./src/ml/trainer');
const { prepare, MIN_MATCH } = require('./src/ml/engine');
const { systems, average, chooseCutoff } = require('./src/ml/compare');
const { summarize } = require('./src/core/metrics');
const { mulberry32, percentile } = require('./src/core/util');
const { parseArgs } = require('./src/cli');

const { num, flags } = parseArgs(process.argv.slice(2));
const split = flags.split || 'dev', seeds = num('seeds', 5);
if (!['dev', 'test'].includes(split) || !Number.isInteger(seeds) || seeds < 1) { console.error('Usage: --split dev|test --seeds N'); process.exit(1); }

const read = (...p) => fs.readFileSync(path.join(__dirname, ...p), 'utf8');
const NAMES = ['facts', 'food', 'geography'];
const train = (name, items, seed) => {
  const m = prepare(JSON.parse(JSON.stringify(trainModel(name, items, { seed }))));
  return systems(m, { encoder: { seed } });
};
const data = NAMES.map(name => {
  const items = parseData(read('data', name + '.txt'));
  const set = s => JSON.parse(read('eval_sets', `${name}.${s}.json`));
  return { name, items, dev: set('dev'), [split]: set(split) };
});
const trained = Array.from({ length: seeds }, (_, i) => data.map(d => train(d.name, d.items, i + 1)));
const SYSTEMS = Object.keys(trained[0][0]);

// runs[system][seed] = rankings for every question of one split, all models together
const collect = s => Object.fromEntries(SYSTEMS.map(sys => [sys, trained.map(models => {
  const run = { paraphrases: [], offTopic: [] };
  data.forEach((d, i) => {
    for (const p of d[s].paraphrases) run.paraphrases.push({ ranking: models[i][sys](p.q), expected: d.items.findIndex(it => it.answer === p.answer) });
    for (const q of d[s].offTopic) run.offTopic.push(models[i][sys](q));
  });
  return run;
})]));

const dev = collect('dev'), scored = split === 'dev' ? dev : collect(split);
const budget = average(dev.current, MIN_MATCH).bad; // no more bad answers than today's system gives on dev
const cutoffs = Object.fromEntries(SYSTEMS.map(s => [s, chooseCutoff(dev[s], budget)]));
const n = scored.current[0].paraphrases.length, off = scored.current[0].offTopic.length;
const f = x => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const line = (label, run, cutoff) => {
  const s = average(run, cutoff);
  console.log(`  ${label.padEnd(22)}${cutoff.toFixed(3).padStart(7)}${`${f(s.right)}/${n}`.padStart(9)}${`${f(s.wrong)}/${n}`.padStart(9)}${`${f(s.refused)}/${n}`.padStart(9)}${`${f(s.offTopic)}/${off}`.padStart(11)}${f(s.bad).padStart(6)}`);
};
console.log(`\nScored on: ${split}   seeds: ${seeds} (averaged)   cutoffs chosen on dev with at most ${f(budget)} bad answers`);
console.log('  system                 cutoff    right    wrong  refused  off-topic   bad');
line('current (as shipped)', scored.current, MIN_MATCH);
for (const s of SYSTEMS) line(s === 'current' ? 'current (retuned)' : s, scored[s], cutoffs[s]);
// The one system allowed to replace the default (see docs/results/02-encoder.md), with the single seed that would be served
const candidate = SYSTEMS.filter(s => s !== 'current').sort((a, b) => average(dev[b], cutoffs[b]).right - average(dev[a], cutoffs[a]).right)[0];
line(`${candidate}, seed 1 only`, scored[candidate].slice(0, 1), cutoffs[candidate]);

// Ranking only, no cutoff
const rankOf = (ranking, expected) => { const i = ranking.findIndex(h => h.index === expected); return i < 0 ? Infinity : i + 1; };
const rng = () => mulberry32(1234);
const heldOut = NAMES.map((name, i) => ({ name, ...splitHoldout(data[i].items) }));
const messy = heldOut.map(h => { const r = rng(); return h.train.flatMap((it, index) => (it.questions.length ? it.questions : it.keys).flatMap(q => Array.from({ length: 5 }, () => ({ q: perturb(q, r), index })))); });
const partial = Array.from({ length: seeds }, (_, i) => heldOut.map(h => train(h.name, h.train, i + 1)));
const table = SYSTEMS.map(sys => {
  const m = (ranks) => summarize(ranks);
  return { sys,
    heldOut: m(partial.flatMap(models => heldOut.flatMap((h, i) => h.test.map(t => rankOf(models[i][sys](t.query), t.index))))),
    messy: m(partial.flatMap(models => messy.flatMap((set, i) => set.map(t => rankOf(models[i][sys](t.q), t.index))))),
    scored: m(scored[sys].flatMap(run => run.paraphrases.map(p => rankOf(p.ranking, p.expected)))) };
});
console.log(`\nRanking only (R@1 / MRR)\n  system          held-out phrasings   messy questions   ${split} paraphrases`);
const cell = s => `${s.recall1.toFixed(2)} / ${s.mrr.toFixed(2)}`;
for (const r of table) console.log(`  ${r.sys.padEnd(16)}${cell(r.heldOut).padEnd(21)}${cell(r.messy).padEnd(18)}${cell(r.scored)}`);

console.log('\nTime per question, geography (ms, median)');
const queries = data[2].items.flatMap(it => it.questions);
for (const sys of SYSTEMS) {
  const ask = trained[0][2][sys];
  queries.forEach(q => ask(q)); // warm up
  const times = Array.from({ length: 500 }, (_, i) => { const t = process.hrtime.bigint(); ask(queries[i % queries.length]); return Number(process.hrtime.bigint() - t) / 1e6; }).sort((a, b) => a - b);
  console.log(`  ${sys.padEnd(16)}${percentile(times, 0.5).toFixed(3)}`);
}
