'use strict';
// Turning text into words, parsing training files, and fixing typos. Pure functions, no I/O.
const STOP = new Set('a an the is are was were of to in on at and or what which who how why when where does do tell me about it i you can'.split(' '));
const norm = w => (w.length > 3 ? w.replace(/s$/, '') : w); // apples -> apple
const content = s => (s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []).filter(w => !STOP.has(w)).map(raw => ({ raw, word: norm(raw) }));
const words = s => content(s).map(x => x.word);
const sentences = t => t.split(/(?<=[.!?।])\s+|\n+/).map(s => s.trim()).filter(s => words(s).length);

/**
 * @typedef {{ keys: string[], answer: string, questions: string[] }} Item
 * keys = every text that should lead to this answer (the questions, then the answer itself).
 */

// A training file holds blocks separated by blank lines.
//   Q: question          (one or more Q: lines, then the answer)
//   A: answer
// A block without Q: lines is split into sentences, and each sentence answers itself.
/** @returns {Item[]} */
function parseData(text) {
  const items = [], seen = new Set();
  const add = item => { if (!seen.has(item.answer)) { seen.add(item.answer); items.push(item); } };
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    const qs = lines.filter(l => /^q:/i.test(l)).map(l => l.slice(2).trim()).filter(Boolean);
    if (qs.length) {
      const answer = lines.filter(l => !/^q:/i.test(l)).map((l, i) => (i === 0 ? l.replace(/^a:\s*/i, '') : l)).join('\n').trim();
      if (answer) add({ keys: [...qs, answer], answer, questions: qs });
    } else sentences(lines.join('\n')).forEach(s => add({ keys: [s], answer: s, questions: [] }));
  }
  return items;
}

function distance(a, b) { // number of single-letter edits between two words
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// Closest known word for a misspelt one ("japn" -> "japan"), or null
function correct(m, w) {
  if (w.length < 4) return null;
  const max = w.length > 7 ? 2 : 1;
  let best = null, bd = max + 1;
  for (const v of m.vocab) {
    if (Math.abs(v.length - w.length) > max) continue;
    if (v.startsWith(w) || w.startsWith(v)) continue; // seat is a real word, not a typo of sea
    const d = distance(w, v);
    if (d < bd || (d === bd && best !== null && m.df[m.index.get(v)] > m.df[m.index.get(best)])) { best = v; bd = d; }
  }
  return best;
}

// A messy version of a question: some words dropped, sometimes one typo (used for testing)
function perturb(text, rng, typo = true) {
  let ws = words(text).filter(() => rng() > 0.3);
  if (!ws.length) ws = words(text).slice(0, 1);
  if (typo && rng() < 0.5) {
    const i = ws.findIndex(w => w.length >= 5);
    if (i >= 0) { const w = ws[i], p = 1 + Math.floor(rng() * (w.length - 2)); ws[i] = rng() < 0.5 ? w.slice(0, p) + w.slice(p + 1) : w.slice(0, p) + w[p + 1] + w[p] + w.slice(p + 2); }
  }
  return ws.join(' ');
}

module.exports = { content, words, sentences, parseData, distance, correct, perturb };
