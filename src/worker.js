// Small Business Enterprise and Chama Management System: Cloudflare Worker (API + static assets) backed by D1.
// Static files in /public are served by the platform. This Worker handles /api/* and the /c/<organisation>/ pages.
// One deployment serves many organisations (tenants); every query below is scoped by env.T.

import { kioskRoute, passkeyLogin } from './kiosk.js';
import { platformRoute } from './platform.js';
import { checkPatrol, ptOfficer, ptSanitize } from './patrol.js';
import { checkSchool, scMember } from './school.js';
import { portalRoute } from './portal.js';
import { checkFees } from './fees.js';
import { checkDisc, checkSick, mayDisc, mayHealth } from './ops.js';
import { checkStores } from './stores.js';
import { checkAssets } from './assets.js';
import { checkAccounts } from './accounts.js';
import { voteRoute } from './elections.js';
import { tixRoute } from './tickets.js';
import { admRoute } from './admissions.js';
import { levRoute } from './levies.js';
import { chamaRoute, chamaHook } from './chama.js';
import { marketRoute } from './market.js';
import { fuelRoute } from './fuel.js';
import { rentRoute, rentHook } from './rental.js';
import { hotelRoute } from './hotel.js';
import { bizRoute } from './biz.js';
import { dataRoute, exportBackup } from './dataops.js';
import { saccoRoute } from './sacco.js';
import { tbRoute } from './tbank.js';
import { payRoute, payHook } from './payments.js';
import { syncRoute } from './sync.js';
import { smsRoute } from './sms.js';
import { setEdition, hasRight, TENANT_SQL, modsOf, hasMod, needMod, throttle, clearThrottle, COLS, COOKIE, SESSION_MS, SKEW_MS, MAX_DOC, enc, J, STATUS, Err, fail, hex, rnd, same, hashPw, makeCred, checkCred, pwFp, secret, hmac, b64, unb64, cookieFor, clearCookie, tenantState, readSess, docPath, getDoc, bump, putStmt, sized, ROLE_LEVEL, levelOf } from './lib.js';


/* ---------- access rules (the server is the authority) ---------- */
function mayRead(col, id, who) {
  const l = who.lvl;
  if (col === 'settings') return id === 'main' || id === 'dev' || id === 'wsch' || id === undefined ? true : l >= 3;
  if (l < 1) return false;
  if (['departments', 'staff', 'auth', 'leaves', 'attendance', 'welfare', 'patrol', 'punches', 'school', 'pupils', 'rolls', 'idp', 'roster'].includes(col)) return true;
  if (col === 'fees' || col === 'feepay') return hasRight(who, 'fees') || (col === 'feepay' && hasRight(who, 'accounts'));
  if (col === 'smslog') return hasRight(who, 'sms');
  if (col === 'ast') return hasRight(who, 'assets') || hasRight(who, 'accounts');
  if (col === 'stk') return hasRight(who, 'stores') || hasRight(who, 'procure') || hasRight(who, 'fees') || hasRight(who, 'accounts');
  if (col === 'acc') return hasRight(who, 'accounts');
  if (col === 'adm') return hasRight(who, 'admissions');
  if (col === 'lev' || col === 'cm' || col === 'mk' || col === 'mks' || col === 'fl' || col === 'fls' || col === 'rt' || col === 'rtc' || col === 'ht' || col === 'pj') return false;                                  // read only through the levies routes
  if (col === 'tix') return hasRight(who, 'tickets') || hasRight(who, 'tixfin') || hasRight(who, 'tixgate');
  if (col === 'vote') return true;                         // elections, nominees and announced leaders; voter rolls and ballots never leave the server
  if (col === 'disc') return mayDisc(who);
  if (col === 'sick') return mayHealth(who);
  if (col === 'payroll' || col === 'runs') return hasRight(who, 'payroll');
  if (col === 'audit') return hasRight(who, 'audit');
  return l >= 3;
}

