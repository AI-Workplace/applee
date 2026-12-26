'use strict';
// Small file helpers. A write goes to a temporary file first and is then renamed, so a crash never leaves half a file.
const fs = require('fs');
const writeAtomic = (file, text) => { const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); };
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
module.exports = { writeAtomic, readJson };
