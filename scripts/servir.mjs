// Servidor estático mínimo para testar o site no mesmo subcaminho do GitHub Pages.
// Uso: node scripts/servir.mjs <pasta-raiz> <porta>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const raiz = path.resolve(process.argv[2] || 'dist');
const porta = Number(process.argv[3] || 4321);
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.map': 'application/json', '.css': 'text/css', '.json': 'application/json',
  '.geojson': 'application/geo+json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.csv': 'text/csv; charset=utf-8', '.png': 'image/png' };

http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let arq = path.join(raiz, url);
  if (!arq.startsWith(raiz)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(arq) && fs.statSync(arq).isDirectory()) {
    if (!url.endsWith('/')) { res.writeHead(301, { Location: `${url}/` }).end(); return; }
    arq = path.join(arq, 'index.html');
  }
  if (!fs.existsSync(arq)) {
    const p404 = path.join(raiz, url.split('/').filter(Boolean)[0] || '', '404.html');
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }).end(fs.existsSync(p404) ? fs.readFileSync(p404) : 'Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': tipos[path.extname(arq)] || 'application/octet-stream' });
  fs.createReadStream(arq).pipe(res);
}).listen(porta, () => console.log(`servindo ${raiz} em http://localhost:${porta}/`));
