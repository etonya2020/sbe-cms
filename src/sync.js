// Two-way sync between the cloud and a local organisation server. The local server holds the sync key; the cloud checks it.
// Rule: for each record the later change wins. The replaced copy is kept in `conf` so nothing is silently lost.
import { J, fail, same, hmac, rnd, throttle, clearThrottle, docPath, sized, bump, levelOf, readSess } from './lib.js';

export const NOSYNC = ['kiosk', 'stations', 'photos'];       // station devices and face data stay where they were made
const ipOf = (req) => req.headers.get('cf-connecting-ip') || 'local';
export const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((q) => [q, x[q]])) : x));   // same content = same text, whatever the key order
const bad = (m) => fail('invalid_argument', m);

async function tokenOk(req, env) {
  const h = req.headers.get('authorization') || '', t = h.startsWith('Bearer ') ? h.slice(7).trim() : '', key = 'sy|' + ipOf(req);
  await throttle(env, key, false);
  const row = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind('synctok|' + env.T).first();
  if (!row || t.length < 20 || !same(await hmac(env, 'synctok|' + t), row.v)) { await throttle(env, key, true); fail('permission_denied', 'The sync key was not accepted.') }
  await clearThrottle(env, key);
}
const seen = (env) => env.DB.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind('syncseen|' + env.T, String(Date.now())).run();

export async function syncRoute(req, env, path, b) {
  const op = path.slice('/api/sync/'.length), now = Date.now();
  if (op === 'token' || op === 'status') {                                   // organisation administrators, signed in
    const who = await levelOf(env, await readSess(req, env));
    if (who.lvl < 3) fail(who.lvl ? 'permission_denied' : 'unauthenticated', 'Only administrators and HR manage the local server link.');
    if (op === 'token') {
      const t = rnd(24);
      await env.DB.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind('synctok|' + env.T, await hmac(env, 'synctok|' + t)).run();
      await env.DB.prepare("DELETE FROM meta WHERE k=?").bind('syncseen|' + env.T).run();
      return { token: t };
    }
    const k = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind('synctok|' + env.T).first(), s = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind('syncseen|' + env.T).first();
    await env.DB.prepare('DELETE FROM conf WHERE tn=? AND at<?').bind(env.T, now - 90 * 86400000).run();
    const c = (await env.DB.prepare('SELECT path,at,loser FROM conf WHERE tn=? ORDER BY at DESC LIMIT 50').bind(env.T).all()).results;
    return { keySet: !!k, lastSeen: s ? Number(s.v) : 0, conflicts: c };
  }
  await tokenOk(req, env);
  if (op === 'info') {
    await seen(env);
    const t = await env.DB.prepare('SELECT slug,name,status,brand,max_staff,expires,note,created FROM tenants WHERE slug=?').bind(env.T).first();
    const pk = await env.DB.prepare("SELECT data FROM docs WHERE tn='~platform' AND path=?").bind('pkg/' + env.T).first();
    return { now, tenant: t, pkg: pk ? JSON.parse(pk.data) : null };
  }
  if (op === 'pull') {
    const cur = b.cur && typeof b.cur === 'object' ? b.cur : {}, u = Number(cur.upd) || 0, p = String(cur.path || ''), lim = Math.min(Math.max(Number(b.limit) || 300, 1), 500);
    const rows = (await env.DB.prepare(
      "SELECT path,upd,data,0 AS del FROM docs WHERE tn=? AND col NOT IN ('kiosk','stations','photos') AND (upd>? OR (upd=? AND path>?)) " +
      "UNION ALL SELECT path,upd,'' AS data,1 AS del FROM tomb WHERE tn=? AND (upd>? OR (upd=? AND path>?)) ORDER BY upd,path LIMIT ?").bind(env.T, u, u, p, env.T, u, u, p, lim).all()).results;
    const out = rows.filter((r) => !NOSYNC.includes(r.path.split('/')[0])).map((r) => ({ path: r.path, upd: r.upd, del: !!r.del, data: r.del ? null : JSON.parse(r.data) }));
    const last = rows.length ? rows[rows.length - 1] : null;
    await seen(env);
    return { now, docs: out, cur: last ? { upd: last.upd, path: last.path } : cur, more: rows.length === lim };
  }
  if (op === 'push') {
    const list = Array.isArray(b.docs) ? b.docs : bad('docs required');
    if (list.length > 200) bad('Too many records in one push.');
    const offset = now - (Number(b.now) || now), since = Number(b.pulled) || 0;
    let applied = 0; const conflicts = [], stmts = [], cols = new Set();
    for (const d of list) {
      const [col, id] = docPath(d.path); if (NOSYNC.includes(col)) continue;
      const up = Math.min(Math.round((Number(d.upd) || 0) + offset), now);
      const cd = await env.DB.prepare('SELECT data,upd FROM docs WHERE tn=? AND path=?').bind(env.T, d.path).first(), ct = await env.DB.prepare('SELECT upd FROM tomb WHERE tn=? AND path=?').bind(env.T, d.path).first();
      const curUpd = Math.max(cd ? cd.upd : 0, ct ? ct.upd : 0);
      if (d.del) { if (!cd) { if (!ct || ct.upd < up) stmts.push(env.DB.prepare('INSERT OR REPLACE INTO tomb(tn,path,upd) VALUES(?,?,?)').bind(env.T, d.path, up)); continue } }
      else { sized(d.data); if (cd && canon(JSON.parse(cd.data)) === canon(d.data)) continue }
      if (up <= curUpd) { conflicts.push(d.path); stmts.push(env.DB.prepare('INSERT INTO conf(tn,path,at,loser,data) VALUES(?,?,?,?,?)').bind(env.T, d.path, now, 'local', JSON.stringify(d.del ? { deleted: true } : d.data))); continue }
      if (cd && cd.upd > since) stmts.push(env.DB.prepare('INSERT INTO conf(tn,path,at,loser,data) VALUES(?,?,?,?,?)').bind(env.T, d.path, now, 'cloud', cd.data));   // both sides changed it since the last pull
      if (d.del) { stmts.push(env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, d.path), env.DB.prepare('INSERT OR REPLACE INTO tomb(tn,path,upd) VALUES(?,?,?)').bind(env.T, d.path, up)) }
      else stmts.push(env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?) ON CONFLICT(tn,path) DO UPDATE SET data=excluded.data, ver=ver+1, upd=excluded.upd').bind(env.T, d.path, col, id, JSON.stringify(d.data), up));
      cols.add(col); applied++;
    }
    cols.forEach((c) => stmts.push(bump(env, c)));
    for (let i = 0; i < stmts.length; i += 80) await env.DB.batch(stmts.slice(i, i + 80));
    await seen(env);
    return { ok: true, applied, conflicts, now: Date.now() };
  }
  fail('not_found', 'Unknown sync request.');
}
