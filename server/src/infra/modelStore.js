'use strict';
// Loads models into memory, re-reading a file only when it changes. Built-in models come from one folder;
// a caller may also pass a user's registry, whose deployed versions are then visible.
const fs = require('fs'), path = require('path');
const { prepare } = require('../ml/engine');

const NAME = /^[\w-]+$/;
const MAX_CACHED = 100;
/** @typedef {InstanceType<typeof import('./modelRegistry').ModelRegistry>} Registry */

class ModelStore {
  constructor(dir, { logger, metrics }) {
    this.dir = dir; this.log = logger; this.cache = new Map();
    this.loads = metrics.counter('applee_model_loads_total', 'Times a weights file was read from disk');
  }
  builtin(name) { return NAME.test(name) && fs.existsSync(path.join(this.dir, name + '.json')); }

  /** @param {string} name @param {Registry} [registry] */
  get(name, registry) {
    if (!NAME.test(name)) return null;
    const own = !this.builtin(name);
    const file = own ? registry?.deployedFile(name) : path.join(this.dir, name + '.json');
    if (!file) return null;
    return this.load(file, name, own);
  }

  load(file, name, own) {
    try {
      const t = fs.statSync(file).mtimeMs, c = this.cache.get(file);
      if (c?.t === t) return c.m;
      const m = prepare(JSON.parse(fs.readFileSync(file, 'utf8')));
      m.own = own; // names of users' models are kept out of /metrics, which anyone can read
      this.cache.delete(file); this.cache.set(file, { t, m });
      if (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value);
      this.loads.inc({ model: own ? '(user)' : name }); this.log.info('model loaded', { model: name, items: m.items.length });
      return m;
    } catch (e) {
      this.cache.delete(file);
      if (e.code !== 'ENOENT') this.log.warn('model could not be loaded', { model: name, error: e.message });
      return null;
    }
  }
  builtinNames() { return fs.existsSync(this.dir) ? fs.readdirSync(this.dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)) : []; }
  /** @param {Registry} [registry] */
  list(registry) {
    const names = [...new Set([...this.builtinNames(), ...(registry?.names() || [])])];
    return names.map(n => this.get(n, registry)).filter(Boolean).map(summary);
  }
}
const summary = m => ({ name: m.name, items: m.items.length, words: m.vocab.length, recall: m.recall, trainedAt: m.trainedAt, examples: m.examples, version: m.version });
module.exports = { ModelStore, summary, NAME };