/* ---------- staff welfare: officers (HR/admin and the treasurer) manage everything; members see and change only their own enrolment ---------- */
const WF_SELF = ['t', 'emp', 'name', 'dept', 'status', 'joined', 'bens', 'deduct', 'phone', 'at'];
async function wfOfficer(env, who) {
  if (who.lvl >= 3 || hasRight(who, 'welfare')) return true;
  const c = await getDoc(env, 'welfare/cfg');
  return !!(c && c.treasurer && who.id && c.treasurer === who.id);
}
const wfShape = (id, d) => (id === 'cfg' ? d.t === 'cfg' : id.startsWith('m_') ? d.t === 'mem' && id === 'm_' + d.emp : id.startsWith('o_') ? d.t === 'occ' : id.startsWith('c_') ? d.t === 'con' && d.emp && d.occ : id.startsWith('x_') ? d.t === 'ext' && !!d.occ && !d.emp : false);
async function checkWelfare(env, who, op, id, data) {
  const deny = (m) => fail('permission_denied', m || 'Your role does not allow this change.');
  if (op === 'set' && !(data && wfShape(id, data))) fail('invalid_argument', 'Bad welfare record');
  if (id === 'cfg') { if (who.lvl >= 3) return; deny('Only HR and administrators change the welfare rules.'); }
  if (await wfOfficer(env, who)) return;
  // a member may enrol themselves, edit their beneficiaries and leave; nothing else
  if (op === 'delete' || id !== 'm_' + who.id) deny('Only the welfare treasurer or HR can do that.');
  const cfg = (await getDoc(env, 'welfare/cfg')) || {}, old = await getDoc(env, 'welfare/' + id);
  if (cfg.on === false) deny('The welfare scheme is switched off.');
  if (!old && cfg.selfEnrol === false) deny('Enrolment is by the welfare treasurer or HR only.');
  if (data.emp !== undefined && data.emp !== who.id) deny();
  Object.keys(data).forEach((k) => { if (!WF_SELF.includes(k)) deny(); });
  const st = data.status || (old && old.status);
  if (!['active', 'left'].includes(st)) deny();
  if (old && ['removed', 'suspended'].includes(old.status)) deny('Your membership was stopped by the welfare officers. Ask them.');
  if (Array.isArray(data.bens)) {
    if (data.bens.length > 20) deny();
    const rels = Array.isArray(cfg.relations) && cfg.relations.length ? cfg.relations : null;
    data.bens.forEach((b) => { if (!b || typeof b.name !== 'string' || !b.name.trim() || (rels && !rels.includes(b.rel))) fail('invalid_argument', 'Each beneficiary needs a name and an allowed relationship.'); });
    if (cfg.maxBens > 0 && data.bens.length > cfg.maxBens) fail('invalid_argument', 'The limit is ' + cfg.maxBens + ' beneficiaries.');
  }
}
async function wfReadable(env, who, id, d) { // true when this member may see the document
  if (who.lvl >= 3 || hasRight(who, 'welfare') || id === 'cfg' || (d && d.t === 'occ')) return true;
  if (d && d.emp === who.id) return true;
  return wfOfficer(env, who);
}
const stampsOf = (o, out = []) => { if (Array.isArray(o)) o.forEach((x) => stampsOf(x, out)); else if (o && typeof o === 'object') for (const k in o) { const v = o[k]; if ((k === 'i' || k === 'o' || k === 's' || k === 'e') && typeof v === 'number' && v > 0) out.push(v); else stampsOf(v, out) } return out };
function checkStamps(oldData, newData) {
  const old = new Set(stampsOf(oldData || {})), now = Date.now();
  for (const t of stampsOf(newData)) if (!old.has(t) && Math.abs(t - now) > SKEW_MS) fail('clock_skew', 'The time on this device is more than 5 minutes away from the server time.');
}
async function checkWrite(env, who, op, col, id, data) {
  const l = who.lvl;
  if (l < 1) fail('unauthenticated', 'Sign in first.');
  const deny = () => fail('permission_denied', 'Your role does not allow this change.');
  switch (col) {
    case 'settings': if ((id === 'main' || id === 'resets') && l >= 3) return; return deny();           // the developer password is set only at the platform control panel
    case 'auth': if (l >= 3) return; return deny();
    case 'payroll': case 'runs': if (hasRight(who, 'payroll')) return; return deny();
    case 'departments': if (hasRight(who, 'employees')) return; return deny();
    case 'staff': {
      if (l >= 3) return;
      if (!hasRight(who, 'employees')) return deny();
      if (op === 'delete') return;                 // may remove people, but never change roles or rights
      const old = await getDoc(env, 'staff/' + id), same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
      if ((data.role || 'employee') !== ((old && old.role) || 'employee') || !same(data.rights && data.rights.length ? data.rights : null, old && old.rights && old.rights.length ? old.rights : null)) fail('permission_denied', 'Only HR and administrators change roles and rights.');
      if (!old) { if (data) data.code = ''; }         // a new employee always gets the next number
      else if (data && 'code' in data && String(data.code || '').trim() !== String(old.code || '').trim()) fail('permission_denied', 'Only HR and administrators change a staff number.');
      return;
    }
    case 'roster': {                                                 // weekly shifts: the head of the department (or HR and administrators) allocates them to the department's staff
      const m = /^([A-Za-z0-9_-]{1,40})_(\d{4}-\d{2}-\d{2})$/.exec(String(id || '')); if (!m) fail('invalid_argument', 'Bad roster name.');
      const dept = await getDoc(env, 'departments/' + m[1]); if (!dept) fail('not_found', 'Department not found.');
      if (!(l >= 3 || hasRight(who, 'employees') || (dept.head && dept.head === who.id))) fail('permission_denied', 'Only the head of the department allocates its shifts.');
      if (op === 'delete') return;
      if (!data || data.dept !== m[1] || data.week !== m[2] || new Date(m[2] + 'T00:00:00Z').getUTCDay() !== 1) fail('invalid_argument', 'The week must start on a Monday.');
      const ws = await getDoc(env, 'settings/wsch'), ids = new Set(((ws && ws.patterns) || []).map((p) => p.id)); ids.add('off'); ids.add('');
      const rows = data.rows && typeof data.rows === 'object' ? data.rows : {}, out = {};
      for (const sid of Object.keys(rows).slice(0, 300)) { const st = await getDoc(env, 'staff/' + sid); if (!st || st.deptId !== m[1]) continue; const a = Array.isArray(rows[sid]) ? rows[sid].slice(0, 7) : []; while (a.length < 7) a.push(''); if (!a.every((v) => ids.has(String(v)))) fail('invalid_argument', 'Unknown shift.'); out[sid] = a.map(String); }
      data.rows = out; data.by = who.id; data.at = Date.now(); data.note = String(data.note || '').slice(0, 200); return;
    }
    case 'welfare': return checkWelfare(env, who, op, id, data);
    case 'school': case 'pupils': case 'rolls': return checkSchool(env, who, op, col, id, data);
    case 'fees': case 'feepay': return checkFees(env, who, op, col, id, data);
    case 'idp': {                                                    // passport photos for ID cards: small JPEGs, written by those who manage people
      if (!(l >= 3 || hasRight(who, 'employees') || hasRight(who, 'school') || hasRight(who, 'admissions'))) return deny();
      if (op === 'delete') return;
      if (!data || typeof data.ph !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data.ph) || data.ph.length > 60000) fail('invalid_argument', 'The photo must be a small JPEG.');
      return;
    }
    case 'lev': case 'cm': case 'mk': case 'mks': case 'fl': case 'fls': case 'rt': case 'rtc': case 'ht': case 'pj': return deny();                                       // written only by the levies routes
    case 'adm': return deny();                                       // written only by the admissions routes, which keep the register and its history honest
    case 'tix': return deny();                                       // written only by the ticketing routes, which keep receipts, payments and vouchers honest
    case 'vote': return deny();                                     // written only by the elections routes, which enforce one vote per person
    case 'smslog': return deny();                                  // the log is written only by the server when a message is sent
    case 'disc': return checkDisc(env, who, op, col, id, data);
    case 'sick': return checkSick(env, who, op, col, id, data);
    case 'stk': return checkStores(env, who, op, col, id, data);
    case 'ast': return checkAssets(env, who, op, col, id, data);
    case 'acc': return checkAccounts(env, who, op, col, id, data);
    case 'patrol': case 'punches': return checkPatrol(env, who, op, col, id, data);
    case 'audit': // anyone may append; only HR can replace a day's sheet; only the developer can delete
      if (op === 'update') return;
      if (op === 'set' && (l >= 3 || !(await getDoc(env, 'audit/' + id)))) return;
      if (op === 'delete' && l >= 4) return;
      return deny();
    case 'leaves': {
      if (l >= 2 || hasRight(who, 'leave')) return;
      const old = await getDoc(env, 'leaves/' + id);
      if (op === 'delete') return deny();
      if (old && old.empId !== who.id) deny();
      if (op === 'set' && (!data || data.empId !== who.id)) deny();
      if (data && data.empId && data.empId !== who.id) deny();
      if (data && data.status && !['pending', 'cancelled'].includes(data.status)) deny();
      return;
    }
    case 'attendance': {
      if (l >= 2 || hasRight(who, 'attendance')) return;
      if (!id.endsWith('_' + who.id) || op === 'delete') deny();
      if (data && data.empId && data.empId !== who.id) deny();
      checkStamps(await getDoc(env, 'attendance/' + id), data);
      return;
    }
  }
  deny();
}
const sanitize = (col, id, d) => {
  if (col === 'auth') return { hash: d.hash ? 'set' : '', must: !!d.must, at: d.at || 0 };
  if (col === 'settings' && id === 'dev') return { hash: 'set', at: d.at || 0 };
  if (col === 'kiosk') return { hasFace: !!(d.face && d.face.t && d.face.t.length), faceAt: (d.face && d.face.at) || 0, hasPin: !!d.pinKey, pinAt: d.pinAt || 0, qrVer: d.qrVer || 1, bio: (d.creds || []).map((c) => ({ id: c.id.slice(0, 10), n: c.n || '', at: c.at || 0 })) };
  return d;
};

