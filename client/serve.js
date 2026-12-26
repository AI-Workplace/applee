// Tiny static server for the client.   npm run client   ->   http://localhost:5173
// Environment: PORT, HOST, API_URL (address of the Applee server, default http://localhost:3000)
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = Number(process.env.PORT || 5173), HOST = process.env.HOST || '127.0.0.1';
const API = process.env.API_URL || 'http://localhost:3000';
const TYPES = { 'index.html': 'text/html; charset=utf-8', 'app.js': 'text/javascript', 'train.html': 'text/html; charset=utf-8', 'train.js': 'text/javascript', 'train.css': 'text/css', 'style.css': 'text/css', 'tailwind.css': 'text/css', 'logo.png': 'image/png', 'config.js': 'text/javascript',
  'fonts/inter.woff2': 'font/woff2', 'fonts/source-serif.woff2': 'font/woff2' };

// Browsers are told to run only this site's own files and to talk only to this site and the Applee API.
const apiOrigin = new URL(API).origin;
const SECURITY = {
  'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ${apiOrigin}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };

http.createServer((req, res) => {
  const url = req.url.split('?')[0], file = url === '/' ? 'index.html' : url.slice(1);
  if (file === 'config.js') { // built from API_URL, so you don't have to edit a file
    res.writeHead(200, { 'Content-Type': TYPES[file], 'Cache-Control': 'no-cache', ...SECURITY });
    return res.end(`window.APPLEE_API = ${JSON.stringify(API)};`);
  }
  if (!Object.hasOwn(TYPES, file)) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[file], 'Cache-Control': 'no-cache', ...SECURITY });
  res.end(fs.readFileSync(path.join(__dirname, file)));
}).listen(PORT, HOST, () => console.log(`Applee client on http://${HOST}:${PORT}  (API: ${API})`));
