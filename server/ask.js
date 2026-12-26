// npm run ask -- "capital of japan" [--model facts] [--method rrf]   Ask a question from the terminal.
'use strict';
const fs = require('fs'), path = require('path');
const { prepare } = require('./src/ml/engine');
const { reply } = require('./src/ml/reply');
const { parseArgs } = require('./src/cli');
const { positional, flags } = parseArgs(process.argv.slice(2));
const dir = path.join(__dirname, 'weights'), question = positional.join(' ');
if (!question) { console.log('Usage: npm run ask -- "your question" [--model name] [--method coverage|bm25|dense|weighted|rrf|rrf3]'); process.exit(1); }
const name = flags.model || (fs.existsSync(dir) ? fs.readdirSync(dir).find(f => f.endsWith('.json'))?.slice(0, -5) : null);
if (!name || !fs.existsSync(path.join(dir, name + '.json'))) { console.log('No trained model found. Run: npm run train'); process.exit(1); }
const m = prepare(JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8')));
const r = reply(m, question, { method: flags.method });
r.steps.forEach(s => console.log('  ·', s));
console.log('\n' + r.text + (r.answered ? `\n\n(${r.confidence}% match, model ${name})` : ''));