/* ---------- package gates: a function that is not in the organisation's package is closed on the server too ---------- */
const COLMOD = { pj: 'biz', ht: 'hotel', rt: 'rental', rtc: 'rental', fl: 'fuel', fls: 'fuel', mk: 'market', mks: 'market', cm: 'chama', lev: 'levies', welfare: 'welfare', patrol: 'patrol', punches: 'patrol', school: 'school', pupils: 'school', rolls: 'school', fees: 'fees', feepay: 'fees', disc: 'discipline', sick: 'health', smslog: 'sms', stk: 'stores', ast: 'assets', vote: 'elections', tix: 'tickets', adm: 'admissions', acc: 'accounts', leaves: 'leave', payroll: 'payroll', runs: 'payroll', kiosk: 'station', stations: 'station', photos: 'station' };
function gateCol(env, col, write, who) {
  if (COLMOD[col]) needMod(env, COLMOD[col]);
  if (col === 'audit' && !write) needMod(env, 'audit');
  if (col === 'attendance' && write && who.lvl < 3) needMod(env, 'clock');
}

/* ---------- database operations ---------- */
const OPS = { '==': '=', '!=': '!=', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };
const FIELD = /^[A-Za-z_][A-Za-z0-9_]*$/;
async function runQuery(env, who, b) {
  const col = String(b.col || '');
  if (!COLS.includes(col)) fail('invalid_argument', 'Unknown collection');
  gateCol(env, col, false, who);
  if (who.lvl < 1 || !mayRead(col, undefined, who)) fail(who.lvl < 1 ? 'unauthenticated' : 'permission_denied', 'Not allowed');
  let sql = 'SELECT id,data,ver FROM docs WHERE tn=? AND col=?'; const p = [env.T, col];
  for (const w of b.where || []) {
    if (!Array.isArray(w) || !FIELD.test(w[0]) || !OPS[w[1]]) fail('invalid_argument', 'Bad filter');
    sql += ` AND json_extract(data,'$.${w[0]}') ${OPS[w[1]]} ?`; p.push(typeof w[2] === 'boolean' ? +w[2] : w[2]);
  }
  if (col === 'welfare' && !(await wfOfficer(env, who))) { sql += " AND (id='cfg' OR json_extract(data,'$.t')='occ' OR json_extract(data,'$.emp')=?)"; p.push(who.id) }
  if ((col === 'school' || col === 'pupils' || col === 'rolls') && !(await scMember(env, who)) && !(col !== 'rolls' && (hasRight(who, 'fees') || mayDisc(who) || mayHealth(who) || hasRight(who, 'sms') || hasRight(who, 'stores') || hasRight(who, 'admissions')))) sql += ' AND 0';
  if (col === 'adm') sql += " AND json_extract(data,'$.t') IN ('cfg','ap','sf')";
  if (col === 'tix') sql += " AND json_extract(data,'$.t') IN ('cfg','it','pk')";
  if (col === 'vote') sql += " AND json_extract(data,'$.t') IN ('ev','nm','ld')";
  let po = true;
  if (col === 'patrol' || col === 'punches') po = await ptOfficer(env, who);
  if (!po) {                                           // guards see the rules, the points, and their own duty, punches and reports
    if (col === 'punches') { sql += " AND json_extract(data,'$.emp')=?"; p.push(who.id) }
    else { sql += " AND (json_extract(data,'$.t') IN ('cfg','pt') OR json_extract(data,'$.emp')=?)"; p.push(who.id) }
  }
  {                                                    // employees only ever see their own rows
    if (col === 'leaves' && !(who.lvl >= 2 || hasRight(who, 'leave'))) { sql += " AND json_extract(data,'$.empId')=?"; p.push(who.id) }
    if (col === 'attendance' && !(who.lvl >= 2 || hasRight(who, 'attendance'))) { sql += " AND id LIKE ? ESCAPE '\\'"; p.push('%\\_' + who.id.replace(/[\\%_]/g, '\\$&')) }
  }
  if (b.order && FIELD.test(b.order[0])) sql += ` ORDER BY json_extract(data,'$.${b.order[0]}') ${b.order[1] === 'desc' ? 'DESC' : 'ASC'}, id`; else sql += ' ORDER BY id';
  sql += ` LIMIT ${Math.min(Math.max(parseInt(b.limit, 10) || 5000, 1), 5000)}`;
  const r = await env.DB.prepare(sql).bind(...p).all();
  return { docs: r.results.map((x) => ({ id: x.id, data: col === 'patrol' ? ptSanitize(x.id, sanitize(col, x.id, JSON.parse(x.data)), po) : sanitize(col, x.id, JSON.parse(x.data)), ver: x.ver })) };
}
async function dbOp(env, who, b) {
  switch (b.op) {
    case 'get': {
      const [col, id] = docPath(b.path); gateCol(env, col, false, who);
      if (!mayRead(col, id, who)) fail(who.lvl < 1 ? 'unauthenticated' : 'permission_denied', 'Not allowed');
      const d = await getDoc(env, b.path);
      if (d && (col === 'school' || col === 'pupils' || col === 'rolls') && !(await scMember(env, who)) && !(col !== 'rolls' && (hasRight(who, 'fees') || mayDisc(who) || mayHealth(who) || hasRight(who, 'sms') || hasRight(who, 'stores') || hasRight(who, 'admissions')))) fail('permission_denied', 'Not allowed');
      if (d && col === 'welfare' && !(await wfReadable(env, who, id, d))) fail('permission_denied', 'Not allowed');
      if (d && col === 'adm' && !['cfg', 'ap', 'sf'].includes(d.t)) fail('permission_denied', 'Not allowed');
      if (d && col === 'tix' && !['cfg', 'it', 'pk'].includes(d.t)) fail('permission_denied', 'Not allowed');
      if (d && col === 'vote' && !['ev', 'nm', 'ld'].includes(d.t)) fail('permission_denied', 'Not allowed');
      if (d && col === 'leaves' && !(who.lvl >= 2 || hasRight(who, 'leave')) && d.empId !== who.id) fail('permission_denied', 'Not allowed');
      if (d && col === 'attendance' && !(who.lvl >= 2 || hasRight(who, 'attendance')) && !id.endsWith('_' + who.id)) fail('permission_denied', 'Not allowed');
      if (d && (col === 'patrol' || col === 'punches') && !(await ptOfficer(env, who)) && !(d.t === 'cfg' || d.t === 'pt') && d.emp !== who.id) fail('permission_denied', 'Not allowed');
      return d ? { exists: true, data: col === 'patrol' ? ptSanitize(id, sanitize(col, id, d), await ptOfficer(env, who)) : sanitize(col, id, d) } : { exists: false };
    }
    case 'query': return runQuery(env, who, b);
    case 'set': {
      const [col, id] = docPath(b.path); sized(b.data); gateCol(env, col, true, who);
      await checkWrite(env, who, 'set', col, id, b.data);
      await directoryRules(env, col, [{ id, data: b.data }]);
      if (col === 'staff') await staffLimit(env, [id]);
      await env.DB.batch([putStmt(env, col, id, b.data), bump(env, col)]); return { ok: true };
    }
    case 'update': {
      const [col, id] = docPath(b.path); sized(b.data); gateCol(env, col, true, who);
      await checkWrite(env, who, 'update', col, id, b.data);
      if (col === 'staff' || col === 'departments') { const old = await getDoc(env, b.path); if (old) await directoryRules(env, col, [{ id, data: { ...old, ...b.data } }]); }
      // json_patch is an atomic deep merge (RFC 7396): objects merge, arrays and scalars replace.
      const r = await env.DB.prepare('UPDATE docs SET data=json_patch(data,?), ver=ver+1, upd=? WHERE tn=? AND path=?').bind(JSON.stringify(b.data), Date.now(), env.T, b.path).run();
      if (!(r.meta && r.meta.changes)) fail('invalid_argument', 'Document does not exist');
      await bump(env, col).run(); return { ok: true };
    }
    case 'delete': {
      const [col, id] = docPath(b.path); gateCol(env, col, true, who);
      await checkWrite(env, who, 'delete', col, id, null);
      await env.DB.batch([env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, b.path), env.DB.prepare('INSERT OR REPLACE INTO tomb(tn,path,upd) VALUES(?,?,?)').bind(env.T, b.path, Date.now()), bump(env, col)]); return { ok: true };
    }
    case 'batchSet': {
      const items = Array.isArray(b.items) ? b.items : fail('invalid_argument', 'items required');
      if (items.length > 100) fail('invalid_argument', 'Too many items');
      const stmts = [], cols = new Set(), dirs = { staff: [], departments: [] };
      const newStaff = [];
      for (const [path, data] of items) { const [col, id] = docPath(path); sized(data); gateCol(env, col, true, who); await checkWrite(env, who, 'set', col, id, data); if (col === 'staff') newStaff.push(id); if (dirs[col]) dirs[col].push({ id, data }); cols.add(col) }
      for (const c of Object.keys(dirs)) await directoryRules(env, c, dirs[c]);
      for (const [path, data] of items) { const [col, id] = docPath(path); stmts.push(putStmt(env, col, id, data)) }
      if (newStaff.length) await staffLimit(env, newStaff);
      cols.forEach((c) => stmts.push(bump(env, c)));
      if (stmts.length) await env.DB.batch(stmts); return { ok: true, n: items.length };
    }
  }
  fail('invalid_argument', 'Unknown operation');
}

