// Manage users and their keys.   npm run user -- add <name> | key <name> | list | revoke <key id>
// Creating the first user ends key-free local use: from then on the browser needs a key too.
'use strict';
const path = require('path');
const { Accounts, LOCAL } = require('./src/infra/accounts');
const { parseArgs } = require('./src/cli');

const accounts = new Accounts(path.join(__dirname, 'data', 'platform'));
const [command, value] = parseArgs(process.argv.slice(2)).positional;
const fail = message => { console.error(message); process.exit(1); };
const show = (name, key) => console.log(`Key for ${name} (shown only now, keep it safe):\n\n  ${key.apiKey}\n\nKey id ${key.id}. Paste the key into the "Train a model" page.`);

try {
  if (command === 'add' && value) {
    if (value === LOCAL || accounts.users().includes(value)) fail(`"${value}" already exists. For another key: npm run user -- key ${value}`);
    show(value, accounts.createKey(value));
  } else if (command === 'key' && value) {
    if (value !== LOCAL && !accounts.users().includes(value)) fail(`No user "${value}". Create it with: npm run user -- add ${value}`);
    show(value, accounts.createKey(value));
  } else if (command === 'list') {
    for (const k of accounts.keys()) console.log(`${k.id}  ${k.owner.padEnd(16)} ${k.model ? 'model ' + k.model : 'user key'}${k.revokedAt ? '  (revoked)' : ''}`);
  } else if (command === 'revoke' && value) {
    if (!accounts.revoke(value)) fail('No active key with that id.');
    console.log('Revoked.');
  } else fail('Usage: npm run user -- add <name> | key <name> | list | revoke <key id>');
} catch (e) { fail(e.message); }
