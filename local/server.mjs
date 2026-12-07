// Offline local server: the same Worker code and the same app, with the database kept in a file on this computer.
// Start it with start.bat (Windows) or ./start.sh (Mac/Linux). No internet or Cloudflare account needed.
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { initAgent, syncOnce, backupNow, restoreFile } from './sync-agent.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let makeD1, worker;
try { ({ makeD1 } = await import('./sqlite-d1.mjs')); worker = (await import('../src/worker.js')).default; }
catch (e) { console.error('\nThis needs Node.js 22.13 or newer (https://nodejs.org). You have ' + process.version + '.\n' + (e && e.message)); process.exit(1); }

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';          // set HOST=0.0.0.0 to reach it from other devices on your network
const SETUP_KEY = process.env.SETUP_KEY || 'local-key';
const dataDir = process.env.DATA_DIR || join(root, 'local-data');
mkdirSync(dataDir, { recursive: true });
const file = join(dataDir, 'attendance.sqlite');

const pub = join(root, 'public');
if (!existsSync(join(pub, 'index.html'))) { console.error('public/index.html is missing. Run: node scripts/build.mjs'); process.exit(1); }
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.css': 'text/css' };
const env = { DB: makeD1(file), SETUP_KEY };
const cfgFile = join(dataDir, 'sync.json'), bakDir = join(dataDir, 'backups');
const readCfg = () => { try { return JSON.parse(readFileSync(cfgFile, 'utf8')) } catch { return null } };
await initAgent(env);
const st = { running: false, last: null, error: '', lastOk: 0, backup: '', nextAt: 0 };
env.ASSETS = { fetch: async (req) => { const p = decodeURIComponent(new URL(req.url).pathname); const f = join(pub, p.endsWith('/') ? p + 'index.html' : p); return f.startsWith(pub) && existsSync(f) ? new Response(readFileSync(f), { headers: { 'content-type': types[extname(f)] || 'application/octet-stream' } }) : new Response('Not found', { status: 404 }); } };

// Seed a demo organisation on first run so the offline test has something to open.
// Its developer password is the SETUP_KEY (a real deployment sets it at the platform control panel).
if (!readCfg()) try {
  const { makeCred, pwFp, putStmt } = await import('../src/lib.js');
  const has = await env.DB.prepare('SELECT 1 FROM tenants LIMIT 1').first();
  if (!has) await env.DB.prepare("INSERT INTO tenants (slug,name,status,created,updated) VALUES ('demo','Demo Organisation','active',?,?)").bind(Date.now(), Date.now()).run();
  const dev = await env.DB.prepare("SELECT 1 FROM docs WHERE tn='demo' AND path='settings/dev'").first(), demo = await env.DB.prepare("SELECT 1 FROM tenants WHERE slug='demo'").first();
  if (demo && !dev && SETUP_KEY.length >= 8) { const te = { DB: env.DB, T: 'demo' }; await putStmt(te, 'settings', 'dev', { ...(await makeCred(SETUP_KEY)), fp: await pwFp(te, SETUP_KEY), at: Date.now() }).run(); }
} catch (e) { console.error('Seed skipped:', e.message); }


