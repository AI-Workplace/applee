// Tiny static server for the client.  npm start  ->  http://localhost:5173
// Environment: PORT, HOST, API_URL (address of the Applee server, default http://localhost:3000)
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = Number(process.env.PORT || 5173), HOST = process.env.HOST || '127.0.0.1';
const API = process.env.API_URL || 'http://localhost:3000';
const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/logo.png': ['logo.png', 'image/png'], '/config.js': ['config.js', 'text/javascript'] };

http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/config.js') { // built from API_URL so you don't have to edit a file
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return res.end(`window.APPLEE_API = ${JSON.stringify(API)};`);
  }
  const f = files[url];
  if (!f) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': f[1] });
  res.end(fs.readFileSync(path.join(__dirname, f[0])));
}).listen(PORT, HOST, () => console.log(`Applee client on http://${HOST}:${PORT}  (API: ${API})`));
