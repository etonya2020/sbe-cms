// Local test server: static files + the Worker on top of an in-memory SQLite database. Not used in production.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.js';
import { makeD1 } from '../local/sqlite-d1.mjs';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
export function start(port = 0, setupKey = 'local-key') {
  const env = { DB: makeD1(), SETUP_KEY: setupKey, ...(process.env.EDITION ? { EDITION: process.env.EDITION } : {}) };
  env.ASSETS = { fetch: async (req) => { const p = new URL(req.url).pathname; const f = join(pub, p.endsWith('/') ? p + 'index.html' : p); return existsSync(f) ? new Response(readFileSync(f), { headers: { 'content-type': types[extname(f)] || 'text/plain' } }) : new Response('nf', { status: 404 }); } };
  const srv = http.createServer(async (rq, rs) => {
    const chunks = []; for await (const c of rq) chunks.push(c);
    const url = 'http://' + rq.headers.host + rq.url;
    const res = await worker.fetch(new Request(url, { method: rq.method, headers: rq.headers, body: ['GET', 'HEAD'].includes(rq.method) ? undefined : Buffer.concat(chunks) }), env);
    const h = {}; res.headers.forEach((v, k) => { h[k] = v; });
    rs.writeHead(res.status, h); rs.end(Buffer.from(await res.arrayBuffer()));
  });
  return new Promise((ok) => srv.listen(port, () => ok({ srv, port: srv.address().port, env })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const { port } = await start(8787); console.log('http://localhost:' + port + '  (setup key: local-key)'); }
