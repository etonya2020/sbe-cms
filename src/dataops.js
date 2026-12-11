// Data tools: full backup, restore (into this or another organisation) and clearing of trial data so a fresh operation starts again from 0001.
// Rules the server enforces:
//  - only HR/administrators (level 3) use these tools; the developer's password record and the sign-in secrets of other organisations are never exported
//  - a restore is sent in small parts by the screen (so it works on the free plan); "replace" first clears the same collections, "merge" adds only what is missing
//  - clearing needs the typed word CLEAR, keeps people (staff and sign-ins), the organisation setup, rates, loan types, categories and the chart of accounts,
//    removes every transaction and every number counter, so receipts, members, loans and units start again from 0001
//  - every restore and every clearing is written to the permanent log (settings/datalog) with who, when and what
import { J, fail, getDoc, putStmt, bump, hasMod } from './lib.js';

const bad = (m) => fail('invalid_argument', m);
export const SCOPES = {
  sacco: { name: 'Chama / SACCO: members, shares, savings, loans, receipts', cols: { cm: { keep: ['cfg'] } } },
  projects: { name: 'Projects, household, M-Pesa agency and cyber cafe', cols: { pj: { keep: ['cfg'] } } },
  rental: { name: 'Rental: units, tenants, invoices, receipts', cols: { rt: { keep: ['cfg'], pre: ['gc_'] }, rtc: {} } },
  market: { name: 'Market stalls and fees', cols: { mk: { keep: ['cfg'] }, mks: {} } },
  hotel: { name: 'Hotel and lodging', cols: { ht: { keep: ['cfg'] } } },
  fuel: { name: 'Fuel station', cols: { fl: { keep: ['cfg'] }, fls: {} } },
  stores: { name: 'Stores and procurement', cols: { stk: {} } },
  assets: { name: 'Assets register', cols: { ast: {} } },
  attendance: { name: 'Attendance, leave and payroll records (staff accounts stay)', cols: { punches: {}, attendance: {}, leaves: {}, payroll: {}, runs: {}, rolls: {}, roster: {} } },
  accounts: { name: 'Accounts: all journals and opening balances (the chart of accounts stays)', cols: { acc: { keep: ['cfg'], pre: ['ac_'] } } },
};
export const BUSINESS_COLS = [...new Set(Object.values(SCOPES).flatMap((s) => Object.keys(s.cols)))];
const NEVER = (col, id) => (col === 'settings' && id === 'dev') || ['kiosk', 'stations', 'photos', 'smslog'].includes(col);