/* ---------- numbering and duplicates: staff numbers and department codes are issued here, and no two records may share a username, number or name ---------- */
const nrm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
const cleanPrefix = (p, d) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || d;
const orgPrefix = (name) => { const w = String(name || '').split(/[^A-Za-z0-9]+/).filter(Boolean); return cleanPrefix(w.length > 1 ? w.map((x) => x[0]).join('') : (w[0] || '').slice(0, 3), 'STF'); };
async function numbering(env) {
  const s = (await getDoc(env, 'settings/main')) || {};
  return { staff: cleanPrefix(s.staffPrefix, orgPrefix(s.org || (env.TEN && env.TEN.name))), dept: cleanPrefix(s.deptPrefix, 'DEP') };
}
function nextNo(prefix, codes) {
  const re = new RegExp('^' + prefix + '-(\\d+)$', 'i'); let max = 0;
  codes.forEach((c) => { const m = re.exec(String(c || '').trim()); if (m) max = Math.max(max, parseInt(m[1], 10)); });
  return prefix + '-' + String(max + 1).padStart(3, '0');
}
async function directoryRules(env, col, entries) {   // entries: [{id, data}] with the full final document
  if ((col !== 'staff' && col !== 'departments') || !entries.length) return;
  const isStaff = col === 'staff';
  const rows = (await env.DB.prepare('SELECT id,data FROM docs WHERE tn=? AND col=?').bind(env.T, col).all()).results;
  const all = new Map(rows.map((r) => [r.id, JSON.parse(r.data)])), had = new Set(all.keys());
  const pf = await numbering(env), prefix = isStaff ? pf.staff : pf.dept;
  for (const e of entries) {
    e.old = had.has(e.id) ? all.get(e.id) : null;    // what was saved before, so records that already clash are only checked on the field being changed
    if (!e.old && !String(e.data.code || '').trim()) e.data.code = nextNo(prefix, [...all.values()].map((d) => d.code));
    if (typeof e.data.code === 'string') e.data.code = e.data.code.trim();
    all.set(e.id, e.data);
  }
  const what = isStaff ? 'employee' : 'department';
  for (const e of entries) {
    const d = e.data, o0 = e.old || {}, chg = (k) => !e.old || nrm(d[k]) !== nrm(o0[k]);
    if (isStaff && chg('username') && nrm(d.username) === 'developer') fail('invalid_argument', 'The username "developer" is reserved.');
    for (const [oid, o] of all) {
      if (oid === e.id) continue;
      if (chg('code') && d.code && nrm(o.code) === nrm(d.code)) fail('invalid_argument', (isStaff ? 'The staff number ' : 'The department code ') + d.code + ' is already used by ' + (o.name || 'another record') + '.');
      if (isStaff && chg('username') && d.username && nrm(o.username) === nrm(d.username)) fail('invalid_argument', 'The username "' + d.username + '" is already used by ' + (o.name || 'another employee') + '.');
      if ((chg('name') || (isStaff && (o0.deptId || '') !== (d.deptId || ''))) && nrm(d.name) && nrm(o.name) === nrm(d.name) && (!isStaff || (o.deptId || '') === (d.deptId || ''))) fail('invalid_argument', 'A ' + what + ' called "' + d.name + '" already exists' + (isStaff ? ' in this department. Add a middle name or initial to tell them apart.' : '.'));
    }
  }
}
async function pwTaken(env, fp, exceptId) {          // is this password already someone else's?
  const r = await env.DB.prepare("SELECT id FROM docs WHERE tn=? AND col='auth' AND id<>? AND json_extract(data,'$.fp')=? LIMIT 1").bind(env.T, exceptId || '', fp).first();
  if (r) return true;
  const d = await getDoc(env, 'settings/dev'); return !!(d && d.fp && d.fp === fp);
}
const DUP_PW = 'That password is already used by another account. Choose a different one.';
/* people who asked for a password reset wait in settings/resets until HR or an administrator gives them a temporary password */
async function resetStmts(env, id, add) {
  const d = (await getDoc(env, 'settings/resets')) || { list: [] }, has = (d.list || []).some((x) => x.id === id);
  if (!add && !has) return [];
  const list = (d.list || []).filter((x) => x.id !== id); if (add) list.unshift({ id, at: Date.now() });
  return [putStmt(env, 'settings', 'resets', { list: list.slice(0, 300) }), bump(env, 'settings')];
}

