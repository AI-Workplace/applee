// node train.js [name] [--epochs 150] [--hidden 32] [--lr 0.1] [--seed 1]
// Each data/<name>.txt becomes weights/<name>.json
const fs = require('fs'), path = require('path');
const { words, sentences, ids, forward, learn, idf } = require('./model');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? Number(args[i + 1]) : d; };
const only = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const EPOCHS = opt('epochs', 150), HIDDEN = opt('hidden', 32), LR = opt('lr', 0.1), SEED = opt('seed', 1);

let state = SEED >>> 0; // small seeded random generator, so training is repeatable
const rng = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const partial = x => { const some = x.filter(() => rng() < 0.6); return some.length ? some : x; }; // practise with partial questions

const dir = path.join(__dirname, 'data'), out = path.join(__dirname, 'weights');
fs.mkdirSync(out, { recursive: true });
const files = fs.readdirSync(dir).filter(f => f.endsWith('.txt') && (!only || f === only + '.txt'));
if (!files.length) { console.log(only ? `No data/${only}.txt found` : 'Put .txt files in data/ first'); process.exit(1); }
files.forEach(f => train(f.slice(0, -4), [...new Set(sentences(fs.readFileSync(path.join(dir, f), 'utf8')))]));

function train(name, list) {
  if (list.length < 2) { console.log(`${name}: needs at least two sentences, skipped`); return; }
  const vocab = [...new Set(list.flatMap(words))];
  const row = () => Array.from({ length: HIDDEN }, () => (rng() - 0.5) * 0.2);
  const m = { name, vocab, list, idf: idf(list, vocab), W: vocab.map(row), b: Array(HIDDEN).fill(0), V: list.map(row), c: list.map(() => 0) };
  const data = list.map((s, k) => [ids(m, s), k]);
  console.log(`\n${name}: ${list.length} sentences, ${vocab.length} words, ${HIDDEN} hidden units`);
  for (let e = 1; e <= EPOCHS; e++) {
    const lr = LR * (1 - 0.8 * e / EPOCHS); // learn in smaller steps near the end
    let loss = 0;
    for (const [x, k] of shuffle([...data])) loss += learn(m, partial(x), k, lr);
    if (e % Math.ceil(EPOCHS / 5) === 0) console.log(`  epoch ${e}/${EPOCHS}  error ${(loss / data.length).toFixed(4)}`);
  }
  // self-check: ask about each sentence using only some of its words
  let hit = 0, trials = 0;
  for (const [x, k] of data) for (let t = 0; t < 10; t++, trials++) {
    const p = forward(m, partial(x)).p; hit += p.indexOf(Math.max(...p)) === k;
  }
  Object.assign(m, { epochs: EPOCHS, hidden: HIDDEN, recall: Math.round(100 * hit / trials), trainedAt: new Date().toISOString() });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(m));
  console.log(`  recall on partial questions: ${m.recall}%  ->  weights/${name}.json`);
}
