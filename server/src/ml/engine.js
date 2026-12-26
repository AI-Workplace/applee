'use strict';
// Answering: fix typos, score every answer with three retrievers, fuse the scores, apply the thresholds.
const { words, content, correct } = require('../core/text');
const { forward } = require('../core/nn');
const { buildBm25 } = require('../core/bm25');
const { rrf } = require('../core/fusion');
const { VERSION, MIN_MATCH, UNKNOWN_WEIGHT, DEFAULT_METHOD, METHODS } = require('./constants');

function prepare(m) { // adds lookup tables that are not saved in the file
  if (m.version !== VERSION) throw new Error(`These weights are from an older version (${m.version ?? 1}). Run: npm run train`);
  m.index = new Map(m.vocab.map((w, i) => [w, i]));
  m.idf = m.df.map(d => Math.log(1 + m.items.length / d)); // rare words matter more
  m.keySets = m.items.map(it => it.keys.map(k => new Set(words(k))));
  m.bm25 = buildBm25(m.items.map(it => it.keys.flatMap(words)));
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

// Three independent scorers, each returns one number per answer.
function scores(m, a) {
  const weight = w => m.idf[m.index.get(w)];
  const total = a.used.reduce((s, w) => s + weight(w), 0) + a.unknown.length * UNKNOWN_WEIGHT * Math.log(1 + m.items.length); // unknown words count against a match
  const { p } = forward(m, a.used.map(w => m.index.get(w)));
  const coverage = m.items.map((_, i) => Math.max(...m.keySets[i].map(set => a.used.reduce((s, w) => (set.has(w) ? s + weight(w) : s), 0))) / total);
  return { coverage, bm25: m.bm25.score(a.used), dense: p };
}

function fuse(s, method) {
  switch (method) {
    case 'coverage': return s.coverage;
    case 'bm25': return s.bm25;
    case 'dense': return s.dense;
    case 'weighted': return s.coverage.map((c, i) => c + 0.5 * s.dense[i]);
    case 'rrf': return rrf([s.bm25, s.dense]);
    case 'rrf3': return rrf([s.coverage, s.bm25, s.dense]);
    default: throw new Error(`Unknown method "${method}". Use one of: ${METHODS.join(', ')}`);
  }
}

/** Every answer, best first, with each scorer's number. No thresholds applied. */
function rank(m, a, method = DEFAULT_METHOD) {
  if (!a.used.length) return [];
  const s = scores(m, a), fused = fuse(s, method);
  return m.items.map((item, index) => ({ item, index, coverage: s.coverage[index], bm25: s.bm25[index], prob: s.dense[index], score: fused[index] })).sort((x, y) => y.score - x.score);
}

/** The answers worth giving (usually one), or none if nothing covers enough of the question. */
/** @param {{ k?: number, method?: string }} [opts] */
function answer(m, question, opts = {}) {
  const { k = 2, method = DEFAULT_METHOD } = opts;
  const analysis = analyze(m, question), ranked = rank(m, analysis, method);
  const eligible = ranked.filter(h => h.coverage >= MIN_MATCH), top = eligible[0];
  // a second answer is given only when the network finds it about as likely as the first (fused scores can't be compared by ratio)
  const hits = top ? eligible.filter((h, i) => i === 0 || h.prob >= 0.5 * top.prob).slice(0, k) : [];
  return { hits, alternatives: ranked.filter(h => !hits.includes(h)).slice(0, 2), analysis };
}

module.exports = { prepare, analyze, rank, answer, MIN_MATCH, DEFAULT_METHOD, METHODS };
