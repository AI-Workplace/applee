'use strict';
// Scores a prepared model on a question set: unseen paraphrases (should be answered) and off-topic questions (should be refused).
const { words } = require('../core/text');
const { analyze, rank, answer } = require('./engine');

/**
 * @typedef {{ paraphrases: { q: string, answer: string }[], offTopic: string[] }} QuestionSet
 */

const key = q => [...new Set(words(q))].sort().join(' '); // what the model actually sees: the set of words

/**
 * Problems that would make the numbers misleading. An empty list means the sets are usable.
 * @param {{ keys: string[], answer: string }[]} items
 * @param {Record<string, QuestionSet>} sets one entry per split, e.g. { dev, test }
 */
function checkSets(items, sets) {
  const problems = [], answers = new Set(items.map(it => it.answer)), trained = new Set(items.flatMap(it => it.keys.map(key))), seen = new Map();
  for (const [split, set] of Object.entries(sets)) {
    for (const q of [...set.paraphrases.map(p => p.q), ...set.offTopic]) {
      const k = key(q);
      if (trained.has(k)) problems.push(`${split}: "${q}" has the same words as a training question`);
      if (seen.has(k)) problems.push(`${split}: "${q}" repeats "${seen.get(k)}"`);
      seen.set(k, q);
    }
    for (const p of set.paraphrases) if (!answers.has(p.answer)) problems.push(`${split}: no answer "${p.answer}" in the training file`);
  }
  return problems;
}

/**
 * @param {any} m a prepared model
 * @param {QuestionSet} set
 * @param {string} [method]
 */
function evaluate(m, set, method) {
  const server = { right: 0, wrong: 0, refused: 0 }, offTopic = { answered: 0, n: set.offTopic.length }, failures = [];
  const ranks = set.paraphrases.map(({ q, answer: expected }) => {
    const pos = rank(m, analyze(m, q), method).findIndex(h => h.item.answer === expected);
    const top = answer(m, q, { method }).hits[0];
    const outcome = !top ? 'refused' : top.item.answer === expected ? 'right' : 'wrong';
    server[outcome]++;
    if (outcome !== 'right') failures.push({ q, outcome, expected, got: top?.item.answer ?? null });
    return pos < 0 ? Infinity : pos + 1;
  });
  for (const q of set.offTopic) {
    const top = answer(m, q, { method }).hits[0];
    if (top) { offTopic.answered++; failures.push({ q, outcome: 'off-topic answered', expected: null, got: top.item.answer }); }
  }
  return { ranks, server, offTopic, failures };
}

module.exports = { checkSets, evaluate };
