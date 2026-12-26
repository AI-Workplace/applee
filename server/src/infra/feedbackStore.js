'use strict';
// Thumbs up / down are appended to one file per model (JSON lines). `npm run train -- --feedback` learns from the thumbs up.
const fs = require('fs'), path = require('path');
class FeedbackStore {
  constructor(dir) { this.dir = dir; }
  file(model) { return path.join(this.dir, model + '.jsonl'); }
  add(model, record) { fs.mkdirSync(this.dir, { recursive: true }); fs.appendFileSync(this.file(model), JSON.stringify({ ...record, at: new Date().toISOString() }) + '\n'); }
  read(model) {
    try { return fs.readFileSync(this.file(model), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; }
  }
}
module.exports = { FeedbackStore };
