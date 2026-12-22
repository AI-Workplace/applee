// npm run eval -- [name]   Tests each model on messy questions (words dropped, typos), with each part of the scorer alone.
// The questions come from the training text, so this measures robustness, not knowledge of new facts.
const fs = require('fs'), path = require('path');
const { prepare, analyze, rank, answer } = require('./src/engine');
const { perturb } = require('./src/text');
const { mulberry32 } = require('./src/util');
const dir = path.join(__dirname, 'weights'), only = process.argv[2];
const OFF_TOPIC = ['who painted the mona lisa', 'how do airplanes fly', 'what is quantum computing', 'when did the war end', 'capital of narnia'];

for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json') && (!only || f === only + '.json'))) {
  const m = prepare(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))), rng = mulberry32(m.seed + 1000);
  const queries = m.items.flatMap((it, k) => it.keys.flatMap(key => Array.from({ length: 5 }, () => [perturb(key, rng), k])));
  const score = mode => queries.filter(([q, k]) => rank(m, analyze(m, q), mode)[0]?.item === m.items[k]).length / queries.length;
  const wrong = OFF_TOPIC.filter(q => answer(m, q).hits.length).length;
  console.log(`\n${m.name}: ${m.items.length} items, ${queries.length} messy questions`);
  console.log(`  overlap only   ${(100 * score('overlap')).toFixed(1)}%`);
  console.log(`  network only   ${(100 * score('net')).toFixed(1)}%`);
  console.log(`  both (server)  ${(100 * score('hybrid')).toFixed(1)}%`);
  console.log(`  off-topic questions answered by mistake: ${wrong} of ${OFF_TOPIC.length}`);
}
