'use strict';
// Builds what Applee says, and the steps it took, from a question. No I/O, so it is easy to test.
const { answer } = require('./engine');
const short = s => (s.length > 48 ? s.slice(0, 47) + '…' : s).replace(/\s+/g, ' ');
const pct = x => Math.round(x * 100);

/** @param {{ method?: string }} [opts] */
function reply(m, q, opts = {}) {
  const { method } = opts;
  const { hits, alternatives, analysis: a } = answer(m, q, { method });
  const steps = [`Read your question: “${short(q)}”`];
  a.fixed.forEach(([w, c]) => steps.push(`Corrected “${w}” to “${c}”`));
  steps.push(a.used.length ? `Found ${a.used.length} ${a.used.length === 1 ? 'word' : 'words'} the model knows: ${a.shown.join(', ')}` : 'None of your words are in this model’s vocabulary');
  if (a.unknown.length) steps.push(`Ignored words it hasn’t learned: ${a.unknown.join(', ')}`);
  const alts = alternatives.filter(h => h.coverage > 0.2).map(h => ({ answer: h.item.answer, coverage: pct(h.coverage) }));
  if (!hits.length) return { steps: [...steps, 'No trained answer covered enough of the question'], confidence: 0, answered: false, alternatives: alts,
    text: m.card?.datasetVersion ? `I haven’t learned that in “${m.name}”. Add it to the dataset, upload it again and train.`
      : `I haven’t learned that in “${m.name}”. Add it to server/data/${m.name}.txt and run: npm run train -- ${m.name}` };
  steps.push(`Ran the network over ${m.items.length} answers`, `Best match: ${pct(hits[0].coverage)}% word coverage, ${pct(hits[0].prob)}% network score`);
  alts.forEach(h => steps.push(`Also considered: “${short(h.answer)}” (${h.coverage}% coverage)`));
  return { steps, text: hits.map(h => h.item.answer).join('\n\n'), confidence: pct(hits[0].coverage), answered: true, alternatives: alts };
}
module.exports = { reply };