function keepSql(spec) { // returns [sql, binds] that selects the documents that STAY
  const keep = spec.keep || [], pre = spec.pre || [], parts = [], binds = [];
  if (keep.length) { parts.push('id IN (' + keep.map(() => '?').join(',') + ')'); binds.push(...keep); }
  pre.forEach((p) => { parts.push("id LIKE ? ESCAPE '\\'"); binds.push(p.replace(/_/g, '\\_') + '%'); });
  return [parts.length ? ' AND NOT (' + parts.join(' OR ') + ')' : '', binds];
}
async function logAdd(env, who, what, detail) {
  const d = (await getDoc(env, 'settings/datalog')) || { list: [] }, list = [{ at: Date.now(), by: who.dev ? 'Developer' : (who.staff || {}).name || who.id || '', what, detail }, ...(d.list || [])].slice(0, 200);
  return putStmt(env, 'settings', 'datalog', { list });
}
export async function exportBackup(env, who, scope) {
  if (!who || who.lvl < 3) fail(who && who.lvl ? 'permission_denied' : 'unauthenticated', 'Backups are for HR and administrators.');
  const r = await env.DB.prepare('SELECT col,id,data FROM docs WHERE tn=?').bind(env.T).all(), collections = {}; let n = 0;
  r.results.forEach((x) => { if (NEVER(x.col, x.id)) return; if (scope === 'business' && !BUSINESS_COLS.includes(x.col)) return; (collections[x.col] = collections[x.col] || {})[x.id] = JSON.parse(x.data); n++; });
  const ten = env.TEN || {};
  await (await logAdd(env, who, 'backup', (scope === 'business' ? 'business data' : 'everything') + ', ' + n + ' records')).run();
  return { app: 'sbe-cms', format: 2, edition: env.EDITION || '', organisation: ten.name || '', slug: env.T, at: new Date().toISOString(), scope: scope === 'business' ? 'business' : 'everything', docs: n, collections };
}
async function counts(env) {
  const r = await env.DB.prepare('SELECT col, COUNT(*) n FROM docs WHERE tn=? GROUP BY col').bind(env.T).all(), by = {}; r.results.forEach((x) => (by[x.col] = x.n));
  const out = {}; for (const [k, s] of Object.entries(SCOPES)) { let tot = 0; for (const [col, spec] of Object.entries(s.cols)) { const [ks, kb] = keepSql(spec), q = await env.DB.prepare('SELECT COUNT(*) n FROM docs WHERE tn=? AND col=?' + ks).bind(env.T, col, ...kb).first(); tot += q.n; } out[k] = { name: s.name, n: tot }; }
  return out;
}
export async function dataRoute(env, path, b, who) {
  if (!who || who.lvl < 3) fail(who && who.lvl ? 'permission_denied' : 'unauthenticated', 'Data tools are for HR and administrators.');
  const op = path.replace(/^\/api\/data\//, '');
  if (op === 'summary') { const log = ((await getDoc(env, 'settings/datalog')) || {}).list || []; return J({ scopes: await counts(env), log: log.slice(0, 30), edition: env.EDITION || '' }); }
  if (op === 'clear') {
    if (String(b.confirm || '').trim() !== 'CLEAR') bad('Type the word CLEAR to confirm.');
    const want = (Array.isArray(b.scopes) ? b.scopes : []).filter((k) => SCOPES[k]); if (!want.length) bad('Choose what to clear.');
    if (want.includes('accounts') && ((hasMod(env, 'chama') && !want.includes('sacco')) || (hasMod(env, 'biz') && !want.includes('projects')))) bad('Accounts holds the results of the other records, so clear it together with Chama / SACCO and Projects.');
    const stm = [], cols = new Set(); let total = 0;
    for (const k of want) for (const [col, spec] of Object.entries(SCOPES[k].cols)) {
      const [ks, kb] = keepSql(spec), q = await env.DB.prepare('SELECT COUNT(*) n FROM docs WHERE tn=? AND col=?' + ks).bind(env.T, col, ...kb).first(); total += q.n;
      stm.push(env.DB.prepare('DELETE FROM docs WHERE tn=? AND col=?' + ks).bind(env.T, col, ...kb)); cols.add(col);
    }
    if (want.includes('sacco') && !want.includes('accounts')) { const q = await env.DB.prepare("SELECT COUNT(*) n FROM docs WHERE tn=? AND col='acc' AND json_extract(data,'$.src')='chama'").bind(env.T).first(); total += q.n; stm.push(env.DB.prepare("DELETE FROM docs WHERE tn=? AND col='acc' AND json_extract(data,'$.src')='chama'").bind(env.T)); cols.add('acc'); }
    stm.push(await logAdd(env, who, 'clear', { scopes: want, removed: total }), bump(env, 'settings'), ...[...cols].map((c) => bump(env, c)));
    await env.DB.batch(stm); return J({ ok: true, removed: total });
  }
  if (op === 'restore-begin') {
    const mode = b.mode === 'replace' ? 'replace' : 'merge', scope = b.scope === 'everything' ? 'everything' : 'business', cols = (Array.isArray(b.cols) ? b.cols : []).filter((c) => /^[a-z]{1,12}$/.test(c));
    if (mode === 'replace') { if (String(b.confirm || '').trim() !== 'REPLACE') bad('Type the word REPLACE to confirm.'); const use = scope === 'everything' ? cols.filter((c) => c !== 'settings') : cols.filter((c) => BUSINESS_COLS.includes(c));
      const stm = use.map((c) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND col=?').bind(env.T, c)); if (stm.length) await env.DB.batch(stm); }
    return J({ ok: true, mode, scope });
  }
  if (op === 'restore-part') {
    const docs = Array.isArray(b.docs) ? b.docs : []; if (docs.length > 80) bad('Too many documents in one part.');
    const mode = b.mode === 'replace' ? 'replace' : 'merge', scope = b.scope === 'everything' ? 'everything' : 'business', stm = []; let skipped = 0; const cols = new Set();
    for (const d of docs) {
      const [col, id, data] = Array.isArray(d) ? d : []; if (!/^[a-z]{1,12}$/.test(col || '') || typeof id !== 'string' || !id || id.length > 120 || !data || typeof data !== 'object' || Array.isArray(data)) { skipped++; continue; }
      if (NEVER(col, id) || (col === 'settings' && ['datalog'].includes(id)) || (scope === 'business' && !BUSINESS_COLS.includes(col)) || (scope === 'everything' && col === 'settings' && id !== 'main')) { skipped++; continue; }
      const js = JSON.stringify(data); if (js.length > 900000) { skipped++; continue; }
      const sql = mode === 'replace' ? 'INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?) ON CONFLICT(tn,path) DO UPDATE SET data=excluded.data, ver=ver+1, upd=excluded.upd' : 'INSERT OR IGNORE INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)';
      stm.push(env.DB.prepare(sql).bind(env.T, col + '/' + id, col, id, js, Date.now())); cols.add(col);
    }
    if (stm.length) await env.DB.batch(stm); return J({ ok: true, saved: stm.length, skipped });
  }
  if (op === 'restore-end') {
    const cols = (Array.isArray(b.cols) ? b.cols : []).filter((c) => /^[a-z]{1,12}$/.test(c));
    await env.DB.batch([await logAdd(env, who, 'restore', { mode: b.mode, scope: b.scope, from: String(b.from || '').slice(0, 80), docs: +b.docs || 0 }), bump(env, 'settings'), ...cols.map((c) => bump(env, c))]); return J({ ok: true });
  }
  fail('not_found', 'Unknown data tool.');
}
