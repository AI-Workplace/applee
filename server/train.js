// npm run train -- [name] [--epochs 150] [--hidden 32] [--lr 0.1] [--seed 1] [--decay 0.0001]
// Each data/<name>.txt becomes weights/<name>.json
const fs = require('fs'), path = require('path');
const { parseData } = require('./src/text');
const { trainModel } = require('./src/trainer');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? Number(args[i + 1]) : d; };
const only = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const options = { epochs: opt('epochs', 150), hidden: opt('hidden', 32), lr: opt('lr', 0.1), seed: opt('seed', 1), decay: opt('decay', 1e-4), log: console.log };

const data = path.join(__dirname, 'data'), out = path.join(__dirname, 'weights');
fs.mkdirSync(out, { recursive: true });
const files = fs.readdirSync(data).filter(f => f.endsWith('.txt') && (!only || f === only + '.txt'));
if (!files.length) { console.log(only ? `No data/${only}.txt found` : 'Put .txt files in server/data/ first'); process.exit(1); }

for (const f of files) {
  const name = f.slice(0, -4), items = parseData(fs.readFileSync(path.join(data, f), 'utf8'));
  if (items.length < 2) { console.log(`\n${name}: needs at least two items, skipped`); continue; }
  console.log(`\n${name}: ${items.length} items`);
  const m = trainModel(name, items, options);
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(m));
  console.log(`  ${m.vocab.length} words, best epoch ${m.bestEpoch}, self-check ${m.recall}%  ->  weights/${name}.json`);
}