/* ---------- plan limits ---------- */
async function staffLimit(env, ids) {
  const max = env.TEN && env.TEN.max_staff;
  if (!max) return;
  const have = new Set((await env.DB.prepare("SELECT id FROM docs WHERE tn=? AND col='staff'").bind(env.T).all()).results.map((x) => x.id));
  const total = have.size + ids.filter((i) => !have.has(i)).length;
  if (total > max) fail('resource_exhausted', 'This plan allows up to ' + max + ' employees. Ask your provider to raise the limit.');
}

/* ---------- authentication endpoints ---------- */
async function staffBy(env, pred) {
  const r = await env.DB.prepare("SELECT id,data FROM docs WHERE tn=? AND col='staff'").bind(env.T).all();
  for (const x of r.results) { const d = JSON.parse(x.data); if (pred(d)) return { ...d, id: x.id } }
  return null;
}
const lc = (v) => String(v || '').trim().toLowerCase();
async function authOp(req, env, op, body) {
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  const ok = async (sess, extra = {}) => J({ sess, ...extra }, 200, { 'set-cookie': await cookieFor(env, sess) });
  if (op === 'logout') return J({ ok: true }, 200, { 'set-cookie': clearCookie(env) });

  if (op === 'login') {
    const u = lc(body.user), pw = String(body.pw || ''), key = ip + '|' + u;
    await throttle(env, key, false);
    const bad = async (m) => { await throttle(env, key, true); return J({ error: m || 'Username or password is not right.' }, 401) };
    if (u === 'developer') {
      const dev = await getDoc(env, 'settings/dev');
      if (!dev) return J({ error: 'The developer password has not been created yet. Ask the platform owner to set it.' }, 401);
      if (!(await checkCred(dev, pw))) return bad();
      await clearThrottle(env, key); return ok({ dev: true });
    }
    const s = await staffBy(env, (d) => lc(d.username) === u);
    if (!s || s.active === false) return s ? J({ error: 'This account is deactivated. Ask HR.' }, 401) : bad();
    const a = await getDoc(env, 'auth/' + s.id);
    if (!a || !a.hash) return J({ error: 'This account is not activated yet. Use "First time here?" below.' }, 401);
    if (!(await checkCred(a, pw))) return bad();
    if (!a.fp) await env.DB.batch([putStmt(env, 'auth', s.id, { ...a, fp: await pwFp(env, pw) }), bump(env, 'auth')]);   // older accounts gain their fingerprint at the next sign-in
    await clearThrottle(env, key); return ok({ id: s.id }, { must: !!a.must });
  }
  if (op === 'activate') {
    const u = lc(body.user), code = lc(body.code), pw = String(body.pw || ''), key = ip + '|act|' + u;
    await throttle(env, key, false);
    if (pw.length < 6) return J({ error: 'Use at least 6 characters.' }, 400);
    const s = await staffBy(env, (d) => d.active !== false && lc(d.username) === u && lc(d.code) === code);
    if (!s) { await throttle(env, key, true); return J({ error: 'That username and staff number do not match an active employee.' }, 401) }
    const a = await getDoc(env, 'auth/' + s.id);
    if (a && a.hash && !a.must) return J({ error: 'This account is already activated. Sign in, or ask HR to reset your password.' }, 409);
    const fp = await pwFp(env, pw); if (await pwTaken(env, fp, s.id)) return J({ error: DUP_PW }, 409);
    const c = { ...(await makeCred(pw)), fp, must: false, at: Date.now() };
    await env.DB.batch([putStmt(env, 'auth', s.id, c), bump(env, 'auth'), ...(await resetStmts(env, s.id, false))]);
    await clearThrottle(env, key); return ok({ id: s.id });
  }
  if (op === 'setdev') return J({ error: 'The developer password is now set at the platform control panel by the platform owner.' }, 410);
  if (op === 'forgot') {   // asks HR for a temporary password; the answer is always the same, so it never shows which usernames exist
    const u = lc(body.user), key = ip + '|forgot';
    await throttle(env, key, false); await throttle(env, key, true);
    if (u === 'developer') return J({ ok: true, dev: true });
    const s = u ? await staffBy(env, (d) => lc(d.username) === u && d.active !== false) : null;
    if (s) { const st = await resetStmts(env, s.id, true); if (st.length) await env.DB.batch(st) }
    return J({ ok: true });
  }
  if (op === 'changepw') {   // signed in: needs the current password; not signed in: needs the username and the current password
    const who = await levelOf(env, await readSess(req, env));
    if (who.dev) return J({ error: 'The developer password is changed by the platform owner, at the platform control panel.' }, 403);
    let id = who.lvl ? who.id : null, key;
    if (id) { key = ip + '|chg|' + id; await throttle(env, key, false); }
    else {
      const u = lc(body.user); key = ip + '|chg|' + u; await throttle(env, key, false);
      const s = u && u !== 'developer' ? await staffBy(env, (d) => lc(d.username) === u && d.active !== false) : null;
      if (!s) { await throttle(env, key, true); return J({ error: 'Username or current password is not right.' }, 401) }
      id = s.id;
    }
    const pw = String(body.pw || ''), curPw = String(body.cur || '');
    if (pw.length < 6) return J({ error: 'Use at least 6 characters.' }, 400);
    const cur = await getDoc(env, 'auth/' + id);
    if (!(await checkCred(cur, curPw))) { await throttle(env, key, true); return J({ error: who.lvl ? 'The current password is not right.' : 'Username or current password is not right.' }, 401) }
    if (pw === curPw) return J({ error: 'The new password must be different from the current one.' }, 400);
    const fp = await pwFp(env, pw); if (await pwTaken(env, fp, id)) return J({ error: DUP_PW }, 409);
    const c = { ...(await makeCred(pw)), fp, must: false, at: Date.now() };
    await env.DB.batch([putStmt(env, 'auth', id, c), bump(env, 'auth'), ...(await resetStmts(env, id, false))]);
    await clearThrottle(env, key); return J({ ok: true });
  }
  return J({ error: 'Unknown request' }, 404);
}

