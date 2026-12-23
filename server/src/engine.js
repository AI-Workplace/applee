// Answering: fix typos, score every answer, keep the ones that fit the question.
const { words, content, correct } = require('./text');
const { forward } = require('./nn');
const { VERSION } = require('./trainer');
const MIN_MATCH = 0.5; // an answer must cover at least half of the question's weight

function prepare(m) { // adds lookup tables that are not saved in the file
  if (m.version !== VERSION) throw new Error('These weights are from an older version. Run: npm run train');
  m.index = new Map(m.vocab.map((w, i) => [w, i]));
  m.idf = m.df.map(d => Math.log(1 + m.items.length / d)); // rare words matter more
  m.keySets = m.items.map(it => it.keys.map(k => new Set(words(k))));
  return m;
}

function analyze(m, question) {
  const out = { used: [], fixed: [], unknown: [] }, raw = new Map(content(question).map(x => [x.word, x.raw]));
  for (const w of new Set(words(question))) {
    if (m.index.has(w)) { out.used.push(w); continue; }
    const c = correct(m, w);
    if (c) { out.fixed.push([w, c]); if (!out.used.includes(c)) out.used.push(c); } else out.unknown.push(w);
  }
  out.shown = out.used.map(w => raw.get(w) || w); // the words as the person typed them
  return out;
}

// mode: 'hybrid' (used by the server), or 'overlap' / 'net' alone (used by eval.js)
function rank(m, a, mode = 'hybrid') {
  if (!a.used.length) return [];
  const weight = w => m.idf[m.index.get(w)];
  const total = a.used.reduce((s, w) => s + weight(w), 0) + a.unknown.length * Math.log(1 + m.items.length); // unknown words count against a match
  const { p } = forward(m, a.used.map(w => m.index.get(w)));
  return m.items.map((item, i) => {
    const overlap = Math.max(...m.keySets[i].map(set => a.used.reduce((s, w) => (set.has(w) ? s + weight(w) : s), 0))) / total;
    const score = mode === 'overlap' ? overlap : mode === 'net' ? p[i] : overlap + 0.5 * p[i];
    return { item, overlap, prob: p[i], score };
  }).sort((x, y) => y.score - x.score);
}

function answer(m, question, k = 2) {
  const analysis = analyze(m, question), ranked = rank(m, analysis), top = ranked[0];
  const hits = top ? ranked.filter(h => h.overlap >= MIN_MATCH && h.score >= 0.75 * top.score).slice(0, k) : [];
  return { hits, alternatives: ranked.filter(h => !hits.includes(h)).slice(0, 2), analysis };
}

module.exports = { prepare, analyze, rank, answer, MIN_MATCH };
