// npm run bench -- [--model geography] [--n 3000]   Measures how fast answers are produced (no network involved).
'use strict';
const fs = require('fs'), path = require('path');
const { prepare, answer } = require('./src/ml/engine');
const { percentile } = require('./src/core/util');
const { parseArgs } = require('./src/cli');
const { flags, num } = parseArgs(process.argv.slice(2));
const name = flags.model || 'geography', file = path.join(__dirname, 'weights', name + '.json');
if (!fs.existsSync(file)) { console.log(`No weights for "${name}". Run: npm run train`); process.exit(1); }
const m = prepare(JSON.parse(fs.readFileSync(file, 'utf8'))), N = num('n', 3000);
const queries = m.items.flatMap(it => it.questions.length ? it.questions : [it.answer]);
for (let i = 0; i < 200; i++) answer(m, queries[i % queries.length]); // warm up
const times = [], t0 = process.hrtime.bigint();
for (let i = 0; i < N; i++) { const t = process.hrtime.bigint(); answer(m, queries[i % queries.length]); times.push(Number(process.hrtime.bigint() - t) / 1e6); }
const total = Number(process.hrtime.bigint() - t0) / 1e9, sorted = times.sort((a, b) => a - b);
console.log(`${name}: ${m.items.length} answers, ${m.vocab.length} words, ${N} questions`);
console.log(`  p50 ${percentile(sorted, 0.5).toFixed(3)} ms   p95 ${percentile(sorted, 0.95).toFixed(3)} ms   p99 ${percentile(sorted, 0.99).toFixed(3)} ms   ${Math.round(N / total)} questions/second`);
