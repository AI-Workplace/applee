// npm run dev  ->  starts the server and the client together, with labelled output. Training from the browser is on (PLATFORM=0 turns it off).
const { spawn } = require('child_process'), path = require('path');
const start = (name, file, color) => {
  const p = spawn(process.execPath, [path.join(__dirname, '..', file)], { env: { PLATFORM: '1', ...process.env } });
  const show = out => d => String(d).split('\n').filter(Boolean).forEach(l => out.write(`\x1b[${color}m[${name}]\x1b[0m ${l}\n`));
  p.stdout.on('data', show(process.stdout)); p.stderr.on('data', show(process.stderr));
  return p;
};
const procs = [start('server', 'server/server.js', 36), start('client', 'client/serve.js', 35)];
const stop = () => procs.forEach(p => p.kill());
process.on('SIGINT', () => { stop(); process.exit(0); });
procs.forEach(p => p.on('exit', code => { stop(); process.exit(code || 0); }));
