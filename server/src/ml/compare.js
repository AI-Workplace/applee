'use strict';
// Puts different answering methods on equal terms: each returns answers best first with a confidence,
// and the server would give the first one whose confidence reaches a cutoff.
const { words } = require('../core/text');
const { analyze, rank } = require('./engine');
const { rrf } = require('../core/fusion');
const { trainEncoder, predict } = require('./encoderTrainer');

/** @typedef {{ index: number, conf: number }[]} Ranking */

const byConf = confs => confs.map((conf, index) => ({ index, conf })).sort((a, b) => b.conf - a.conf || a.index - b.index);

/**
 * @param {any} m a prepared model (trained the normal way)
 * @param {{ encoder?: Parameters<typeof trainEncoder>[1] }} [opts]
 * @returns {Record<string, (q: string) => Ranking>}
 */
function systems(m, opts = {}) {
  const encoder = trainEncoder(m.items, opts.encoder);
  const known = q => analyze(m, q);
  return {
    // what the server does today: rrf3 order, cutoff on word coverage
    current: q => rank(m, known(q)).map(h => ({ index: h.index, conf: h.coverage })),
    bm25: q => { const a = known(q); return a.used.length ? byConf(m.bm25.score(a.used)) : []; },
    network: q => rank(m, known(q), 'dense').map(h => ({ index: h.index, conf: h.prob })),
    transformer: q => (words(q).length ? byConf(predict(encoder, q)) : []),
    // the current ranking with the transformer in the network's place, keeping the coverage cutoff
    hybrid: q => {
      const list = rank(m, known(q));
      if (!list.length) return [];
      const byItem = [...list].sort((a, b) => a.index - b.index), probs = predict(encoder, q);
      const fused = rrf([byItem.map(h => h.coverage), byItem.map(h => h.bm25), probs]);
      return byItem.map((h, i) => ({ index: h.index, conf: h.coverage, order: fused[i] })).sort((a, b) => b.order - a.order || a.index - b.index);
    },
  };
}

const decide = (ranking, cutoff) => ranking.find(h => h.conf >= cutoff);

/** @param {{ paraphrases: { ranking: Ranking, expected: number }[], offTopic: Ranking[] }} run */
function score(run, cutoff) {
  const out = { right: 0, wrong: 0, refused: 0, offTopic: 0 };
  for (const { ranking, expected } of run.paraphrases) {
    const hit = decide(ranking, cutoff);
    out[!hit ? 'refused' : hit.index === expected ? 'right' : 'wrong']++;
  }
  out.offTopic = run.offTopic.filter(r => decide(r, cutoff)).length;
  return out;
}

const mean = list => list.reduce((s, x) => s + x, 0) / list.length;
/** Averages over training seeds. bad = wrong answers plus off-topic questions that got an answer. */
function average(runs, cutoff) {
  const all = runs.map(r => score(r, cutoff)), get = k => mean(all.map(s => s[k]));
  return { right: get('right'), wrong: get('wrong'), refused: get('refused'), offTopic: get('offTopic'), bad: get('wrong') + get('offTopic') };
}

/**
 * The cutoff that answers the most paraphrases right while giving at most `budget` bad answers.
 * Ties go to the higher (more careful) cutoff. Use tuning data only.
 */
function chooseCutoff(runs, budget) {
  const seen = new Set(runs.flatMap(r => [...r.paraphrases.map(p => p.ranking), ...r.offTopic].flatMap(x => x.map(h => h.conf))));
  let best = { cutoff: Infinity, right: 0 };
  for (const cutoff of [...seen].sort((a, b) => b - a)) {
    const s = average(runs, cutoff);
    if (s.bad <= budget && s.right > best.right) best = { cutoff, right: s.right };
  }
  return best.cutoff;
}

module.exports = { systems, decide, score, average, chooseCutoff };
