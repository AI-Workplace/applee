'use strict';
// Tiny command-line argument reader shared by train.js, eval.js, ask.js and bench.js.
function parseArgs(argv, booleans = []) {
  const flags = {}, positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const k = a.slice(2);
    flags[k] = booleans.includes(k) ? true : argv[++i];
  }
  const num = (k, d) => (flags[k] === undefined ? d : Number(flags[k]));
  return { flags, positional, num };
}
module.exports = { parseArgs };
