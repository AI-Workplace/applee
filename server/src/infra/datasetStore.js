'use strict';
// Uploaded training files. Every change becomes a new numbered version, and old versions are never edited.
//   <dir>/<name>/meta.json   <dir>/<name>/v1.txt   v2.txt ...
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { parseData } = require('../core/text');
const { writeAtomic, readJson } = require('./files');

const DATASET_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;

class DatasetStore {
  constructor(dir) { this.dir = dir; }
  meta(name) { return DATASET_NAME.test(name) ? readJson(path.join(this.dir, name, 'meta.json')) : null; }
  list() {
    if (!fs.existsSync(this.dir)) return [];
    return fs.readdirSync(this.dir).map(n => this.meta(n)).filter(Boolean).map(m => ({ name: m.name, latest: m.versions.at(-1), versions: m.versions.length }));
  }
  file(name, version) {
    const m = this.meta(name), v = m?.versions.find(x => x.version === version);
    return v ? path.join(this.dir, name, `v${version}.txt`) : null;
  }
  /** Returns { dataset, created }. Uploading the same text as the latest version creates nothing. */
  add(name, text) {
    const clean = text.replace(/\r\n/g, '\n'), items = parseData(clean).length;
    const hash = crypto.createHash('sha256').update(clean).digest('hex').slice(0, 12);
    const meta = this.meta(name) || { name, versions: [] }, last = meta.versions.at(-1);
    if (last?.hash === hash) return { dataset: { name, ...last }, created: false };
    const entry = { version: (last?.version || 0) + 1, hash, items, bytes: Buffer.byteLength(clean), createdAt: new Date().toISOString() };
    fs.mkdirSync(path.join(this.dir, name), { recursive: true });
    writeAtomic(path.join(this.dir, name, `v${entry.version}.txt`), clean);
    meta.versions.push(entry);
    writeAtomic(path.join(this.dir, name, 'meta.json'), JSON.stringify(meta, null, 2));
    return { dataset: { name, ...entry }, created: true };
  }
}
module.exports = { DatasetStore, DATASET_NAME };
