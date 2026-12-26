'use strict';
module.exports = {
  VERSION: 3,            // weights file format; older files must be retrained
  MIN_MATCH: 0.5,        // an answer must cover at least half of the question's weight
  UNKNOWN_WEIGHT: 1,     // how much a word the model never saw counts against a match (1 = as much as a typical rare word)
  DEFAULT_METHOD: 'rrf3', // chosen by `npm run eval`: best or equal on held-out and messy questions (see docs/adr/0004)
  METHODS: ['coverage', 'bm25', 'dense', 'weighted', 'rrf', 'rrf3'],
};
