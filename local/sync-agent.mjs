// The local organisation server's sync agent: pulls the cloud's changes, then pushes this computer's changes.
// Works when the internet is slow or gone: a failed round is simply tried again later, and nothing is lost.
import { writeFileSync, readFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const NOSYNC = ['kiosk', 'stations', 'photos'];
const bumpSql = 'INSERT INTO revs(tn,col,n) VALUES(?,?,1) ON CONFLICT(tn,col) DO UPDATE SET n=n+1';

export async function initAgent(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS syncstate (k TEXT PRIMARY KEY, v TEXT NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS pulled (path TEXT NOT NULL, upd INTEGER NOT NULL, PRIMARY KEY(path, upd))').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS localconf (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT, at INTEGER, loser TEXT, data TEXT)').run();
}
const getState = async (env, k, d) => { const r = await env.DB.prepare('SELECT v FROM syncstate WHERE k=?').bind(k).first(); return r ? JSON.parse(r.v) : d };
const setState = (env, k, v) => env.DB.prepare('INSERT INTO syncstate(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k, JSON.stringify(v)).run();

export async function syncOnce({ env, cfg, fetchFn = fetch, full = false }) {
  const slug = cfg.slug, T = slug, sum = { pulled: 0, pushed: 0, conflicts: 0, ok: false, at: Date.now() };
  const call = async (op, body) => {
    const r = await fetchFn(cfg.cloud.replace(/\/+$/, '') + '/api/sync/' + op, { method: 'POST', headers: { 'content-type': 'application/json', 'x-tenant': slug, authorization: 'Bearer ' + cfg.token }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((j.error && (j.error.message || j.error)) || 'Cloud answered ' + r.status); e.status = r.status; throw e }
    return j;
  };
  // 1. the organisation's own details (name, package, status) so the local copy behaves the same
  const t0 = Date.now(), info = await call('info'), offset = (info.now || t0) - Math.round((t0 + Date.now()) / 2);
  const te = info.tenant; if (!te) throw new Error('The cloud has no organisation called ' + slug + '.');
  await env.DB.prepare('INSERT INTO tenants(slug,name,status,brand,max_staff,expires,note,created,updated) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(slug) DO UPDATE SET name=excluded.name,status=excluded.status,brand=excluded.brand,max_staff=excluded.max_staff,expires=excluded.expires,note=excluded.note,updated=excluded.updated').bind(te.slug, te.name, te.status, te.brand, te.max_staff, te.expires, te.note, te.created, Date.now()).run();
  if (info.pkg) await env.DB.prepare("INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES('~platform',?,'pkg',?,?,1,?) ON CONFLICT(tn,path) DO UPDATE SET data=excluded.data,upd=excluded.upd").bind('pkg/' + slug, slug, JSON.stringify(info.pkg), Date.now()).run();
  else await env.DB.prepare("DELETE FROM docs WHERE tn='~platform' AND path=?").bind('pkg/' + slug).run();
  const lastPush = full ? { upd: 0, path: '' } : await getState(env, 'push', { upd: 0, path: '' });

  // 2. pull: apply the cloud's changes; a record changed here and not yet sent keeps the later change
  let cur = await getState(env, 'pull', { upd: 0, path: '' }), more = true, lastPullUpd = cur.upd;
  while (more) {
    const r = await call('pull', { cur, limit: 300 }); more = r.more; cur = r.cur;
    for (const d of r.docs) {
      const col = d.path.split('/')[0]; if (NOSYNC.includes(col)) continue;
      const loc = await env.DB.prepare('SELECT data,upd FROM docs WHERE tn=? AND path=?').bind(T, d.path).first(), lt = await env.DB.prepare('SELECT upd FROM tomb WHERE tn=? AND path=?').bind(T, d.path).first();
      const lu = Math.max(loc ? loc.upd : 0, lt ? lt.upd : 0);
      const dirty = lu > 0 && (lu > lastPush.upd || (lu === lastPush.upd && d.path > lastPush.path)) && !(await env.DB.prepare('SELECT 1 x FROM pulled WHERE path=? AND upd=?').bind(d.path, lu).first());
      if (dirty && lu + offset >= d.upd) continue;                                  // our change is later: it will be pushed
      if (dirty) await env.DB.prepare('INSERT INTO localconf(path,at,loser,data) VALUES(?,?,?,?)').bind(d.path, Date.now(), 'local', loc ? loc.data : '{"deleted":true}').run();
      if (d.del) { await env.DB.batch([env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(T, d.path), env.DB.prepare('INSERT OR REPLACE INTO tomb(tn,path,upd) VALUES(?,?,?)').bind(T, d.path, d.upd)]) }
      else await env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?) ON CONFLICT(tn,path) DO UPDATE SET data=excluded.data, ver=ver+1, upd=excluded.upd').bind(T, d.path, col, d.path.slice(col.length + 1), JSON.stringify(d.data), d.upd).run();
      await env.DB.prepare('INSERT OR IGNORE INTO pulled(path,upd) VALUES(?,?)').bind(d.path, d.upd).run();
      await env.DB.prepare(bumpSql).bind(T, col).run(); sum.pulled++;
    }
    await setState(env, 'pull', cur);
  }
  // 3. push: everything changed here since the last push, in pages
  let pc = lastPush;
  for (;;) {
    const rows = (await env.DB.prepare(
      "SELECT path,upd,data,0 AS del FROM docs WHERE tn=? AND col NOT IN ('kiosk','stations','photos') AND (upd>? OR (upd=? AND path>?)) " + (full ? '' : 'AND NOT EXISTS (SELECT 1 FROM pulled p WHERE p.path=docs.path AND p.upd=docs.upd) ') +
      "UNION ALL SELECT path,upd,'' AS data,1 AS del FROM tomb WHERE tn=? AND (upd>? OR (upd=? AND path>?)) " + (full ? '' : 'AND NOT EXISTS (SELECT 1 FROM pulled p WHERE p.path=tomb.path AND p.upd=tomb.upd) ') + "ORDER BY upd,path LIMIT 100").bind(T, pc.upd, pc.upd, pc.path, T, pc.upd, pc.upd, pc.path).all()).results;
    if (!rows.length) break;
    const r = await call('push', { now: Date.now(), pulled: lastPullUpd, docs: rows.map((x) => ({ path: x.path, upd: x.upd, del: !!x.del, data: x.del ? null : JSON.parse(x.data) })) });
    sum.pushed += r.applied || 0; sum.conflicts += (r.conflicts || []).length;
    const last = rows[rows.length - 1]; pc = { upd: last.upd, path: last.path }; await setState(env, 'push', pc);
    if (rows.length < 100) break;
  }
  await env.DB.prepare('DELETE FROM pulled WHERE upd<?').bind(Date.now() - 30 * 86400000).run().catch(() => {});
  sum.ok = true; sum.offset = offset; return sum;
}

/* ---- full copy to files on this computer ---- */
export async function backupNow(env, slug, dir, keep = 30) {
  mkdirSync(dir, { recursive: true });
  const rows = (await env.DB.prepare('SELECT path,data FROM docs WHERE tn=?').bind(slug).all()).results, collections = {};
  rows.forEach((r) => { const [c, id] = [r.path.split('/')[0], r.path.slice(r.path.indexOf('/') + 1)]; (collections[c] = collections[c] || {})[id] = JSON.parse(r.data) });
  const d = new Date(), z = (n) => String(n).padStart(2, '0'), name = 'backup-' + slug + '-' + d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + '_' + z(d.getHours()) + z(d.getMinutes()) + '.json';
  writeFileSync(join(dir, name), JSON.stringify({ slug, at: d.toISOString(), collections }));
  const all = readdirSync(dir).filter((f) => f.startsWith('backup-' + slug + '-')).sort();
  while (all.length > keep) unlinkSync(join(dir, all.shift()));
  return name;
}
export async function restoreFile(env, slug, file) {                // puts a backup file into this computer's copy; the agent then sends it to the cloud
  const j = JSON.parse(readFileSync(file, 'utf8')), now = Date.now(); let n = 0;
  for (const [c, docs] of Object.entries(j.collections || {})) for (const [id, data] of Object.entries(docs)) {
    await env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?) ON CONFLICT(tn,path) DO UPDATE SET data=excluded.data, ver=ver+1, upd=excluded.upd').bind(slug, c + '/' + id, c, id, JSON.stringify(data), now).run(); n++;
  }
  return n;
}
