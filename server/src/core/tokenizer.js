'use strict';
// Byte-pair encoding (BPE): start from single characters and repeatedly join the most frequent neighbouring pair.
// A word the model never saw still breaks into pieces it knows. Pure functions, no I/O.

const END = '·'; // marks the last piece of a word, so "sun" the word differs from "sun" inside "sunday"
const UNK = 0;   // a character never seen in training
const splitWords = text => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
const symbols = word => Array.from(word).map((c, i, a) => (i === a.length - 1 ? c + END : c));

function applyMerge(parts, a, b) {
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === a && parts[i + 1] === b) { out.push(a + b); i++; } else out.push(parts[i]);
  }
  return out;
}

/** @param {string[]} texts @param {{ vocabSize?: number }} [opts] */
function trainTokenizer(texts, { vocabSize = 300 } = {}) {
  const counts = new Map();
  for (const w of texts.flatMap(splitWords)) counts.set(w, (counts.get(w) || 0) + 1);
  const words = [...counts].map(([w, n]) => ({ parts: symbols(w), n }));
  // every character gets both forms, inside a word and at its end
  const chars = [...new Set([...counts.keys()].flatMap(w => Array.from(w)))].sort();
  const vocab = ['<unk>', ...chars, ...chars.map(c => c + END)], merges = [];
  while (vocab.length < vocabSize) {
    const pairs = new Map();
    for (const { parts, n } of words) for (let i = 0; i + 1 < parts.length; i++) {
      const key = parts[i] + ' ' + parts[i + 1];
      pairs.set(key, (pairs.get(key) || 0) + n);
    }
    let best = null, most = 1; // a pair seen only once is not worth a token
    for (const [key, n] of pairs) if (n > most || (n === most && best !== null && key < best)) { best = key; most = n; }
    if (!best) break;
    const [a, b] = best.split(' ');
    for (const w of words) w.parts = applyMerge(w.parts, a, b);
    merges.push([a, b]); vocab.push(a + b);
  }
  return { vocab, merges, ids: new Map(vocab.map((v, i) => [v, i])) };
}

function pieces(tok, word) {
  let parts = symbols(word);
  for (const [a, b] of tok.merges) if (parts.length > 1) parts = applyMerge(parts, a, b);
  return parts;
}

const encode = (tok, text) => splitWords(text).flatMap(w => pieces(tok, w)).map(p => tok.ids.get(p) ?? UNK);

module.exports = { trainTokenizer, encode, pieces, splitWords, END, UNK };
