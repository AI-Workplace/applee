// Tiny static server for the client.   npm run client   ->   http://localhost:5173
// Environment: PORT, HOST, API_URL (address of the Applee server, default http://localhost:3000)
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = Number(process.env.PORT || 5173), HOST = process.env.HOST || '127.0.0.1';
const API = process.env.API_URL || 'http://localhost:3000';
const TYPES = { 'index.html': 'text/html; charset=utf-8', 'app.js': 'text/javascript', 'style.css': 'text/css', 'tailwind.css': 'text/css', 'logo.png': 'image/png', 'config.js': 'text/javascript',
  'fonts/inter.woff2': 'font/woff2', 'fonts/source-serif.woff2': 'font/woff2' };

http.createServer((req, res) => {
  const url = req.url.split('?')[0], file = url === '/' ? 'index.html' : url.slice(1);
  if (file === 'config.js') { // built from API_URL, so you don't have to edit a file
    res.writeHead(200, { 'Content-Type': TYPES[file], 'Cache-Control': 'no-cache' });
    return res.end(`window.APPLEE_API = ${JSON.stringify(API)};`);
  }
  if (!Object.hasOwn(TYPES, file)) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[file], 'Cache-Control': 'no-cache' });
  res.end(fs.readFileSync(path.join(__dirname, file)));
}).listen(PORT, HOST, () => console.log(`Applee client on http://${HOST}:${PORT}  (API: ${API})`));
