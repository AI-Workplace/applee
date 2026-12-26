'use strict';
// Asks two versions of a model the same questions and counts how each one does.
const { evaluate } = require('./evaluate');
const { answer } = require('./engine');

/** @param {{ answer: string, questions: string[] }[]} items the expected answers with the questions that should reach them */
function compareVersions(a, b, items, limit = 500) {
  const paraphrases = items.flatMap(it => it.questions.map(q => ({ q, answer: it.answer }))).slice(0, limit);
  const run = m => { const r = evaluate(m, { paraphrases, offTopic: [] }); return r.server; };
  const say = (m, q) => answer(m, q).hits[0]?.item.answer ?? null;
  const differences = paraphrases.map(p => ({ question: p.q, expected: p.answer, a: say(a, p.q), b: say(b, p.q) })).filter(d => d.a !== d.b);
  return { questions: paraphrases.length, a: run(a), b: run(b), differing: differences.length, differences: differences.slice(0, 20) };
}
module.exports = { compareVersions };
