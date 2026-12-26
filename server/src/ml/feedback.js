'use strict';
// Thumbs-up feedback becomes training data: the question is added as another way to reach that answer.
const { words } = require('../core/text');
function applyFeedback(items, records) {
  let applied = 0;
  for (const r of records) {
    if (r.rating !== 'up') continue;
    const it = items.find(x => x.answer === r.answer);
    if (!it || !words(r.question).length || it.questions.includes(r.question)) continue;
    it.questions.push(r.question); it.keys.splice(it.keys.length - 1, 0, r.question); applied++;
  }
  return applied;
}
module.exports = { applyFeedback };