const fmt = (t) => t ? new Date(t).toLocaleString() : 'never';
async function status() {
  const c = readCfg(); const o = { linked: !!c, cloud: c ? c.cloud : '', slug: c ? c.slug : '', running: st.running, lastOk: st.lastOk, last: st.last, error: st.error, backup: st.backup, nextAt: st.nextAt, now: Date.now() };
  if (c) { try { o.conflicts = Number((await env.DB.prepare('SELECT COUNT(*) n FROM localconf').first()).n); o.docs = Number((await env.DB.prepare('SELECT COUNT(*) n FROM docs WHERE tn=?').bind(c.slug).first()).n) } catch {} }
  return o;
}
async function runSync(full) {
  const c = readCfg(); if (!c || st.running) return; st.running = true;
  try { st.last = await syncOnce({ env, cfg: c, full }); st.lastOk = Date.now(); st.error = ''; await maybeBackup(c) }
  catch (e) { st.error = (e && e.cause && e.cause.code) || (e && e.message === 'fetch failed') ? 'No internet connection to the cloud right now. This computer keeps working and will catch up by itself.' : String(e && e.message || e) }
  st.running = false;
}
async function maybeBackup(c) {
  const day = new Date().toISOString().slice(0, 10);
  if (!existsSync(bakDir) || !readdirSync(bakDir).some((f) => f.startsWith('backup-' + c.slug + '-' + new Date().getFullYear() + '-' + String(new Date().getMonth() + 1).padStart(2, '0') + '-' + String(new Date().getDate()).padStart(2, '0')))) st.backup = await backupNow(env, c.slug, bakDir);
}
function panelHtml(local) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local server</title><style>
:root{--bg:#F2F4F9;--s:#fff;--ink:#0A0A0A;--ink2:#4A5468;--line:#D5DAE5;--navy:#0B2A5B;--gold:#B8860B;--bad:#B0281F;--ok:#1B7443}@media(prefers-color-scheme:dark){:root{--bg:#060B18;--s:#0E1830;--ink:#F1F3F8;--ink2:#A4AEC4;--line:#222F4F;--navy:#E0AC1B;--gold:#E0AC1B;--bad:#F28E84;--ok:#5ECB8C}}
*{box-sizing:border-box}body{margin:0;padding:18px;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif;text-align:center}.w{max-width:640px;margin:0 auto}h1{color:var(--navy);font-size:22px}.c{background:var(--s);border:1px solid var(--line);border-top:4px solid var(--gold);border-radius:10px;padding:14px;margin:12px 0}
label{display:block;text-align:left;font-weight:600;margin:8px 0 3px}input{width:100%;padding:9px;font:inherit;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink)}button{font:inherit;font-weight:600;padding:9px 14px;margin:5px 3px;border-radius:8px;border:1px solid var(--navy);background:var(--navy);color:#fff;cursor:pointer}button.o{background:var(--s);color:var(--navy)}
.big{font-size:20px;font-weight:700}.ok{color:var(--ok)}.bad{color:var(--bad)}small{color:var(--ink2)}footer{margin-top:20px;border-top:3px solid var(--gold);padding-top:8px;color:var(--ink2);font-size:12px}</style></head><body><div class="w">
<h1>Organisation server</h1><div class="c" id="st">Loading...</div>
${local ? `<div class="c"><b>Link to the cloud</b><small style="display:block">Done once, on this computer. Ask the cloud administrator to create a sync key: Security page, Local server.</small>
<label>Cloud address</label><input id="cloud" placeholder="https://attendance.ettylinks-tech.co.ke"><label>Organisation short name</label><input id="slug" placeholder="saiwa"><label>Sync key</label><input id="token" type="password" autocomplete="off"><button id="save">Save and sync</button></div>
<div class="c"><button id="now" class="o">Sync now</button><button id="bk" class="o">Make a backup file now</button><button id="all" class="o">Send everything here to the cloud</button><small style="display:block">The last one is for rebuilding the cloud from this computer after a cloud loss.</small></div>` : '<div class="c"><small>The link settings can only be changed on the server computer itself.</small></div>'}
<footer>Developed by: ettylinks.dev@gmail.com | Contact: +254786317916 / +254726960303</footer></div><script>
var $=function(i){return document.getElementById(i)};function f(t){return t?new Date(t).toLocaleString():'never'}
function load(){fetch('/local/status').then(function(r){return r.json()}).then(function(s){var h;if(!s.linked)h='<div class="big">Not linked to the cloud yet</div><small>This computer works on its own until you link it.</small>';else h='<div class="big '+(s.error?'bad':'ok')+'">'+(s.running?'Syncing...':s.error?'Offline or problem':'Connected and up to date')+'</div><div>Organisation: <b>'+s.slug+'</b> ('+(s.docs||0)+' records)</div><div>Last successful sync: <b>'+f(s.lastOk)+'</b></div>'+(s.last?'<div><small>Last round: '+s.last.pulled+' received, '+s.last.pushed+' sent'+(s.last.conflicts?', '+s.last.conflicts+' conflict(s) kept for review':'')+'</small></div>':'')+(s.error?'<div class="bad">'+s.error+'</div>':'')+(s.backup?'<div><small>Latest backup file: '+s.backup+'</small></div>':'')+(s.conflicts?'<div><small>'+s.conflicts+' replaced copies kept in the database for review.</small></div>':'');$('st').innerHTML=h}).catch(function(){$('st').innerHTML='<div class="bad">Cannot reach the server.</div>'})}
function post(p,b){return fetch(p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b||{})}).then(function(r){return r.json()})}
if($('save'))$('save').onclick=function(){post('/local/config',{cloud:$('cloud').value,slug:$('slug').value,token:$('token').value}).then(function(j){alert(j.ok?'Saved. Syncing now.':j.error);setTimeout(load,1500)})};
if($('now'))$('now').onclick=function(){post('/local/sync-now').then(function(){setTimeout(load,1500)})};
if($('bk'))$('bk').onclick=function(){post('/local/backup-now').then(function(j){alert(j.ok?'Saved '+j.file:j.error);load()})};
if($('all'))$('all').onclick=function(){if(confirm('Send every record on this computer to the cloud? Records that are newer in the cloud stay as they are.'))post('/local/push-all').then(function(){setTimeout(load,1500)})};
load();setInterval(load,10000);</script></body></html>`;
}

http.createServer(async (rq, rs) => {
  try {
    const chunks = []; for await (const c of rq) chunks.push(c);
    const u = new URL('http://' + rq.headers.host + rq.url), local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(rq.socket.remoteAddress);
    if (u.pathname === '/local/status' || u.pathname === '/local/' || u.pathname === '/local' || u.pathname.startsWith('/local/') ) {
      const send = (code, body, type = 'application/json') => { rs.writeHead(code, { 'content-type': type + '; charset=utf-8' }); rs.end(typeof body === 'string' ? body : JSON.stringify(body)) };
      if (u.pathname === '/local/status') return send(200, await status());
      if (rq.method === 'POST') {
        if (!local) return send(403, { error: 'Do this on the server computer itself.' });
        let b = {}; try { b = JSON.parse(Buffer.concat(chunks).toString() || '{}') } catch {}
        if (u.pathname === '/local/config') { const c = { cloud: String(b.cloud || '').trim().replace(/\/+$/, ''), slug: String(b.slug || '').trim().toLowerCase(), token: String(b.token || '').trim(), every: Math.max(30, Number(b.every) || 60) }; if (!/^https?:\/\/./.test(c.cloud) || !/^[a-z0-9-]{2,40}$/.test(c.slug) || c.token.length < 20) return send(400, { error: 'Check the cloud address, the organisation short name and the sync key.' }); writeFileSync(cfgFile, JSON.stringify(c)); st.error = ''; runSync(false); return send(200, { ok: true }) }
        if (u.pathname === '/local/sync-now') { runSync(false); return send(200, { ok: true }) }
        if (u.pathname === '/local/push-all') { runSync(true); return send(200, { ok: true }) }
        if (u.pathname === '/local/backup-now') { const c = readCfg(); if (!c) return send(400, { error: 'Not linked to the cloud yet.' }); st.backup = await backupNow(env, c.slug, bakDir); return send(200, { ok: true, file: st.backup }) }
        return send(404, { error: 'Unknown' });
      }
      return send(200, panelHtml(local), 'text/html');
    }
    { const c = readCfg(); if (c && (u.pathname === '/' || u.pathname === '/index.html')) { rs.writeHead(302, { location: '/c/' + c.slug + '/' }); return rs.end() } }
    const res = await worker.fetch(new Request('http://' + rq.headers.host + rq.url, { method: rq.method, headers: rq.headers, body: ['GET', 'HEAD'].includes(rq.method) ? undefined : Buffer.concat(chunks) }), env);
    const h = {}; res.headers.forEach((v, k) => { h[k] = v; });
    if (h['set-cookie']) h['set-cookie'] = h['set-cookie'].replace(/;\s*Secure/gi, '');   // plain http inside the office network: browsers refuse Secure cookies there
    // Plain http on localhost: browsers accept Secure cookies there, so the Worker's cookie is passed through unchanged.
    rs.writeHead(res.status, h); rs.end(Buffer.from(await res.arrayBuffer()));
  } catch (e) { console.error(e); rs.writeHead(500); rs.end('Server error'); }
}).listen(PORT, HOST, () => {
  const loop = () => { const c = readCfg(); st.nextAt = Date.now() + ((c && c.every) || 60) * 1000; if (c) runSync(false); setTimeout(loop, ((c && c.every) || 60) * 1000) };
  setTimeout(loop, 3000);
  console.log('\n  Small Business Enterprise and Chama Management System (local test server)\n');
  console.log('  Sync and backup status: http://localhost:' + PORT + '/local/');
  if (readCfg()) console.log('  Organisation: http://localhost:' + PORT + '/c/' + readCfg().slug + '/  (other computers use this computer\'s network address instead of localhost)');
  console.log('  Owner panel: http://localhost:' + PORT + '/platform/   (create client organisations here)');
  console.log('  Demo client: http://localhost:' + PORT + '/c/demo/   (use Chrome or Edge)');
  console.log('  Setup key:  ' + SETUP_KEY + '   (platform password; also the developer password of the demo client, user name developer)');
  console.log('  Data file:  ' + file);
  console.log('\n  Press Ctrl+C to stop. Your data stays in the data file between runs.\n');
});
