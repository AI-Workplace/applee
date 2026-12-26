'use strict';
// Users and API keys. Only a SHA-256 of each key is stored, so a key is shown once, when it is made.
// A key is 32 random bytes, which is why a fast hash is enough (passwords would need a slow one).
//   user key   (model = null)  manages that user's data and chats with their models
//   model key  (model = name)  only chats with that one deployed model
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { writeAtomic, readJson } = require('./files');
const { DatasetStore, DATASET_NAME } = require('./datasetStore');
const { ModelRegistry } = require('./modelRegistry');

const LOCAL = 'local'; // the owner of everything made before any user exists
const hash = key => crypto.createHash('sha256').update(key).digest('hex');

class Accounts {
  constructor(root) { this.root = root; this.keysFile = path.join(root, 'keys.json'); this.spaces = new Map(); }
  keys() {
    const k = readJson(this.keysFile);
    // a damaged file must never look like "no users", which would open everything up
    if (!k && fs.existsSync(this.keysFile)) throw new Error('keys.json is damaged');
    return k || [];
  }
  hasUserKeys() { return this.keys().some(k => !k.model && !k.revokedAt); }
  users() { return [...new Set(this.keys().filter(k => !k.model).map(k => k.owner))]; }

  createKey(owner, model = null) {
    if (!DATASET_NAME.test(owner)) throw new Error('A user name is 1 to 40 lower-case letters, digits, - or _.');
    const secret = 'applee_' + crypto.randomBytes(32).toString('base64url');
    const record = { id: crypto.randomBytes(6).toString('hex'), hash: hash(secret), owner, model, createdAt: new Date().toISOString(), revokedAt: null };
    fs.mkdirSync(this.root, { recursive: true });
    writeAtomic(this.keysFile, JSON.stringify([...this.keys(), record], null, 2));
    return { id: record.id, apiKey: secret };
  }
  find(secret) { const h = hash(secret); return this.keys().find(k => k.hash === h && !k.revokedAt) || null; }
  list(owner, model) { return this.keys().filter(k => k.owner === owner && (model === undefined || k.model === model)).map(({ hash: _, ...k }) => k); }
  /** `owner` limits who may revoke; leave it out on the command line. */
  revoke(id, owner) {
    const keys = this.keys(), k = keys.find(x => x.id === id && !x.revokedAt && (owner === undefined || x.owner === owner));
    if (!k) return false;
    k.revokedAt = new Date().toISOString();
    writeAtomic(this.keysFile, JSON.stringify(keys, null, 2));
    return true;
  }

  // Each user's datasets, models and feedback live in their own folder.
  space(owner) {
    if (!DATASET_NAME.test(owner)) throw new Error('Bad user name');
    let s = this.spaces.get(owner);
    if (!s) {
      const dir = owner === LOCAL ? this.root : path.join(this.root, 'users', owner);
      s = { dir, datasets: new DatasetStore(path.join(dir, 'datasets')), registry: new ModelRegistry(path.join(dir, 'models')), feedbackDir: path.join(dir, 'feedback') };
      this.spaces.set(owner, s);
    }
    return s;
  }
  owners() { const dir = path.join(this.root, 'users'); return [LOCAL, ...(fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => DATASET_NAME.test(n) && n !== LOCAL) : [])]; }
}
module.exports = { Accounts, LOCAL };
