// npm run train -- [name] [--epochs 150] [--hidden 32] [--lr 0.1] [--seed 1] [--decay 0.0001] [--feedback]
// Each data/<name>.txt becomes weights/<name>.json. --feedback also learns from thumbs-up saved by the chat screen.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { parseData } = require('./src/core/text');
const { trainModel } = require('./src/ml/trainer');
const { applyFeedback } = require('./src/ml/feedback');
const { FeedbackStore } = require('./src/infra/feedbackStore');
const { parseArgs } = require('./src/cli');

const { positional, num, flags } = parseArgs(process.argv.slice(2), ['feedback']);
const only = positional[0];
const options = { epochs: num('epochs', 150), hidden: num('hidden', 32), lr: num('lr', 0.1), seed: num('seed', 1), decay: num('decay', 1e-4), log: console.log };

const data = path.join(__dirname, 'data'), out = path.join(__dirname, 'weights');
const feedback = new FeedbackStore(path.join(data, 'feedback'));
fs.mkdirSync(out, { recursive: true });
const files = fs.readdirSync(data).filter(f => f.endsWith('.txt') && (!only || f === only + '.txt'));
if (!files.length) { console.log(only ? `No data/${only}.txt found` : 'Put .txt files in server/data/ first'); process.exit(1); }

for (const f of files) {
  const name = f.slice(0, -4), source = fs.readFileSync(path.join(data, f), 'utf8'), items = parseData(source);
  if (items.length < 2) { console.log(`\n${name}: needs at least two items, skipped`); continue; }
  const applied = flags.feedback ? applyFeedback(items, feedback.read(name)) : 0;
  console.log(`\n${name}: ${items.length} items${applied ? `, ${applied} new questions from feedback` : ''}`);
  const m = trainModel(name, items, { ...options, feedbackApplied: applied, dataHash: crypto.createHash('sha256').update(source).digest('hex').slice(0, 12) });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(m));
  console.log(`  ${m.vocab.length} words, best epoch ${m.card.bestEpoch}, self-check ${m.card.selfCheck}%, data ${m.card.dataHash}  ->  weights/${name}.json`);
}
