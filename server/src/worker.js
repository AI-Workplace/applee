// Trains one job in its own process. Started by infra/jobQueue.js, which also publishes the result.
// Exit codes: 0 = model written, 2 = the input cannot be trained on (do not retry), anything else = crash.
'use strict';
const fs = require('fs');
const { parseData } = require('./core/text');
const { trainModel } = require('./ml/trainer');

process.on('SIGINT', () => {}); process.on('SIGTERM', () => {}); // Ctrl+C is for the server, which decides what happens to us

const spec = JSON.parse(process.argv[2]);
const items = parseData(fs.readFileSync(spec.dataFile, 'utf8'));
if (items.length < 2) { process.stderr.write('A dataset needs at least two answers.'); process.exit(2); }

const model = trainModel(spec.name, items, {
  ...spec.options,
  onEpoch: point => {
    try { process.kill(spec.parentPid, 0); } catch { process.exit(1); } // the server is gone, so nobody wants the result
    fs.appendFileSync(spec.progressFile, JSON.stringify(point) + '\n');
  },
});
Object.assign(model.card, { datasetVersion: spec.version, jobId: spec.jobId });
fs.writeFileSync(spec.outFile, JSON.stringify(model));
