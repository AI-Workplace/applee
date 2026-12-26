'use strict';
// Hold out the last question of every answer that has three or more, to measure how well a model copes with phrasings it never trained on.
function splitHoldout(items) {
  const train = [], test = [];
  items.forEach((it, index) => {
    if (it.questions.length >= 3) {
      const held = it.questions[it.questions.length - 1], qs = it.questions.slice(0, -1);
      train.push({ ...it, questions: qs, keys: [...qs, it.answer] });
      test.push({ query: held, index });
    } else train.push(it);
  });
  return { train, test };
}
module.exports = { splitHoldout };