/* ---------- organisations (tenants) ---------- */
const parseJson = (s) => { try { return s ? JSON.parse(s) : {} } catch { return {} } };
async function resolveTenant(req, env) {
  const hook = new URL(req.url).pathname.match(/^\/api\/(?:chama\/(?:c2b|stk)|rent\/pay)\/([a-z0-9][a-z0-9-]{1,40})\//);
  const h = hook ? hook[1] : String(req.headers.get('x-tenant') || '').toLowerCase();
  let row = null;
  if (/^[a-z0-9][a-z0-9-]{1,40}$/.test(h)) row = await env.DB.prepare(TENANT_SQL + ' WHERE t.slug=?').bind(h).first();
  if (!row) row = await env.DB.prepare(TENANT_SQL + ' WHERE t.host=?').bind(new URL(req.url).hostname).first();
  return row || null;
}

/* ---------- install on a phone or computer: the organisation's own name and logo ---------- */
async function pwaRoute(req, env, path, ten, url) {
  const c = String(url.searchParams.get('c') || '').toLowerCase();
  if (/^[a-z0-9][a-z0-9-]{1,40}$/.test(c)) ten = (await env.DB.prepare(TENANT_SQL + ' WHERE t.slug=?').bind(c).first()) || ten;
  if (!ten) return new Response('Not found', { status: 404 });
  const row = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind('icon|' + ten.slug).first();
  let ic = null; try { ic = row ? JSON.parse(row.v) : null; } catch { ic = null; }
  const q = '?c=' + ten.slug;
  if (path === '/api/icon') {
    const s = parseInt(url.searchParams.get('s'), 10) || 192, pick = ic && (s > 192 ? ic.i512 : ic.i192 || ic.i512);
    if (pick) {
      const bin = atob(pick.b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { headers: { 'content-type': pick.ct, 'cache-control': 'public, max-age=3600' } });
    }
    return Response.redirect(new URL('/platform/dev-icon-' + (s >= 400 ? '512' : s >= 100 ? '180' : '32') + '.png', url).toString(), 302);
  }
  const br = parseJson(ten.brand), pathBased = /^\/c\//.test(String(req.headers.get('referer') ? new URL(req.headers.get('referer')).pathname : '')) || !!c, start = pathBased ? '/c/' + ten.slug + '/' : '/';
  const icons = ic ? [{ src: '/api/icon' + q + '&s=192', sizes: '192x192', type: ic.i192 ? ic.i192.ct : 'image/png', purpose: 'any' }, { src: '/api/icon' + q + '&s=512', sizes: '512x512', type: ic.i512 ? ic.i512.ct : 'image/png', purpose: 'any' }]
    : [{ src: '/platform/dev-icon-180.png', sizes: '180x180', type: 'image/png' }, { src: '/platform/dev-icon-512.png', sizes: '512x512', type: 'image/png' }];
  const m = { id: start, name: ten.name, short_name: String(ten.name).slice(0, 12), description: ten.name + ' — business, chama and staff management', start_url: start, scope: start, display: 'standalone', background_color: '#FFFFFF', theme_color: /^#[0-9a-fA-F]{6}$/.test(br.accent || '') ? br.accent : '#0B2A5B', icons };
  return new Response(JSON.stringify(m), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=300' } });
}

/* The page itself carries the organisation's own icon and install link from the first byte, so "Add to home screen" and "Install" pick up their logo even before the page's script has run. */
async function brandedPage(env, req, res, slug) {
  try {
    if (typeof HTMLRewriter === 'undefined' || !slug || !res.ok || !/text\/html/.test(res.headers.get('content-type') || '')) return res;
    const row = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind('icon|' + slug).first(), q = '?c=' + encodeURIComponent(slug);
    let rw = new HTMLRewriter().on('link[rel=manifest]', { element(e) { e.setAttribute('href', '/api/manifest' + q); } });
    if (row) rw = rw.on('link[rel=icon]', { element(e) { e.setAttribute('href', '/api/icon' + q + '&s=64'); e.removeAttribute('type'); } }).on('link[rel=apple-touch-icon]', { element(e) { e.setAttribute('href', '/api/icon' + q + '&s=180'); } });
    return rw.transform(res);
  } catch { return res; }
}

/* ---------- router ---------- */
export default {
  async fetch(req, env) {
    setEdition(env);
    const url = new URL(req.url), path = url.pathname;
    if (path.startsWith('/api/platform/')) return platformRoute(req, env, path);
    if (path.startsWith('/c/')) { if (!env.ASSETS) return new Response('Not found', { status: 404 }); const sl = (path.match(/^\/c\/([a-z0-9-]+)/) || [])[1]; return brandedPage(env, req, await env.ASSETS.fetch(new Request(new URL('/', req.url), req)), sl); }  // the app, for any organisation
    if (!path.startsWith('/api/')) { if (!env.ASSETS) return new Response('Not found', { status: 404 }); const res = await env.ASSETS.fetch(req); if (path !== '/' && path !== '/index.html') return res; let sl = ''; try { const t = await resolveTenant(req, env); sl = (t && t.slug) || ''; } catch { sl = ''; } return brandedPage(env, req, res, sl); }
    try {
      const ten = await resolveTenant(req, env);
      if (path === '/api/tenant') {
        if (!ten) return J({ error: { code: 'unknown_tenant', message: 'No organisation at this address.' } }, 404);
        return J({ slug: ten.slug, name: ten.name, status: tenantState(ten), brand: parseJson(ten.brand), mods: modsOf(ten) });
      }
      const authish = path.startsWith('/api/auth/');
      if (req.method === 'GET' && (path === '/api/manifest' || path === '/api/icon')) return await pwaRoute(req, env, path, ten, url);
      if (!ten) return J({ error: authish ? 'No organisation at this address.' : { code: 'unknown_tenant', message: 'No organisation at this address.' } }, 404);
      if (tenantState(ten) !== 'active') return J({ error: authish ? 'Access to this organisation is paused. Contact your provider.' : { code: 'suspended', message: 'Access to this organisation is paused. Contact your provider.' } }, 403);
      env = { ...env, T: ten.slug, TEN: ten, MODS: modsOf(ten) };
      if (req.method === 'GET' && path === '/api/me') {
        const who = await levelOf(env, await readSess(req, env));
        return J(who.lvl ? { sess: who.dev ? { dev: true } : { id: who.id } } : { sess: null });
      }
      if (req.method === 'GET' && path === '/api/rev') {
        const r = await env.DB.prepare('SELECT col,n FROM revs WHERE tn=?').bind(env.T).all(), revs = {};
        r.results.forEach((x) => (revs[x.col] = x.n)); return J({ revs });
      }
      if (req.method === 'GET' && path === '/api/kiosk/status') return await kioskRoute(req, env, path, {});
      if (req.method !== 'POST' && !(req.method === 'GET' && (path === '/api/export' || path === '/api/kiosk/me'))) return J({ error: 'Method not allowed' }, 405);
      if (req.method === 'POST' && !(req.headers.get('content-type') || '').includes('application/json')) return J({ error: 'JSON required' }, 415);
      if (path === '/api/export') return J(await exportBackup(env, await levelOf(env, await readSess(req, env)), url.searchParams.get('scope')));
      const body = await req.json().catch(() => ({}));
      if (path === '/api/brand') {
        const who = await levelOf(env, await readSess(req, env));
        if (who.lvl < 3) fail(who.lvl ? 'permission_denied' : 'unauthenticated', 'Only HR and administrators can change the look.');
        const old = parseJson(env.TEN.brand), nb = { accent: old.accent, gold: old.gold, logo: old.logo, logoRatio: old.logoRatio, motto: old.motto, bw: old.bw, bHead: old.bHead, bMain: old.bMain, bMod: old.bMod };
        const col = (c) => (/^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c) : undefined);
        if ('accent' in body) nb.accent = col(body.accent) || nb.accent;
        if ('gold' in body) nb.gold = col(body.gold) || nb.gold;
        if ('motto' in body) nb.motto = String(body.motto || '').replace(/[<>]/g, '').trim().slice(0, 80) || undefined;
        if ('bw' in body) nb.bw = [1, 2, 3, 4].includes(Number(body.bw)) ? Number(body.bw) : nb.bw;
        for (const k of ['bHead', 'bMain', 'bMod']) if (k in body) nb[k] = ['main', 'accent', 'black', 'white'].includes(body[k]) ? body[k] : nb[k];
        if ('logo' in body) {
          if (!body.logo) { nb.logo = undefined; nb.logoRatio = undefined; }
          else {
            const l = String(body.logo), r = Number(body.logoRatio);
            if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(l) || l.length > 120000) fail('invalid_argument', 'The logo must be a PNG or JPEG under about 90 KB.');
            nb.logo = l; nb.logoRatio = r > 0.1 && r < 10 ? r : 1;
          }
        }
        const dataOk = (s) => /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(String(s || '')) && String(s).length <= 260000;
        if ('logo' in body && !body.logo) await env.DB.prepare('DELETE FROM meta WHERE k=?').bind('icon|' + env.T).run();
        else if (dataOk(body.icon192) && dataOk(body.icon512)) {
          const part = (s) => ({ ct: s.slice(5, s.indexOf(';')), b64: s.slice(s.indexOf(',') + 1) });
          await env.DB.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind('icon|' + env.T, JSON.stringify({ i192: part(body.icon192), i512: part(body.icon512) })).run();
        }
        await env.DB.prepare('UPDATE tenants SET brand=?, updated=? WHERE slug=?').bind(JSON.stringify(nb), Date.now(), env.T).run();
        return J({ ok: true, brand: nb });
      }
      if (path.startsWith('/api/data/')) return await dataRoute(env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/sms/')) return await smsRoute(req, env, path, body, await levelOf(env, await readSess(req, env)), ten);
      if (path.startsWith('/api/sync/')) return J(await syncRoute(req, env, path, body));
      if (path.startsWith('/api/vote/')) return await voteRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      const pk = path.match(/^\/api\/chama\/(bank|b2c|bal)\/[a-z0-9-]+\/([A-Za-z0-9]+)(?:\/(result|timeout))?$/);
      if (pk && req.method === 'POST') return await payHook(env, pk[1], pk[2], pk[3] || '', body, req);
      if (path.startsWith('/api/pay/')) return await payRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      const hk = path.match(/^\/api\/chama\/(c2b|stk)\/[a-z0-9-]+\/([A-Za-z0-9]+)(?:\/(validation|confirmation))?$/);
      if (hk && req.method === 'POST') return await chamaHook(env, hk[1], hk[2], hk[3] || '', body);
      const rk = path.match(/^\/api\/rent\/pay\/[a-z0-9-]+\/([A-Za-z0-9]+)$/);
      if (rk && req.method === 'POST') return await rentHook(env, rk[1], body);
      if (path.startsWith('/api/biz/')) return await bizRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/hotel/')) return await hotelRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/rent/')) return await rentRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/fuel/')) return await fuelRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/market/')) return await marketRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/tb/')) return await tbRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/sacco/')) return await saccoRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/chama/')) return await chamaRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/lev/')) return await levRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/adm/')) return await admRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path.startsWith('/api/tix/')) return await tixRoute(req, env, path, body, await levelOf(env, await readSess(req, env)));
      if (path === '/api/portal') return J(await portalRoute(req, env, body));
      if (path === '/api/auth/passkey') return await passkeyLogin(req, env, body);
      if (path.startsWith('/api/kiosk/')) return await kioskRoute(req, env, path, body);
      if (path.startsWith('/api/auth/')) return await authOp(req, env, path.slice(10), body);
      if (path === '/api/db') {
        const who = await levelOf(env, await readSess(req, env));
        return J(await dbOp(env, who, body));
      }
      return J({ error: 'Not found' }, 404);
    } catch (e) {
      if (e instanceof Err) return J({ error: path.startsWith('/api/auth/') ? e.message : { code: e.code, message: e.message } }, STATUS[e.code] || 400);
      console.error(e);
      return J({ error: { code: 'internal', message: 'Server error' } }, 500);
    }
  },
};
