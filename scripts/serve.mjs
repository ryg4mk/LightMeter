import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer as http } from 'node:http';
import { createServer as https } from 'node:https';
import { extname, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  host: { type: 'string', default: '127.0.0.1' }, port: { type:'string', default:'4173' },
  cert: { type:'string' }, key: { type:'string' }, mount: { type:'string', default:'/' },
} });
const root = resolve('dist');
const mount = '/' + values.mount.replace(/^\/+|\/+$/g, '') + (values.mount === '/' ? '' : '/');
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535 || !statSync(resolve(root, 'index.html')).isFile())
  throw new Error('Build dist before serving, and supply a valid port.');
if (Boolean(values.cert) !== Boolean(values.key) || (!values.cert && !['127.0.0.1','localhost','::1'].includes(values.host)))
  throw new Error('For LAN access, supply a trusted server certificate and key.');
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.png':'image/png', '.webmanifest':'application/manifest+json', '.json':'application/json' };

function serve(req, res) {
  try {
    if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!pathname.startsWith(mount)) { res.writeHead(404).end(); return; }
    const path = resolve(root, pathname.slice(mount.length) || 'index.html');
    if (!path.startsWith(root + sep) || !statSync(path).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream', 'Cache-Control':'no-cache',
      'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer' });
    if (req.method === 'HEAD') res.end();
    else createReadStream(path).on('error', () => res.destroy()).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
}
const server = values.cert ? https({ cert: readFileSync(values.cert), key: readFileSync(values.key) }, serve) : http(serve);
server.listen(port, values.host, () => {
  const host = values.host === '0.0.0.0' ? '<LAN-IP>' : values.host.includes(':') ? '[' + values.host + ']' : values.host;
  console.log((values.cert ? 'https' : 'http') + '://' + host + ':' + port + mount);
});

