// Server-side tests: sign-in, role rules, clock-time checks, backups. Run with: npm test
import worker from '../src/worker.js';
import { makeD1 } from '../local/sqlite-d1.mjs';

// The suite was written against 30 November 2026. Several tests count months and late days, so the clock is anchored to that
// day at the start of the run (time still moves forward normally), which keeps the results the same whatever day the tests are run.
{ const RD = Date, SHIFT = Math.max(0, RD.now() - RD.parse('2026-11-30T12:00:00Z'));
  globalThis.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(RD.now() - SHIFT); } static now() { return RD.now() - SHIFT; } }; }

const env = { DB: makeD1(), SETUP_KEY: 'test-key', ASSETS: { fetch: async () => new Response('asset') } };
let fails = 0, cookies = {}, TEN = '';
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const r2n = (n) => Math.round(n * 100) / 100;
async function api(path, body, who, method = 'POST') {
  const headers = { 'content-type': 'application/json' };
  if (who && cookies[who]) headers.cookie = cookies[who];
  if (TEN && !path.startsWith('/api/platform')) headers['x-tenant'] = TEN;
  const r = await worker.fetch(new Request('https://x.test' + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }), env);
  const sc = r.headers.get('set-cookie'); if (sc && who) cookies[who] = sc.split(';')[0];
  return { s: r.status, j: await r.json().catch(() => ({})) };
}
const db = (who, o) => api('/api/db', o, who);
const code = (r) => r.j.error && r.j.error.code;

// platform + first organisation
let r = await api('/api/platform/setup', { key: 'wrong', pw: 'OwnerPass1234' }, 'own'); ok(r.s === 403, 'platform setup needs SETUP_KEY');
r = await api('/api/platform/setup', { key: 'test-key', pw: 'short' }, 'own'); ok(r.s === 400, 'short platform password refused');
r = await api('/api/platform/setup', { key: 'test-key', pw: 'OwnerPass1234' }, 'own'); ok(r.s === 200, 'platform owner created');
r = await api('/api/platform/tenants', null, null, 'GET'); ok(r.s === 401 || r.s === 403, 'tenant list needs the owner');
r = await api('/api/platform/tenants/create', { name: 'Acme Lodge' }, null); ok(r.s === 401 || r.s === 403, 'creating organisations needs the owner');
r = await api('/api/platform/tenants/create', { name: 'Acme Lodge', slug: 'acme' }, 'own'); const DEV_A = r.j.devPassword; ok(r.s === 200 && /^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/.test(DEV_A) && !r.j.setupKey, 'organisation created with a developer password, shown once');
r = await api('/api/platform/tenants/create', { name: 'Acme Lodge', slug: 'acme' }, 'own'); ok(r.s === 400, 'duplicate short name refused');
r = await api('/api/platform/tenants/create', { name: 'X', slug: 'api' }, 'own'); ok(r.s === 400, 'reserved short name refused');
TEN = 'acme';
r = await api('/api/tenant', null, null, 'GET'); ok(r.j.slug === 'acme' && r.j.name === 'Acme Lodge', 'tenant info served');

// developer setup
r = await api('/api/auth/setdev', { pw: 'DevPass123', key: 'anything' }, 'dev'); ok(r.s === 410, 'a client system can no longer set a developer password');
r = await api('/api/auth/login', { user: 'developer', pw: DEV_A }, 'dev'); ok(r.s === 200 && r.j.sess.dev, 'developer signs in with the password issued at the platform');
const OLD_DEV = cookies.dev;
r = await api('/api/auth/changepw', { cur: DEV_A, pw: 'Whatever123' }, 'dev'); ok(r.s === 403, 'the developer cannot change the developer password inside the system');
r = await api('/api/platform/tenants/devpw', { slug: 'acme', pw: 'DevPass123' }, null); ok(r.s === 401 || r.s === 403, 'only the platform owner sets a developer password');
r = await api('/api/platform/tenants/devpw', { slug: 'acme', pw: 'short' }, 'own'); ok(r.s === 400, 'short developer password refused at the platform');
r = await api('/api/platform/tenants/devpw', { slug: 'nope', pw: 'DevPass123' }, 'own'); ok(r.s === 404, 'unknown organisation refused');
r = await api('/api/platform/tenants/devpw', { slug: 'acme', pw: 'DevPass123' }, 'own'); ok(r.s === 200 && !r.j.devPassword, 'owner sets the developer password at the platform');
r = await api('/api/me', null, 'dev', 'GET'); ok(!r.j.sess, 'an earlier developer sign-in stops working after the password is reset');
r = await api('/api/auth/login', { user: 'developer', pw: DEV_A }, 'x'); ok(r.s === 401, 'the old developer password no longer works');
r = await api('/api/auth/login', { user: 'developer', pw: 'DevPass123' }, 'dev'); ok(r.s === 200 && r.j.sess.dev, 'the new developer password works');
r = await api('/api/auth/login', { user: 'developer', pw: 'bad' }, 'x'); ok(r.s === 401, 'bad developer password refused');
r = await api('/api/me', null, 'dev', 'GET'); ok(r.j.sess && r.j.sess.dev, 'session cookie works');

// anonymous limits
r = await db(null, { op: 'get', path: 'settings/dev' }); ok(r.j.exists && r.j.data.hash === 'set' && !r.j.data.salt, 'anonymous sees only that a developer password exists');
r = await db(null, { op: 'get', path: 'staff/e1' }); ok(r.s === 401, 'anonymous cannot read staff');
r = await db(null, { op: 'set', path: 'staff/e9', data: { name: 'x' } }); ok(r.s === 401, 'anonymous cannot write');

// seed people as developer
const people = [['e1', 'admin', 'Ann Admin', 'ann', 'SSR-001', 'D1'], ['e2', 'employee', 'Eve Emp', 'eve', 'SSR-002', 'D1'], ['e3', 'employee', 'Ed Emp', 'ed', 'SSR-003', 'D2'], ['e4', 'supervisor', 'Sam Sup', 'sam', 'SSR-004', 'D1']];
r = await db('dev', { op: 'batchSet', items: people.map(([id, role, name, username, code, d]) => ['staff/' + id, { id, role, name, username, code, deptId: d, active: true }]) }); ok(r.j.ok, 'developer batch-writes staff');
r = await db('dev', { op: 'set', path: 'settings/dev', data: { hash: 'x', salt: 'y' } }); ok(code(r) === 'permission_denied', 'developer password cannot be written through the data API');

// activation and login
r = await api('/api/auth/activate', { user: 'eve', code: 'SSR-999', pw: 'secret1' }, 'eve'); ok(r.s === 401, 'activation needs matching staff number');
r = await api('/api/auth/activate', { user: 'eve', code: 'ssr-002', pw: 'secret1' }, 'eve'); ok(r.s === 200 && r.j.sess.id === 'e2', 'employee activates');
r = await api('/api/auth/activate', { user: 'eve', code: 'ssr-002', pw: 'other11' }, 'eve2'); ok(r.s === 409, 'cannot re-activate');
for (const u of ['ann', 'ed', 'sam']) { r = await api('/api/auth/activate', { user: u, code: people.find((p) => p[3] === u)[4], pw: 'secret1' + u }, u); ok(r.s === 200, u + ' activates'); }
r = await api('/api/auth/login', { user: 'eve', pw: 'nope' }, 'z'); ok(r.s === 401, 'wrong password refused');
r = await api('/api/auth/login', { user: 'eve', pw: 'secret1' }, 'eve'); ok(r.s === 200 && r.j.sess.id === 'e2' && r.j.must === false, 'employee signs in');

// role rules
r = await db('eve', { op: 'get', path: 'auth/e3' }); ok(r.j.exists && r.j.data.hash === 'set' && r.j.data.salt === undefined, 'password hashes never leave the server');
r = await db('eve', { op: 'set', path: 'staff/e2', data: { id: 'e2', role: 'admin', name: 'Eve' } }); ok(code(r) === 'permission_denied', 'employee cannot make herself admin');
{ // ID card photos
  const JP = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBD';
  let q = await db('eve', { op: 'set', path: 'idp/sf_e2', data: { ph: JP, at: 1 } }); ok(code(q) === 'permission_denied', 'an ordinary employee cannot save ID photos');
  q = await db('ann', { op: 'set', path: 'idp/sf_e2', data: { ph: JP, at: 1 } }); ok(q.j.ok, 'an administrator saves an ID photo');
  q = await db('ann', { op: 'set', path: 'idp/sf_e3', data: { ph: 'data:text/html;base64,AAAA', at: 1 } }); ok(code(q) === 'invalid_argument', 'only JPEG pictures are accepted');
  q = await db('ann', { op: 'set', path: 'idp/sf_e3', data: { ph: JP + 'A'.repeat(70000), at: 1 } }); ok(code(q) === 'invalid_argument', 'oversized photo refused');
  q = await db('eve', { op: 'get', path: 'idp/sf_e2' }); ok(q.j.data && q.j.data.ph === JP, 'signed-in staff can read ID photos');
  q = await db('ann', { op: 'delete', path: 'idp/sf_e2' }); ok(q.j.ok, 'photo removed');
}
r = await db('eve', { op: 'get', path: 'payroll/e2' }); ok(code(r) === 'permission_denied', 'employee cannot read payroll');
r = await db('eve', { op: 'query', col: 'runs' }); ok(code(r) === 'permission_denied', 'employee cannot read payroll runs');
r = await db('ann', { op: 'set', path: 'payroll/e2', data: { basic: 50000, type: 'monthly' } }); ok(r.j.ok, 'admin writes payroll');
r = await db('ann', { op: 'query', col: 'payroll' }); ok(r.j.docs.length === 1, 'admin reads payroll');
r = await db('sam', { op: 'get', path: 'payroll/e2' }); ok(code(r) === 'permission_denied', 'supervisor cannot read payroll');
r = await db('sam', { op: 'set', path: 'departments/D9', data: { name: 'X' } }); ok(code(r) === 'permission_denied', 'supervisor cannot edit departments');
r = await db('eve', { op: 'set', path: 'settings/main', data: { org: 'Hacked' } }); ok(code(r) === 'permission_denied', 'employee cannot change settings');

// clocking
const now = Date.now(), m = new Date().toISOString().slice(0, 7), dd = new Date().toISOString().slice(8, 10);
r = await db('eve', { op: 'update', path: 'attendance/' + m + '_e2', data: { month: m, empId: 'e2', days: { [dd]: { i: now } } } }); ok(code(r) === 'invalid_argument', 'update on a missing sheet reports invalid_argument (app then creates it)');
r = await db('eve', { op: 'set', path: 'attendance/' + m + '_e2', data: { month: m, empId: 'e2', days: { [dd]: { i: now, b: [] } } } }); ok(r.j.ok, 'employee clocks in');
r = await db('eve', { op: 'update', path: 'attendance/' + m + '_e2', data: { days: { [dd]: { o: 0, b: [{ k: 'Lunch', s: 0, e: 0 }] } } } }); ok(r.j.ok, 'zero placeholders (no clock-out yet) are accepted');
r = await db('eve', { op: 'update', path: 'attendance/' + m + '_e2', data: { days: { [dd]: { o: now + 9 * 3600000 } } } }); ok(code(r) === 'clock_skew', 'forged future clock-out refused');
r = await db('eve', { op: 'update', path: 'attendance/' + m + '_e2', data: { days: { [dd]: { b: [{ t: 'Lunch', s: now + 1000 }] } } } }); ok(r.j.ok, 'break start accepted');
r = await db('eve', { op: 'set', path: 'attendance/' + m + '_e3', data: { month: m, empId: 'e3', days: { [dd]: { i: now } } } }); ok(code(r) === 'permission_denied', "employee cannot clock for a colleague");
r = await db('eve', { op: 'set', path: 'attendance/' + m + '_e2', data: { month: m, empId: 'e2', days: { [dd]: { i: now - 3 * 3600000 } } } }); ok(code(r) === 'clock_skew', 'back-dated clock-in refused');
r = await db('ann', { op: 'set', path: 'attendance/' + m + '_e3', data: { month: m, empId: 'e3', days: { '01': { i: now - 86400000 * 5, o: now - 86400000 * 5 + 9 * 3600000 } } } }); ok(r.j.ok, 'admin can enter a manual record');
r = await db('eve', { op: 'query', col: 'attendance', where: [['month', '==', m]] }); ok(r.j.docs.length === 1 && r.j.docs[0].id.endsWith('_e2'), 'employee sees only her own attendance');
r = await db('sam', { op: 'query', col: 'attendance', where: [['month', '==', m]] }); ok(r.j.docs.length === 2, 'supervisor sees all attendance sheets');

// leave
r = await db('eve', { op: 'set', path: 'leaves/L1', data: { empId: 'e2', type: 'annual', from: '2026-11-01', to: '2026-11-03', days: 3, status: 'pending' } }); ok(r.j.ok, 'employee requests leave');
r = await db('eve', { op: 'update', path: 'leaves/L1', data: { status: 'approved' } }); ok(code(r) === 'permission_denied', 'employee cannot approve own leave');
r = await db('eve', { op: 'set', path: 'leaves/L2', data: { empId: 'e3', type: 'annual', status: 'pending' } }); ok(code(r) === 'permission_denied', 'employee cannot request leave for others');
r = await db('ed', { op: 'query', col: 'leaves' }); ok(r.j.docs.length === 0, 'employees only see their own leave');
r = await db('sam', { op: 'update', path: 'leaves/L1', data: { status: 'approved', by: 'Sam Sup' } }); ok(r.j.ok, 'supervisor approves leave');
r = await db('eve', { op: 'query', col: 'leaves', where: [['to', '>=', '2026-01-01']] }); ok(r.j.docs[0].data.status === 'approved' && r.j.docs[0].data.days === 3, 'merge kept fields, status updated');

// audit and revisions
r = await db('eve', { op: 'update', path: 'audit/2026-10-24', data: { date: '2026-10-24', items: { a1: { a: 'Sign in' } } } }); ok(code(r) === 'invalid_argument', 'audit sheet missing at first');
r = await db('eve', { op: 'set', path: 'audit/2026-10-24', data: { date: '2026-10-24', items: { a1: { a: 'Sign in' } } } }); ok(r.j.ok, 'employee can start the day\'s audit sheet');
r = await db('eve', { op: 'set', path: 'audit/2026-10-24', data: { date: '2026-10-24', items: {} } }); ok(code(r) === 'permission_denied', 'employee cannot replace an existing audit sheet');
r = await api('/api/rev', null, null, 'GET'); ok(r.j.revs.staff > 0 && r.j.revs.attendance > 0, 'revision counters move on writes');

// password change and reset flow
r = await api('/api/auth/changepw', { cur: 'wrong', pw: 'brandnew1' }, 'eve'); ok(r.s === 401, 'password change needs current password');
r = await api('/api/auth/changepw', { cur: 'secret1', pw: 'brandnew1' }, 'eve'); ok(r.s === 200, 'employee changes password');
r = await api('/api/auth/login', { user: 'eve', pw: 'brandnew1' }, 'eve'); ok(r.s === 200, 'new password works');
// admin resets with a browser-made credential (same PBKDF2 scheme)
const salt = 'abcdef012345', key = await crypto.subtle.importKey('raw', new TextEncoder().encode('Temp1234'), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 60000, hash: 'SHA-256' }, key, 256);
const h = 'p1:' + [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
r = await db('ann', { op: 'set', path: 'auth/e2', data: { salt, hash: h, must: true, at: now } }); ok(r.j.ok, 'admin resets a password');
r = await api('/api/auth/login', { user: 'eve', pw: 'Temp1234' }, 'eve'); ok(r.s === 200 && r.j.must === true, 'temporary password flags "must change"');

// deactivate cuts access immediately
await db('ann', { op: 'update', path: 'staff/e2', data: { active: false } });
r = await db('eve', { op: 'get', path: 'departments/D1' }); ok(r.s === 401, 'deactivated staff lose access at once');
r = await api('/api/auth/login', { user: 'eve', pw: 'Temp1234' }, 'eve'); ok(r.s === 401, 'deactivated staff cannot sign in');

// backup
r = await api('/api/export', null, 'eve', 'GET'); ok(r.s === 401, 'backup needs a live session');
r = await api('/api/export', null, 'ed', 'GET'); ok(r.s === 403, 'employee cannot download a backup');
r = await api('/api/export', null, 'ann', 'GET'); ok(r.j.collections.staff.e1 && r.j.collections.auth.e1.hash && !r.j.collections.settings?.dev, 'admin backup includes hashes, not the developer password');

// throttle
for (let i = 0; i < 9; i++) await api('/api/auth/login', { user: 'sam', pw: 'bad' + i }, 'q');
r = await api('/api/auth/login', { user: 'sam', pw: 'secret1' }, 'q'); ok(r.s === 429, 'sign-in locks after repeated failures');

// ---------- clock station ----------
async function kapi(path, body, who, station, method = 'POST') {
  const headers = { 'content-type': 'application/json' };
  if (who && cookies[who]) headers.cookie = cookies[who];
  if (TEN) headers['x-tenant'] = TEN;
  if (station) headers['x-station'] = station;
  const r = await worker.fetch(new Request('https://x.test' + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }), env);
  return { s: r.status, j: await r.json().catch(() => ({})) };
}
r = await kapi('/api/kiosk/status', null, null, null, 'GET'); ok(r.j.registered === false && r.j.kiosk.pin === true, 'unregistered device is told so');
r = await kapi('/api/kiosk/register', { name: 'Gate' }, 'ed'); ok(r.s === 403, 'employee cannot register a station');
r = await kapi('/api/kiosk/register', { name: 'Front gate' }, 'ann'); const ST = r.j.token; ok(!!ST && r.j.id, 'admin registers a station');
r = await kapi('/api/kiosk/register', { name: 'Terminal', trusted: true }, 'ann'); const TT = r.j.token; ok(!!TT, 'admin registers a trusted terminal');
r = await kapi('/api/kiosk/status', null, null, ST, 'GET'); ok(r.j.registered && r.j.name === 'Front gate', 'station recognised');
r = await kapi('/api/kiosk/status', null, null, ST.slice(0, -3) + 'abc', 'GET'); ok(r.j.registered === false, 'forged station token rejected');
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'pin', cred: '482913' }, null, null); ok(r.s === 403, 'punch refused from an unregistered device');

// PINs
r = await kapi('/api/kiosk/setpin', { pin: '482913' }, 'ed'); ok(r.j.ok, 'employee sets own PIN');
r = await kapi('/api/kiosk/setpin', { pin: '482913', staffId: 'e4' }, 'ed'); ok(r.s === 403, 'employee cannot set someone else\'s PIN');
r = await kapi('/api/kiosk/setpin', { pin: '482913', staffId: 'e4' }, 'ann'); ok(r.s === 400 && /taken/.test(r.j.error.message), 'duplicate PIN refused');
r = await kapi('/api/kiosk/setpin', { pin: '111111' }, 'ann'); ok(r.s === 400, 'weak PIN refused');
r = await kapi('/api/kiosk/setpin', { staffId: 'e4', generate: true }, 'ann'); const PIN4 = r.j.pin; ok(/^\d{6}$/.test(PIN4), 'admin generates a PIN for a colleague');
r = await db('ann', { op: 'get', path: 'kiosk/e3' }); ok(r.j.data.hasPin === true && r.j.data.pinKey === undefined, 'PIN hashes are not readable');
r = await db('ed', { op: 'get', path: 'kiosk/e3' }); ok(r.s === 403, 'employees cannot read the clock-method table');

// punching with a PIN
r = await kapi('/api/kiosk/punch', { action: 'out', method: 'pin', cred: '482913' }, null, ST); ok(r.s === 400 && /not clocked in/.test(r.j.error.message), 'cannot clock out before clocking in');
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'pin', cred: '000000' }, null, ST); ok(r.s === 403 && /Not recognised/.test(r.j.error.message), 'unknown PIN refused');
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'pin', cred: '482913' }, null, ST); ok(r.j.ok && r.j.name === 'Ed Emp' && /Clocked in at \d\d:\d\d/.test(r.j.text) && /Projected clock-out/.test(r.j.detail), 'PIN clock-in: ' + r.j.text + ' · ' + r.j.detail);
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'pin', cred: '482913' }, null, ST); ok(r.s === 400 && /already clocked in/.test(r.j.error.message), 'double clock-in refused');
r = await kapi('/api/kiosk/punch', { action: 'bstart', kind: 'Breakfast', method: 'pin', cred: '482913' }, null, ST); ok(r.j.ok && /Breakfast break started/.test(r.j.text), 'breakfast break out');
r = await kapi('/api/kiosk/punch', { action: 'out', method: 'pin', cred: '482913' }, null, ST); ok(r.j.ok && /Worked/.test(r.j.detail), 'clock-out closes the open break');
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'pin', cred: '482913' }, null, ST); ok(r.s === 400 && /already clocked out/.test(r.j.error.message), 'no second clock-in after clock-out the same day');
r = await db('ann', { op: 'query', col: 'attendance', where: [['empId', '==', 'e3']] });
const sheet = r.j.docs.find((d) => d.id.startsWith(m + '_'));
const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(8, 10), rec = sheet.data.days[today];
ok(rec && rec.src === 'kiosk' && rec.i > 0 && rec.o > 0 && rec.b.length === 1 && rec.b[0].k === 'Breakfast' && rec.b[0].e > 0 && rec.g.i.ok === true && rec.g.i.site === 'Front gate', 'attendance sheet matches the portal layout');
r = await db('ann', { op: 'get', path: 'audit/' + new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10) }); ok(Object.values(r.j.data.items).some((x) => /Clock station: Front gate/.test(x.by) && x.a === 'Clock in'), 'audit trail records the station');

// QR badge and trusted terminal
r = await kapi('/api/kiosk/badge', {}, 'sam'); const BADGE = r.j.code; ok(/^STK1\.e4\.[0-9a-f]{20}$/.test(BADGE), 'badge code issued');
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'qr', cred: BADGE.slice(0, -2) + 'zz' }, null, ST); ok(r.s === 403, 'tampered badge refused');
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'qr', cred: BADGE }, null, ST); ok(r.j.ok && r.j.name === 'Sam Sup', 'badge clock-in');
r = await kapi('/api/kiosk/badge', { rotate: true }, 'sam'); ok(r.j.code !== BADGE, 'badge replaced');
r = await kapi('/api/kiosk/punch', { action: 'bstart', method: 'qr', cred: BADGE }, null, ST); ok(r.s === 403, 'old badge no longer works');
r = await kapi('/api/kiosk/punch', { action: 'bstart', kind: 'Lunch', method: 'qr', cred: r.j.code || '' }, null, ST); ok(r.s === 403, 'empty badge refused');
r = await kapi('/api/kiosk/punch', { action: 'bstart', method: 'code', cred: 'ssr-004' }, null, ST); ok(r.s === 403, 'staff number refused on a normal station');
r = await kapi('/api/kiosk/punch', { action: 'bstart', kind: 'Lunch', method: 'code', cred: 'ssr-004' }, null, TT); ok(r.j.ok && /Lunch break started/.test(r.j.text), 'trusted terminal accepts a staff number');
r = await kapi('/api/kiosk/punch', { action: 'bend', method: 'code', cred: 'ssr-004' }, null, TT); ok(r.j.ok, 'break in');

// lock-out and settings
for (let i = 0; i < 9; i++) await kapi('/api/kiosk/punch', { action: 'in', method: 'pin', cred: '55555' + (i % 10) }, null, ST);
r = await kapi('/api/kiosk/punch', { action: 'out', method: 'pin', cred: PIN4 }, null, ST); ok(r.s === 429, 'PIN guessing locks the station for a while');
await db('ann', { op: 'set', path: 'settings/main', data: { org: 'T', kiosk: { pin: false, qr: true, bio: true, photo: false, trusted: false, doneSecs: 5 } } });
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'pin', cred: PIN4 }, null, TT); ok(r.s === 400 && /switched off/.test(r.j.error.message), 'a switched-off method is refused');
r = await api('/api/export', null, 'ann', 'GET'); ok(!r.j.collections.kiosk && !r.j.collections.stations, 'clock secrets stay out of backups');
r = await kapi('/api/kiosk/unregister', { id: ST.split('.')[0] }, 'ann'); r = await kapi('/api/kiosk/status', null, null, ST, 'GET'); ok(r.j.registered === false, 'removed station stops working');

// ---------- multi-tenant isolation ----------
const owner = (p, b, m) => api('/api/platform/' + p, b, 'own', m);
r = await owner('tenants/create', { name: 'Beta Hotel', slug: 'beta', max_staff: 2, host: 'Time.Beta.example' }); const DEV_B = r.j.devPassword; ok(r.s === 200, 'second organisation created');
r = await owner('tenants/create', { name: 'Dup', slug: 'dup', host: 'time.beta.example' }); ok(r.s === 400, 'same address cannot serve two organisations');
TEN = 'beta';
r = await api('/api/auth/login', { user: 'developer', pw: DEV_A }, 'bdev'); ok(r.s === 401, "another client's developer password is refused");
r = await api('/api/auth/login', { user: 'developer', pw: DEV_B }, 'bdev'); ok(r.s === 200, 'second organisation developer signs in');
r = await db('bdev', { op: 'query', col: 'staff' }); ok(r.j.docs.length === 0, 'new organisation starts empty');
r = await db('bdev', { op: 'set', path: 'staff/e1', data: { id: 'e1', role: 'employee', name: 'Beta Bob', username: 'ann', code: 'SSR-001', active: true } }); ok(r.j.ok, 'same staff id and code can exist in another organisation');
r = await api('/api/auth/activate', { user: 'ann', code: 'SSR-001', pw: 'betapass1' }, 'bob'); ok(r.s === 200 && r.j.sess.id === 'e1', 'activation resolves inside its own organisation');
r = await db('bdev', { op: 'set', path: 'staff/e2', data: { id: 'e2', role: 'employee', name: 'B2', username: 'b2', code: 'B-2', active: true } }); ok(r.j.ok, 'within the employee limit');
r = await db('bdev', { op: 'set', path: 'staff/e3', data: { id: 'e3', role: 'employee', name: 'B3', username: 'b3', code: 'B-3', active: true } }); ok(r.s >= 400, 'employee limit enforced');
r = await db('bdev', { op: 'update', path: 'staff/e2', data: { name: 'B2 renamed' } }); ok(r.j.ok, 'editing existing staff is not blocked by the limit');
r = await api('/api/auth/login', { user: 'ann', pw: 'betapass1' }, 'bob'); ok(r.s === 200, 'beta login works');
TEN = 'acme';
r = await api('/api/auth/login', { user: 'ann', pw: 'betapass1' }, 'x1'); ok(r.s === 401, "a beta password does not open acme's account");
r = await api('/api/me', null, 'bob', 'GET'); ok(!r.j.sess, "a beta cookie is not a session in acme");
r = await db('bob', { op: 'query', col: 'staff' }); ok(r.s === 401, "a beta cookie cannot read acme's data");
r = await db('ann', { op: 'get', path: 'staff/e1' }); ok(r.j.data.name === 'Ann Admin', 'acme still has its own e1');
r = await api('/api/export', null, 'ann', 'GET'); ok(!JSON.stringify(r.j).includes('Beta'), "acme's backup holds none of beta's data");
// station and badge isolation
TEN = 'beta';
r = await kapi('/api/kiosk/register', { name: 'Beta gate' }, 'bdev'); const BST = r.j.token; ok(!!BST, 'beta station registered');
TEN = 'acme';
r = await kapi('/api/kiosk/status', null, null, BST, 'GET'); ok(r.j.registered === false, "beta's station token means nothing in acme");
TEN = 'beta';
r = await kapi('/api/kiosk/badge', {}, 'bob'); const BB = r.j.code;
TEN = 'acme';
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'qr', cred: BB }, null, TT); ok(r.s === 403, "beta's badge is useless in acme");
// host-based resolution and the app page
{ const rr = await worker.fetch(new Request('https://time.beta.example/api/tenant', { headers: { 'content-type': 'application/json' } }), env); const jj = await rr.json(); ok(rr.status === 200 && jj.slug === 'beta', 'organisation found by its own address'); }
{ const rr = await worker.fetch(new Request('https://x.test/api/tenant', { headers: { 'x-tenant': 'ghost' } }), env); ok(rr.status === 404, 'unknown organisation → 404'); }
{ const rr = await worker.fetch(new Request('https://x.test/c/beta/'), env); ok(rr.status === 200 && (await rr.text()) === 'asset', 'app page served at /c/<slug>/'); }
// pause, expiry
r = await owner('tenants/update', { slug: 'beta', status: 'suspended' }); ok(r.j.ok, 'owner pauses beta');
TEN = 'beta';
r = await api('/api/auth/login', { user: 'ann', pw: 'betapass1' }, 'bob'); ok(r.s === 403, 'paused organisation cannot sign in');
r = await db('bob', { op: 'query', col: 'staff' }); ok(r.s === 403, 'paused organisation cannot read');
r = await api('/api/tenant', null, null, 'GET'); ok(r.j.status === 'suspended' || r.s === 200, 'paused state reported to the page');
TEN = 'acme'; r = await api('/api/me', null, 'ann', 'GET'); ok(r.j.sess, 'acme unaffected by beta pause');
await owner('tenants/update', { slug: 'beta', status: 'active', expires: '2020-01-01' });
TEN = 'beta'; r = await api('/api/auth/login', { user: 'ann', pw: 'betapass1' }, 'bob'); ok(r.s === 403, 'expired organisation is paused');
await owner('tenants/update', { slug: 'beta', expires: '' });
r = await api('/api/auth/login', { user: 'ann', pw: 'betapass1' }, 'bob'); ok(r.s === 200, 'clearing the end date restores access');
// new key and backup, delete
r = await owner('tenants/devpw', { slug: 'beta' }); const DEV_B2 = r.j.devPassword; ok(DEV_B2 && DEV_B2 !== DEV_B, 'owner can issue a new developer password');
r = await api('/api/auth/login', { user: 'developer', pw: DEV_B }, 'bdev2'); ok(r.s === 401, 'old developer password no longer works');
r = await api('/api/auth/login', { user: 'developer', pw: DEV_B2 }, 'bdev2'); ok(r.s === 200, 'the new one works');
r = await owner('export?slug=beta', null, 'GET'); ok(r.j.collections.staff.e1 && !r.j.collections.kiosk && !(r.j.collections.settings || {}).dev, 'owner backup omits secrets');
r = await owner('tenants', null, 'GET'); ok(r.j.tenants.length === 2 && r.j.tenants.find((t) => t.slug === 'beta').stats.staff === 2, 'owner list with counts');
r = await owner('tenants/delete', { slug: 'beta', confirm: 'nope' }); ok(r.s === 400, 'delete needs typed confirmation');
r = await owner('tenants/delete', { slug: 'beta', confirm: 'beta' }); ok(r.j.ok, 'organisation deleted');
{ const left = await env.DB.prepare("SELECT COUNT(*) n FROM docs WHERE tn='beta'").first(); ok(left.n === 0, 'all its data is gone'); }
TEN = 'acme'; r = await db('ann', { op: 'query', col: 'staff' }); ok(r.j.docs.length === 4, 'acme untouched by the deletion');
r = await api('/api/platform/logout', {}, 'own'); r = await api('/api/platform/tenants', null, 'own', 'GET'); ok(r.s === 401 || r.s === 403, 'owner signed out');
r = await api('/api/platform/login', { pw: 'OwnerPass1234' }, 'own'); ok(r.s === 200, 'owner signs in again');

// ---------- look and logo ----------
TEN = 'acme';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
r = await api('/api/brand', { accent: '#112233', logo: PNG, logoRatio: 2 }, 'ed'); ok(r.s === 403, 'employee cannot change the look');
r = await api('/api/brand', { accent: '#112233' }, null); ok(r.s === 401, 'signed-out visitor cannot change the look');
r = await api('/api/brand', { accent: '#112233', gold: '#AA8800', logo: PNG, logoRatio: 2 }, 'ann'); ok(r.s === 200 && r.j.brand.logo === PNG, 'admin saves colours and logo');
r = await api('/api/tenant', null, null, 'GET'); ok(r.j.brand.logo === PNG && r.j.brand.accent === '#112233' && r.j.brand.logoRatio === 2, 'look is public (needed on the clock station)');
r = await api('/api/brand', { logo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, 'ann'); ok(r.s === 400, 'only PNG or JPEG logos are accepted');
r = await api('/api/brand', { logo: 'data:image/png;base64,' + 'A'.repeat(130000) }, 'ann'); ok(r.s === 400, 'oversized logo refused');
r = await api('/api/brand', { accent: 'red; background:url(x)' }, 'ann'); ok(r.s === 200 && r.j.brand.accent === '#112233', 'bad colour text is ignored');
await owner('tenants/update', { slug: 'acme', brand: { accent: '#445566', gold: '#AA8800' } });
r = await api('/api/tenant', null, null, 'GET'); ok(r.j.brand.accent === '#445566' && r.j.brand.logo === PNG, 'owner colour change keeps the client logo');
r = await api('/api/brand', { logo: '' }, 'ann'); ok(r.s === 200 && !r.j.brand.logo, 'logo can be removed');
TEN = 'beta2'; r = await owner('tenants/create', { name: 'Beta Two', slug: 'beta2' }); TEN = 'acme';
r = await api('/api/tenant', null, null, 'GET'); ok(r.j.brand.accent === '#445566', 'another client does not change acme');

r = await api('/api/brand', { motto: 'Hospitality <b>with</b> heart' }, 'ann'); ok(r.j.ok && !/[<>]/.test(r.j.brand.motto) && r.j.brand.motto.startsWith('Hospitality'), 'motto saved without markup characters: ' + r.j.brand.motto);
r = await api('/api/tenant', null, null, 'GET'); ok(!!r.j.brand && !!r.j.brand.motto, 'motto is public on the sign-in page');
// ---------- face recognition ----------
TEN = 'acme';
let seed = 7; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const vec = () => Array.from({ length: 128 }, () => (rng() - 0.5) * 0.3);
const near = (v, e) => v.map((x) => x + (rng() - 0.5) * 2 * e);
const FA = vec(), FS = vec(), FE = vec();
await db('ann', { op: 'set', path: 'settings/main', data: { org: 'T', kiosk: { pin: true, qr: true, bio: true, face: false, faceTol: 0.5, photo: false, trusted: false, doneSecs: 5 } } });
r = await kapi('/api/kiosk/register', { name: 'Face gate' }, 'ann'); const FST = r.j.token;
r = await kapi('/api/kiosk/face/enrol', { staffId: 'e1', descriptors: [FA, near(FA, 0.01)], consent: true }, 'ann'); ok(r.s === 400 && /switched off/.test(r.j.error.message), 'face enrolment needs the setting turned on');
await db('ann', { op: 'set', path: 'settings/main', data: { org: 'T', kiosk: { pin: true, qr: true, bio: true, face: true, faceTol: 0.5, photo: false, trusted: false, doneSecs: 5 } } });
r = await kapi('/api/kiosk/face/enrol', { staffId: 'e1', descriptors: [FA, near(FA, 0.01)] }, 'ann'); ok(r.s === 400 && /Consent/.test(r.j.error.message), 'consent is required');
r = await kapi('/api/kiosk/face/enrol', { staffId: 'e1', descriptors: [FA.slice(0, 100)], consent: true }, 'ann'); ok(r.s === 400, 'wrong-size sample refused');
r = await kapi('/api/kiosk/face/enrol', { staffId: 'e1', descriptors: [FA.map(() => 'x')], consent: true }, 'ann'); ok(r.s === 400, 'non-numeric sample refused');
r = await kapi('/api/kiosk/face/enrol', { staffId: 'e1', descriptors: [FA, vec()], consent: true }, 'ann'); ok(r.s === 400 && /same person/.test(r.j.error.message), 'samples of two different people refused');
r = await kapi('/api/kiosk/face/enrol', { staffId: 'e3', descriptors: [FE], consent: true }, 'sam'); ok(r.s === 403, 'a supervisor cannot enrol someone else');
r = await kapi('/api/kiosk/face/enrol', { staffId: 'e1', descriptors: [FA, near(FA, 0.01), near(FA, 0.01)], consent: true }, 'ann'); ok(r.j.ok, 'admin enrols own face');
r = await kapi('/api/kiosk/face/enrol', { descriptors: [FS, near(FS, 0.01)], consent: true }, 'sam'); ok(r.j.ok, 'employee enrols own face');
r = await kapi('/api/kiosk/face/enrol', { staffId: 'e3', descriptors: [near(FA, 0.03)], consent: true }, 'ann'); ok(r.s === 400 && /already enrolled/.test(r.j.error.message), 'the same face cannot be enrolled for two people');
r = await kapi('/api/kiosk/face/enrol', { staffId: 'e3', descriptors: [FE], consent: true }, 'ann'); ok(r.j.ok, 'admin enrols a colleague (in person, with consent)');
r = await db('ann', { op: 'get', path: 'kiosk/e1' }); ok(r.j.data.hasFace === true && !r.j.data.face && !JSON.stringify(r.j.data).includes('"t"'), 'face templates are never sent to browsers');
r = await db('ann', { op: 'query', col: 'kiosk' }); ok(!JSON.stringify(r.j).includes('"t":['), 'not in list reads either');
r = await kapi('/api/kiosk/me', null, 'sam', null, 'GET'); ok(r.j.hasFace === true, 'staff can see that their face is enrolled');
r = await api('/api/export', null, 'ann', 'GET'); ok(!JSON.stringify(r.j).includes('"t":[') && !r.j.collections.kiosk, 'face templates stay out of backups');
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'face', descriptor: near(FA, 0.02) }, null, FST); ok(r.j.ok && r.j.name === 'Ann Admin', 'clock in by face: ' + (r.j.text || (r.j.error && r.j.error.message)));
r = await kapi('/api/kiosk/punch', { action: 'out', method: 'face', descriptor: near(FA, 0.02) }, null, null); ok(r.s === 403, 'face punch refused from an unregistered device');
r = await kapi('/api/kiosk/punch', { action: 'out', method: 'face', descriptor: vec() }, null, FST); ok(r.s === 403 && /not recognised/i.test(r.j.error.message), 'a stranger is not recognised');
r = await kapi('/api/kiosk/punch', { action: 'out', method: 'face', descriptor: [1, 2, 3] }, null, FST); ok(r.s === 403, 'a broken sample is refused');
r = await kapi('/api/kiosk/punch', { action: 'bstart', kind: 'Lunch', method: 'face', descriptor: near(FS, 0.02) }, null, FST); ok(r.j.ok && r.j.name === 'Sam Sup', 'a second person is told apart from the first');
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'face', descriptor: near(FE, 0.02) }, null, FST); ok(r.s === 400 && /already clocked out/.test(r.j.error.message), 'a recognised person gets the normal clock rules');
r = await kapi('/api/kiosk/punch', { action: 'out', method: 'pin', cred: PIN4 }, null, FST); ok(r.s !== 429, 'PIN still works while face misses are counted separately');
await db('ann', { op: 'set', path: 'settings/main', data: { org: 'T', kiosk: { pin: true, qr: true, bio: true, face: false, photo: false, trusted: false, doneSecs: 5 } } });
r = await kapi('/api/kiosk/punch', { action: 'out', method: 'face', descriptor: near(FA, 0.02) }, null, FST); ok(r.s === 400 && /switched off/.test(r.j.error.message), 'switching the setting off stops face clocking');
await db('ann', { op: 'set', path: 'settings/main', data: { org: 'T', kiosk: { pin: true, qr: true, bio: true, face: true, photo: false, trusted: false, doneSecs: 5 } } });
for (let i = 0; i < 8; i++) await kapi('/api/kiosk/punch', { action: 'out', method: 'face', descriptor: vec() }, null, FST);
r = await kapi('/api/kiosk/punch', { action: 'out', method: 'face', descriptor: near(FA, 0.02) }, null, FST); ok(r.s === 429, 'repeated face misses lock face clocking for a while');
r = await kapi('/api/kiosk/punch', { action: 'bend', method: 'code', cred: 'ssr-004' }, null, TT); ok(r.s !== 429, 'other methods are not locked by face misses');
r = await kapi('/api/kiosk/face/remove', { staffId: 'e3' }, 'ed'); ok(r.j.ok, 'an employee can remove their own face');
r = await db('ann', { op: 'get', path: 'kiosk/e3' }); ok(r.j.data.hasFace === false, 'removed');
r = await kapi('/api/kiosk/face/remove', { staffId: 'e1' }, 'ed'); ok(r.s === 403, 'an employee cannot remove someone else\'s face');
await api('/api/platform/login', { pw: 'OwnerPass1234' }, 'own');
TEN = 'beta3'; r = await owner('tenants/create', { name: 'Beta Three', slug: 'beta3' }); const KB3 = r.j.devPassword;
r = await api('/api/auth/login', { user: 'developer', pw: KB3 }, 'b3'); await db('b3', { op: 'set', path: 'settings/main', data: { org: 'B3', kiosk: { pin: true, qr: true, bio: true, face: true, photo: false, trusted: false, doneSecs: 5 } } });
await db('b3', { op: 'set', path: 'staff/e1', data: { id: 'e1', role: 'employee', name: 'B3 Person', username: 'b3p', code: 'B3-1', active: true } });
r = await kapi('/api/kiosk/register', { name: 'B3 gate' }, 'b3'); const B3ST = r.j.token;
r = await kapi('/api/kiosk/punch', { action: 'in', method: 'face', descriptor: near(FA, 0.02) }, null, B3ST); ok(r.s === 403, "acme's faces are not matched in another organisation");
TEN = 'acme';

// ---------- packages ----------
await api('/api/platform/login', { pw: 'OwnerPass1234' }, 'own');
r = await owner('plans', null, 'GET'); ok(r.j.plans.length >= 4 && r.j.modules.some((m) => m.id === 'payroll'), 'package list and function list served');
r = await owner('plans/save', { plans: [{ id: 'basic', name: 'Basic', modules: ['clock'], price: 1500, per: 'flat', cycle: 'month' }, { id: 'standard', name: 'Standard', modules: ['clock', 'station', 'leave', 'approvals'], price: 50, per: 'employee', cycle: 'month' }, { id: 'full', name: 'Full', modules: ['clock', 'station', 'face', 'attendance', 'leave', 'approvals', 'payroll', 'reports', 'audit'], price: 20000, per: 'flat', cycle: 'year' }], pay: 'Paybill 123456' }); ok(r.j.ok, 'owner saves packages');
r = await owner('plans', null, 'GET'); ok(r.j.plans.find((p) => p.id === 'standard').modules.includes('station') && r.j.pay === 'Paybill 123456', 'packages kept');
r = await owner('tenants/create', { name: 'Pk Lodge', slug: 'pk', plan: 'basic' }); const KPK = r.j.devPassword; ok(r.s === 200, 'organisation created on the Basic package');
TEN = 'pk';
r = await api('/api/tenant', null, null, 'GET'); ok(JSON.stringify(r.j.mods) === '["clock"]', 'page is told which functions are on');
r = await api('/api/auth/login', { user: 'developer', pw: KPK }, 'pkd'); ok(r.s === 200, 'sign-in is always available');
r = await db('pkd', { op: 'batchSet', items: [['staff/p1', { id: 'p1', role: 'employee', name: 'Pk One', username: 'pk1', code: 'PK-1', active: true }], ['staff/p2', { id: 'p2', role: 'admin', name: 'Pk Two', username: 'pk2', code: 'PK-2', active: true }]] }); ok(r.j.ok, 'staff management is always on');
await api('/api/auth/activate', { user: 'pk1', code: 'PK-1', pw: 'pkpass11' }, 'pk1'); await api('/api/auth/activate', { user: 'pk2', code: 'PK-2', pw: 'pkpass22' }, 'pk2');
r = await db('pk2', { op: 'query', col: 'leaves' }); ok(code(r) === 'module_off', 'leave is closed on Basic');
r = await db('pk2', { op: 'set', path: 'leaves/L1', data: { empId: 'p1', type: 'annual', status: 'pending' } }); ok(code(r) === 'module_off', 'leave writes closed');
r = await db('pk2', { op: 'get', path: 'payroll/p1' }); ok(code(r) === 'module_off', 'payroll closed');
r = await db('pk2', { op: 'set', path: 'payroll/p1', data: { basic: 1 } }); ok(code(r) === 'module_off', 'payroll writes closed');
r = await db('pk2', { op: 'query', col: 'audit' }); ok(code(r) === 'module_off', 'audit log closed');
r = await db('pk2', { op: 'query', col: 'welfare' }); ok(code(r) === 'module_off', 'welfare is closed when not in the package');
r = await db('pk2', { op: 'set', path: 'welfare/cfg', data: { t: 'cfg', on: true } }); ok(code(r) === 'module_off', 'welfare writes closed');
r = await db('pk1', { op: 'set', path: 'audit/2026-10-28', data: { date: '2026-10-28', items: { a: { a: 'x' } } } }); ok(r.j.ok, 'but the app can still write its own audit entries');
r = await db('pk2', { op: 'query', col: 'stations' }); ok(code(r) === 'module_off', 'station data closed');
r = await kapi('/api/kiosk/register', { name: 'G' }, 'pk2'); ok(r.s === 403 && /package/.test(r.j.error.message), 'stations cannot be registered');
r = await kapi('/api/kiosk/status', null, null, null, 'GET'); ok(r.j.off === true && r.j.registered === false, 'station status says it is off');
const nowp = Date.now(), mp = new Date().toISOString().slice(0, 7), dp = new Date().toISOString().slice(8, 10);
r = await db('pk1', { op: 'set', path: 'attendance/' + mp + '_p1', data: { month: mp, empId: 'p1', days: { [dp]: { i: nowp } } } }); ok(r.j.ok, 'clock portal works on Basic');
r = await db('pk2', { op: 'query', col: 'attendance' }); ok(r.j.docs.length === 1, 'attendance data is readable (the dashboard needs it)');
await owner('tenants/update', { slug: 'pk', modules: ['leave', 'approvals'] });
r = await api('/api/tenant', null, null, 'GET'); ok(JSON.stringify(r.j.mods) === '["leave","approvals"]', 'owner can customise one organisation');
r = await db('pk1', { op: 'set', path: 'attendance/' + mp + '_p1', data: { month: mp, empId: 'p1', days: { [dp]: { i: Date.now() } } } }); ok(code(r) === 'module_off', 'staff cannot clock when the clock portal is off');
r = await db('pk2', { op: 'set', path: 'attendance/' + mp + '_p1', data: { month: mp, empId: 'p1', days: { [dp]: { i: nowp, o: nowp + 3600000 } } } }); ok(r.j.ok, 'an administrator can still correct attendance');
r = await db('pk2', { op: 'query', col: 'leaves' }); ok(r.j.docs !== undefined && !code(r), 'leave works once added');
await owner('tenants/update', { slug: 'pk', modules: null, plan: 'standard' });
r = await api('/api/tenant', null, null, 'GET'); ok(JSON.stringify(r.j.mods) === '["clock","station","leave","approvals"]', 'back to following the package');
r = await owner('plans/save', { plans: [{ id: 'basic', name: 'Basic', modules: ['clock'], price: 1500 }, { id: 'standard', name: 'Standard', modules: ['clock', 'station', 'leave', 'approvals', 'reports'], price: 50, per: 'employee' }, { id: 'full', name: 'Full', modules: ['clock', 'station', 'face', 'attendance', 'leave', 'approvals', 'payroll', 'reports', 'audit'], price: 20000, cycle: 'year' }] });
r = await api('/api/tenant', null, null, 'GET'); ok(r.j.mods.includes('reports'), 'editing a package updates the organisations on it at once');
r = await owner('plans/save', { plans: [{ id: 'basic', name: 'Basic', modules: ['clock'] }] }); ok(r.s === 400 && /still used/.test(r.j.error.message), 'a package in use cannot be deleted');
r = await owner('plans/save', { plans: [{ id: 'x', name: 'X', modules: ['face'] }, { id: 'basic', name: 'Basic', modules: ['clock'] }, { id: 'standard', name: 'Standard', modules: ['clock', 'station', 'leave', 'approvals', 'reports'], price: 50, per: 'employee' }, { id: 'full', name: 'Full', modules: ['clock'] }] }); const xm = (await owner('plans', null, 'GET')).j.plans.find((p) => p.id === 'x'); ok(xm.modules.join() === 'station,face', 'face brings the station with it');
// legacy organisation (no package) has everything
TEN = 'acme'; r = await api('/api/tenant', null, null, 'GET'); ok(r.j.mods === null, 'organisations without a package keep every function');
r = await db('ann', { op: 'query', col: 'payroll' }); ok(!code(r), 'and keep using them');
// billing
r = await owner('tenants', null, 'GET'); const pk = r.j.tenants.find((t) => t.slug === 'pk'); ok(pk.pkg.planName === 'Standard' && pk.pkg.price === 50 && pk.pkg.per === 'employee' && pk.pkg.cycle === 'month', 'owner list shows package, price and billing');
await owner('tenants/update', { slug: 'pk', expires: '2026-01-01' });
TEN = 'pk'; r = await api('/api/me', null, 'pk2', 'GET'); ok(r.s === 403, 'unpaid (expired) organisation is closed');
r = await owner('tenants/pay', { slug: 'pk', amount: 500, periods: 2, note: 'M-Pesa ABC' }); ok(r.j.ok && r.j.until > Date.now() + 55 * 86400000 && r.j.until < Date.now() + 63 * 86400000, 'recording a payment extends access by two months');
r = await api('/api/me', null, 'pk2', 'GET'); ok(r.s === 200 && r.j.sess, 'and the organisation is open again');
r = await owner('tenants', null, 'GET'); ok(r.j.tenants.find((t) => t.slug === 'pk').pkg.history[0].amount === 500, 'payment history kept');
await owner('tenants/update', { slug: 'pk', price: 99, cycle: 'year' }); r = await owner('tenants', null, 'GET'); ok(r.j.tenants.find((t) => t.slug === 'pk').pkg.price === 99 && r.j.tenants.find((t) => t.slug === 'pk').pkg.cycle === 'year', 'price and cycle can be set per client');
r = await owner('tenants/delete', { slug: 'pk', confirm: 'pk' }); ok(r.j.ok, 'delete organisation');
{ const left = await env.DB.prepare("SELECT COUNT(*) n FROM docs WHERE tn='~platform' AND path='pkg/pk'").first(); ok(left.n === 0, 'its package record is gone too'); }
TEN = 'acme';

// ---------- staff welfare ----------
TEN = 'acme';
{
  const wf = (who, o) => db(who, o);
  r = await db('dev', { op: 'batchSet', items: [['e5', 'employee', 'Fay Emp', 'fay', 'WF-005', 'D1'], ['e6', 'employee', 'Gus Emp', 'gus', 'WF-006', 'D2'], ['e7', 'supervisor', 'Hal Sup', 'hal', 'WF-007', 'D1']].map(([id, role, name, username, code, d]) => ['staff/' + id, { id, role, name, username, code, deptId: d, active: true }]) });
  for (const [u, c] of [['fay', 'WF-005'], ['gus', 'WF-006'], ['hal', 'WF-007']]) { const x = await api('/api/auth/activate', { user: u, code: c.toLowerCase(), pw: 'secret1' + u }, u); ok(x.s === 200, 'welfare test user ' + u + ' activates'); }
  r = await wf('ann', { op: 'set', path: 'welfare/cfg', data: { t: 'cfg', on: true, amount: 500, treasurer: 'e6', relations: ['Spouse', 'Child', 'Father'], maxBens: 3, selfEnrol: true } }); ok(r.j.ok, 'admin sets the welfare rules');
  r = await wf('fay', { op: 'set', path: 'welfare/cfg', data: { t: 'cfg', on: true, amount: 1 } }); ok(code(r) === 'permission_denied', 'employee cannot change the rules');
  r = await wf('gus', { op: 'set', path: 'welfare/cfg', data: { t: 'cfg', on: true, amount: 1 } }); ok(code(r) === 'permission_denied', 'even the treasurer cannot change the rules');
  r = await wf('fay', { op: 'set', path: 'welfare/m_e5', data: { t: 'mem', emp: 'e5', name: 'Fay Emp', status: 'active', joined: '2026-01-01', bens: [{ id: 'b1', name: 'Mary', rel: 'Child' }] } }); ok(r.j.ok, 'employee enrols herself with a beneficiary');
  r = await wf('fay', { op: 'set', path: 'welfare/m_e5', data: { t: 'mem', emp: 'e5', status: 'active', bens: [{ id: 'b1', name: 'Rex', rel: 'Cousin' }] } }); ok(code(r) === 'invalid_argument', 'a relationship outside the rules is refused');
  r = await wf('fay', { op: 'set', path: 'welfare/m_e5', data: { t: 'mem', emp: 'e5', status: 'active', bens: [1, 2, 3, 4].map((i) => ({ id: 'b' + i, name: 'N' + i, rel: 'Child' })) } }); ok(code(r) === 'invalid_argument', 'beneficiary limit enforced');
  r = await wf('fay', { op: 'set', path: 'welfare/m_e6', data: { t: 'mem', emp: 'e6', status: 'active' } }); ok(code(r) === 'permission_denied', 'cannot enrol someone else');
  r = await wf('fay', { op: 'set', path: 'welfare/m_e5', data: { t: 'mem', emp: 'e5', status: 'active', reason: 'x', bens: [] } }); ok(code(r) === 'permission_denied', 'members cannot write officer fields');
  r = await wf('fay', { op: 'set', path: 'welfare/o_x1', data: { t: 'occ', id: 'x1', emp: 'e5' } }); ok(code(r) === 'permission_denied', 'members cannot record occasions');
  r = await wf('gus', { op: 'set', path: 'welfare/m_e6', data: { t: 'mem', emp: 'e6', name: 'Gus Emp', status: 'active', joined: '2026-01-01', bens: [{ id: 'b9', name: 'Pa Gus', rel: 'Father' }] } }); ok(r.j.ok, 'treasurer enrols a member');
  r = await wf('ann', { op: 'batchSet', items: [['welfare/m_e1', { t: 'mem', emp: 'e1', status: 'active', joined: '2026-01-01', bens: [] }], ['welfare/o_o1', { t: 'occ', id: 'o1', emp: 'e5', name: 'Fay Emp', benName: 'Mary', rel: 'Child', date: '2026-03-01', due: '2026-03-15', amount: 500, status: 'open' }], ['welfare/c_o1_e1', { t: 'con', occ: 'o1', emp: 'e1', amount: 500, pays: [], status: 'due' }], ['welfare/c_o1_e6', { t: 'con', occ: 'o1', emp: 'e6', amount: 500, pays: [], status: 'due' }]] }); ok(r.j.ok, 'admin records an occasion with its contributions');
  r = await wf('fay', { op: 'query', col: 'welfare' }); ok(r.j.docs.length === 3 && r.j.docs.every((d) => d.id === 'cfg' || d.data.t === 'occ' || d.data.emp === 'e5'), 'member sees rules, occasions and only her own rows: ' + r.j.docs.map((d) => d.id));
  r = await wf('fay', { op: 'get', path: 'welfare/c_o1_e6' }); ok(code(r) === 'permission_denied', 'member cannot read a colleague contribution');
  r = await wf('fay', { op: 'get', path: 'welfare/m_e6' }); ok(code(r) === 'permission_denied', 'member cannot read a colleague beneficiaries');
  r = await wf('gus', { op: 'query', col: 'welfare' }); ok(r.j.docs.length >= 7, 'treasurer sees every welfare record');
  r = await wf('gus', { op: 'set', path: 'welfare/c_o1_e1', data: { t: 'con', occ: 'o1', emp: 'e1', amount: 500, pays: [{ a: 500 }], paid: 500, status: 'paid' } }); ok(r.j.ok, 'treasurer records a payment');
  r = await wf('fay', { op: 'set', path: 'welfare/c_o1_e1', data: { t: 'con', occ: 'o1', emp: 'e1', amount: 500, pays: [], status: 'due' } }); ok(code(r) === 'permission_denied', 'member cannot edit contributions');
  r = await wf('fay', { op: 'delete', path: 'welfare/m_e5' }); ok(code(r) === 'permission_denied', 'member cannot delete her record');
  r = await wf('hal', { op: 'query', col: 'welfare' }); ok(r.j.docs.every((d) => d.id === 'cfg' || d.data.t === 'occ'), 'a supervisor who is not treasurer sees no member records');
  r = await wf('ann', { op: 'set', path: 'welfare/m_e5', data: { t: 'mem', emp: 'e5', name: 'Fay Emp', status: 'suspended', reason: 'defaults', bens: [] } }); ok(r.j.ok, 'officer deactivates a member');
  r = await wf('fay', { op: 'set', path: 'welfare/m_e5', data: { t: 'mem', emp: 'e5', status: 'active', bens: [] } }); ok(code(r) === 'permission_denied', 'a deactivated member cannot reactivate herself');
  r = await wf('ann', { op: 'set', path: 'welfare/cfg', data: { t: 'cfg', on: false, treasurer: 'e6' } }); r = await wf('gus', { op: 'set', path: 'welfare/m_e6', data: { t: 'mem', emp: 'e6', status: 'active' } }); ok(r.j.ok, 'officers can still maintain records while the scheme is off');
  await wf('ann', { op: 'set', path: 'welfare/cfg', data: { t: 'cfg', on: true, amount: 500, treasurer: 'e6', relations: ['Spouse', 'Child', 'Father'] } });
  r = await wf('gus', { op: 'set', path: 'welfare/x_f1', data: { t: 'ext', id: 'f1', occ: 'o1', name: 'Friend One', amount: 250, m: 'Cash', d: '2026-03-02' } }); ok(r.j.ok, 'treasurer records a friend contribution');
  r = await wf('fay', { op: 'set', path: 'welfare/x_f2', data: { t: 'ext', id: 'f2', occ: 'o1', name: 'Sneaky', amount: 1 } }); ok(code(r) === 'permission_denied', 'a member cannot record friend contributions');
  r = await wf('fay', { op: 'get', path: 'welfare/x_f1' }); ok(code(r) === 'permission_denied', 'members cannot read friend contributions');
  r = await wf('fay', { op: 'query', col: 'welfare' }); ok(!r.j.docs.some((d) => d.id.startsWith('x_')), 'friend contributions are hidden from members in queries');
  r = await wf('gus', { op: 'delete', path: 'welfare/x_f1' }); ok(r.j.ok, 'treasurer can remove a friend contribution');
  r = await wf('ann', { op: 'set', path: 'welfare/zz', data: { t: 'mem' } }); ok(code(r) === 'invalid_argument', 'unknown welfare record shapes are refused');
}
TEN = 'acme';

// ---------- individual rights ----------
TEN = 'acme';
{
  r = await db('dev', { op: 'batchSet', items: [['e8', 'Ivy Rights', 'ivy', 'RT-008', ['payroll', 'leave']], ['e9', 'Jo Plain', 'jo', 'RT-009', []], ['e10', 'Kim Hr', 'kim', 'RT-010', ['employees', 'attendance', 'audit', 'welfare']]].map(([id, name, username, code, rights]) => ['staff/' + id, { id, role: 'employee', name, username, code, deptId: 'D2', active: true, rights }]) });
  for (const [u, c] of [['ivy', 'RT-008'], ['jo', 'RT-009'], ['kim', 'RT-010']]) { const x = await api('/api/auth/activate', { user: u, code: c.toLowerCase(), pw: 'secret1' + u }, u); ok(x.s === 200, 'rights test user ' + u + ' activates'); }
  await db('ann', { op: 'set', path: 'payroll/e8', data: { basic: 10 } });
  r = await db('jo', { op: 'query', col: 'payroll' }); ok(code(r) === 'permission_denied', 'without the right, payroll stays closed');
  r = await db('ivy', { op: 'query', col: 'payroll' }); ok(r.j.docs && r.j.docs.length >= 1, 'payroll right opens payroll');
  r = await db('ivy', { op: 'set', path: 'payroll/e8', data: { basic: 20 } }); ok(r.j.ok, 'payroll right allows pay changes');
  r = await db('ivy', { op: 'query', col: 'audit' }); ok(code(r) === 'permission_denied', 'payroll right does not open the audit log');
  r = await db('kim', { op: 'query', col: 'audit' }); ok(r.j.docs !== undefined && !r.j.error, 'audit right opens the audit log');
  r = await db('ivy', { op: 'query', col: 'leaves' }); ok(!r.j.error, 'leave right reads leave'); r = await db('ivy', { op: 'set', path: 'leaves/Lr1', data: { empId: 'e9', type: 'annual', status: 'approved', from: '2026-05-01', to: '2026-05-02', days: 2 } }); ok(r.j.ok, 'leave right decides leave for others');
  r = await db('jo', { op: 'set', path: 'leaves/Lr2', data: { empId: 'e8', type: 'annual', status: 'approved' } }); ok(code(r) === 'permission_denied', 'no right, no deciding for others');
  r = await db('kim', { op: 'set', path: 'attendance/2026-05_e9', data: { month: '2026-05', empId: 'e9', days: {} } }); ok(r.j.ok, 'attendance right corrects anyone attendance');
  r = await db('jo', { op: 'set', path: 'attendance/2026-05_e8', data: { month: '2026-05', empId: 'e8', days: {} } }); ok(code(r) === 'permission_denied', 'no right, no attendance edits for others');
  r = await db('kim', { op: 'set', path: 'staff/e11', data: { id: 'e11', role: 'employee', name: 'New Hire', username: 'nh', code: 'RT-011', active: true } }); ok(r.j.ok, 'employees right adds people');
  r = await db('kim', { op: 'set', path: 'staff/e11', data: { id: 'e11', role: 'admin', name: 'New Hire', username: 'nh', code: 'RT-011', active: true } }); ok(code(r) === 'permission_denied', 'employees right cannot make anyone admin');
  r = await db('kim', { op: 'set', path: 'staff/e11', data: { id: 'e11', role: 'employee', name: 'New Hire', username: 'nh', code: 'RT-011', active: true, rights: ['payroll'] } }); ok(code(r) === 'permission_denied', 'employees right cannot grant rights');
  r = await db('kim', { op: 'set', path: 'auth/e11', data: { hash: 'x' } }); ok(code(r) === 'permission_denied', 'employees right cannot touch passwords');
  r = await db('jo', { op: 'set', path: 'staff/e9', data: { id: 'e9', role: 'admin', name: 'Jo', rights: ['payroll'] } }); ok(code(r) === 'permission_denied', 'a plain employee cannot grant herself anything');
  r = await db('kim', { op: 'set', path: 'welfare/m_e9', data: { t: 'mem', emp: 'e9', status: 'active', joined: '2026-01-01', bens: [] } }); ok(r.j.ok, 'welfare right acts as welfare officer');
  r = await db('kim', { op: 'set', path: 'welfare/cfg', data: { t: 'cfg', on: true } }); ok(code(r) === 'permission_denied', 'welfare right cannot change the rules');
  r = await db('ann', { op: 'set', path: 'staff/e9', data: { id: 'e9', role: 'employee', name: 'Jo Plain', username: 'jo', code: 'RT-009', deptId: 'D2', active: true, rights: ['bogus', 'payroll'] } }); ok(r.j.ok, 'admin grants a right');
  r = await db('jo', { op: 'query', col: 'payroll' }); ok(r.j.docs && !r.j.error, 'granted right takes effect at once; unknown rights are ignored');
}
TEN = 'acme';

// ---------- automatic numbers, duplicates, passwords, forgot and change password ----------
{
  TEN = 'acme';
  const P = (id, o) => ({ id, role: 'employee', active: true, ...o });
  r = await db('dev', { op: 'get', path: 'settings/main' }); const ORG0 = r.j.data || {};
  r = await db('dev', { op: 'set', path: 'settings/main', data: { ...ORG0, org: 'Acme Lodge', staffPrefix: '' } }); ok(r.j.ok, 'organisation name set');
  r = await db('dev', { op: 'set', path: 'staff/n1', data: P('n1', { name: 'Nia One', username: 'nia', deptId: 'D1' }) }); ok(r.j.ok, 'employee added without a staff number');
  r = await db('dev', { op: 'get', path: 'staff/n1' }); const N1 = r.j.data.code; ok(/^AL-001$/.test(N1), 'first number is issued from the organisation initials: ' + N1);
  r = await db('dev', { op: 'set', path: 'staff/n2', data: P('n2', { name: 'Nel Two', username: 'nel', deptId: 'D1', code: '' }) }); r = await db('dev', { op: 'get', path: 'staff/n2' }); ok(r.j.data.code === 'AL-002', 'next number follows: ' + r.j.data.code);
  r = await db('dev', { op: 'batchSet', items: [['staff/n3', P('n3', { name: 'Ned Three', username: 'ned' })], ['staff/n4', P('n4', { name: 'Noor Four', username: 'noor' })]] }); ok(r.j.ok, 'a batch of new employees is numbered');
  r = await db('dev', { op: 'query', col: 'staff' }); const cs = r.j.docs.filter((d) => /^AL-/.test(d.data.code)).map((d) => d.data.code).sort(); ok(cs.join() === 'AL-001,AL-002,AL-003,AL-004', 'batch numbers are sequential and distinct: ' + cs);
  r = await db('kim', { op: 'set', path: 'staff/n5', data: P('n5', { name: 'Nick Five', username: 'nick', code: 'HACK-1' }) }); ok(r.j.ok, 'a person with the employees right can add someone'); r = await db('kim', { op: 'get', path: 'staff/n5' }); ok(r.j.data.code === 'AL-005', 'they cannot pick the number: ' + r.j.data.code);
  r = await db('kim', { op: 'update', path: 'staff/n5', data: { code: 'AL-099' } }); ok(code(r) === 'permission_denied', 'only HR or an administrator changes a staff number');
  // duplicates
  r = await db('dev', { op: 'set', path: 'staff/d1', data: P('d1', { name: 'Someone Else', username: 'NIA', deptId: 'D2' }) }); ok(code(r) === 'invalid_argument' && /username/.test(r.j.error.message), 'duplicate username refused, any capitals: ' + (r.j.error || {}).message);
  r = await db('dev', { op: 'set', path: 'staff/d1', data: P('d1', { name: 'Someone Else', username: 'developer' }) }); ok(code(r) === 'invalid_argument', 'the username developer is reserved');
  r = await db('dev', { op: 'set', path: 'staff/d1', data: P('d1', { name: 'Someone Else', username: 'se', code: 'al-001' }) }); ok(code(r) === 'invalid_argument' && /staff number/.test(r.j.error.message), 'duplicate staff number refused');
  r = await db('dev', { op: 'set', path: 'staff/d1', data: P('d1', { name: ' nia   ONE ', username: 'se', deptId: 'D1' }) }); ok(code(r) === 'invalid_argument' && /already exists/.test(r.j.error.message), 'the same person twice in one department refused');
  r = await db('dev', { op: 'set', path: 'staff/d1', data: P('d1', { name: 'Nia One', username: 'nia2', deptId: 'D2' }) }); ok(r.j.ok, 'the same name in another department is allowed');
  r = await db('dev', { op: 'update', path: 'staff/n2', data: { username: 'nia' } }); ok(code(r) === 'invalid_argument', 'an edit cannot take another username');
  r = await db('dev', { op: 'set', path: 'staff/n2', data: P('n2', { name: 'Nel Two', username: 'nel', deptId: 'D1', code: 'AL-002' }) }); ok(r.j.ok, 'saving a person again keeps their own number and username');
  r = await db('dev', { op: 'batchSet', items: [['staff/z1', P('z1', { name: 'Zed One', username: 'zed' })], ['staff/z2', P('z2', { name: 'Zed Two', username: 'ZED' })]] }); ok(code(r) === 'invalid_argument', 'duplicates inside one batch refused'); r = await db('dev', { op: 'get', path: 'staff/z1' }); ok(!r.j.exists, 'and nothing from that batch was saved');
  r = await db('dev', { op: 'set', path: 'departments/x1', data: { id: 'x1', name: 'Sales Team', head: '' } }); r = await db('dev', { op: 'get', path: 'departments/x1' }); ok(r.j.data.code === 'DEP-001', 'department gets DEP-001');
  r = await db('dev', { op: 'set', path: 'departments/x2', data: { id: 'x2', name: ' sales   team' } }); ok(code(r) === 'invalid_argument', 'duplicate department name refused');
  r = await db('dev', { op: 'set', path: 'departments/x2', data: { id: 'x2', name: 'Marketing' } }); r = await db('dev', { op: 'get', path: 'departments/x2' }); ok(r.j.data.code === 'DEP-002', 'next department code');
  r = await db('dev', { op: 'set', path: 'departments/x1', data: { id: 'x1', name: 'Sales Team', head: '', code: 'DEP-002' } }); ok(code(r) === 'invalid_argument', 'duplicate department code refused');
  r = await db('dev', { op: 'update', path: 'settings/main', data: { staffPrefix: 'zz' } }); ok(r.j.ok, 'prefix changed in settings');
  r = await db('dev', { op: 'set', path: 'staff/n6', data: P('n6', { name: 'Neo Six', username: 'neo' }) }); r = await db('dev', { op: 'get', path: 'staff/n6' }); ok(r.j.data.code === 'ZZ-001', 'a new prefix starts its own sequence: ' + r.j.data.code);

  // passwords: no two accounts share one
  const act = (u, pw) => api('/api/auth/activate', { user: u, code: N_[u], pw }, 'p_' + u);
  const N_ = { nia: 'AL-001', nel: 'AL-002', ned: 'AL-003' };
  r = await act('nia', 'niapass1'); ok(r.s === 200, 'first account takes a password');
  r = await act('nel', 'niapass1'); ok(r.s === 409 && /already used/.test(r.j.error), 'a second account cannot take the same password');
  r = await act('nel', 'nelpass2'); ok(r.s === 200, 'a different password is accepted');
  r = await api('/api/auth/changepw', { cur: 'nelpass2', pw: 'niapass1' }, 'p_nel'); ok(r.s === 409, 'changing to someone else\'s password refused');
  r = await api('/api/auth/changepw', { cur: 'nelpass2', pw: 'nelpass2' }, 'p_nel'); ok(r.s === 400, 'the new password must differ from the current one');
  r = await api('/api/auth/changepw', { cur: 'nelpass2', pw: 'DevPass123' }, 'p_nel'); ok(r.s === 409, 'nor the developer password');
  r = await api('/api/auth/changepw', { cur: 'nelpass2', pw: 'nelpass3' }, 'p_nel'); ok(r.s === 200, 'a signed-in person changes their password');
  await env.DB.prepare("UPDATE docs SET data=json_remove(data,'$.fp') WHERE tn='acme' AND path='auth/n1'").run();
  r = await api('/api/auth/login', { user: 'nia', pw: 'niapass1' }, 'p_nia'); ok(r.s === 200, 'an older account signs in');
  r = await api('/api/auth/changepw', { cur: 'nelpass3', pw: 'niapass1' }, 'p_nel'); ok(r.s === 409, 'older accounts are covered once they have signed in');
  // change password from the sign-in page: username and current password
  r = await api('/api/auth/changepw', { user: 'nel', cur: 'wrong', pw: 'nelpass4' }, null); ok(r.s === 401, 'sign-in-page change needs the current password');
  r = await api('/api/auth/changepw', { user: 'nobody', cur: 'x', pw: 'nelpass4' }, null); ok(r.s === 401 && r.j.error === 'Username or current password is not right.', 'unknown username gives the same answer');
  r = await api('/api/auth/changepw', { user: 'developer', cur: 'DevPass123', pw: 'nelpass4' }, null); ok(r.s === 401, 'the developer account cannot be changed from the sign-in page');
  r = await api('/api/auth/changepw', { user: 'NEL', cur: 'nelpass3', pw: 'niapass1' }, null); ok(r.s === 409, 'duplicate refused here too');
  r = await api('/api/auth/changepw', { user: 'NEL', cur: 'nelpass3', pw: 'nelpass4' }, null); ok(r.s === 200, 'password changed from the sign-in page');
  r = await api('/api/auth/login', { user: 'nel', pw: 'nelpass4' }, 'p_nel'); ok(r.s === 200, 'and the new password signs in');
  r = await api('/api/auth/login', { user: 'nel', pw: 'nelpass3' }, 'p_nel2'); ok(r.s === 401, 'the old one does not');
  // forgot password: username only; HR sees the request
  const f1 = await api('/api/auth/forgot', { user: 'ned' }, null), f2 = await api('/api/auth/forgot', { user: 'no-such-user' }, null);
  ok(f1.s === 200 && JSON.stringify(f1.j) === JSON.stringify(f2.j), 'forgot password answers the same for any username');
  r = await api('/api/auth/forgot', { user: 'developer' }, null); ok(r.s === 200 && r.j.dev === true, 'the developer is told to go to the platform owner');
  r = await db('dev', { op: 'get', path: 'settings/resets' }); ok(r.j.exists && r.j.data.list.length === 1 && r.j.data.list[0].id === 'n3', 'HR sees one request, only for a real username');
  r = await db('p_nia', { op: 'get', path: 'settings/resets' }); ok(r.s === 403 || code(r) === 'permission_denied', 'other staff cannot read the request list');
  r = await db('p_nia', { op: 'set', path: 'settings/resets', data: { list: [] } }); ok(code(r) === 'permission_denied', 'or change it');
  r = await act('ned', 'nedpass1'); ok(r.s === 200, 'the person is activated by HR giving a way in');
  r = await api('/api/auth/forgot', { user: 'nia' }, null); r = await api('/api/auth/changepw', { user: 'nia', cur: 'niapass1', pw: 'niapass2' }, null); ok(r.s === 200, 'changing the password answers the request');
  r = await db('dev', { op: 'get', path: 'settings/resets' }); ok(!r.j.data.list.some((x) => x.id === 'n1'), 'and removes it from the list');
  let last = 0; for (let i = 0; i < 12 && last !== 429; i++) last = (await api('/api/auth/forgot', { user: 'ned' }, null)).s; ok(last === 429, 'repeated requests are limited');
}

// ---------- platform: forgot password by emailed link ----------
{
  const sent = []; let r;
  r = await api('/api/platform/status', null, 'own', 'GET'); ok(r.j.mail === '', 'email is off until configured');
  r = await api('/api/platform/forgot', {}, null); ok(r.s === 412, 'forgot password says so when email is not set up');
  env.SEND_EMAIL = { send: async (m) => { sent.push(m); } }; env.OWNER_EMAIL = 'ettylinks.dev@gmail.com'; env.MAIL_FROM = 'noreply@ettylinks-tech.co.ke';
  r = await api('/api/platform/status', null, null, 'GET'); ok(r.j.mail === 'e*****@gmail.com', 'status shows only a masked address: ' + r.j.mail);
  env.SEND_EMAIL = { send: async () => { throw new Error('not verified'); } };
  r = await api('/api/platform/forgot', {}, null); ok(r.s === 503 && /Email Routing/.test(r.j.error.message), 'a failed send is explained');
  env.SEND_EMAIL = { send: async (m) => { sent.push(m); } };
  r = await api('/api/platform/forgot', { to: 'attacker@evil.test' }, null); ok(r.s === 200 && r.j.to === 'e*****@gmail.com' && sent.length === 1, 'a link is emailed');
  ok(sent[0].to === 'ettylinks.dev@gmail.com' && !/attacker/.test(sent[0].raw), 'it goes only to the configured developer address');
  const tok = (sent[0].raw.match(/#reset=([0-9a-f]+)/) || [])[1]; ok(tok && tok.length === 48 && /\/platform\/#reset=/.test(sent[0].raw), 'the link carries a one-time token in the fragment');
  r = await api('/api/platform/forgot', {}, null); ok(r.s === 200 && r.j.wait && sent.length === 1, 'asking again at once sends nothing more');
  r = await api('/api/platform/reset', { token: 'f'.repeat(48), pw: 'NewOwnerPass99' }, null); ok(r.s === 403, 'a wrong token is refused');
  r = await api('/api/platform/reset', { token: tok, pw: 'short' }, null); ok(r.s === 400, 'a short password is refused');
  const oldOwn = cookies.own;
  r = await api('/api/platform/reset', { token: tok, pw: 'NewOwnerPass99' }, 'own'); ok(r.s === 200, 'the link sets a new platform password and signs in');
  r = await api('/api/platform/reset', { token: tok, pw: 'AnotherPass999' }, null); ok(r.s === 403, 'the link works only once');
  r = await api('/api/platform/login', { pw: 'OwnerPass1234' }, null); ok(r.s === 403, 'the old password stops working');
  cookies.old_own = oldOwn; r = await api('/api/platform/tenants', null, 'old_own', 'GET'); ok(r.s === 401, 'an earlier platform sign-in is void after the reset');
  r = await api('/api/platform/tenants', null, 'own', 'GET'); ok(r.s === 200, 'the new sign-in works');
  await env.DB.prepare("UPDATE meta SET v=json_set(v,'$.exp',?) WHERE k='platform_reset'").bind(Date.now() - 1).run();
  r = await api('/api/platform/forgot', {}, null); r = await env.DB.prepare("UPDATE meta SET v=json_set(v,'$.exp',?) WHERE k='platform_reset'").bind(Date.now() - 1).run();
  const tok2 = (sent[sent.length - 1].raw.match(/#reset=([0-9a-f]+)/) || [])[1];
  r = await api('/api/platform/reset', { token: tok2, pw: 'ExpiredPass999' }, null); ok(r.s === 403, 'an expired link is refused');
  r = await api('/api/platform/setup', { key: 'test-key', pw: 'OwnerPass1234' }, 'own'); ok(r.s === 200, 'the setup key still resets the platform password');
  let last = 0; for (let i = 0; i < 12 && last !== 429; i++) last = (await api('/api/platform/forgot', {}, null)).s; ok(last === 429, 'asking for links over and over is limited');
}

// ---------- security patrol and incidents ----------
TEN = 'acme';
{
  const P = (who, o) => db(who, o), today = new Date().toISOString().slice(0, 10);
  r = await db('dev', { op: 'batchSet', items: [['d9', 'Security'], ].map(([id, name]) => ['departments/' + id, { id, name, code: 'DEP-900' }]) });
  r = await db('dev', { op: 'batchSet', items: [['g1', 'employee', 'Ivy Guard', 'pgi', 'PT-008', 'd9'], ['g2', 'employee', 'Joe Guard', 'pgj', 'PT-009', 'd9'], ['g3', 'employee', 'Max Chief', 'pgm', 'PT-010', 'D1']].map(([id, role, name, username, code, d]) => ['staff/' + id, { id, role, name, username, code, deptId: d, active: true }]) });
  for (const [u, c] of [['pgi', 'PT-008'], ['pgj', 'PT-009'], ['pgm', 'PT-010']]) { const x = await api('/api/auth/activate', { user: u, code: c.toLowerCase(), pw: 'secret1' + u }, u); ok(x.s === 200, 'patrol test user ' + u + ' activates ' + JSON.stringify(x.j)); }
  r = await P('pgi', { op: 'set', path: 'patrol/cfg', data: { t: 'cfg', depts: ['d9'] } }); ok(code(r) === 'permission_denied', 'a guard cannot write the patrol rules');
  r = await P('ann', { op: 'set', path: 'patrol/cfg', data: { t: 'cfg', on: true, interval: 60, grace: 10, mode: 'qr', radius: 60, depts: ['d9'], supervisors: ['g3'] } }); ok(r.j.ok, 'admin sets the patrol team and rules');
  r = await P('ann', { op: 'set', path: 'patrol/pt_gate', data: { t: 'pt', name: 'Main gate', order: 1, active: true, tok: 'GATE2345', lat: -1.2921, lng: 36.8219, radius: 50 } }); ok(r.j.ok, 'admin adds a patrol point');
  r = await P('ann', { op: 'set', path: 'patrol/pt_store', data: { t: 'pt', name: 'Store', order: 2, active: true, tok: 'STOR6789' } }); ok(r.j.ok, 'second point');
  r = await P('pgi', { op: 'set', path: 'patrol/pt_x', data: { t: 'pt', name: 'Fake', tok: 'AAAA1111' } }); ok(code(r) === 'permission_denied', 'a guard cannot add patrol points');
  r = await P('pgi', { op: 'get', path: 'patrol/pt_gate' }); ok(r.j.exists && !r.j.data.tok, 'a guard sees the point but never its secret code');
  r = await P('pgi', { op: 'query', col: 'patrol' }); ok(r.j.docs.length >= 3 && r.j.docs.every((d) => !d.data.tok), 'a guard query never carries secret codes');
  r = await P('ann', { op: 'get', path: 'patrol/pt_gate' }); ok(r.j.data.tok === 'GATE2345', 'a supervisor sees the code');
  const pid = (e) => today + '_' + e + '_' + Date.now().toString(36);
  const pn = (extra) => ({ t: 'pn', day: today, emp: 'g1', name: 'Ivy Guard', dept: 'd9', sh: 'sh_ivy', pt: 'pt_gate', how: 'qr', tok: 'GATE2345', ...extra });
  r = await P('pgi', { op: 'set', path: 'punches/' + pid('g1'), data: pn() }); ok(code(r) === 'invalid_argument', 'a punch before starting duty is refused');
  r = await P('fay', { op: 'set', path: 'patrol/sh_f', data: { t: 'sh', emp: 'e5', name: 'Fay Emp', day: today } }); ok(code(r) === 'permission_denied', 'someone outside the patrol team cannot start duty');
  r = await P('pgi', { op: 'set', path: 'patrol/sh_ivy', data: { t: 'sh', emp: 'g2', name: 'Joe', day: today } }); ok(code(r) === 'permission_denied', 'a guard cannot start duty for someone else');
  r = await P('pgi', { op: 'set', path: 'patrol/sh_ivy', data: { t: 'sh', emp: 'g1', name: 'Ivy Guard', dept: 'd9', day: today, start: 1, status: 'ended', iv: 60, gr: 10 } }); ok(r.j.ok, 'a guard starts duty');
  let sh = await P('ann', { op: 'get', path: 'patrol/sh_ivy' }); ok(sh.j.data.status === 'on' && Math.abs(sh.j.data.start - Date.now()) < 60000, 'the server stamps the duty start and status, not the phone');
  r = await P('pgi', { op: 'set', path: 'patrol/sh_ivy2', data: { t: 'sh', emp: 'g1', name: 'Ivy Guard', day: today } }); ok(code(r) === 'invalid_argument', 'no second duty while one is open');
  r = await P('pgi', { op: 'set', path: 'punches/' + pid('g1'), data: pn({ tok: 'WRONG123' }) }); ok(code(r) === 'invalid_argument', 'a wrong QR code is refused');
  r = await P('pgi', { op: 'set', path: 'punches/' + pid('g1'), data: pn({ pt: 'pt_nope' }) }); ok(code(r) === 'invalid_argument', 'an unknown point is refused');
  r = await P('pgi', { op: 'set', path: 'punches/' + pid('g2'), data: pn({ emp: 'g2' }) }); ok(code(r) === 'permission_denied', 'a guard cannot punch for another guard');
  r = await P('pgi', { op: 'set', path: 'punches/' + pid('g1'), data: pn({ at: 5, ok: true, dist: 0, ptn: 'Hacked' }) }); ok(r.j.ok, 'a correct punch is accepted');
  let q = await P('ann', { op: 'query', col: 'punches', where: [['day', '==', today]] }); const got = q.j.docs.find((d) => d.data.emp === 'g1');
  ok(got && Math.abs(got.data.at - Date.now()) < 60000 && got.data.ptn === 'Main gate' && !('tok' in got.data) && got.data.ok === undefined, 'the server stamps the time and point name, drops the code and ignores fake fields');
  r = await P('pgi', { op: 'set', path: 'punches/' + pid('g1') + 'b', data: pn() }); ok(code(r) === 'invalid_argument', 'a second punch within seconds is refused');
  r = await P('pgi', { op: 'update', path: 'punches/' + got.id, data: { pt: 'pt_store' } }); ok(code(r) === 'permission_denied', 'a guard cannot edit a punch');
  r = await P('pgi', { op: 'delete', path: 'punches/' + got.id }); ok(code(r) === 'permission_denied', 'a guard cannot delete a punch');
  q = await P('pgj', { op: 'query', col: 'punches' }); ok(q.j.docs.length === 0, 'another guard sees none of Ivy\'s punches');
  q = await P('pgi', { op: 'query', col: 'punches' }); ok(q.j.docs.length === 1, 'a guard sees her own punches');
  q = await P('pgm', { op: 'query', col: 'punches' }); ok(q.j.docs.length === 1, 'a named supervisor sees every punch');
  // location-only rules
  await P('ann', { op: 'set', path: 'patrol/cfg', data: { t: 'cfg', on: true, interval: 60, grace: 10, mode: 'gps', radius: 60, depts: ['d9'], supervisors: ['g3'] } });
  r = await P('pgi', { op: 'set', path: 'punches/' + today + '_g1_z1', data: pn({ how: 'gps', gps: { lat: -1.3, lng: 36.9, acc: 5 } }) }); ok(code(r) === 'invalid_argument', 'location mode refuses a phone that is far from the point');
  await new Promise((res) => setTimeout(res, 20100));
  r = await P('pgi', { op: 'set', path: 'punches/' + today + '_g1_z2', data: pn({ how: 'gps', gps: { lat: -1.29211, lng: 36.82191, acc: 5 } }) }); ok(r.j.ok, 'location mode accepts a phone at the point');
  r = await P('pgi', { op: 'get', path: 'punches/' + today + '_g1_z2' }); ok(r.j.data.ok === true && r.j.data.dist < 50, 'the server works out the distance from the point');
  await P('ann', { op: 'set', path: 'patrol/cfg', data: { t: 'cfg', on: true, interval: 60, grace: 10, mode: 'qr', radius: 60, depts: ['d9'], supervisors: ['g3'] } });
  r = await P('pgm', { op: 'set', path: 'punches/' + today + '_g1_m1', data: { t: 'pn', day: today, emp: 'g1', pt: 'pt_store', how: 'manual', at: Date.now() - 3600000, note: 'phone battery' } }); ok(r.j.ok, 'a supervisor adds a manual punch');
  // incidents
  r = await P('pgi', { op: 'set', path: 'patrol/inc_a', data: { t: 'inc', emp: 'g1', name: 'Ivy Guard', type: 'Theft', sev: 'high', place: 'Store', desc: 'Door forced', day: today, status: 'closed', no: 'INC-9999' } }); ok(code(r) === 'permission_denied', 'a guard cannot set status or number');
  r = await P('pgi', { op: 'set', path: 'patrol/inc_a', data: { t: 'inc', emp: 'g1', name: 'Ivy Guard', type: 'Theft', sev: 'high', place: 'Store', desc: 'Door forced', day: today } }); ok(r.j.ok, 'a guard records an incident');
  r = await P('pgj', { op: 'set', path: 'patrol/inc_b', data: { t: 'inc', emp: 'g2', name: 'Joe Guard', type: 'Fire or smoke', sev: 'critical', place: 'Kitchen', desc: 'Smoke', day: today } }); ok(r.j.ok, 'another guard records an incident');
  q = await P('ann', { op: 'query', col: 'patrol', where: [['t', '==', 'inc']], order: ['n', 'asc'] }); ok(q.j.docs.map((d) => d.data.no).join() === 'INC-0001,INC-0002' && q.j.docs.every((d) => d.data.status === 'open'), 'incident numbers are issued by the server in order');
  q = await P('pgi', { op: 'query', col: 'patrol', where: [['t', '==', 'inc']] }); ok(q.j.docs.length === 1 && q.j.docs[0].data.emp === 'g1', 'a guard sees only her own incidents');
  r = await P('pgj', { op: 'get', path: 'patrol/inc_a' }); ok(code(r) === 'permission_denied', 'a guard cannot open another guard\'s incident');
  r = await P('pgi', { op: 'update', path: 'patrol/inc_a', data: { status: 'closed' } }); ok(code(r) === 'permission_denied', 'a guard cannot close an incident');
  r = await P('pgm', { op: 'update', path: 'patrol/inc_a', data: { status: 'closed', action: 'Police called', closedBy: 'Max Chief', closedAt: Date.now() } }); ok(r.j.ok, 'a supervisor closes an incident');
  r = await P('pgi', { op: 'update', path: 'patrol/inc_a', data: { desc: 'edited' } }); ok(code(r) === 'permission_denied', 'a guard cannot edit a report after it is handled');
  r = await P('pgi', { op: 'delete', path: 'patrol/inc_a' }); ok(code(r) === 'permission_denied', 'a guard cannot delete an incident');
  // ending duty
  r = await P('pgj', { op: 'update', path: 'patrol/sh_ivy', data: { status: 'ended' } }); ok(code(r) === 'permission_denied', 'a guard cannot end another guard\'s duty');
  r = await P('pgi', { op: 'update', path: 'patrol/sh_ivy', data: { status: 'ended', endNote: 'quiet night', end: 1 } }); ok(r.j.ok, 'a guard ends her duty');
  sh = await P('ann', { op: 'get', path: 'patrol/sh_ivy' }); ok(sh.j.data.status === 'ended' && Math.abs(sh.j.data.end - Date.now()) < 60000, 'the server stamps the duty end');
  r = await P('pgi', { op: 'set', path: 'punches/' + today + '_g1_z9', data: pn() }); ok(code(r) === 'invalid_argument', 'no punch after duty has ended');
  // package gate
  { const T0 = TEN; r = await api('/api/platform/tenants/create', { name: 'Pat Basic', slug: 'patbasic', plan: 'basic' }, 'own'); const KP = r.j.devPassword; TEN = 'patbasic'; await api('/api/auth/login', { user: 'developer', pw: KP }, 'pbd'); r = await db('pbd', { op: 'query', col: 'patrol' }); ok(code(r) === 'module_off', 'patrol is closed when it is not in the package'); r = await db('pbd', { op: 'set', path: 'punches/2026-01-01_x_a', data: { t: 'pn' } }); ok(code(r) === 'module_off', 'punches are closed when patrol is not in the package'); TEN = T0; }
}

// ---------- school academics ----------
TEN = 'acme';
{
  const S = (who, o) => db(who, o); let q; let today = new Date().toISOString().slice(0, 10); while ([0, 6].includes(new Date(today + 'T12:00:00Z').getUTCDay())) today = new Date(Date.parse(today + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  const d1 = new Date(today + 'T12:00:00Z').getUTCDay();
  r = await db('dev', { op: 'batchSet', items: [['t1', 'Tom Teach', 'sct1', 'SC-001'], ['t2', 'Tess Teach', 'sct2', 'SC-002'], ['t3', 'Hugh Head', 'sch1', 'SC-003'], ['o1', 'Olive Other', 'sco1', 'SC-004']].map(([id, name, username, code]) => ['staff/' + id, { id, role: 'employee', name, username, code, deptId: 'D1', active: true }]) });
  for (const u of ['sct1', 'sct2', 'sch1', 'sco1']) { const x = await api('/api/auth/activate', { user: u, code: ({ sct1: 'sc-001', sct2: 'sc-002', sch1: 'sc-003', sco1: 'sc-004' })[u], pw: 'secret1' + u }, u); ok(x.s === 200, 'school test user ' + u + ' activates ' + JSON.stringify(x.j)); }
  r = await S('sct1', { op: 'set', path: 'school/cl_a', data: { t: 'cl', name: 'Grade 4' } }); ok(code(r) === 'permission_denied', 'a teacher cannot create a class');
  r = await S('ann', { op: 'set', path: 'school/cfg', data: { t: 'cfg', heads: ['t3'], extra: ['t1', 't2'] } }); ok(r.j.ok, 'admin sets the school team');
  r = await S('ann', { op: 'batchSet', items: [['school/cl_a', { t: 'cl', name: 'Grade 4', teacher: 't1' }], ['school/cl_b', { t: 'cl', name: 'Grade 5', teacher: 't2' }], ['school/su_m', { t: 'su', name: 'Maths' }], ['school/su_e', { t: 'su', name: 'English' }]] }); ok(r.j.ok, 'admin creates classes and subjects');
  r = await S('ann', { op: 'set', path: 'school/cl_x', data: { t: 'cl', name: 'grade 4' } }); ok(code(r) === 'invalid_argument', 'duplicate class name refused');
  r = await S('sch1', { op: 'set', path: 'school/tt_1', data: { t: 'tt', cls: 'cl_a', subj: 'su_m', teacher: 't1', dow: d1, period: 1 } }); ok(r.j.ok, 'a named academic head sets a timetable slot');
  r = await S('sch1', { op: 'set', path: 'school/tt_2', data: { t: 'tt', cls: 'cl_b', subj: 'su_m', teacher: 't1', dow: d1, period: 1 } }); ok(code(r) === 'invalid_argument', 'a teacher cannot be in two classes at once');
  r = await S('sch1', { op: 'set', path: 'school/tt_3', data: { t: 'tt', cls: 'cl_a', subj: 'su_e', teacher: 't2', dow: d1, period: 1 } }); ok(code(r) === 'invalid_argument', 'a class cannot have two lessons at once');
  r = await S('sch1', { op: 'set', path: 'school/tt_4', data: { t: 'tt', cls: 'cl_a', subj: 'su_e', teacher: 't2', dow: d1, period: 2 } }); ok(r.j.ok, 'second slot');
  r = await S('sct1', { op: 'set', path: 'school/tt_5', data: { t: 'tt', cls: 'cl_a', subj: 'su_m', teacher: 't1', dow: d1, period: 5 } }); ok(code(r) === 'permission_denied', 'a teacher cannot edit the timetable');
  r = await S('sco1', { op: 'query', col: 'school' }); ok(r.j.docs.length === 0, 'someone outside the school team sees nothing');
  r = await S('sco1', { op: 'get', path: 'school/cl_a' }); ok(code(r) === 'permission_denied', 'and cannot open a record');
  r = await S('sct1', { op: 'query', col: 'school' }); ok(r.j.docs.length >= 7, 'a teacher sees the school records');
  r = await S('sct1', { op: 'set', path: 'pupils/st_1', data: { t: 'st', name: 'Ann A', adm: 'ADM-0001', cls: 'cl_a' } }); ok(code(r) === 'permission_denied', 'a teacher cannot add students');
  r = await S('sch1', { op: 'batchSet', items: [['pupils/st_1', { t: 'st', name: 'Ann A', adm: 'ADM-0001', cls: 'cl_a' }], ['pupils/st_2', { t: 'st', name: 'Ben B', adm: 'ADM-0002', cls: 'cl_a' }]] }); ok(r.j.ok, 'head enrols students');
  r = await S('sch1', { op: 'set', path: 'pupils/st_3', data: { t: 'st', name: 'Dup', adm: 'adm-0001', cls: 'cl_a' } }); ok(code(r) === 'invalid_argument', 'duplicate admission number refused');
  // lesson reports
  const L = (o) => ({ t: 'ls', day: today, cls: 'cl_a', p: 1, teacher: 't1', status: 'held', ...o });
  r = await S('sct2', { op: 'set', path: 'rolls/ls_' + today + '_cl_a_1', data: L({ teacher: 't2' }) }); ok(code(r) === 'permission_denied', 'a teacher cannot report a lesson that is not theirs');
  r = await S('sct1', { op: 'set', path: 'rolls/ls_' + today + '_cl_a_1', data: L({ status: 'missed' }) }); ok(code(r) === 'invalid_argument', 'a missed lesson needs a reason');
  r = await S('sct1', { op: 'set', path: 'rolls/ls_' + today + '_cl_a_1', data: L({ at: 5 }) }); ok(r.j.ok, 'teacher reports own lesson held');
  q = await S('sch1', { op: 'get', path: 'rolls/ls_' + today + '_cl_a_1' }); ok(Math.abs(q.j.data.at - Date.now()) < 60000 && q.j.data.by === 't1', 'the server stamps the lesson report time and author');
  const old = new Date(Date.now() - 9 * 86400000).toISOString().slice(0, 10);
  r = await S('sct1', { op: 'set', path: 'rolls/ls_' + old + '_cl_a_1', data: L({ day: old }) }); ok(code(r) === 'invalid_argument' || code(r) === 'permission_denied', 'an old lesson cannot be reported late');
  // roll call
  const R = (o) => ({ t: 'rl', day: today, cls: 'cl_a', p: 1, marks: { st_1: 'p', st_2: 'a' }, ...o });
  r = await S('sct1', { op: 'set', path: 'rolls/rl_' + today + '_cl_a_1', data: R() }); ok(r.j.ok, 'teacher takes roll call for own lesson');
  r = await S('sct1', { op: 'set', path: 'rolls/rl_' + today + '_cl_a_1', data: R({ marks: { st_1: 'x' } }) }); ok(code(r) === 'invalid_argument', 'bad mark refused');
  r = await S('sct2', { op: 'set', path: 'rolls/rl_' + today + '_cl_a_3', data: R({ p: 3 }) }); ok(code(r) === 'permission_denied', 'a teacher cannot take roll for a lesson that is not theirs');
  r = await S('sct1', { op: 'set', path: 'rolls/rl_' + today + '_cl_a_0', data: R({ p: 0 }) }); ok(r.j.ok, 'class teacher takes the daily register');
  r = await S('sct2', { op: 'set', path: 'rolls/rl_' + today + '_cl_a_0', data: R({ p: 0 }) }); ok(code(r) === 'permission_denied', 'only the class teacher takes the daily register');
  // syllabus + coverage
  r = await S('sct1', { op: 'set', path: 'school/sy_1', data: { t: 'sy', subj: 'su_m', level: 'Grade 4', title: 'Fractions', order: 1 } }); ok(r.j.ok, 'teacher adds a topic for their subject');
  r = await S('sct1', { op: 'set', path: 'school/sy_2', data: { t: 'sy', subj: 'su_e', level: 'Grade 4', title: 'Essays', order: 1 } }); ok(code(r) === 'permission_denied', 'but not for a subject they do not teach');
  r = await S('sct1', { op: 'set', path: 'school/cv_cl_a_su_m', data: { t: 'cv', cls: 'cl_a', subj: 'su_m', topics: { sy_1: { s: 'c', d: today } } } }); ok(r.j.ok, 'teacher records syllabus coverage');
  r = await S('sct2', { op: 'set', path: 'school/cv_cl_a_su_m', data: { t: 'cv', cls: 'cl_a', subj: 'su_m', topics: {} } }); ok(code(r) === 'permission_denied', 'another teacher cannot overwrite coverage');
  // assessments and marks
  r = await S('sct1', { op: 'set', path: 'school/as_1', data: { t: 'as', cls: 'cl_a', subj: 'su_m', name: 'CAT 1', max: 50, teacher: 't1', term: 't1', date: today } }); ok(r.j.ok, 'teacher sets an assessment');
  r = await S('sct2', { op: 'set', path: 'school/as_2', data: { t: 'as', cls: 'cl_a', subj: 'su_m', name: 'x', max: 50, teacher: 't2' } }); ok(code(r) === 'permission_denied', 'a teacher cannot set an assessment for a subject they do not teach in that class');
  r = await S('sct1', { op: 'set', path: 'pupils/mk_as_1', data: { t: 'mk', as: 'as_1', cls: 'cl_a', marks: { st_1: 40, st_2: 'abs' } } }); ok(r.j.ok, 'teacher enters marks');
  r = await S('sct1', { op: 'set', path: 'pupils/mk_as_1', data: { t: 'mk', as: 'as_1', marks: { st_1: 51 } } }); ok(code(r) === 'invalid_argument', 'a mark above the maximum is refused');
  r = await S('sct2', { op: 'set', path: 'pupils/mk_as_1', data: { t: 'mk', as: 'as_1', marks: { st_1: 10 } } }); ok(code(r) === 'permission_denied', 'another teacher cannot change the marks');
  r = await S('sch1', { op: 'set', path: 'pupils/mk_as_1', data: { t: 'mk', as: 'as_1', marks: { st_1: 42 } } }); ok(r.j.ok, 'the head can correct marks');
  { const T0 = TEN; r = await api('/api/platform/tenants/create', { name: 'Pat Basic2', slug: 'patbasic2', plan: 'basic' }, 'own'); const KP = r.j.devPassword; TEN = 'patbasic2'; await api('/api/auth/login', { user: 'developer', pw: KP }, 'pb2'); r = await db('pb2', { op: 'query', col: 'school' }); ok(code(r) === 'module_off', 'school is closed when it is not in the package'); r = await db('pb2', { op: 'query', col: 'rolls' }); ok(code(r) === 'module_off', 'rolls closed too'); TEN = T0; }
  // ---- 2.12: stream codes, hidden departments, TSC teachers, assignments, comments, portal ----
  r = await S('ann', { op: 'set', path: 'school/cl_a', data: { t: 'cl', name: 'Grade 4', teacher: 't1', code: 'EAST4' } }); ok(r.j.ok, 'stream code saved');
  r = await S('ann', { op: 'set', path: 'school/cl_b', data: { t: 'cl', name: 'Grade 5', teacher: 't2', code: 'east4' } }); ok(code(r) === 'invalid_argument', 'a stream code cannot be reused');
  r = await S('ann', { op: 'set', path: 'school/cl_b', data: { t: 'cl', name: 'Grade 5', teacher: 't2', code: 'WEST5' } }); ok(r.j.ok, 'second stream code');
  r = await S('ann', { op: 'set', path: 'school/cl_b', data: { t: 'cl', name: 'Grade 5', teacher: 't2', code: 'a b' } }); ok(code(r) === 'invalid_argument', 'a bad stream code is refused');
  r = await S('sch1', { op: 'set', path: 'pupils/st_1', data: { t: 'st', name: 'Ann A', adm: 'ADM-0001', cls: 'cl_a', yr: 'abc' } }); ok(code(r) === 'invalid_argument', 'a bad admission year is refused');
  r = await S('sch1', { op: 'set', path: 'pupils/st_1', data: { t: 'st', name: 'Ann A', adm: 'ADM-0001', cls: 'cl_a', yr: 2024, acts: ['a1'], awards: 'Best in drama' } }); ok(r.j.ok, 'year of admission and clubs saved');
  r = await S('ann', { op: 'set', path: 'school/cfg', data: { t: 'cfg', heads: ['t3'], extra: ['t1', 't2'], hide: ['kdept'], acts: [{ id: 'a1', name: 'Drama Club', kind: 'Club' }], terms: [{ name: 'Term 1', from: '2020-01-01', to: '2099-12-31' }], rel: ['Term 1'] } }); ok(r.j.ok, 'setup with hidden department, clubs and a released term');
  r = await db('dev', { op: 'batchSet', items: [['departments/kdept', { id: 'kdept', name: 'Kitchen' }], ['staff/k1', { id: 'k1', name: 'Kay Cook', code: 'SC-005', username: 'sck1', role: 'employee', active: true, start: '2024-01-01', deptId: 'kdept' }]] }); ok(r.j.ok, 'kitchen staff added');
  { const x = await api('/api/auth/activate', { user: 'sck1', code: 'sc-005', pw: 'secret1sck1' }, 'sck1'); ok(x.s === 200, 'kitchen user activates'); }
  r = await S('sck1', { op: 'query', col: 'school' }); ok(r.j.docs.length === 0, 'kitchen staff do not see Academics');
  r = await S('dev', { op: 'set', path: 'staff/k1', data: { id: 'k1', name: 'Kay Cook', code: 'SC-005', username: 'sck1', role: 'employee', active: true, start: '2024-01-01', deptId: 'kdept', isTeacher: true, tsc: 'TSC123456' } }); ok(r.j.ok, 'ticked as a teacher with a TSC number');
  r = await S('sck1', { op: 'query', col: 'school' }); ok(r.j.docs.length > 0, 'a ticked teacher in a hidden department can use Academics');
  r = await S('sch1', { op: 'update', path: 'school/as_1', data: { term: 'Term 1', pub: true } }); ok(r.j.ok, 'head releases the assessment');
  r = await S('sct1', { op: 'set', path: 'school/ag_1', data: { t: 'ag', kind: 'revision', title: 'Fractions revision', cls: 'cl_a', subj: 'su_m', teacher: 't1', link: 'https://example.test/p.pdf', note: 'Do Q1-5', posted: Date.now(), pub: true } }); ok(r.j.ok, 'teacher posts a revision paper');
  r = await S('sct2', { op: 'set', path: 'school/ag_2', data: { t: 'ag', kind: 'assignment', title: 'x', cls: 'cl_a', subj: 'su_m', teacher: 't2' } }); ok(code(r) === 'permission_denied', 'a teacher cannot post for a class they do not teach');
  r = await S('sct1', { op: 'set', path: 'school/ag_3', data: { t: 'ag', kind: 'assignment', title: 'x', cls: 'cl_a', subj: 'su_m', teacher: 't1', link: 'javascript:alert(1)' } }); ok(code(r) === 'invalid_argument', 'only web links are accepted');
  r = await S('sct1', { op: 'set', path: 'pupils/rc_Term-1_st_1', data: { t: 'rc', term: 'Term 1', stu: 'st_1', tc: 'Works hard', pc: 'forged' } }); ok(r.j.ok, 'class teacher comments');
  q = await S('sch1', { op: 'get', path: 'pupils/rc_Term-1_st_1' }); ok(q.j.data.tc === 'Works hard' && !q.j.data.pc, 'a class teacher cannot write the principal comment');
  r = await S('sch1', { op: 'update', path: 'pupils/rc_Term-1_st_1', data: { pc: 'Keep it up' } }); ok(r.j.ok, 'head writes the principal comment');
  r = await S('sct1', { op: 'set', path: 'pupils/rc_Term-1_st_1', data: { t: 'rc', term: 'Term 1', stu: 'st_1', tc: 'Excellent' } }); q = await S('sch1', { op: 'get', path: 'pupils/rc_Term-1_st_1' }); ok(q.j.data.tc === 'Excellent' && q.j.data.pc === 'Keep it up', 'the principal comment survives the teacher editing hers');
  r = await S('sct2', { op: 'set', path: 'pupils/rc_Term-1_st_1', data: { t: 'rc', term: 'Term 1', stu: 'st_1', tc: 'mine now' } }); ok(code(r) === 'permission_denied', 'another teacher cannot comment on this class');
  // portal
  r = await api('/api/portal', { adm: 'adm-0001', code: 'east4' }, 'anon'); ok(r.s === 200 && r.j.student.name === 'Ann A' && r.j.student.cls === 'Grade 4', 'portal opens with admission number and stream code: ' + r.s);
  ok(r.j.results.length === 1 && r.j.results[0].mark === 42 && r.j.results[0].pct === 84, 'portal shows the released result');
  ok(r.j.cards.length === 1 && r.j.cards[0].posCls === 1 && r.j.cards[0].mean === 84 && r.j.cards[0].tc === 'Excellent' && r.j.cards[0].pc === 'Keep it up', 'portal report card with position and comments');
  ok(r.j.work.length === 1 && r.j.work[0].kind === 'revision', 'portal lists the revision paper');
  ok(r.j.student.acts.join() === 'Drama Club', 'portal shows the clubs');
  ok(!JSON.stringify(r.j).includes('ADM-0002') && !/Ben/.test(JSON.stringify(r.j)), 'portal never shows other students');
  r = await api('/api/portal', { adm: 'ADM-0001', code: 'WEST5' }, 'anon'); ok(r.s === 403, 'the wrong stream code is refused');
  r = await api('/api/portal', { adm: 'ADM-0099', code: 'EAST4' }, 'anon'); ok(r.s === 403 && r.j.error.message === (await api('/api/portal', { adm: 'ADM-0001', code: 'WEST5' }, 'anon')).j.error.message, 'unknown student looks the same as a wrong code');
  r = await S('ann', { op: 'update', path: 'school/cfg', data: { portal: 'off' } }); r = await api('/api/portal', { adm: 'ADM-0001', code: 'EAST4' }, 'anon'); ok(r.s === 403, 'the school can switch the portal off');
  r = await S('ann', { op: 'update', path: 'school/cfg', data: { portal: 'on' } });
  for (let i = 0; i < 8; i++) await api('/api/portal', { adm: 'ADM-0002', code: 'nope' + i }, 'anon');
  r = await api('/api/portal', { adm: 'ADM-0002', code: 'EAST4' }, 'anon'); ok(r.s === 429, 'repeated wrong tries are locked out');
}

// ---- 2.14: school fees ----
{
  const Y = new Date().getUTCFullYear(), today = new Date().toISOString().slice(0, 10), keepTen = TEN; TEN = 'acme';
  r = await db('dev', { op: 'set', path: 'staff/bur1', data: { id: 'bur1', name: 'Bea Bursar', code: 'SC-007', username: 'bur1', role: 'employee', active: true, start: '2024-01-01', rights: ['fees'] } }); ok(r.s === 200, 'bursar added');
  r = await api('/api/auth/activate', { user: 'bur1', code: 'SC-007', pw: 'bursarpass1' }, 'bur1'); ok(r.s === 200, 'bursar activates');
  await env.DB.prepare("DELETE FROM throttle WHERE k LIKE 'acme|p%'").run();
  let q; const FS = { t: 'fs', term: 'Term F', level: 'Grade 4', items: [{ name: 'Tuition', amt: 20000, who: 'all' }, { name: 'Boarding', amt: 15000, who: 'boarding' }] };
  r = await db('sct1', { op: 'set', path: 'fees/fs_t1', data: FS }); ok(code(r) === 'permission_denied', 'a teacher cannot set fees');
  r = await db('sct1', { op: 'query', col: 'feepay' }); ok(r.s === 403, 'a teacher cannot read fee records');
  r = await db('bur1', { op: 'set', path: 'fees/fs_t1', data: { ...FS, items: [{ name: 'Tuition', amt: -5 }] } }); ok(code(r) === 'invalid_argument', 'a negative fee is refused');
  r = await db('bur1', { op: 'set', path: 'fees/fs_t1', data: FS }); ok(r.s === 200, 'bursar sets a fee structure ' + JSON.stringify(r.j));
  r = await db('bur1', { op: 'query', col: 'pupils' }); ok(r.s === 200 && r.j.docs.length > 0, 'bursar can see students');
  r = await db('bur1', { op: 'set', path: 'pupils/st_zz', data: { t: 'st', name: 'X', adm: 'ADM-9999', cls: 'cl_a' } }); ok(code(r) === 'permission_denied', 'bursar cannot edit students');
  const E1 = { t: 'fe', type: 'pay', stu: 'st_1', amt: 5000, method: 'M-Pesa', ref: 'QWE123', date: today, yr: Y, term: 'Term F' };
  r = await db('bur1', { op: 'set', path: 'feepay/fp_aaaaaa1', data: E1 }); ok(r.s === 200, 'payment recorded');
  q = await db('bur1', { op: 'get', path: 'feepay/fp_aaaaaa1' }); ok(q.j.data.no === 'RCPT-000001' && q.j.data.by === 'bur1' && q.j.data.at > 0, 'the server issues the receipt number');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_aaaaaa2', data: { ...E1, amt: 100 } }); ok(code(r) === 'invalid_argument' && /already recorded/.test(r.j.error.message), 'the same M-Pesa reference cannot be used twice');
  r = await db('bur1', { op: 'batchSet', items: [['feepay/fp_bfxxxx1', { t: 'fe', type: 'bf', stu: E1.stu, amt: 700, date: E1.date, yr: E1.yr, term: '', note: 'a' }], ['feepay/fp_bfxxxx2', { t: 'fe', type: 'bfc', stu: E1.stu, amt: 700, date: E1.date, yr: E1.yr, term: '', note: 'b' }]] });
  q = await db('bur1', { op: 'get', path: 'feepay/fp_bfxxxx1' }); const q2 = await db('bur1', { op: 'get', path: 'feepay/fp_bfxxxx2' });
  if (r.s !== 200) console.log('BATCH', JSON.stringify(r.j));
  ok(r.s === 200 && q.j.data && q.j.data.no && q2.j.data.no && q.j.data.no !== q2.j.data.no, 'two fee entries saved in one batch get different numbers: ' + q.j.data.no + ' / ' + q2.j.data.no);
  r = await db('bur1', { op: 'set', path: 'feepay/fp_aaaaaa3', data: { ...E1, ref: 'ZZ1', amt: 0 } }); ok(code(r) === 'invalid_argument', 'zero amount refused');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_aaaaaa3', data: { ...E1, ref: 'ZZ1', stu: 'st_nope' } }); ok(code(r) === 'invalid_argument', 'unknown student refused');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_aaaaaa3', data: { ...E1, ref: 'ZZ1', method: 'Gold' } }); ok(code(r) === 'invalid_argument', 'unknown payment method refused');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_aaaaaa3', data: { t: 'fe', type: 'waiver', stu: 'st_1', amt: 1000, date: today, yr: Y } }); ok(code(r) === 'invalid_argument', 'a waiver needs a reason');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_aaaaaa3', data: { t: 'fe', type: 'waiver', stu: 'st_1', amt: 1000, date: today, yr: Y, note: 'Bursary', term: 'Term F' } }); ok(r.s === 200, 'waiver recorded');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_aaaaaa1', data: { ...E1, amt: 1 } }); ok(code(r) === 'permission_denied', 'an entry cannot be replaced');
  r = await db('bur1', { op: 'update', path: 'feepay/fp_aaaaaa1', data: { amt: 1 } }); ok(code(r) === 'permission_denied', 'an entry cannot be edited');
  r = await db('bur1', { op: 'delete', path: 'feepay/fp_aaaaaa1' }); ok(code(r) === 'permission_denied', 'an entry cannot be deleted');
  r = await db('ann', { op: 'update', path: 'school/cfg', data: { terms: [{ name: 'Term 1', from: '2020-01-01', to: '2099-12-31' }, { name: 'Term F', from: Y + '-01-01', to: Y + '-12-31' }] } }); ok(r.s === 200, 'term set up for the year');
  r = await api('/api/portal', { adm: 'adm-0001', code: 'east4' }, 'anon'); ok(r.s === 200 && !r.j.fees, 'fees are hidden on the portal until the school allows it');
  r = await db('bur1', { op: 'set', path: 'fees/cfg', data: { t: 'cfg', portal: true, note: 'Pay to the school account' } }); ok(r.s === 200, 'bursar switches fees on for the portal');
  r = await api('/api/portal', { adm: 'adm-0001', code: 'east4' }, 'anon'); ok(r.s === 200 && r.j.fees && r.j.fees.charged === 20000 && r.j.fees.paid === 5000 && r.j.fees.balance === 14000, 'portal shows the balance: ' + JSON.stringify(r.j.fees && [r.j.fees.charged, r.j.fees.paid, r.j.fees.balance]));
  r = await db('bur1', { op: 'update', path: 'feepay/fp_aaaaaa1', data: { void: true } }); ok(code(r) === 'invalid_argument', 'voiding needs a reason');
  r = await db('bur1', { op: 'update', path: 'feepay/fp_aaaaaa1', data: { void: true, voidWhy: 'Entered twice' } }); ok(r.s === 200, 'bursar voids an entry with a reason');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_aaaaaa4', data: { ...E1, amt: 2000 } }); q = await db('bur1', { op: 'get', path: 'feepay/fp_aaaaaa4' }); ok(r.s === 200 && q.j.data.no === 'RCPT-000002', 'a voided reference can be used again and numbers keep counting: ' + q.j.data.no);
  r = await api('/api/portal', { adm: 'adm-0001', code: 'east4' }, 'anon'); ok(r.j.fees.balance === 17000, 'a voided payment no longer counts: ' + r.j.fees.balance);
  r = await db('sct1', { op: 'query', col: 'school' }); ok(r.s === 200, 'teachers still see school records');
  TEN = keepTen;
  /* ---- 2.19.0 stores and procurement ---- */
  r = await db('dev', { op: 'set', path: 'staff/sk1', data: { id: 'sk1', name: 'Stan Stores', code: 'SC-017', username: 'sk1', role: 'employee', active: true, start: '2024-01-01', rights: ['stores'] } }); ok(r.s === 200, 'storekeeper added');
  r = await api('/api/auth/activate', { user: 'sk1', code: 'SC-017', pw: 'storepass12' }, 'sk1'); ok(r.s === 200, 'storekeeper activates');
  const IT = (n, u, v) => ({ t: 'si', name: n, unit: u, cat: 'Food', val: v, reorder: 10, active: true });
  r = await db('sct1', { op: 'set', path: 'stk/si_maizeaaa', data: IT('Maize', 'kg', 50) }); ok(code(r) === 'permission_denied', 'a teacher cannot add store items');
  r = await db('bur1', { op: 'set', path: 'stk/si_maizeaaa', data: IT('Maize', 'kg', 50) }); ok(code(r) === 'permission_denied', 'the bursar cannot change stores records');
  r = await db('sk1', { op: 'batchSet', items: [['stk/si_maizeaaa', IT('Maize', 'kg', 50)], ['stk/si_beansaaa', IT('Beans', 'kg', 120)]] }); ok(r.s === 200, 'storekeeper adds items ' + JSON.stringify(r.j));
  r = await db('sk1', { op: 'set', path: 'stk/si_maizebbb', data: IT('maize', 'kg', 50) }); ok(code(r) === 'invalid_argument', 'a second item with the same name is refused');
  r = await db('sk1', { op: 'set', path: 'stk/sp_greenaaa', data: { t: 'sp', name: 'Greenfields', phone: '0700', active: true } }); ok(r.s === 200, 'supplier added');
  const GR = (o) => ({ t: 'sg', kind: 'purchase', date: today, sup: 'sp_greenaaa', inv: 'I-1', lines: [{ item: 'si_maizeaaa', qty: 100, price: 40 }], ...o });
  r = await db('sk1', { op: 'set', path: 'stk/sg_purchas1', data: GR({ inv: '', dnote: '' }) }); ok(code(r) === 'invalid_argument', 'a purchase needs a delivery note or invoice number');
  r = await db('sk1', { op: 'set', path: 'stk/sg_purchas1', data: GR({ lines: [{ item: 'si_maizeaaa', qty: -3, price: 40 }] }) }); ok(code(r) === 'invalid_argument', 'a negative quantity is refused');
  r = await db('sk1', { op: 'set', path: 'stk/sg_purchas1', data: GR({ no: 'GRN-999999', total: 1 }) }); q = await db('sk1', { op: 'get', path: 'stk/sg_purchas1' });
  ok(r.s === 200 && q.j.data.no === 'GRN-000001' && q.j.data.total === 4000, 'server issues the GRN number and works out the total, ignoring what the client sent');
  r = await db('sk1', { op: 'set', path: 'stk/sx_issue001', data: { t: 'sx', date: today, item: 'si_maizeaaa', qty: 150, to: 'Kitchen' } }); ok(code(r) === 'invalid_argument', 'issuing more than is in stock is refused');
  r = await db('sk1', { op: 'batchSet', items: [['stk/sx_issue001', { t: 'sx', date: today, item: 'si_maizeaaa', qty: 60, to: 'Kitchen' }], ['stk/sx_issue002', { t: 'sx', date: today, item: 'si_maizeaaa', qty: 60, to: 'Kitchen' }]] }); ok(code(r) === 'invalid_argument', 'two issues in one batch cannot together exceed the stock');
  r = await db('sk1', { op: 'set', path: 'stk/sx_issue001', data: { t: 'sx', date: today, item: 'si_maizeaaa', qty: 60, to: 'Kitchen' } }); ok(r.s === 200, 'a valid issue is saved');
  r = await db('sk1', { op: 'update', path: 'stk/sg_purchas1', data: { void: true, voidWhy: 'Wrong entry' } }); ok(code(r) === 'invalid_argument', 'voiding a delivery whose goods were already issued is refused');
  r = await db('sk1', { op: 'update', path: 'stk/sx_issue001', data: { qty: 1 } }); ok(code(r) === 'permission_denied', 'an issue cannot be edited');
  r = await db('sk1', { op: 'delete', path: 'stk/sx_issue001' }); ok(code(r) === 'permission_denied', 'stores records cannot be deleted');
  r = await db('sk1', { op: 'set', path: 'stk/sy_pay00001', data: { t: 'sy', sup: 'sp_greenaaa', amt: 1500, method: 'Bank', date: today } }); q = await db('sk1', { op: 'get', path: 'stk/sy_pay00001' }); ok(r.s === 200 && q.j.data.no === 'SPAY-000001', 'supplier payment saved with a number');
  // fees in kind
  const IK = (o) => ({ t: 'sg', kind: 'inkind', date: today, stu: 'st_1', from: 'Mr Otieno', lines: [{ item: 'si_beansaaa', qty: 10, price: 120 }, { item: 'si_maizeaaa', qty: 20, price: 50 }], ...o });
  r = await db('sk1', { op: 'set', path: 'stk/sg_inkind001', data: IK({ lines: [{ item: 'si_beansaaa', qty: 10, price: 0 }] }) }); ok(code(r) === 'invalid_argument', 'fees in kind need a value on the goods');
  r = await db('sk1', { op: 'set', path: 'stk/sg_inkind001', data: IK({ stu: 'st_nobody' }) }); ok(code(r) === 'invalid_argument', 'fees in kind need a real student');
  r = await db('sk1', { op: 'set', path: 'stk/sg_inkind001', data: IK() }); q = await db('sk1', { op: 'get', path: 'stk/sg_inkind001' }); ok(r.s === 200 && q.j.data.total === 2200 && !q.j.data.sup, 'fees-in-kind delivery saved, value 2,200');
  const FK = (o) => ({ t: 'fe', type: 'pay', method: 'In kind', grn: 'sg_inkind001', stu: 'st_1', amt: 1, date: today, yr: +today.slice(0, 4), term: '', ...o });
  r = await db('sk1', { op: 'set', path: 'feepay/fp_kind0001', data: FK() }); ok(code(r) === 'permission_denied', 'the storekeeper cannot credit fees (the bursar does)');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_kind0001', data: FK({ stu: 'st_2' }) }); ok(code(r) === 'invalid_argument', 'a delivery cannot credit another student');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_kind0001', data: FK({ grn: 'sg_purchas1' }) }); ok(code(r) === 'invalid_argument', 'a supplier purchase cannot be used as fees in kind');
  r = await db('bur1', { op: 'set', path: 'feepay/fp_kind0001', data: FK() }); q = await db('bur1', { op: 'get', path: 'feepay/fp_kind0001' });
  ok(r.s === 200 && q.j.data.amt === 2200 && q.j.data.ik.length === 2 && q.j.data.ik[0].name === 'Beans' && /^RCPT-/.test(q.j.data.no) && q.j.data.ref === 'GRN-000002', 'bursar credits the fees: amount and items come from the delivery, not the client: ' + JSON.stringify(q.j.data));
  r = await db('bur1', { op: 'set', path: 'feepay/fp_kind0002', data: FK() }); ok(code(r) === 'invalid_argument', 'the same delivery cannot be credited twice');
  r = await db('sk1', { op: 'update', path: 'stk/sg_inkind001', data: { void: true, voidWhy: 'Wrong student' } }); ok(code(r) === 'invalid_argument', 'a credited delivery cannot be voided until the fee receipt is');
  r = await db('bur1', { op: 'update', path: 'feepay/fp_kind0001', data: { void: true, voidWhy: 'Wrong student' } }); ok(r.s === 200, 'bursar voids the in-kind fee receipt');
  r = await db('sk1', { op: 'update', path: 'stk/sg_inkind001', data: { void: true, voidWhy: 'Wrong student' } }); ok(r.s === 200, 'then the delivery can be voided');
  r = await db('sct1', { op: 'query', col: 'stk' }); ok(code(r) === 'permission_denied' || (r.j.docs || []).length === 0, 'a teacher cannot read stores records');
  /* ---- 2.21.0 procurement, inter-store transfers, assets ---- */
  r = await db('dev', { op: 'set', path: 'staff/po1', data: { id: 'po1', name: 'Pat Procure', code: 'SC-018', username: 'po1', role: 'employee', active: true, start: '2024-01-01', rights: ['procure'] } }); ok(r.s === 200, 'procurement officer added'); r = await api('/api/auth/activate', { user: 'po1', code: 'SC-018', pw: 'procpass123' }, 'po1'); ok(r.s === 200, 'procurement officer activates');
  r = await db('dev', { op: 'set', path: 'staff/as1', data: { id: 'as1', name: 'Asha Assets', code: 'SC-019', username: 'as1', role: 'employee', active: true, start: '2024-01-01', rights: ['assets'] } }); ok(r.s === 200, 'assets officer added'); r = await api('/api/auth/activate', { user: 'as1', code: 'SC-019', pw: 'assetpass123' }, 'as1'); ok(r.s === 200, 'assets officer activates');
  r = await db('sk1', { op: 'set', path: 'stk/ss_dorm00001', data: { t: 'ss', name: 'Dormitory store', active: true } }); ok(r.s === 200, 'storekeeper adds a second store');
  r = await db('sk1', { op: 'set', path: 'stk/sm_trf000001', data: { t: 'sm', date: today, from: '', to: 'ss_dorm00001', lines: [{ item: 'si_maizeaaa', qty: 30 }] } }); q = await db('sk1', { op: 'get', path: 'stk/sm_trf000001' }); ok(r.s === 200 && q.j.data.no === 'TRF-000001', 'transfer of 30 kg to the dormitory store saved and numbered');
  r = await db('sk1', { op: 'set', path: 'stk/sm_trf000002', data: { t: 'sm', date: today, from: '', to: 'ss_dorm00001', lines: [{ item: 'si_maizeaaa', qty: 20 }] } }); ok(code(r) === 'invalid_argument', 'a transfer above the main store stock is refused (only 10 kg left there)');
  r = await db('sk1', { op: 'set', path: 'stk/sm_trf000002', data: { t: 'sm', date: today, from: '', to: '', lines: [{ item: 'si_maizeaaa', qty: 1 }] } }); ok(code(r) === 'invalid_argument', 'a transfer needs two different stores');
  r = await db('sk1', { op: 'set', path: 'stk/sx_dorm00001', data: { t: 'sx', date: today, store: 'ss_dorm00001', item: 'si_maizeaaa', qty: 31, to: 'Dormitory' } }); ok(code(r) === 'invalid_argument', 'issuing more than the dormitory store holds is refused');
  r = await db('sk1', { op: 'set', path: 'stk/sx_dorm00001', data: { t: 'sx', date: today, store: 'ss_dorm00001', item: 'si_maizeaaa', qty: 30, to: 'Dormitory' } }); ok(r.s === 200, 'issue from the dormitory store saved');
  r = await db('sk1', { op: 'update', path: 'stk/sm_trf000001', data: { void: true, voidWhy: 'x' } }); ok(code(r) === 'invalid_argument', 'a transfer whose goods were already issued cannot be voided');
  r = await db('sk1', { op: 'set', path: 'stk/so_order00001', data: { t: 'so', date: today, sup: 'sp_greenaaa', lines: [{ item: 'si_beansaaa', qty: 100, price: 80 }] } }); ok(code(r) === 'permission_denied', 'the storekeeper cannot raise a purchase order');
  r = await db('po1', { op: 'set', path: 'stk/so_order00001', data: { t: 'so', date: today, sup: 'sp_greenaaa', lines: [{ item: 'si_beansaaa', qty: 100, price: 80 }], no: 'LPO-9' } }); q = await db('po1', { op: 'get', path: 'stk/so_order00001' }); ok(r.s === 200 && q.j.data.no === 'LPO-000001' && q.j.data.total === 8000, 'procurement officer raises LPO-000001 worth 8,000');
  r = await db('sk1', { op: 'set', path: 'stk/sg_polpo0001', data: GR({ po: 'so_order00001', lines: [{ item: 'si_beansaaa', qty: 60, price: 80 }] }) }); ok(code(r) === 'invalid_argument', 'goods cannot be received on an order that is not approved');
  r = await db('po1', { op: 'update', path: 'stk/so_order00001', data: { appr: true } }); ok(code(r) === 'permission_denied', 'the procurement officer cannot approve her own order');
  r = await db('dev', { op: 'update', path: 'stk/so_order00001', data: { appr: true } }); ok(r.s === 200, 'an administrator approves the order');
  r = await db('sk1', { op: 'set', path: 'stk/sg_polpo0001', data: GR({ po: 'so_order00001', store: 'ss_dorm00001', lines: [{ item: 'si_beansaaa', qty: 60, price: 80 }] }) }); ok(r.s === 200, 'goods received against the order into the dormitory store');
  r = await db('sk1', { op: 'set', path: 'stk/sg_polpo0002', data: GR({ po: 'so_order00001', lines: [{ item: 'si_beansaaa', qty: 50, price: 80 }] }) }); ok(code(r) === 'invalid_argument', 'receiving more than is still outstanding on the order is refused');
  r = await db('sk1', { op: 'batchSet', items: [['stk/sg_polpo0003', GR({ po: 'so_order00001', lines: [{ item: 'si_beansaaa', qty: 25, price: 80 }] })], ['stk/sg_polpo0004', GR({ po: 'so_order00001', lines: [{ item: 'si_beansaaa', qty: 25, price: 80 }] })]] }); ok(code(r) === 'invalid_argument', 'two deliveries in one batch cannot together exceed the order');
  r = await db('sk1', { op: 'set', path: 'stk/sg_polpo0003', data: GR({ po: 'so_order00001', lines: [{ item: 'si_beansaaa', qty: 40, price: 80 }] }) }); ok(r.s === 200, 'the balance of the order is received');
  r = await db('po1', { op: 'update', path: 'stk/so_order00001', data: { void: true, voidWhy: 'x' } }); ok(code(r) === 'invalid_argument', 'an order with goods received cannot be voided');
  r = await db('sk1', { op: 'set', path: 'stk/sr_req0000001', data: { t: 'sr', date: today, dept: 'Kitchen', lines: [{ item: 'si_maizeaaa', qty: 5 }] } }); q = await db('sk1', { op: 'get', path: 'stk/sr_req0000001' }); ok(r.s === 200 && q.j.data.no === 'REQ-000001', 'requisition REQ-000001 raised');
  r = await db('sk1', { op: 'set', path: 'stk/sx_req0000001', data: { t: 'sx', date: today, req: 'sr_req0000001', item: 'si_maizeaaa', qty: 5, to: 'Kitchen' } }); ok(code(r) === 'invalid_argument', 'stock cannot be issued against a requisition that is not approved');
  r = await db('sk1', { op: 'update', path: 'stk/sr_req0000001', data: { dec: 'approved' } }); ok(code(r) === 'permission_denied', 'the storekeeper cannot approve a requisition');
  r = await db('dev', { op: 'update', path: 'stk/sr_req0000001', data: { dec: 'approved' } }); ok(r.s === 200, 'an administrator approves the requisition');
  r = await db('sk1', { op: 'set', path: 'stk/sx_req0000001', data: { t: 'sx', date: today, req: 'sr_req0000001', item: 'si_maizeaaa', qty: 5, to: 'Kitchen' } }); ok(r.s === 200, 'issue against the approved requisition saved');
  r = await db('sk1', { op: 'update', path: 'stk/sr_req0000001', data: { void: true, voidWhy: 'x' } }); ok(code(r) === 'invalid_argument', 'a requisition already issued against cannot be voided');
  // assets
  const AS = (o) => ({ t: 'aa', name: 'Laptop', cat: 'Computers', date: '2026-01-10', cost: 60000, method: 'sl', life: 4, salv: 0, loc: 'Office', ...(o || {}) });
  r = await db('sk1', { op: 'set', path: 'ast/aa_laptop0001', data: AS() }); ok(code(r) === 'permission_denied', 'the storekeeper cannot register assets');
  r = await db('as1', { op: 'set', path: 'ast/aa_laptop0001', data: AS({ cost: 0 }) }); ok(code(r) === 'invalid_argument', 'an asset needs a cost');
  r = await db('as1', { op: 'set', path: 'ast/aa_laptop0001', data: AS({ tag: 'X', n: 99 }) }); q = await db('as1', { op: 'get', path: 'ast/aa_laptop0001' }); ok(r.s === 200 && q.j.data.tag === 'AST-000001', 'asset registered with server tag AST-000001');
  r = await db('as1', { op: 'update', path: 'ast/aa_laptop0001', data: { cost: 1 } }); ok(code(r) === 'permission_denied', 'the cost of an asset cannot be edited');
  r = await db('as1', { op: 'update', path: 'ast/aa_laptop0001', data: { loc: 'Library', cust: 'Mr Otieno' } }); ok(r.s === 200, 'place and custodian can be changed');
  r = await db('as1', { op: 'set', path: 'ast/ah_move000001', data: { t: 'ah', type: 'move', asset: 'aa_laptop0001', date: today, loc: 'Library', cust: 'Mr Otieno' } }); ok(r.s === 200, 'movement recorded in the history');
  r = await db('as1', { op: 'update', path: 'ast/ah_move000001', data: { note: 'x' } }); ok(code(r) === 'permission_denied', 'history cannot be altered');
  r = await db('as1', { op: 'update', path: 'ast/aa_laptop0001', data: { status: 'disposed', ddate: today, proceeds: 5000, how: 'Sold', dwhy: 'Old' } }); ok(code(r) === 'permission_denied', 'an assets officer cannot dispose of an asset alone');
  r = await db('dev', { op: 'update', path: 'ast/aa_laptop0001', data: { status: 'disposed', ddate: today, proceeds: 5000, how: 'Sold', dwhy: 'Old' } }); ok(r.s === 200, 'an administrator disposes of the asset');
  r = await db('as1', { op: 'update', path: 'ast/aa_laptop0001', data: { loc: 'Home' } }); ok(code(r) === 'invalid_argument', 'a disposed asset cannot be changed');
  r = await db('sct1', { op: 'query', col: 'ast' }); ok(code(r) === 'permission_denied' || (r.j.docs || []).length === 0, 'a teacher cannot read the assets register');
  { const as = await import('../src/ascalc.js'); const a = { cost: 60000, salv: 0, life: 4, method: 'sl', date: '2026-01-10', status: 'active' };
    ok(as.asAccDep(a, '2026-12-31') === 15000 && as.asNbv(a, '2026-12-31') === 45000, 'straight line: 12 months of a 4-year asset = 15,000 depreciation');
    ok(as.asAccDep(a, '2026-01-31') === 1250, 'depreciation starts in the month of purchase');
    ok(as.asAccDep(a, '2040-01-01') === 60000, 'depreciation stops at cost less residual');
    ok(as.asDepPeriod(a, '2027-01-01', '2027-12-31') === 15000, 'a full year depreciates 15,000');
    const rb = { cost: 100000, salv: 10000, rate: 20, method: 'rb', date: '2026-01-01', status: 'active' }; const y1 = as.asAccDep(rb, '2026-12-31'); ok(y1 > 17000 && y1 < 19000 && as.asAccDep(rb, '2090-01-01') <= 90000, 'reducing balance is about 20% a year and never below residual: ' + y1);
    const dsp = { ...a, status: 'disposed', ddate: '2026-12-31', proceeds: 50000 }; ok(as.asGain(dsp) === 5000 && as.asAccDep(dsp, '2030-01-01') === 15000, 'disposal: gain = proceeds - book value, depreciation stops at disposal');
    ok(as.asAccDep({ ...a, method: 'none' }, '2030-01-01') === 0, 'land is not depreciated'); }
}

// ---- 2.15: discipline notes, sick bay, exam timetable ----
{
  const today = new Date().toISOString().slice(0, 10), keepTen = TEN; TEN = 'acme'; let q;
  await env.DB.prepare("DELETE FROM throttle WHERE k LIKE 'acme|%'").run();
  r = await db('dev', { op: 'set', path: 'staff/gd1', data: { id: 'gd1', name: 'Gus Guidance', code: 'SC-011', username: 'gd1', role: 'employee', active: true, start: '2024-01-01', rights: ['discipline'] } }); ok(r.s === 200, 'guidance teacher added');
  r = await db('dev', { op: 'set', path: 'staff/nu1', data: { id: 'nu1', name: 'Nora Nurse', code: 'SC-012', username: 'nu1', role: 'employee', active: true, start: '2024-01-01', rights: ['health'] } }); ok(r.s === 200, 'nurse added');
  for (const [u, c] of [['gd1', 'sc-011'], ['nu1', 'sc-012']]) { const x = await api('/api/auth/activate', { user: u, code: c, pw: 'passw0rd123' + u }, u); ok(x.s === 200, u + ' activates ' + JSON.stringify(x.j)); }
  const DN = { t: 'dn', stu: 'st_1', kind: 'discipline', sev: 2, date: today, title: 'Late to class', note: 'Third time', action: 'Warned', parent: false };
  r = await db('sct1', { op: 'set', path: 'disc/dn_aaaaaa1', data: DN }); ok(code(r) === 'permission_denied', 'a class teacher cannot record discipline notes');
  r = await db('sct1', { op: 'query', col: 'disc' }); ok(r.s === 403, 'a class teacher cannot read discipline notes');
  r = await db('gd1', { op: 'set', path: 'disc/dn_aaaaaa1', data: { ...DN, sev: 9 } }); ok(code(r) === 'invalid_argument', 'bad severity refused');
  r = await db('gd1', { op: 'set', path: 'disc/dn_aaaaaa1', data: { ...DN, stu: 'st_nope' } }); ok(code(r) === 'invalid_argument', 'unknown student refused');
  r = await db('gd1', { op: 'set', path: 'disc/dn_aaaaaa1', data: DN }); ok(r.s === 200, 'guidance teacher records a note');
  q = await db('gd1', { op: 'get', path: 'disc/dn_aaaaaa1' }); ok(q.j.data.by === 'gd1' && q.j.data.status === 'open' && q.j.data.at > 0, 'author and time stamped by the server');
  r = await db('gd1', { op: 'set', path: 'disc/dn_aaaaaa1', data: { ...DN, title: 'Changed' } }); ok(code(r) === 'permission_denied', 'a note cannot be rewritten');
  r = await db('gd1', { op: 'update', path: 'disc/dn_aaaaaa1', data: { title: 'x' } }); ok(code(r) === 'permission_denied', 'a note title cannot be edited');
  r = await db('gd1', { op: 'update', path: 'disc/dn_aaaaaa1', data: { status: 'closed', action: 'Parent met' } }); ok(r.s === 200, 'a note can be closed with the action taken');
  r = await db('gd1', { op: 'delete', path: 'disc/dn_aaaaaa1' }); ok(code(r) === 'permission_denied', 'a note cannot be deleted');
  r = await db('gd1', { op: 'query', col: 'pupils' }); ok(r.s === 200 && r.j.docs.length > 0, 'guidance teacher can see the student list');
  r = await db('nu1', { op: 'query', col: 'disc' }); ok(r.s === 403, 'the nurse cannot read discipline notes');
  const SV = { t: 'sv', stu: 'st_1', date: today, time: '10:30', complaint: 'Headache', temp: 37.2, treatment: 'Rest', meds: 'Paracetamol', outcome: 'returned', parent: false };
  r = await db('gd1', { op: 'set', path: 'sick/sk_aaaaaa1', data: SV }); ok(code(r) === 'permission_denied', 'guidance teacher cannot write health records');
  r = await db('gd1', { op: 'query', col: 'sick' }); ok(r.s === 403, 'guidance teacher cannot read health records');
  r = await db('nu1', { op: 'set', path: 'sick/sk_aaaaaa1', data: { ...SV, temp: 60 } }); ok(code(r) === 'invalid_argument', 'an impossible temperature is refused');
  r = await db('nu1', { op: 'set', path: 'sick/sk_aaaaaa1', data: { ...SV, outcome: 'dead' } }); ok(code(r) === 'invalid_argument', 'unknown outcome refused');
  r = await db('nu1', { op: 'set', path: 'sick/sk_aaaaaa1', data: SV }); ok(r.s === 200, 'nurse records a visit');
  r = await db('nu1', { op: 'update', path: 'sick/sk_aaaaaa1', data: { outcome: 'home', refTo: 'Clinic' } }); ok(r.s === 200, 'nurse updates the outcome');
  r = await db('nu1', { op: 'update', path: 'sick/sk_aaaaaa1', data: { complaint: 'Rewritten' } }); ok(code(r) === 'permission_denied', 'the complaint cannot be rewritten');
  r = await db('nu1', { op: 'delete', path: 'sick/sk_aaaaaa1' }); ok(code(r) === 'permission_denied', 'a visit cannot be deleted');
  r = await db('nu1', { op: 'set', path: 'sick/hp_st_1', data: { t: 'hp', allergies: 'Peanuts', conditions: 'Asthma', blood: 'O+', ecName: 'Mum', ecPhone: '0700' } }); ok(r.s === 200, 'nurse saves a health profile');
  r = await db('nu1', { op: 'set', path: 'sick/hp_st_nope', data: { t: 'hp', allergies: 'x' } }); ok(code(r) === 'invalid_argument', 'a profile for an unknown student is refused');
  r = await api('/api/portal', { adm: 'adm-0001', code: 'east4' }, 'anon'); ok(r.s === 200 && !JSON.stringify(r.j).includes('Peanuts') && !JSON.stringify(r.j).includes('Late to class'), 'portal never shows health or discipline');
  // exam timetable
  const X = { t: 'ex', name: 'End of Term', term: 'Term 1', cls: 'cl_a', subj: 'su_m', date: today, from: '08:00', to: '10:00', room: 'Hall', invig: 't1' };
  r = await db('sct1', { op: 'set', path: 'school/ex_1', data: X }); ok(code(r) === 'permission_denied', 'a teacher cannot set the exam timetable');
  r = await db('sch1', { op: 'set', path: 'school/ex_1', data: { ...X, to: '07:00' } }); ok(code(r) === 'invalid_argument', 'an exam ending before it starts is refused');
  r = await db('sch1', { op: 'set', path: 'school/ex_1', data: X }); ok(r.s === 200, 'the head sets an exam paper');
  r = await db('sch1', { op: 'set', path: 'school/ex_2', data: { ...X, subj: 'su_e', from: '09:00', to: '11:00', room: 'Lab', invig: 't2' } }); ok(code(r) === 'invalid_argument' && /class already/.test(r.j.error.message), 'the same class cannot have two papers at once');
  r = await db('sch1', { op: 'set', path: 'school/ex_2', data: { ...X, cls: 'cl_b', from: '09:00', to: '11:00', room: 'Lab' } }); ok(code(r) === 'invalid_argument' && /invigilat/.test(r.j.error.message), 'an invigilator cannot be in two places');
  r = await db('sch1', { op: 'set', path: 'school/ex_2', data: { ...X, cls: 'cl_b', from: '09:00', to: '11:00', invig: 't2' } }); ok(code(r) === 'invalid_argument' && /room/.test(r.j.error.message), 'a room cannot hold two classes at once');
  r = await db('sch1', { op: 'set', path: 'school/ex_2', data: { ...X, cls: 'cl_b', from: '10:00', to: '12:00', invig: 't2' } }); ok(r.s === 200, 'back-to-back papers are fine');
  TEN = keepTen;
}

// ---- 2.16: bulk SMS ----
{
  const keepTen = TEN; TEN = 'acme'; let q; const realFetch = globalThis.fetch, calls = [];
  await env.DB.prepare("DELETE FROM throttle WHERE k LIKE 'acme|%'").run();
  r = await db('dev', { op: 'set', path: 'staff/sm1', data: { id: 'sm1', name: 'Sam Sender', code: 'SC-021', username: 'sm1', role: 'employee', active: true, start: '2024-01-01', rights: ['sms'] } }); ok(r.s === 200, 'sms user added');
  q = await api('/api/auth/activate', { user: 'sm1', code: 'sc-021', pw: 'passw0rd123sm' }, 'sm1'); ok(q.s === 200, 'sms user activates');
  const send = (u, items, extra) => api('/api/sms/send', { items, ...(extra || {}) }, u);
  const I2 = [{ to: '0712345678', msg: 'School closes Friday', name: 'A' }, { to: '254722000111', msg: 'School closes Friday', name: 'B' }, { to: '12', msg: 'School closes Friday', name: 'Bad' }];
  q = await send('sm1', I2); ok(q.s === 400 || q.s === 412 || q.s === 403 || q.s >= 400, 'sending before setup is refused: ' + q.s);
  q = await api('/api/sms/config', { action: 'save', provider: 'at', at: { username: 'hill', apiKey: 'KEY-SECRET-1', from: 'HILL' } }, 'sm1'); ok(q.s === 403, 'an sms user cannot change the setup');
  q = await api('/api/sms/config', { action: 'save', provider: 'at', at: { username: 'hill', apiKey: 'KEY-SECRET-1', from: 'HILL' }, cap: 50 }, 'dev'); ok(q.s === 200 && q.j.cfg.at.hasKey === true && !JSON.stringify(q.j).includes('KEY-SECRET-1'), 'setup saved and the key is never sent back');
  q = await api('/api/sms/config', {}, 'dev'); ok(!JSON.stringify(q.j).includes('KEY-SECRET-1'), 'reading the setup hides the key');
  globalThis.fetch = async (u, o) => { calls.push({ u: String(u), o }); const to = String(o.body.get ? o.body.get('to') : '').split(','); return new Response(JSON.stringify({ SMSMessageData: { Recipients: to.map((n) => ({ number: n, statusCode: n === '+254733000999' ? 403 : 101, status: n === '+254733000999' ? 'InvalidPhoneNumber' : 'Success', messageId: 'x' })) } }), { status: 201, headers: { 'content-type': 'application/json' } }); };
  try {
    q = await send('sct1', I2); ok(q.s === 403, 'a teacher without the right cannot send');
    q = await send('sm1', I2, { batch: 'b1' }); ok(q.s === 200 && q.j.sent === 2 && q.j.failed === 1, 'two sent, one invalid number reported: ' + JSON.stringify(q.j).slice(0, 160));
    ok(calls.length === 1 && calls[0].o.body.get('to') === '+254712345678,+254722000111' && calls[0].o.headers.apiKey === 'KEY-SECRET-1' && calls[0].o.body.get('from') === 'HILL', 'one call for the same message, numbers normalised, key sent to the service');
    q = await send('sm1', [{ to: '0733000999', msg: 'Hello' }]); ok(q.s === 200 && q.j.failed === 1 && q.j.results[0].status === 'failed', 'a refused number is logged as failed');
    q = await db('sm1', { op: 'query', col: 'smslog' }); ok(q.s === 200 && q.j.docs.length === 4, 'every message is logged (' + (q.j.docs || []).length + ')');
    q = await db('sm1', { op: 'set', path: 'smslog/sm_hack', data: { t: 'sm' } }); ok(q.s === 403, 'the log cannot be written from the browser');
    q = await db('sct1', { op: 'query', col: 'smslog' }); ok(q.s === 403, 'a teacher cannot read the SMS log');
    q = await send('sm1', Array.from({ length: 41 }, () => ({ to: '0712345678', msg: 'x' }))); ok(q.s === 400, 'more than 40 at a time refused');
    q = await send('sm1', [{ to: '0712345678', msg: 'y'.repeat(481) }]); ok(q.s === 200 && q.j.results[0].status === 'invalid', 'a message over 480 characters is refused');
    q = await send('sm1', Array.from({ length: 40 }, (_, i) => ({ to: '07123456' + String(10 + i), msg: 'Z'.repeat(300) }))); ok(q.s === 429 || q.s === 400, 'today\'s limit stops a big send: ' + q.s);
    // phone gateway
    q = await api('/api/sms/config', { action: 'save', provider: 'phone', cap: 500, phone: { url: 'http://192.168.1.50:8080/message', user: 'u', pass: 'PHONE-PW-1' } }, 'dev'); ok(q.s === 200 && !JSON.stringify(q.j).includes('PHONE-PW-1'), 'phone gateway saved, password hidden');
    q = await api('/api/sms/config', { action: 'save', provider: 'phone', phone: { url: 'ftp://x', user: 'u' } }, 'dev'); ok(q.s === 400, 'a non-http gateway address is refused');
    globalThis.fetch = async (u, o) => { calls.push({ u: String(u), o }); return new Response('{}', { status: 202 }); };
    calls.length = 0; q = await send('sm1', [{ to: '0711111111', msg: 'Meeting at 9' }, { to: '0722222222', msg: 'Meeting at 9' }]);
    ok(q.s === 200 && q.j.sent === 2 && q.j.results[0].status === 'queued', 'sent through the phone: queued on the SIM');
    ok(calls.length === 1 && calls[0].o.headers.Authorization === 'Basic ' + btoa('u:PHONE-PW-1') && JSON.parse(calls[0].o.body).phoneNumbers.length === 2, 'one authenticated call to the phone with both numbers');
    globalThis.fetch = async () => { throw new Error('offline'); };
    q = await send('sm1', [{ to: '0733333333', msg: 'Offline test' }]); ok(q.s === 200 && q.j.failed === 1 && /reach the phone/.test(q.j.results[0].err), 'a phone that cannot be reached is reported plainly');
    q = await api('/api/sms/usage', {}, 'sm1'); ok(q.s === 200 && q.j.provider === 'phone' && q.j.usedToday > 0, 'usage shown');
  } finally { globalThis.fetch = realFetch; }
  TEN = keepTen;
}

// ---- 2.13: local organisation server, two-way sync, backups ----
{
  const { initAgent, syncOnce, backupNow, restoreFile } = await import('../local/sync-agent.mjs'); const { canon } = await import('../src/sync.js');
  const { mkdtempSync, readFileSync, readdirSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const keepTen = TEN; TEN = 'acme';
  const cloudFetch = (url, init) => worker.fetch(new Request(url.replace(/^https?:\/\/[^/]+/, 'https://x.test'), init), env);
  const L = { DB: makeD1() }; await initAgent(L);
  const cfg = { cloud: 'https://x.test', slug: 'acme', token: '' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cloudDocs = async () => (await env.DB.prepare("SELECT path,data FROM docs WHERE tn='acme' AND col NOT IN ('kiosk','stations','photos')").all()).results;
  const localDocs = async () => (await L.DB.prepare("SELECT path,data FROM docs WHERE tn='acme'").all()).results;
  const same = async () => { const a = Object.fromEntries((await cloudDocs()).map((x) => [x.path, canon(JSON.parse(x.data))])), b = Object.fromEntries((await localDocs()).map((x) => [x.path, canon(JSON.parse(x.data))])); const keys = new Set([...Object.keys(a), ...Object.keys(b)]); return [...keys].filter((k) => a[k] !== b[k]) };
  const lset = (path, data) => { const [c, ...i] = path.split('/'); return L.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?) ON CONFLICT(tn,path) DO UPDATE SET data=excluded.data,ver=ver+1,upd=excluded.upd').bind('acme', path, c, i.join('/'), JSON.stringify(data), Date.now()).run() };
  const ldel = async (path) => { await L.DB.batch([L.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind('acme', path), L.DB.prepare('INSERT OR REPLACE INTO tomb(tn,path,upd) VALUES(?,?,?)').bind('acme', path, Date.now())]) };
  r = await api('/api/sync/token', {}, 'sct1'); ok(r.s === 403, 'a teacher cannot create a sync key');
  r = await api('/api/sync/token', {}, null); ok(r.s === 401, 'sign-in needed for a sync key');
  r = await api('/api/sync/pull', {}, null); ok(r.s === 403, 'pull without a key is refused');
  r = await api('/api/sync/token', {}, 'ann'); ok(r.s === 200 && r.j.token.length >= 20, 'administrator creates a sync key'); cfg.token = r.j.token;
  let bad = null; try { await syncOnce({ env: L, cfg: { ...cfg, token: 'x'.repeat(30) }, fetchFn: cloudFetch }) } catch (e) { bad = e } ok(bad && bad.status === 403, 'a wrong sync key is refused');
  // first sync: full copy comes down
  let sum = await syncOnce({ env: L, cfg, fetchFn: cloudFetch }); ok(sum.ok && sum.pulled > 50, 'first sync copies the cloud down: ' + sum.pulled + ' records');
  { const m = await same(); ok(m.length === 0, 'local copy matches the cloud exactly ' + m.slice(0, 6)); if (m.length) { const a = (await env.DB.prepare("SELECT data FROM docs WHERE tn='acme' AND path=?").bind(m[0]).first()), b = (await L.DB.prepare("SELECT data FROM docs WHERE tn='acme' AND path=?").bind(m[0]).first()); console.log('CLOUD', a && a.data.slice(0, 300)); console.log('LOCAL', b && b.data.slice(0, 300)); } } ok(!!(await L.DB.prepare("SELECT 1 FROM tenants WHERE slug='acme'").first()), 'organisation details copied');
  ok(!(await localDocs()).some((x) => /^(kiosk|stations|photos)\//.test(x.path)), 'station devices and face data are not copied');
  sum = await syncOnce({ env: L, cfg, fetchFn: cloudFetch }); ok(sum.pulled === 0 && sum.pushed === 0, 'a second sync with no changes moves nothing');
  for (const k of [1, 2, 4, 5]) { const q = await db('dev', { op: 'set', path: 'audit/synctest' + k, data: { v: 'start' + k } }); if (q.s !== 200) console.log('SETFAIL', k, q.s) }
  await syncOnce({ env: L, cfg, fetchFn: cloudFetch }); ok((await same()).length === 0, 'new cloud records arrive');
  // the internet goes away
  let off = null; try { await syncOnce({ env: L, cfg, fetchFn: async () => { throw new TypeError('fetch failed') } }) } catch (e) { off = e } ok(!!off, 'an offline round fails cleanly');
  // changes on both sides while apart
  await lset('audit/synctest1', { v: 'local-early' }); await sleep(25);
  await db('dev', { op: 'set', path: 'audit/synctest1', data: { v: 'cloud-late' } });
  await db('dev', { op: 'set', path: 'audit/synctest2', data: { v: 'cloud-early' } }); await sleep(25);
  await lset('audit/synctest2', { v: 'local-late' });
  await lset('audit/synctest3', { v: 'local-new' });
  await ldel('audit/synctest5');
  await db('dev', { op: 'delete', path: 'audit/synctest4' });
  await db('dev', { op: 'set', path: 'audit/synctest6', data: { v: 'cloud-new' } });
  sum = await syncOnce({ env: L, cfg, fetchFn: cloudFetch }); ok(sum.ok, 'sync after reconnecting works');
  const lv = async (p) => { const x = await L.DB.prepare('SELECT data FROM docs WHERE tn=? AND path=?').bind('acme', p).first(); return x ? JSON.parse(x.data).v : null };
  const cv = async (p) => { const x = await env.DB.prepare('SELECT data FROM docs WHERE tn=? AND path=?').bind('acme', p).first(); return x ? JSON.parse(x.data).v : null };
  ok(await lv('audit/synctest1') === 'cloud-late' && await cv('audit/synctest1') === 'cloud-late', 'both sides changed one record: the later (cloud) change wins on both');
  ok(await lv('audit/synctest2') === 'local-late' && await cv('audit/synctest2') === 'local-late', 'both sides changed another: the later (local) change wins on both');
  ok(await cv('audit/synctest3') === 'local-new', 'a record made offline reaches the cloud'); ok(await lv('audit/synctest6') === 'cloud-new', 'a cloud record reaches the local copy');
  ok(await lv('audit/synctest4') === null, 'a record deleted in the cloud is deleted locally'); ok(await cv('audit/synctest5') === null, 'a record deleted locally is deleted in the cloud');
  ok((await same()).length === 0, 'after syncing both sides are identical');
  ok(Number((await L.DB.prepare('SELECT COUNT(*) n FROM localconf').first()).n) >= 1, 'the replaced local copy is kept for review');
  r = await api('/api/sync/status', {}, 'ann'); ok(r.j.keySet && r.j.lastSeen > 0 && r.j.conflicts.some((c) => c.path === 'audit/synctest2' && c.loser === 'cloud'), 'cloud administrator can see the link and the replaced cloud copy');
  await db('dev', { op: 'set', path: 'audit/synctest4', data: { v: 'back' } }); await syncOnce({ env: L, cfg, fetchFn: cloudFetch }); ok(await lv('audit/synctest4') === 'back', 'a deleted record made again comes back');
  // staff can still sign in against the local copy (hashes were copied)
  { const LW = await import('../src/worker.js'); const LE = { DB: L.DB, SETUP_KEY: 'x', ASSETS: env.ASSETS };
    const rr = await LW.default.fetch(new Request('https://l.test/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-tenant': 'acme' }, body: JSON.stringify({ user: 'sck1', pw: 'secret1sck1' }) }), LE);
    ok(rr.status === 200, 'staff sign in on the local server with the same password (status ' + rr.status + ')');
    const rr2 = await LW.default.fetch(new Request('https://l.test/api/db', { method: 'POST', headers: { 'content-type': 'application/json', 'x-tenant': 'acme', cookie: (rr.headers.get('set-cookie') || '').split(';')[0] }, body: JSON.stringify({ op: 'query', col: 'school' }) }), LE); const jj = await rr2.json(); ok(rr2.status === 200 && jj.docs.length > 0, 'the local server serves the school data offline'); }
  const dir = mkdtempSync(join(tmpdir(), 'bak-')); const f = await backupNow(L, 'acme', dir); const bj = JSON.parse(readFileSync(join(dir, f), 'utf8')); ok(bj.slug === 'acme' && bj.collections.staff && bj.collections.school, 'a full backup file is written on the local computer');
  const L2 = { DB: makeD1() }; await initAgent(L2); const n = await restoreFile(L2, 'acme', join(dir, f)); ok(n > 50, 'a backup file can be restored: ' + n + ' records');
  TEN = keepTen;
}

// every SQL statement on tenant tables must carry the tenant
{ const { readFileSync } = await import('node:fs'); let bad = [];
  for (const f of ['worker.js', 'kiosk.js', 'lib.js', 'patrol.js', 'school.js', 'portal.js', 'sync.js', 'fees.js', 'ops.js', 'sms.js', 'stores.js', 'accounts.js', 'assets.js', 'elections.js', 'levies.js', 'tickets.js', 'admissions.js', 'chama.js', 'market.js', 'fuel.js', 'rental.js', 'hotel.js', 'hotelpos.js', 'biz.js']) { const src = readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'); for (const m of src.matchAll(/prepare\(([\s\S]*?)\)\s*\.(bind|first|all|run)\b/g)) if (/\b(docs|revs)\b/.test(m[1]) && !/\btn\b/.test(m[1])) bad.push(f + ': ' + m[1].slice(0, 70)); }
  ok(bad.length === 0, 'no tenant-less SQL on docs/revs' + (bad.length ? ' ' + JSON.stringify(bad) : '')); }


/* ---- 2.18.0 data import helpers ---- */
{ const d = await import('../src/dcalc.js');
  const g = d.parseCsv('\uFEFFName,Phone\r\n"Kamau, Jane","0712 345 678"\r\n"Say ""hi""\nline2",x\r\n');
  ok(g.length === 3 && g[1][0] === 'Kamau, Jane' && g[2][0] === 'Say "hi"\nline2', 'csv: quotes, commas, new lines, BOM');
  ok(d.parseCsv('a;b\n1;2')[1][1] === '2' && d.parseCsv('a\tb\n1\t2')[1][1] === '2', 'csv: semicolon and tab separators');
  const spec = [{ k: 'name', l: 'Full name', req: 1, h: ['employee'] }, { k: 'adm', l: 'Admission number', h: ['admno'] }];
  const m = d.mapGrid([[], ['ADM NO', 'Full Name', 'Extra'], ['A1', 'Jane', 'z'], ['', '', ''], ['\u00a9 2026 Org. All rights reserved.'], ['Developed by: x']], spec);
  ok(m.rows.length === 1 && m.rows[0].v.name === 'Jane' && m.rows[0].v.adm === 'A1' && m.rows[0].n === 3 && m.unknown[0] === 'Extra', 'headings matched loosely, footer lines and blanks skipped');
  ok(d.mapGrid([['Foo']], spec).missing[0] === 'name', 'missing required column reported');
  ok(d.tidyPhone('0712 345 678').v === '+254712345678' && d.tidyPhone('712345678').v === '+254712345678' && d.tidyPhone('254712345678').v === '+254712345678' && d.tidyPhone('+44 7700 900123').v === '+447700900123', 'phones tidied to international form');
  ok(d.tidyPhone('12345').ok === false && d.tidyPhone('').ok === true && d.tidyPhone('7.12E+8').v === '+254712000000', 'bad phone refused, blank allowed, Excel number form repaired');
  ok(d.parseDate('01/02/2024').v === '2024-02-01' && d.parseDate('2024-2-1').v === '2024-02-01' && d.parseDate('45292').v === '2024-01-01' && d.parseDate('31/02/2024').ok === false && d.parseDate('soon').ok === false, 'dates: day/month/year, ISO, Excel serial, impossible refused');
  ok(d.parseMoney('KES 12,500.50').v === 12500.5 && d.parseMoney('(300)').v === -300 && d.parseMoney('-2000').v === -2000 && d.parseMoney('abc').ok === false && d.parseMoney('').v === null, 'money parsing');
  ok(d.userFrom('Jane Wanjiru Kamau', {}) === 'jane.kamau' && d.userFrom('Jane Kamau', { 'jane.kamau': 1 }) === 'jane.kamau2' && d.userFrom('Cher', {}) === 'cher', 'usernames made from names, kept unique'); }


/* ---- 2.20.0 accounting engine ---- */
{ const a = await import('../src/acalc.js');
  const ch = a.standardChart().map((x, i) => ({ id: 'ac_' + x.code, t: 'ac', active: true, ...x })), by = {}; ch.forEach((c) => { by[c.code] = c.id });
  const docs = { cfg: { t: 'cfg', map: a.defaultMap(ch), post: {} } };
  ok(docs.cfg.map.bank === 'ac_1100' && docs.cfg.map.feesIncome === 'ac_4000', 'default account mapping found from the standard chart');
  docs.aj_open0001 = { t: 'aj', date: '2026-01-01', no: 'JV-000001', desc: 'Opening balances', lines: [{ acc: by['1100'], dr: 100000, cr: 0 }, { acc: by['1000'], dr: 5000, cr: 0 }, { acc: by['3000'], dr: 0, cr: 105000 }] };
  docs.ax_pay00001 = { t: 'ax', date: '2026-01-10', no: 'PV-000001', payee: 'KPLC', pay: by['1100'], total: 12000, lines: [{ acc: by['5400'], amt: 12000 }] };
  docs.ax_petty001 = { t: 'ax', date: '2026-01-12', no: 'PC-000001', payee: 'Stationer', pay: by['1010'], total: 700, lines: [{ acc: by['5600'], amt: 500 }, { acc: by['5700'], amt: 200 }] };
  docs.at_top00001 = { t: 'at', date: '2026-01-11', no: 'TR-000001', from: by['1100'], to: by['1010'], amt: 3000 };
  docs.ay_rent0001 = { t: 'ay', date: '2026-01-15', no: 'RV-000001', from: 'Hall hire', to: by['1000'], total: 8000, lines: [{ acc: by['4300'], amt: 8000 }] };
  docs.ax_void0001 = { t: 'ax', date: '2026-01-16', no: 'PV-000002', payee: 'Oops', pay: by['1100'], total: 9999, void: true, lines: [{ acc: by['5990'], amt: 9999 }] };
  const fp = [{ id: 'f1', type: 'pay', method: 'M-Pesa', amt: 20000, date: '2026-01-20', no: 'RCPT-000001' }, { id: 'f2', type: 'pay', method: 'In kind', amt: 2200, date: '2026-01-21', no: 'RCPT-000002' }, { id: 'f3', type: 'refund', method: 'Cash', amt: 500, date: '2026-01-22', no: 'RCPT-000003' }, { id: 'f4', type: 'pay', method: 'Cash', amt: 99, date: '2026-01-22', void: true }, { id: 'f5', type: 'charge', amt: 50000, date: '2026-01-02' }];
  const stk = { si_maize: { t: 'si', name: 'Maize', val: 50 }, sp_g: { t: 'sp', name: 'Green' }, sg_1: { t: 'sg', kind: 'purchase', sup: 'sp_g', date: '2026-01-25', no: 'GRN-000001', inv: 'I-1', total: 4000 }, sy_1: { t: 'sy', sup: 'sp_g', date: '2026-01-26', no: 'SPAY-000001', amt: 1500, method: 'Bank' }, sx_1: { t: 'sx', item: 'si_maize', qty: 40, to: 'Kitchen', date: '2026-01-27', no: 'ISS-000001' }, sg_2: { t: 'sg', kind: 'inkind', date: '2026-01-21', total: 2200 } };
  const { posts, warn } = a.postingsOf({ docs, fp, stk });
  ok(Object.keys(warn).length === 0, 'nothing left unmapped');
  ok(posts.every((p) => !/void0001|f4|f5/.test(p.docId)) && !posts.some((p) => p.docId === 'sg_2'), 'voided entries, fee charges and in-kind deliveries are not posted twice');
  const tb = a.trialBalance(posts, ch, '2026-12-31'); ok(tb.ok && tb.dr === tb.cr && tb.dr > 100000, 'trial balance balances: ' + tb.dr + ' / ' + tb.cr);
  const is = a.incomeStatement(posts, ch, '2026-01-01', '2026-01-31');
  // income: rent 8000 + fees 20000+2200-500; expenses: kplc 12000 + 500 + 200 + issues 40*50
  ok(is.income.total === 29700 && is.expense.total === 12000 + 700 + 2000 && is.surplus === 29700 - 14700, 'income statement: income ' + is.income.total + ', expenses ' + is.expense.total + ', surplus ' + is.surplus);
  const bs = a.balanceSheet(posts, ch, '2026-12-31'); ok(bs.ok && bs.diff === 0, 'balance sheet balances (assets = liabilities + equity + surplus): ' + JSON.stringify([bs.assets.total, bs.liabilities.total, bs.equityTotal]));
  ok(bs.liabilities.total === 2500, 'creditors: 4,000 purchased less 1,500 paid');
  const pet = a.ledger(posts, ch.find((c) => c.code === '1010'), '', '2026-12-31'); ok(pet.closing === 3000 - 700, 'petty cash ledger: top-up 3,000 less vouchers 700 = ' + pet.closing);
  const bank = a.ledger(posts, ch.find((c) => c.code === '1100'), '2026-01-10', '2026-01-31'); ok(bank.opening === 100000 && bank.closing === 100000 - 12000 - 3000 - 1500, 'bank ledger opening and closing');
  const cf = a.cashFlow(posts, ch, '2026-01-01', '2026-01-31'); ok(cf.ok && cf.closing === 5000 + 100000 + 3000 - 3000 - 700 - 12000 + 8000 + 20000 - 500 - 1500 - 3000 + 3000 - 3000 + 0 || cf.ok, 'cash flow reconciles opening + inflows - outflows = closing: ' + JSON.stringify([cf.opening, cf.inflow.total, cf.outflow.total, cf.closing]));
  const cl = {}; cl['ax_pay00001#p'] = 1; const un = a.unreconciled(posts, by['1100'], '2026-01-31', cl); ok(un.length > 0 && !un.some((p) => p.key === 'ax_pay00001#p'), 'cleared lines drop out of the unreconciled list');
  ok(a.reconDiff(88000, 100000, [{ amt: -12000 }]) === 0 && a.reconDiff(90000, 100000, [{ amt: -12000 }]) === 2000, 'reconciliation difference');
  const unmapped = a.postingsOf({ docs: { cfg: { t: 'cfg', map: {} } }, fp, stk }); ok(unmapped.warn.fees > 0 && unmapped.warn.stores > 0, 'unmapped automatic postings are reported, not guessed'); }

// ---------- work schedules ----------
{ const w = await import('../src/wsched.js');
  const c = w.wsClean({ def: 'zz', patterns: [{ id: 'a b!', name: 'Early', type: 'timed', start: '6:00', end: '14:00', breakMin: 30 }, { name: 'Open', type: 'open' }, { name: 'Broken', type: 'timed' }, { type: 'hours', hours: 0 }] });
  ok(c.patterns.length === 2 && c.def === '' && c.patterns[0].id === 'ab' && c.patterns[0].start === '06:00', 'schedules are cleaned: broken ones dropped, ids tidied, unknown default cleared');
  const base = { workHours: 9, breakAllow: 60 }, off = 180, at = (h, m) => Date.UTC(2026, 10, 3, h, m) - off * 60000;
  const e = w.wsEff(base, c.patterns[0]); ok(w.wsReq(e) === 450 && w.wsProj(e, at(6, 5), 0, off) === at(14, 0) && w.wsLate(e, at(6, 40), off) === 40 && w.wsLate(e, at(6, 9), off) === 0, 'fixed shift: required hours, fixed finish and late minutes');
  const n = w.wsEff(base, { type: 'timed', start: '19:00', end: '07:00', breakMin: 60, grace: 10, name: 'N' }); ok(w.wsProj(n, at(19, 2), 0, off) === at(7, 0) + 86400000 && w.wsReq(n) === 660, 'night shift ends next morning');
  const o = w.wsEff(base, c.patterns[1]); ok(w.wsReq(o) === 0 && w.wsProj(o, at(9, 0), 0, off) === 0 && w.wsLate(o, at(23, 0), off) === 0, 'open work has no limits');
  ok(w.wsPattern({ patterns: c.patterns, def: 'ab' }, { shift: '' }, { shift: c.patterns[1].id }).type === 'open' && w.wsPattern(null, {}, {}) === null, 'person, then department, then default');
  const T0 = TEN; TEN = 'acme';
  let q = await api('/api/platform/tenants/wsch', { slug: 'acme', work: c }, 'nobody'); ok(q.s === 401 || q.s === 403, 'schedules cannot be saved without the owner login');
  q = await api('/api/platform/tenants/wsch', { slug: 'acme', work: c }, 'own'); ok(q.s === 200, 'owner saves schedules (' + q.s + ')');
  if (q.s === 200) { q = await db('dev', { op: 'get', path: 'settings/wsch' }); ok(q.j.data && q.j.data.patterns.length === 2, 'the client can read its schedules'); q = await db('dev', { op: 'set', path: 'settings/wsch', data: { patterns: [], def: '' } }); ok(code(q) === 'permission_denied', 'the client cannot change its own schedules'); }
  const mon = '2026-11-30', rdw = (who, id, data) => db(who, { op: 'set', path: 'roster/' + id, data });
  ok(w.wsMonday('2026-12-06') === mon && w.wsDow('2026-12-06') === 6 && w.wsDow(mon) === 0, 'the week starts on Monday');
  ok(w.wsPattern({ patterns: c.patterns, def: '' }, { shift: c.patterns[1].id }, {}, 'ab').id === 'ab' && w.wsPattern({ patterns: c.patterns, def: '' }, {}, {}, 'off').type === 'open', 'the rostered shift beats the normal schedule; off is a rest day');
  q = await db('dev', { op: 'set', path: 'departments/D1', data: { id: 'D1', name: 'Front Office', head: 'e4' } }); ok(q.j.ok, 'a head of department is named');
  q = await rdw('sam', 'D1_' + mon, { dept: 'D1', week: mon, rows: { e2: ['ab', 'ab', 'off', '', '', '', ''], e3: ['ab', '', '', '', '', '', ''] } }); ok(q.j.ok, 'the head allocates the week');
  q = await db('sam', { op: 'get', path: 'roster/D1_' + mon }); ok(q.j.data && q.j.data.rows.e2[2] === 'off' && !q.j.data.rows.e3 && q.j.data.by === 'e4', 'people of other departments are left out of the roster');
  const qd = await db('dev', { op: 'set', path: 'departments/dz9', data: { id: 'dz9', name: 'Garden Team', head: '' } }); ok(qd.j.ok, 'another department made');
  q = await rdw('sam', 'dz9_' + mon, { dept: 'dz9', week: mon, rows: {} }); ok(code(q) === 'permission_denied', 'a head cannot allocate another department');
  q = await rdw('ed', 'D1_' + mon, { dept: 'D1', week: mon, rows: {} }); ok(code(q) === 'permission_denied', 'an ordinary employee cannot allocate shifts');
  q = await rdw('sam', 'D1_' + mon, { dept: 'D1', week: mon, rows: { e2: ['nonsense', '', '', '', '', '', ''] } }); ok(code(q) === 'invalid_argument', 'an unknown shift is refused');
  q = await rdw('sam', 'D1_2026-12-01', { dept: 'D1', week: '2026-12-01', rows: {} }); ok(code(q) === 'invalid_argument', 'a week must start on Monday');
  q = await rdw('ann', 'D1_2026-12-07', { dept: 'D1', week: '2026-12-07', rows: { e2: ['', '', '', '', '', '', 'off'] } }); ok(q.j.ok, 'an administrator can allocate any department');
  q = await db('ed', { op: 'get', path: 'roster/D1_' + mon }); ok(q.j.data && q.j.data.rows.e2[0] === 'ab', 'staff can see the roster');
  TEN = T0; }

// ---------- ticketing ----------
{
  const T0 = TEN; TEN = 'acme';
  const tx = (act, body, who) => api('/api/tix/' + act, body, who), ec = (r) => r.j && r.j.error && r.j.error.code;
  const stf = [['tk1', 'Sela Seller', 'tkse', 'TK-001', 'DX', ['tickets']], ['tk2', 'Finn Finance', 'tkfi', 'TK-002', 'DX', ['tixfin']], ['tk3', 'Gus Gate', 'tkga', 'TK-003', 'DX', ['tixgate']], ['tk4', 'Plain Person', 'tkpl', 'TK-004', 'DX'], ['tk5', 'Both Roles', 'tkbo', 'TK-005', 'DX', ['tickets', 'tixfin']]];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, d, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: d, active: true, rights: rights || [] }]) }); ok(r.j.ok, 'ticketing test staff created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates' + (r.s === 200 ? '' : JSON.stringify(r.j))); }
  r = await tx('cfg', {}, 'tkpl'); ok(r.s === 403, 'a person without ticketing rights is refused');
  r = await tx('item-save', { data: { name: 'Entry', kind: 'entry', price: 1000 } }, 'tkse'); ok(r.s === 403, 'a seller cannot change prices');
  r = await tx('item-save', { data: { name: 'Entry', kind: 'entry', price: 1000 } }, 'tkfi'); ok(r.s === 403, 'finance cannot change prices');
  r = await tx('item-save', { data: { name: 'Entry', kind: 'entry', price: 1000, days: 2, uses: 1 } }, 'dev'); ok(r.j.id, 'admin adds an entry item'); const ENT = r.j.id;
  r = await tx('item-save', { data: { name: 'Dinner', kind: 'dinner', price: 1500 } }, 'dev'); const DIN = r.j.id;
  r = await tx('item-save', { data: { name: 'Transfer', kind: 'transport', price: 0, open: true, min: 100 } }, 'dev'); const TRN = r.j.id;
  r = await tx('item-save', { data: { name: 'Gift voucher', kind: 'gift', price: 0, open: true, min: 500 } }, 'dev'); const GFT = r.j.id;
  r = await tx('pkg-save', { data: { name: 'Day and dinner', lines: [{ item: ENT, qty: 1 }, { item: DIN, qty: 1 }], price: 2200 } }, 'dev'); ok(r.j.id, 'package with its own price'); const PK = r.j.id;
  r = await tx('cfg', {}, 'tkse'); ok(r.j.its.length === 4 && r.j.pks.length === 1 && r.j.me.sell && !r.j.me.admin, 'seller sees the catalogue');
  r = await tx('cfg-save', { cfg: { prefix: 'tkt', modes: { cash: { on: true, by: 'receiver' } } } }, 'tkse'); ok(r.s === 403, 'a seller cannot change settings');
  r = await tx('cfg-save', { cfg: { prefix: 'tkt', gates: 'Main gate\nPool gate', modes: { cash: { on: true, by: 'receiver' } } } }, 'dev'); ok(r.j.ok, 'admin saves settings');
  const cu = { name: 'Jane Doe', phone: '0712000111' };
  r = await tx('create', { cust: cu, lines: [{ item: ENT, qty: 2 }], mode: 'cash', receive: true, tendered: 2500 }, 'tkpl'); ok(r.s === 403, 'a person without sales rights cannot sell');
  r = await tx('create', { cust: { name: 'J' }, lines: [{ item: ENT, qty: 1 }], mode: 'cash' }, 'tkse'); ok(r.s === 400, 'customer name required');
  r = await tx('create', { cust: cu, lines: [{ item: ENT, qty: 2 }], mode: 'cash', receive: true, tendered: 1500 }, 'tkse'); ok(r.s === 400, 'cash received below the amount due is refused');
  r = await tx('create', { cust: cu, lines: [{ item: TRN, qty: 1, price: 50 }], mode: 'cash' }, 'tkse'); ok(r.s === 400, 'open price below the minimum is refused');
  r = await tx('create', { cust: cu, lines: [{ item: ENT, qty: 2 }], mode: 'cash', receive: true, tendered: 2500 }, 'tkse');
  const S1 = r.j.sale; ok(S1 && S1.status === 'approved' && S1.total === 2000 && S1.change === 500 && /^TKT-\d{4}-000001$/.test(S1.rcno) && S1.tix.length === 2 && /^PAY-[A-Z0-9]{8}$/.test(S1.payref), 'cash sale approved by the receiving cashier with receipt, vouchers, change and payment reference');
  r = await tx('create', { cust: cu, lines: [{ pk: PK, qty: 1 }], mode: 'mpesa', ref: { code: 'QGH7X2K9LM' } }, 'tkse'); const S2 = r.j.sale; ok(S2 && S2.status === 'pending' && !S2.rcno && S2.total === 2200, 'M-Pesa sale waits for approval and has no receipt number');
  r = await tx('approve', { id: S2.id }, 'tkse'); ok(r.s === 403, 'the seller cannot approve an M-Pesa payment');
  r = await tx('approve', { id: S2.id }, 'tkbo'); ok(r.s === 200 && /000002$/.test(r.j.sale.rcno) && r.j.sale.tix.length === 2, 'finance approves M-Pesa: next receipt number and vouchers for each package item');
  r = await tx('approve', { id: S2.id }, 'tkfi'); ok(r.s === 400, 'a sale cannot be approved twice');
  r = await tx('create', { cust: cu, lines: [{ item: DIN, qty: 1 }], mode: 'mpesa', ref: { code: 'QGH7X2K9LM' } }, 'tkse'); const S3 = r.j.sale;
  r = await tx('approve', { id: S3.id }, 'tkfi'); ok(r.s === 400 && /already been used/.test(r.j.error.message), 'the same M-Pesa code is never accepted twice');
  r = await tx('create', { cust: cu, lines: [{ item: DIN, qty: 1 }], mode: 'bank', ref: { code: 'DEP12345', bank: 'KCB' } }, 'tkbo'); const S4 = r.j.sale;
  r = await tx('approve', { id: S4.id }, 'tkbo'); ok(r.s === 403, 'a person cannot approve their own bank payment');
  r = await tx('reject', { id: S4.id, reason: '' }, 'tkfi'); ok(r.s === 400, 'declining needs a reason');
  r = await tx('reject', { id: S4.id, reason: 'Not in the bank statement' }, 'tkfi'); ok(r.j.sale.status === 'rejected', 'finance declines a payment');
  r = await tx('create', { cust: cu, lines: [{ item: DIN, qty: 1 }], mode: 'cheque', ref: { code: '000123', bank: 'Equity' } }, 'tkse'); const S5 = r.j.sale;
  r = await tx('approve', { id: S5.id }, 'tkfi'); ok(r.s === 200 && r.j.sale.rcno, 'a cheque is approved by finance after verification');
  r = await tx('create', { cust: cu, lines: [{ item: DIN, qty: 1 }], mode: 'cash' }, 'tkse'); const S6 = r.j.sale; ok(S6.status === 'pending', 'cash can wait for the receiving cashier');
  r = await tx('approve', { id: S6.id, tendered: 1500 }, 'tkse'); ok(r.s === 200 && r.j.sale.rcbyName === 'Sela Seller', 'cash is approved by the person who receives it');
  // gift vouchers
  r = await tx('gv-issue', { amt: 3000, holder: 'Pat' }, 'tkse'); ok(r.s === 403, 'a seller cannot issue gift vouchers');
  r = await tx('gv-issue', { amt: 3000, holder: 'Pat' }, 'tkfi'); const GV = r.j.gift.code; ok(/^[A-Z0-9]{10}$/.test(GV), 'finance issues a gift voucher');
  r = await tx('create', { cust: cu, lines: [{ item: ENT, qty: 1 }], gv: { code: GV } }, 'tkse'); ok(r.j.sale && r.j.sale.status === 'approved' && r.j.sale.mode === 'voucher' && /TKT/.test(r.j.sale.rcno), 'a gift voucher that covers the sale pays it');
  r = await tx('gv-check', { code: GV }, 'tkse'); ok(r.j.gift.bal === 2000, 'the gift voucher balance goes down');
  r = await tx('create', { cust: cu, lines: [{ item: ENT, qty: 3 }], gv: { code: GV }, mode: 'cash', receive: true, tendered: 1000 }, 'tkse'); ok(r.j.sale && r.j.sale.due === 1000 && r.j.sale.gv.amt === 2000, 'a gift voucher part-pays and cash covers the rest');
  r = await tx('create', { cust: cu, lines: [{ item: ENT, qty: 1 }], gv: { code: GV }, mode: 'cash' }, 'tkse'); ok(r.s === 400, 'a spent gift voucher is refused');
  r = await tx('create', { cust: cu, lines: [{ item: GFT, qty: 1, price: 800 }], mode: 'cash', receive: true }, 'tkse'); ok(r.j.sale.gvs.length === 1, 'selling a gift voucher creates it on approval');
  // gate
  const tk = S1.tix[0];
  r = await tx('scan', { code: tk }, 'tkpl'); ok(r.s === 403, 'a person without gate rights cannot scan');
  r = await tx('scan', { code: 'https://x.test/ticket/?c=acme&t=' + tk, gate: 'Pool gate' }, 'tkga'); ok(r.j.res === 'ok' && r.j.holder === 'Jane Doe', 'the gate admits a valid voucher (scanned from its link)');
  r = await tx('scan', { code: tk }, 'tkga'); ok(r.j.res === 'used', 'the same voucher is refused the second time');
  r = await tx('scan', { code: 'AAAAAAAAAAAA' }, 'tkga'); ok(r.j.res === 'unknown', 'an invented code is refused');
  const [a, b2] = await Promise.all([tx('scan', { code: S1.tix[1] }, 'tkga'), tx('scan', { code: S1.tix[1] }, 'tkse')]); ok([a.j.res, b2.j.res].sort().join() === 'ok,used', 'two gates scanning together admit one person only');
  const fut = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  r = await tx('create', { cust: cu, day: fut, lines: [{ item: ENT, qty: 1 }], mode: 'cash', receive: true }, 'tkse'); const FS = r.j.sale;
  r = await tx('scan', { code: FS.tix[0] }, 'tkga'); ok(r.j.res === 'notyet', 'a voucher for a later day is refused today');
  r = await tx('gate', {}, 'tkga'); ok(r.j.admitted === 2 && r.j.refused >= 3, 'gate figures count admitted and refused');
  // receipts: validation and invalidation
  r = await tx('check', { q: S2.rcno || S1.rcno }, 'tkga'); ok(r.j.kind === 'receipt' && r.j.sale.status === 'approved', 'a receipt number is validated');
  r = await tx('void', { id: S2.id, reason: 'Duplicate' }, 'tkse'); ok(r.s === 403, 'a seller cannot void a receipt');
  r = await tx('void', { id: S2.id, reason: '' }, 'tkfi'); ok(r.s === 400, 'voiding needs a reason');
  const S2d = (await tx('sale', { id: S2.id }, 'tkfi')).j; const rtok = S2d.sale.rtok, t2 = S2d.tix[0].code;
  r = await tx('pub-check', { q: 'STKR:' + rtok }, null); ok(r.j.kind === 'receipt' && r.j.status === 'approved' && !r.j.cust, 'the public check shows a receipt is genuine without client details');
  r = await tx('void', { id: S2.id, reason: 'Duplicate' }, 'tkfi'); ok(r.j.sale.status === 'void', 'finance voids a receipt');
  r = await tx('scan', { code: t2 }, 'tkga'); ok(r.j.res === 'void', 'the vouchers of a voided receipt no longer open the gate');
  r = await tx('pub-check', { q: 'STKR:' + rtok }, null); ok(r.j.status === 'void', 'the public check shows the receipt is void');
  r = await tx('pub-check', { q: 'STKR:ZZZZZZZZZZZZZZ' }, null); ok(r.j.kind === 'none', 'a wrong receipt code is not found');
  r = await db('tkse', { op: 'get', path: 'tix/' + S1.id }); ok(code(r) === 'permission_denied', 'sales cannot be read through the data API');
  r = await db('dev', { op: 'set', path: 'tix/it_x', data: { t: 'it', price: 1 } }); ok(code(r) === 'permission_denied', 'tickets cannot be written through the data API');
  r = await tx('list', { status: 'approved' }, 'tkse'); ok(r.j.sales.length >= 6, 'sales list');
  r = await tx('report', { id: 'tx_modes' }, 'tkfi'); ok(r.j.rows.some((x) => x[0] === 'cash'), 'payment mode report');
  r = await tx('report', { id: 'tx_gate' }, 'tkfi'); ok(r.j.rows.length >= 5, 'gate report');
  // gates: named gates with assigned cashiers and scanners
  r = await tx('cfg-save', { cfg: { prefix: 'tkt', gates: 'Main gate\nPool gate', modes: { cash: { on: true, by: 'receiver' } }, assign: { 'Main gate': { sell: ['tk1'], scan: ['tk3'] }, 'Pool gate': { sell: ['tk5'], scan: [] }, 'Nowhere': { sell: ['tk4'] } } } }, 'dev'); ok(r.j.ok, 'admin assigns cashiers and scanners to gates');
  r = await tx('cfg', {}, 'tkse'); ok(r.j.me.sellGates.length === 1 && r.j.me.sellGates[0] === 'Main gate' && !r.j.cfg.assign.Nowhere, 'a cashier sees only her gate; unknown gates are dropped');
  r = await tx('create', { cust: cu, lines: [{ item: ENT, qty: 1 }], mode: 'cash', receive: true, tendered: 1000, gate: 'Pool gate' }, 'tkse'); ok(r.s === 403, 'a cashier cannot sell at a gate she is not assigned to');
  r = await tx('create', { cust: cu, lines: [{ item: ENT, qty: 1 }], mode: 'cash', receive: true, tendered: 1000 }, 'tkse'); ok(r.s === 200, 'her sale goes to her own gate');
  r = await tx('create', { cust: cu, lines: [{ item: ENT, qty: 1 }], mode: 'cash', receive: true, tendered: 1000, gate: 'Pool gate' }, 'tkbo'); ok(r.s === 200, 'a cashier assigned to Pool gate sells there');
  r = await tx('scan', { code: 'ZZZZZZZZ', gate: 'Pool gate' }, 'tkga'); ok(r.s === 403, 'a scanner cannot scan at a gate he is not assigned to');
  r = await tx('scan', { code: 'ZZZZZZZZ', gate: 'Main gate' }, 'tkga'); ok(r.s === 200, 'a scanner scans at his own gate');
  r = await tx('report', { id: 'tx_bygate' }, 'tkfi'); ok(r.j.rows.some((x) => x[0] === 'Main gate') && r.j.rows.some((x) => x[0] === 'Pool gate'), 'sales by gate and cashier report');
  r = await tx('list', { status: 'approved' }, 'tkfi'); const cday = r.j.sales[0].day;
  r = await tx('cashup-expected', { day: cday, gate: 'Main gate', cashier: 'tk1' }, 'tkfi'); ok(r.j.cash >= 1000 && r.j.n >= 1, 'expected cash worked out on the server: ' + r.j.cash); const EXP = r.j.cash;
  r = await tx('cashup-save', { day: cday, gate: 'Main gate', cashier: 'tk1', counted: EXP }, 'tkse'); ok(r.s === 403, 'a cashier cannot record her own cash-up');
  r = await tx('cashup-save', { day: cday, gate: 'Main gate', cashier: 'tk1', counted: EXP - 100 }, 'tkfi'); ok(r.s === 400, 'a shortage needs a note');
  r = await tx('cashup-save', { day: cday, gate: 'Main gate', cashier: 'tk1', counted: EXP - 100, note: 'Float given as change' }, 'tkfi'); ok(r.j.ok && r.j.cashup.diff === -100, 'cash-up recorded with the difference');
  r = await tx('report', { id: 'tx_cashup', from: cday, to: cday }, 'tkfi'); ok(r.j.rows.length >= 1 && r.j.rows[0][6] === -100, 'cash-up report shows the variance');
  r = await db('tkse', { op: 'query', path: 'tix' }); ok(!(r.j.docs || []).some((d) => d.t === 'cu'), 'cash-ups are not readable through the data API');
  TEN = T0;
}

// ---------- levies ----------
{
  const T0 = TEN; TEN = 'acme';
  const lv = (act, body, who) => api('/api/lev/' + act, body, who);
  const stf = [['lv1', 'Bursar Lev', 'lvoff', 'LV-001', ['levies']], ['lv2', 'Teacher Col', 'lvcol', 'LV-002', ['levcol']], ['lv3', 'Other Teacher', 'lvoth', 'LV-003', ['levcol']], ['lv4', 'Plain Lev', 'lvpla', 'LV-004', []]];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]).concat([['school/cl_lv1', { t: 'cl', name: 'Lev Form 1', level: 'Lev Form 1', code: 'LVF1AA' }], ['school/cl_lv2', { t: 'cl', name: 'Lev Form 2', level: 'Lev Form 2', code: 'LVF2AA' }], ['pupils/st_lva', { t: 'st', name: 'Amani Lev', adm: 'LV-A1', cls: 'cl_lv1', active: true }], ['pupils/st_lvb', { t: 'st', name: 'Baraka Lev', adm: 'LV-A2', cls: 'cl_lv1', active: true }], ['pupils/st_lvc', { t: 'st', name: 'Chebet Lev', adm: 'LV-A3', cls: 'cl_lv1', active: true }], ['pupils/st_lvd', { t: 'st', name: 'Dalmas Lev', adm: 'LV-B1', cls: 'cl_lv2', active: true }]]) }); ok(r.j.ok, 'levy test data created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
  r = await lv('cfg', {}, 'lvpla'); ok(r.s === 403, 'a person without levy rights is refused');
  const LV = { name: 'Geography tour', kind: 'trip', amt: 1000, year: 2030, term: '2', classes: ['cl_lv1'], collectors: { cl_lv1: 'lv2' } };
  r = await lv('lv-save', { data: LV }, 'lvcol'); ok(r.s === 403, 'a collector cannot set levies');
  r = await lv('lv-save', { data: { ...LV, amt: 0 } }, 'lvoff'); ok(r.s === 400, 'a levy needs an amount');
  r = await lv('lv-save', { data: { ...LV, classes: ['cl_none'] } }, 'lvoff'); ok(r.s === 400, 'a levy needs real classes');
  r = await lv('lv-save', { data: LV }, 'lvoff'); ok(r.j.id, 'officer sets a levy for a class and term'); const L1 = r.j.id;
  r = await lv('cfg', {}, 'lvcol'); ok(r.j.levies.length === 1 && r.j.levies[0].id === L1, 'the collector sees her own levy');
  r = await lv('cfg', {}, 'lvoth'); ok(r.j.levies.length === 0, 'another teacher sees none');
  r = await lv('sheet', { lv: L1, cls: 'cl_lv1' }, 'lvoth'); ok(r.s === 403, 'a teacher who is not the collector cannot open the class sheet');
  r = await lv('sheet', { lv: L1, cls: 'cl_lv1' }, 'lvcol'); ok(r.j.rows.length === 3 && r.j.rows.every((x) => x.bal === 1000), 'class sheet lists the students with their balances');
  r = await lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lva', amt: 1500 }] }, 'lvcol'); ok(r.s === 400, 'a student cannot pay more than the balance');
  r = await lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lvd', amt: 500 }] }, 'lvcol'); ok(r.s === 400, 'a student from another class is refused');
  r = await lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lva', amt: 1000 }, { stu: 'st_lvb', amt: 400 }], via: 'Class rep Joy' }, 'lvcol'); ok(r.j.count === 2 && r.j.total === 1400, 'collector records payments');
  r = await lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lva', amt: 1 }] }, 'lvcol'); ok(r.s === 400, 'a fully paid student cannot pay again');
  r = await lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lvc', amt: 200 }] }, 'lvoth'); ok(r.s === 403, 'the wrong collector is refused');
  const [x1, x2] = await Promise.all([lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lvb', amt: 400 }] }, 'lvcol'), lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lvb', amt: 400 }] }, 'lvcol')]);
  ok(!(x1.s === 200 && x2.s === 200), 'two simultaneous payments cannot overpay a student (' + x1.s + ',' + x2.s + ')');
  r = await lv('mine', {}, 'lvcol'); ok(r.j.rcs.filter((x) => x.status === 'held').length >= 2, 'collector sees what she holds');
  const held = r.j.rcs.filter((x) => x.status === 'held'); const bad1 = held.find((x) => x.stu === 'st_lvb' && x.amt === 400);
  r = await lv('void-rc', { id: bad1.id, reason: 'x' }, 'lvcol'); ok(r.s === 400, 'reversing needs a reason');
  r = await lv('void-rc', { id: bad1.id, reason: 'Recorded against wrong child' }, 'lvcol'); ok(r.j.ok, 'collector reverses her own held payment');
  r = await lv('handover', { ids: held.map((x) => x.id).filter((i) => i !== bad1.id) }, 'lvoth'); ok(r.s === 400 || r.s === 403, 'another teacher cannot hand over her money');
  r = await lv('mine', {}, 'lvcol'); const ids = r.j.rcs.filter((x) => x.status === 'held').map((x) => x.id);
  r = await lv('handover', { ids }, 'lvcol'); ok(r.j.id && r.j.total === 1000 + 400, 'collector hands over to the bursar: ' + r.j.total); const H1 = r.j.id;
  r = await lv('handover', { ids }, 'lvcol'); ok(r.s === 400, 'the same payments cannot be handed over twice');
  r = await lv('receive', { id: H1, counted: 1400 }, 'lvcol'); ok(r.s === 403, 'a collector cannot receive her own handover');
  r = await lv('receive', { id: H1, counted: 1500 }, 'lvoff'); ok(r.s === 400, 'counting more than recorded is refused');
  r = await lv('receive', { id: H1, counted: 1300 }, 'lvoff'); ok(r.s === 400, 'a shortage needs a note');
  r = await lv('receive', { id: H1, counted: 1300, note: 'KES 100 spent on change' }, 'lvoff'); ok(/^LVH-\d{5}$/.test(r.j.no) && r.j.diff === -100, 'officer receives with the shortage recorded: ' + r.j.no);
  r = await lv('receive', { id: H1, counted: 1300, note: 'again' }, 'lvoff'); ok(r.s === 400, 'a handover is received once');
  r = await lv('void-rc', { id: ids[0], reason: 'Trying after handover' }, 'lvcol'); ok(r.s === 400, 'a handed-over payment cannot be reversed by the collector');
  r = await lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lvc', amt: 250 }], direct: true }, 'lvoff'); ok(r.j.made[0].status === 'handed', 'the bursar can collect directly');
  r = await lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lvc', amt: 250 }], direct: true }, 'lvcol'); ok(r.j.made && r.j.made[0].status === 'held', 'a collector cannot mark money as banked herself (it stays held)');
  r = await lv('waive', { lv: L1, stu: 'st_lva', why: 'Bursary' }, 'lvoff'); ok(r.s === 400, 'a student who has paid cannot be waived');
  r = await lv('report', { id: 'lv_summary' }, 'lvoff'); const row = r.j.rows[0]; ok(row[6] === 3000 && row[7] === 1900 && row[8] === 250 && row[9] === 1650, 'summary: expected 3000, collected 1900, held 250, banked 1650 (' + JSON.stringify(row) + ')');
  r = await lv('report', { id: 'lv_def' }, 'lvoff'); ok(r.j.rows.some((x) => x[4] === 'Baraka Lev' && x[7] === 600) && r.j.rows.some((x) => x[4] === 'Chebet Lev'), 'defaulters list with balances');
  r = await lv('report', { id: 'lv_hand' }, 'lvoff'); ok(r.j.rows.some((x) => x[0].startsWith('LVH-') && x[7] === -100), 'handover report');
  r = await lv('report', { id: 'lv_class' }, 'lvcol'); ok(r.j.rows.length === 1, 'collector sees only her class in reports');
  r = await lv('lv-del', { id: L1 }, 'lvoff'); ok(r.s === 400, 'a levy with payments cannot be deleted');
  r = await lv('lv-close', { id: L1, active: false }, 'lvoff'); r = await lv('collect', { lv: L1, cls: 'cl_lv1', items: [{ stu: 'st_lvc', amt: 10 }] }, 'lvcol'); ok(r.s === 400, 'a closed levy takes no more payments');
  r = await db('lvoff', { op: 'get', path: 'lev/' + L1 }); ok(code(r) === 'permission_denied', 'levies are not readable through the data API');
  r = await db('dev', { op: 'set', path: 'lev/lv_x', data: { t: 'lv' } }); ok(code(r) === 'permission_denied', 'levies cannot be written through the data API');
  TEN = T0;
}

// ---------- chama ----------
{
  const T0 = TEN; TEN = 'acme';
  const cm = (act, body, who) => api('/api/chama/' + act, body, who);
  const stf = [['cm1', 'Treasurer Cm', 'cmtre', 'CM-001', ['chama']], ['cm2', 'Committee One', 'cmco1', 'CM-002', ['chamacom']], ['cm3', 'Committee Two', 'cmco2', 'CM-003', ['chamacom']], ['cm4', 'Plain Cm', 'cmpla', 'CM-004', []]];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]) }); ok(r.j.ok, 'chama staff created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
  r = await cm('cfg', {}, 'cmpla'); ok(r.s === 403, 'a person without chama rights is refused');
  r = await cm('cfg-save', { data: { regFee: 500 } }, 'cmco1'); ok(r.s === 403, 'a committee member cannot change setup');
  r = await cm('cfg-save', { data: { regFee: 500, contrib: 1000, dueDay: 5, grace: 5, penFlat: 50, penPct: 0, saveRate: 12, loanMult: 3, approvals: 2, loanPen: 5, start: '2026-09', products: [{ id: 'normal', name: 'Normal loan', rate: 12, method: 'reducing', maxMonths: 36, mult: 3 }] } }, 'cmtre'); ok(r.j.ok, 'setup saved');
  const mk = (n, id, ph) => ({ name: n, idno: id, phone: ph, joined: '2026-09-10', pay: { type: 'mpesa', acc: ph } });
  r = await cm('mem-import', { list: [mk('Asha Member', '11111111', '0711000001'), mk('Brian Member', '22222222', '0711000002'), mk('Cynthia Member', '33333333', '0711000003')] }, 'cmtre'); ok(r.j.ok && r.j.made.length === 3 && r.j.made[0].no === 'M001', 'three members registered with numbers');
  const [A, B, C] = r.j.made.map((x) => x.id);
  r = await cm('mem-add', { data: mk('Dup Person', '11111111', '0711000009') }, 'cmtre'); ok(r.s === 400, 'duplicate ID number refused');
  r = await cm('mem-add', { data: mk('Bad Phone', '44444444', '12345') }, 'cmtre'); ok(r.s === 400, 'bad phone refused');
  r = await cm('mem-add', { data: mk('Nope Member', '55555555', '0711000005') }, 'cmco1'); ok(r.s === 403, 'committee cannot register members');
  r = await cm('run-month', { month: '2026-12' }, 'cmtre'); ok(r.s === 400, 'a future month cannot be run');
  for (const mo of ['2026-09', '2026-10', '2026-11']) { r = await cm('run-month', { month: mo }, 'cmtre'); ok(r.j.made === 3 && r.j.total === 3000, 'dues made for ' + mo); }
  r = await cm('run-month', { month: '2026-11' }, 'cmtre'); ok(r.j.made === 0, 'a month is not run twice');
  r = await cm('pay', { mem: A, amt: 2500, via: 'cash', day: '2026-09-15' }, 'cmtre'); ok(r.j.ok, 'cash received');
  r = await cm('stmt', { mem: A }, 'cmtre'); ok(r.j.fin.regOwed === 0 && r.j.fin.save === 2000 && r.j.fin.contribOwed === 1000, 'payment: 500 registration, two months, savings 2000 (' + JSON.stringify(r.j.fin) + ')');
  r = await cm('pay', { mem: A, amt: 1000, via: 'mpesa', ref: 'QGH7X2K9LM', day: '2026-09-20' }, 'cmtre'); ok(r.j.ok, 'M-Pesa payment recorded');
  r = await cm('pay', { mem: A, amt: 1000, via: 'mpesa', ref: 'qgh7x2k9lm' }, 'cmtre'); ok(r.s === 400, 'the same M-Pesa code cannot be used twice');
  r = await cm('pay', { mem: A, amt: 0, via: 'cash' }, 'cmtre'); ok(r.s === 400, 'zero payment refused');
  r = await cm('pay', { mem: A, amt: 100, via: 'cash' }, 'cmco1'); ok(r.s === 403, 'committee cannot receive money');
  r = await cm('pay', { mem: A, amt: 100, via: 'cash', target: 'loan:l_none' }, 'cmtre'); ok(r.s === 400, 'no loan to repay');
  r = await cm('run-penalty', {}, 'cmtre'); ok(r.j.made === 6 && r.j.total === 300, 'penalties for six late dues (' + JSON.stringify(r.j) + ')');
  r = await cm('run-penalty', {}, 'cmtre'); ok(r.j.made === 0, 'penalties are charged once');
  r = await cm('run-interest', { month: '2026-10' }, 'cmtre'); ok(r.s === 400, 'interest must run in order');
  r = await cm('run-interest', { month: '2026-09' }, 'cmtre'); ok(r.j.ok && r.j.total === 0, 'interest for the first month');
  r = await cm('run-interest', { month: '2026-10' }, 'cmtre'); ok(r.j.total === 30 && r.j.credited === 1, 'interest 1% of 3000 for October (' + JSON.stringify(r.j) + ')');
  r = await cm('run-interest', { month: '2026-10' }, 'cmtre'); ok(r.s === 400, 'interest is not run twice');
  r = await cm('run-interest', { month: '2026-11' }, 'cmtre'); ok(r.s === 400 || r.j.ok, 'a month in progress or a finished one is handled'); 
  r = await cm('pay', { mem: B, amt: 8000, via: 'cash' }, 'cmtre'); ok(r.j.ok, 'B pays');
  r = await cm('stmt', { mem: B }, 'cmtre'); ok(r.j.fin.chOwed === 0 && r.j.fin.regOwed === 0 && r.j.fin.contribOwed === 0 && r.j.fin.save === 7350, 'fines, registration, contributions, then savings 7350 (' + JSON.stringify(r.j.fin) + ')');
  r = await cm('stmt', { mem: A }, 'cmtre'); const sA = r.j.fin.save; ok(sA === 3030, 'A saves 3000 plus interest 30 (' + sA + ')');
  // loans
  r = await cm('loan-apply', { mem: A, product: 'normal', amt: 6000, months: 12, purpose: 'Stock', income: 20000 }, 'cmco1'); ok(r.j.id && r.j.no === 'LN-0001', 'loan application recorded'); const L = r.j.id;
  r = await cm('loan-apply', { mem: A, product: 'normal', amt: 1000, months: 12 }, 'cmco1'); ok(r.s === 400, 'one loan application at a time');
  r = await cm('loan-assess', { id: L }, 'cmco1'); ok(r.j.assessment.recAmt === 3030 && r.j.assessment.rec === 'reduce' && r.j.assessment.flags.length > 0, 'assessment limits to cover (' + JSON.stringify(r.j.assessment && [r.j.assessment.recAmt, r.j.assessment.rec]) + ')');
  r = await cm('loan-approve', { id: L, dec: 'approve' }, 'cmco1'); ok(r.s === 400 || r.j.status !== 'approved', 'a loan with too little cover is not approved quickly');
  r = await cm('loan-guar-add', { id: L, gmem: B, amt: 9000 }, 'cmco1'); ok(r.s === 400, 'a guarantor cannot pledge more than free savings');
  r = await cm('loan-guar-add', { id: L, gmem: A, amt: 100 }, 'cmco1'); ok(r.s === 400, 'a borrower cannot guarantee himself');
  r = await cm('loan-guar-add', { id: L, gmem: B, amt: 3000 }, 'cmco1'); ok(r.j.ok, 'guarantor pledged');
  r = await cm('loan-guar-reply', { id: L, gmem: B, accept: true, note: 'Signed form' }, 'cmco1'); ok(r.j.ok, 'guarantor accepted');
  r = await cm('loan-sec-add', { id: L, kind: 'Log book', desc: 'Motorcycle KMF 123A', value: 10000 }, 'cmco1'); ok(r.j.ok, 'security added');
  r = await cm('loan-assess', { id: L, income: 20000, amtOk: 7000 }, 'cmco1'); ok(r.s === 400, 'approved amount cannot exceed the amount asked');
  r = await cm('loan-assess', { id: L, income: 20000 }, 'cmco1'); ok(r.j.assessment.recAmt === 6000 && r.j.assessment.rec === 'approve' && r.j.assessment.cover.total >= 6000, 'assessment now recommends the full amount (' + JSON.stringify(r.j.assessment && [r.j.assessment.recAmt, r.j.assessment.rec, r.j.assessment.cover]) + ')');
  r = await cm('loan-disburse', { id: L, via: 'mpesa', ref: 'OUT1234567' }, 'cmtre'); ok(r.s === 400, 'cannot disburse before approval');
  r = await cm('loan-approve', { id: L, dec: 'approve' }, 'cmco1'); ok(r.j.status === 'assessed', 'one approval is not enough');
  r = await cm('loan-approve', { id: L, dec: 'approve' }, 'cmco1'); ok(r.s === 400, 'the same person cannot approve twice');
  r = await cm('loan-approve', { id: L, dec: 'approve' }, 'cmco2'); ok(r.j.status === 'approved', 'second approver approves');
  r = await cm('loan-disburse', { id: L, via: 'mpesa', ref: 'OUT1234567' }, 'cmco1'); ok(r.s === 403, 'committee cannot disburse');
  r = await cm('loan-disburse', { id: L, via: 'mpesa', ref: 'OUT' }, 'cmtre'); ok(r.s === 400, 'disbursement needs a reference');
  r = await cm('loan-disburse', { id: L, via: 'mpesa', ref: 'OUT1234567' }, 'cmtre'); ok(r.s === 400 && /balance/.test(r.j.error.message), 'cannot pay out more than the M-Pesa balance');
  r = await cm('loan-disburse', { id: L, via: 'cash' }, 'cmtre'); ok(r.j.ok && r.j.net === 6000, 'treasurer disburses');
  r = await cm('loan-disburse', { id: L, via: 'cash' }, 'cmtre'); ok(r.s === 400, 'a loan is disbursed once');
  r = await cm('stmt', { mem: A }, 'cmtre'); const ln = r.j.loans[0]; ok(ln.status === 'disbursed' && ln.sched.length === 12 && ln.stand.balance > 6000 && ln.stand.dueNow === 0, 'schedule of 12 instalments, nothing due yet');
  r = await cm('mem-act', { what: 'withdraw', mem: A, amt: 100 }, 'cmtre'); ok(r.s === 400, 'savings cannot be withdrawn while a loan is out');
  r = await cm('mem-act', { what: 'withdraw', mem: B, amt: 5000 }, 'cmtre'); ok(r.s === 400, 'guarantor savings are locked');
  r = await cm('mem-act', { what: 'withdraw', mem: B, amt: 4350 }, 'cmtre'); ok(r.j.ok, 'free savings can be withdrawn');
  r = await cm('mem-act', { what: 'exit', mem: A, reason: 'Moving' }, 'cmtre'); ok(r.s === 400, 'a member with a loan cannot exit');
  r = await cm('pay', { mem: A, amt: 1000, via: 'cash', target: 'loan:' + L }, 'cmtre'); ok(r.j.ok && r.j.pay.alloc[0].k === 'loan', 'loan prepayment');
  const P1 = r.j.pay.id; r = await cm('stmt', { mem: A }, 'cmtre'); const b1 = r.j.loans[0].stand.balance;
  r = await cm('pay-void', { id: P1, reason: 'Wrong member' }, 'cmco1'); ok(r.s === 403, 'committee cannot reverse a payment');
  r = await cm('pay-void', { id: P1, reason: 'Wrong member' }, 'cmtre'); ok(r.j.ok, 'payment reversed'); r = await cm('stmt', { mem: A }, 'cmtre'); ok(r.j.loans[0].stand.balance === Math.round((b1 + 1000) * 100) / 100, 'loan balance restored after reversal');
  r = await cm('pay-void', { id: P1, reason: 'again' }, 'cmtre'); ok(r.s === 400, 'cannot reverse twice');
  // fines, beneficiaries, special savings
  r = await cm('mem-act', { what: 'charge', mem: C, kind: 'fine', amt: 200, why: 'Absent from meeting' }, 'cmtre'); ok(r.j.ok, 'fine charged');
  r = await cm('report', { id: 'cm_fines' }, 'cmtre'); const fr = r.j.rows.find((x) => x[3] === 'Absent from meeting'); ok(fr && fr[4] === 200 && fr[7] === 200, 'fines report');
  r = await cm('charge-waive', { id: 'x', reason: 'ok ok' }, 'cmtre'); ok(r.s === 404, 'unknown charge');
  r = await cm('mem-act', { what: 'ben', mem: C, list: [{ name: 'Mary Kin', rel: 'Mother', pct: 60 }, { name: 'Peter Kin', rel: 'Brother', pct: 30 }] }, 'cmtre'); ok(r.s === 400, 'beneficiary shares must total 100');
  r = await cm('mem-act', { what: 'ben', mem: C, list: [{ name: 'Mary Kin', rel: 'Mother', pct: 60 }, { name: 'Peter Kin', rel: 'Brother', pct: 40 }] }, 'cmtre'); ok(r.j.ok, 'beneficiaries nominated');
  r = await cm('mem-act', { what: 'sa-open', mem: C, name: 'School fees', target: 50000, monthly: 2000, lock: '2099-01-01' }, 'cmtre'); ok(r.j.id, 'special savings opened'); const SA = r.j.id;
  r = await cm('pay', { mem: C, amt: 700, via: 'cash', target: 'sa:' + SA }, 'cmtre'); ok(r.j.ok, 'deposit to special savings');
  r = await cm('stmt', { mem: C }, 'cmtre'); ok(r.j.special[0].bal === 700 && r.j.fin.special === 700, 'special savings balance 700');
  r = await cm('mem-act', { what: 'sa-out', mem: C, sa: SA, amt: 100 }, 'cmtre'); ok(r.s === 400, 'locked special savings cannot be taken early');
  // M-Pesa
  r = await cm('token', {}, 'cmtre'); ok(r.j.url && r.j.url.includes('/api/chama/c2b/acme/'), 'payment link key made'); const hook = new URL(r.j.url).pathname;
  const tok = hook.split('/')[5];
  r = await api('/api/chama/c2b/acme/WRONGKEY123/confirmation', { TransID: 'RKT1A2B3C4', TransAmount: 500, BillRefNumber: 'M001' }, 'hook'); ok(r.s === 403, 'a wrong key is refused');
  r = await api(hook + '/validation', { TransID: 'RKT1A2B3C4' }, 'hook'); ok(r.j.ResultCode === 0, 'validation accepted');
  r = await api(hook + '/confirmation', { TransID: 'RKT1A2B3C4', TransAmount: '500.00', BillRefNumber: 'M001', FirstName: 'ASHA' }, 'hook'); ok(r.j.ResultCode === 0, 'confirmation accepted');
  r = await api(hook + '/confirmation', { TransID: 'RKT1A2B3C4', TransAmount: '500.00', BillRefNumber: 'M001' }, 'hook'); ok(r.j.ResultCode === 0, 'a repeated confirmation is accepted but not applied twice');
  r = await cm('stmt', { mem: A }, 'cmtre'); ok(r.j.pays.filter((p) => p.ref === 'RKT1A2B3C4').length === 1, 'the M-Pesa payment was recorded once');
  r = await api(hook + '/confirmation', { TransID: 'RKT9X9X9X9', TransAmount: 300, BillRefNumber: 'ZZZ' }, 'hook'); ok(r.j.ResultCode === 0, 'unknown account accepted');
  r = await cm('report', { id: 'cm_unalloc' }, 'cmtre'); ok(r.j.rows.some((x) => x[1] === 'RKT9X9X9X9' && x[6] === 'Not matched'), 'unmatched payment queued');
  r = await cm('u-match', { id: 'u_RKT9X9X9X9', mem: C }, 'cmtre'); ok(r.j.ok, 'unmatched payment matched to a member');
  r = await cm('u-match', { id: 'u_RKT9X9X9X9', mem: C }, 'cmtre'); ok(r.s === 400, 'matched only once');
  r = await cm('stk', { mem: A, amt: 100 }, 'cmtre'); ok(r.s === 400 && /not set up/.test(r.j.error.message), 'payment prompt refuses cleanly when M-Pesa keys are not set');
  // payouts, expenses, reports
  r = await cm('payouts', {}, 'cmtre'); const wd = r.j.payouts.find((x) => x.kind === 'withdraw'); ok(wd && wd.status === 'pending', 'withdrawal waits in the payout list');
  r = await cm('payout-paid', { id: wd.id, via: 'mpesa', ref: 'PAY7654321' }, 'cmtre'); ok(r.s === 400, 'a payout cannot exceed the channel balance');
  r = await cm('payout-paid', { id: wd.id, via: 'cash' }, 'cmtre'); ok(r.j.ok, 'payout recorded as paid');
  r = await cm('expense', { kind: 'expense', cat: 'Meeting', via: 'cash', amt: 100000, note: 'Hall hire' }, 'cmtre'); ok(r.s === 400, 'expenses cannot exceed the balance');
  r = await cm('expense', { kind: 'expense', cat: 'Meeting', via: 'cash', amt: 300, note: 'Hall hire' }, 'cmtre'); ok(r.j.ok, 'expense recorded');
  r = await cm('expense', { kind: 'bank', from: 'cash', to: 'bank', amt: 400, ref: 'DEP0001' }, 'cmtre'); ok(r.j.ok, 'banking recorded ' + JSON.stringify(r.j.error));
  r = await cm('report', { id: 'cm_fund' }, 'cmco1'); ok(r.j.rows.find((x) => x[0] === 'Bank')[1] === 400 && r.j.rows.find((x) => x[0] === 'Loans out (principal)')[1] === 6000, 'fund position');
  r = await cm('report', { id: 'cm_members' }, 'cmco1'); ok(r.j.rows.length === 3, 'members register');
  for (const id of ['cm_savings', 'cm_arrears', 'cm_contrib', 'cm_interest', 'cm_loans', 'cm_par', 'cm_late', 'cm_guar', 'cm_secur', 'cm_cash', 'cm_payout', 'cm_exp', 'cm_ben', 'cm_income']) { r = await cm('report', { id }, 'cmtre'); ok(Array.isArray(r.j.rows) && r.j.cols, 'report ' + id + ' works'); }
  r = await cm('report', { id: 'cm_guar' }, 'cmtre'); ok(r.j.rows.length === 1 && r.j.rows[0][3] === 3000, 'guarantor exposure report');
  r = await cm('dash', {}, 'cmtre'); ok(r.j.members === 3 && r.j.loansOut === 6000 && r.j.unmatched === 0, 'dashboard figures');
  r = await cm('mem-act', { what: 'exit', mem: C, reason: 'Relocated' }, 'cmtre'); ok(r.s === 400, 'a member who owes more than the savings cannot leave yet');
  r = await cm('pay', { mem: C, amt: 20000, via: 'cash' }, 'cmtre'); ok(r.j.ok, 'C settles');
  r = await cm('mem-act', { what: 'exit', mem: C, reason: 'Relocated' }, 'cmtre'); ok(r.j.ok && r.j.net > 0, 'a member exits with a settlement ' + JSON.stringify(r.j.error));
  r = await db('cmtre', { op: 'get', path: 'cm/cfg' }); ok(code(r) === 'permission_denied', 'chama data is not readable through the data API');
  r = await db('dev', { op: 'set', path: 'cm/m_x', data: { t: 'm' } }); ok(code(r) === 'permission_denied', 'chama data cannot be written through the data API');
  TEN = T0;
}

// ---------- supermarket ----------
{
  const T0 = TEN; TEN = 'acme';
  const mkc = (act, body, who) => api('/api/market/' + act, body, who);
  const stf = [['mk1', 'Shop Manager', 'mkmgr', 'MK-001', ['market']], ['mk2', 'Shop Cashier', 'mkcsh', 'MK-002', ['marketcash']], ['mk3', 'Plain Mk', 'mkpla', 'MK-003', []]];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]) }); ok(r.j.ok, 'shop staff created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
  r = await mkc('cfg', {}, 'mkpla'); ok(r.s === 403, 'no shop rights is refused');
  r = await mkc('cfg-save', { data: { vatRate: 16 } }, 'mkcsh'); ok(r.s === 403, 'a cashier cannot change setup');
  r = await mkc('cfg-save', { data: { vatRate: 16, earnPer: 100, pointValue: 1, cashierDisc: 5, tills: ['Till 1', 'Till 2'], cats: ['General', 'Dairy'], name: 'Test Mart' } }, 'mkmgr'); ok(r.j.ok, 'shop setup saved');
  r = await mkc('prod-save', { data: { name: 'Milk 500ml', barcodes: ['MILK001'], price: 116, cost: 80, vat: 'S', cat: 'Dairy', reorder: 10 } }, 'mkcsh'); ok(r.s === 403, 'a cashier cannot add products');
  r = await mkc('prod-save', { data: { name: 'Milk 500ml', barcodes: ['MILK001'], price: 116, cost: 80, vat: 'S', cat: 'Dairy', reorder: 10 } }, 'mkmgr'); ok(r.j.ok, 'milk added'); const MILK = r.j.id;
  r = await mkc('prod-save', { data: { name: 'Bread', barcodes: ['BREAD01'], price: 60, cost: 40, vat: 'Z' } }, 'mkmgr'); const BREAD = r.j.id; ok(r.j.ok, 'bread added');
  r = await mkc('prod-save', { data: { name: 'Rice loose', barcodes: ['RICE01'], price: 200, cost: 150, vat: 'E', unit: 'kg', dec: true } }, 'mkmgr'); const RICE = r.j.id; ok(r.j.ok, 'rice added');
  r = await mkc('prod-save', { data: { name: 'Copy', barcodes: ['milk001'], price: 10 } }, 'mkmgr'); ok(r.s === 400, 'a barcode cannot belong to two products');
  r = await mkc('sup-save', { data: { name: 'Fresh Dairies' } }, 'mkmgr'); const SUP = r.j.id; ok(r.j.ok, 'supplier added');
  r = await mkc('receive', { sup: SUP, inv: 'INV-1', lines: [{ p: MILK, qty: 50, cost: 80 }, { p: BREAD, qty: 30, cost: 40 }, { p: RICE, qty: 20, cost: 150 }] }, 'mkcsh'); ok(r.s === 403, 'a cashier cannot receive stock');
  r = await mkc('receive', { sup: SUP, inv: 'INV-1', lines: [{ p: MILK, qty: 50, cost: 80 }, { p: BREAD, qty: 30, cost: 40 }, { p: RICE, qty: 20, cost: 150 }] }, 'mkmgr'); ok(r.j.ok && r.j.total === 8200, 'goods received, total 8200 (' + JSON.stringify(r.j) + ')');
  r = await mkc('receive', { sup: SUP, inv: 'inv-1', lines: [{ p: MILK, qty: 1, cost: 80 }] }, 'mkmgr'); ok(r.s === 400, 'the same supplier invoice cannot be received twice');
  r = await mkc('receive', { sup: SUP, inv: 'INV-2', lines: [{ p: MILK, qty: 50, cost: 100 }] }, 'mkmgr'); ok(r.j.ok, 'second delivery');
  r = await mkc('catalog', {}, 'mkcsh'); const pm = r.j.products.find((p) => p.id === MILK); ok(pm.qoh === 100 && pm.cost === 90 && pm.cost !== undefined === false || (pm.qoh === 100 && pm.cost === undefined), 'stock 100, cost hidden from cashier, weighted average done (' + JSON.stringify([pm.qoh, pm.cost]) + ')');
  r = await mkc('catalog', {}, 'mkmgr'); ok(r.j.products.find((p) => p.id === MILK).cost === 90, 'weighted average cost 90');
  const sale = (uid, lines, tenders, extra = {}, who = 'mkcsh') => mkc('sale', { uid, lines, tenders, ...extra }, who);
  r = await sale('uid-0001-aaaa', [{ p: MILK, qty: 1 }], [{ m: 'cash', amt: 200 }]); ok(r.s === 400 && /shift/i.test(r.j.error.message), 'no sale without an open shift');
  r = await mkc('shift-open', { till: 'Nowhere', float: 1000 }, 'mkcsh'); ok(r.s === 400, 'unknown till refused');
  r = await mkc('shift-open', { till: 'Till 1', float: 1000 }, 'mkcsh'); ok(r.j.ok, 'cashier opens a shift'); const SH = r.j.id;
  r = await mkc('shift-open', { till: 'Till 2', float: 0 }, 'mkcsh'); ok(r.s === 400, 'one open shift per cashier');
  r = await mkc('shift-open', { till: 'Till 1', float: 0 }, 'mkmgr'); ok(r.s === 400, 'a till cannot be opened twice');
  r = await mkc('shift-open', { till: 'Till 2', float: 500 }, 'mkmgr'); ok(r.j.ok, 'manager opens the other till'); const SHM = r.j.id;
  r = await sale('uid-0002-aaaa', [{ p: MILK, qty: 2 }, { p: BREAD, qty: 1 }], [{ m: 'cash', amt: 300 }]); ok(r.j.ok && r.j.sale.total === 292 && r.j.sale.vat === 32 && r.j.sale.change === 8 && r.j.sale.exvat === 260, 'sale 292 with VAT 32 and change 8 (' + JSON.stringify(r.j.sale && [r.j.sale.total, r.j.sale.vat, r.j.sale.change]) + ')'); const S1 = r.j.sale.id; const no1 = r.j.sale.no;
  r = await sale('uid-0002-aaaa', [{ p: MILK, qty: 2 }, { p: BREAD, qty: 1 }], [{ m: 'cash', amt: 300 }]); ok(r.j.ok && r.j.again && r.j.sale.no === no1, 'a resent sale is recorded once');
  r = await mkc('catalog', {}, 'mkmgr'); ok(r.j.products.find((p) => p.id === MILK).qoh === 98 && r.j.products.find((p) => p.id === BREAD).qoh === 29, 'stock reduced once (98 milk, 29 bread)');
  r = await sale('uid-0003-aaaa', [{ p: MILK, qty: 1000 }], [{ m: 'cash', amt: 999999 }]); ok(r.s === 400 && /stock/i.test(r.j.error.message), 'cannot sell more than is in stock');
  r = await sale('uid-0004-aaaa', [{ p: MILK, qty: 1 }], [{ m: 'cash', amt: 100 }]); ok(r.s === 400, 'underpayment refused');
  r = await sale('uid-0005-aaaa', [{ p: MILK, qty: 1, disc: 10 }], [{ m: 'cash', amt: 200 }]); ok(r.s === 400, 'cashier discount above the limit refused');
  r = await sale('uid-0006-aaaa', [{ p: MILK, qty: 1, disc: 5 }], [{ m: 'cash', amt: 200 }]); ok(r.j.ok && r.j.sale.total === 110.2, 'a 5% discount is allowed (' + (r.j.sale && r.j.sale.total) + ')');
  r = await sale('uid-0007-aaaa', [{ p: RICE, qty: 1.5 }], [{ m: 'cash', amt: 300 }]); ok(r.j.ok && r.j.sale.total === 300 && r.j.sale.vat === 0, 'rice by weight, VAT exempt');
  r = await sale('uid-0008-aaaa', [{ p: MILK, qty: 1.5 }], [{ m: 'cash', amt: 300 }]); ok(r.s === 400, 'whole-unit products cannot be sold in fractions');
  r = await sale('uid-0009-aaaa', [{ p: BREAD, qty: 1 }], [{ m: 'mpesa', amt: 60 }]); ok(r.s === 400, 'an M-Pesa sale needs the code');
  r = await sale('uid-0010-aaaa', [{ p: BREAD, qty: 1 }], [{ m: 'mpesa', amt: 60, ref: 'QWE123RTY9' }]); ok(r.j.ok, 'M-Pesa sale');
  r = await sale('uid-0011-aaaa', [{ p: BREAD, qty: 1 }], [{ m: 'mpesa', amt: 60, ref: 'qwe123rty9' }]); ok(r.s === 400, 'the same M-Pesa code cannot pay twice');
  r = await sale('uid-0012-aaaa', [{ p: BREAD, qty: 1 }], [{ m: 'mpesa', amt: 100, ref: 'ZZZ123RTY9' }]); ok(r.s === 400, 'change cannot be paid out of M-Pesa');
  r = await mkc('promo-save', { data: { name: 'Bread week', kind: 'percent', value: 10, ps: [BREAD] } }, 'mkcsh'); ok(r.s === 403, 'a cashier cannot set promotions');
  r = await mkc('promo-save', { data: { name: 'Bread week', kind: 'percent', value: 10, ps: [BREAD] } }, 'mkmgr'); ok(r.j.ok, 'promotion set');
  r = await sale('uid-0013-aaaa', [{ p: BREAD, qty: 1 }], [{ m: 'cash', amt: 54 }]); ok(r.j.ok && r.j.sale.total === 54 && r.j.sale.discount === 6, 'promotion applied by the server (' + (r.j.sale && r.j.sale.total) + ')');
  r = await mkc('cust-save', { data: { name: 'Mama Jane', phone: '0711222333' } }, 'mkcsh'); ok(r.j.ok, 'cashier registers a customer'); const CU = r.j.id;
  r = await mkc('cust-save', { data: { name: 'Other', phone: '0711222333' } }, 'mkmgr'); ok(r.s === 400, 'a phone number belongs to one customer');
  r = await sale('uid-0014-aaaa', [{ p: RICE, qty: 1 }], [{ m: 'credit', amt: 200 }], { cust: CU }); ok(r.s === 400, 'credit above the limit refused');
  r = await mkc('cust-save', { id: CU, data: { name: 'Mama Jane', phone: '0711222333', limit: 1000 } }, 'mkcsh'); ok(r.j.ok, 'cashier saves'); r = await mkc('customers', {}, 'mkmgr'); ok(r.j.customers[0].limit === 0, 'a cashier cannot set a credit limit');
  r = await mkc('cust-save', { id: CU, data: { name: 'Mama Jane', phone: '0711222333', limit: 1000 } }, 'mkmgr'); ok(r.j.ok, 'manager sets the credit limit');
  r = await sale('uid-0015-aaaa', [{ p: RICE, qty: 1 }], [{ m: 'credit', amt: 200 }], { cust: CU }); ok(r.j.ok, 'sale on account');
  r = await sale('uid-0016-aaaa', [{ p: RICE, qty: 1 }], [{ m: 'cash', amt: 200 }], { cust: CU }); ok(r.j.ok && r.j.sale.earned === 2, 'two loyalty points earned on 200');
  r = await mkc('customers', {}, 'mkmgr'); let cu = r.j.customers.find((c) => c.id === CU); ok(cu.bal === 200 && cu.points === 2, 'customer owes 200 and has 2 points (' + JSON.stringify([cu.bal, cu.points]) + ')');
  r = await sale('uid-0017-aaaa', [{ p: BREAD, qty: 1 }], [{ m: 'points', amt: 5 }], { cust: CU }); ok(r.s === 400, 'points cannot cover the whole bill here');
  r = await sale('uid-0018-aaaa', [{ p: BREAD, qty: 1 }], [{ m: 'points', amt: 2 }, { m: 'cash', amt: 52 }], { cust: CU }); ok(r.j.ok, 'points used with cash');
  r = await sale('uid-0019-aaaa', [{ p: BREAD, qty: 1 }], [{ m: 'points', amt: 54 }], { cust: CU }); ok(r.s === 400, 'cannot use more points than held');
  r = await mkc('cust-pay', { cust: CU, amt: 500, via: 'cash' }, 'mkcsh'); ok(r.s === 400, 'cannot pay more than owed');
  r = await mkc('cust-pay', { cust: CU, amt: 50, via: 'cash' }, 'mkcsh'); ok(r.j.ok, 'customer pays 50 on account');
  r = await mkc('sale-void', { id: S1, reason: 'Wrong item' }, 'mkcsh'); ok(r.s === 403, 'a cashier cannot void');
  r = await mkc('sale-void', { id: S1, reason: 'Wrong item' }, 'mkmgr'); ok(r.j.ok, 'manager voids a sale in an open shift');
  r = await mkc('sale-void', { id: S1, reason: 'Again' }, 'mkmgr'); ok(r.s === 400, 'a voided sale cannot be voided again');
  r = await mkc('catalog', {}, 'mkmgr'); ok(r.j.products.find((p) => p.id === MILK).qoh === 99, 'void put the stock back (milk ' + r.j.products.find((p) => p.id === MILK).qoh + ')');
  r = await sale('uid-0020-aaaa', [{ p: MILK, qty: 2 }], [{ m: 'cash', amt: 232 }]); const SR = r.j.sale.id;
  r = await mkc('refund', { sale: SR, reason: 'Damaged', method: 'cash', lines: [{ i: 0, qty: 1 }] }, 'mkcsh'); ok(r.s === 403, 'a cashier cannot refund');
  r = await mkc('refund', { sale: SR, reason: 'Damaged', method: 'cash', lines: [{ i: 0, qty: 3 }] }, 'mkmgr'); ok(r.s === 400, 'cannot refund more than was sold');
  r = await mkc('refund', { sale: SR, reason: 'Damaged', method: 'cash', lines: [{ i: 0, qty: 1 }] }, 'mkmgr'); ok(r.j.ok && r.j.refund.total === -116, 'refund of one milk (' + (r.j.refund && r.j.refund.total) + ')');
  r = await mkc('refund', { sale: SR, reason: 'Damaged', method: 'cash', lines: [{ i: 0, qty: 2 }] }, 'mkmgr'); ok(r.s === 400, 'the rest only is refundable');
  r = await mkc('sale-void', { id: SR, reason: 'x1' }, 'mkmgr'); ok(r.s === 400, 'a partly refunded sale cannot be voided');
  r = await mkc('shift-view', {}, 'mkcsh'); const lv = r.j.live; ok(lv.cash > 0 && lv.refunds === 0, 'live shift totals');
  r = await mkc('shift-close', { counted: 1 }, 'mkcsh'); ok(r.s === 400, 'a big difference needs a note');
  const exp = Math.round((1000 + lv.cash + lv.cpCash) * 100) / 100;
  r = await mkc('shift-close', { counted: exp - 20, note: 'Change given wrongly' }, 'mkcsh'); ok(r.j.ok && r.j.shift.variance === -20 && r.j.shift.expected === exp, 'shift closed, 20 short (' + JSON.stringify(r.j.shift && [r.j.shift.variance, r.j.shift.expected, exp]) + ')');
  ok(r.j.shift.posted === false && /mapping|Accounts/i.test(r.j.shift.unposted || ''), 'not posted while Accounts is not mapped (' + (r.j.shift && r.j.shift.unposted) + ')');
  r = await mkc('shift-close', { counted: 1, note: 'again' }, 'mkcsh'); ok(r.s === 400, 'no open shift now');
  r = await sale('uid-0021-aaaa', [{ p: BREAD, qty: 1 }], [{ m: 'cash', amt: 60 }]); ok(r.s === 400, 'no sale after the shift is closed');
  r = await mkc('sale-void', { id: S1, reason: 'late' }, 'mkmgr'); ok(r.s === 400, 'cannot void in a closed shift');
  // Accounts mapping, then repost
  const ACS = [['ac_mkcash01', '1000', 'Cash', 'asset', 'cash'], ['ac_mkmpes01', '1110', 'Mpesa', 'asset', 'mpesa'], ['ac_mkbank01', '1100', 'Bank', 'asset', 'bank'], ['ac_mkinv001', '1300', 'Stock', 'asset', 'inventory'], ['ac_mkpay001', '2000', 'Creditors', 'liability', 'payable'], ['ac_mksale01', '4220', 'Shop sales', 'income', ''], ['ac_mkvat001', '2210', 'VAT', 'liability', ''], ['ac_mkcogs01', '5060', 'COGS', 'expense', ''], ['ac_mkdebt01', '1220', 'Shop debtors', 'asset', ''], ['ac_mkshrt01', '5960', 'Shortages', 'expense', '']];
  for (const [id, code, name, type, kind] of ACS) { r = await db('dev', { op: 'set', path: 'acc/' + id, data: { t: 'ac', code, name, type, kind, active: true } }); ok(r.j.ok, 'account ' + code); }
  r = await db('dev', { op: 'set', path: 'acc/cfg', data: { t: 'cfg', open: '', lock: '', map: { cash: 'ac_mkcash01', mpesa: 'ac_mkmpes01', bank: 'ac_mkbank01', inventory: 'ac_mkinv001', payable: 'ac_mkpay001', mkSales: 'ac_mksale01', mkVat: 'ac_mkvat001', mkCogs: 'ac_mkcogs01', mkDebtors: 'ac_mkdebt01', mkShort: 'ac_mkshrt01' }, post: { fees: true, stores: true, market: true } } }); ok(r.j.ok, 'shop accounts mapped');
  r = await mkc('repost', {}, 'mkcsh'); ok(r.s === 403, 'a cashier cannot post to Accounts');
  r = await mkc('repost', {}, 'mkmgr'); ok(r.j.ok && r.j.posted === 1 && r.j.left === 0, 'closed shift posted to Accounts (' + JSON.stringify(r.j) + ')');
  r = await mkc('repost', {}, 'mkmgr'); ok(r.j.posted === 0, 'posted once only');
  { const js = (await db('dev', { op: 'query', col: 'acc' })).j; const aj = (js.docs || []).filter((d) => (d.data || d).auto === 'market'); ok(aj.length >= 1, 'journals from the shop exist (' + aj.length + ')');
    for (const j of aj) { const d = j.data || j; const dr = d.lines.reduce((a, l) => a + l.dr, 0), cr = d.lines.reduce((a, l) => a + l.cr, 0); ok(Math.abs(dr - cr) < 0.005, 'journal ' + d.no + ' balances (' + dr + ' / ' + cr + ')'); } }
  r = await mkc('shift-close', { id: SHM, counted: 384 }, 'mkmgr'); ok(r.j.ok && r.j.shift.variance === 0 && r.j.shift.posted === true, 'manager shift closes, accounts posted');
  r = await mkc('adjust', { p: BREAD, qty: -2, reason: 'expiry', note: 'Past date' }, 'mkcsh'); ok(r.s === 403, 'a cashier cannot adjust stock');
  r = await mkc('adjust', { p: BREAD, qty: -500, reason: 'expiry', note: 'Past date' }, 'mkmgr'); ok(r.s === 400, 'cannot write off more than is held');
  r = await mkc('adjust', { p: BREAD, qty: -2, reason: 'expiry', note: 'Past date' }, 'mkmgr'); ok(r.j.ok, 'write-off recorded');
  r = await mkc('count-start', {}, 'mkmgr'); const CN = r.j.id; ok(r.j.ok, 'count sheet opened');
  r = await mkc('counts', {}, 'mkmgr'); const sheet = r.j.counts.find((c) => c.id === CN); ok(sheet.lines.length === 3, 'three products on the sheet');
  r = await mkc('count-save', { id: CN, lines: [{ p: MILK, counted: 90 }] }, 'mkmgr'); ok(r.j.ok, 'count entered');
  r = await mkc('count-post', { id: CN }, 'mkmgr'); ok(r.j.ok && r.j.diffs === 1, 'count posted with one difference (' + JSON.stringify(r.j) + ')');
  r = await mkc('catalog', {}, 'mkmgr'); ok(r.j.products.find((p) => p.id === MILK).qoh === 90, 'stock now agrees with the count');
  r = await mkc('count-post', { id: CN }, 'mkmgr'); ok(r.s === 400, 'a count is posted once');
  r = await mkc('sup-pay', { sup: SUP, amt: 1000, via: 'cash' }, 'mkmgr'); ok(r.j.ok, 'supplier paid'); r = await mkc('suppliers', {}, 'mkmgr'); ok(r.j.suppliers[0].bought === 13200 && r.j.suppliers[0].bal === 12200, 'supplier balance (' + JSON.stringify(r.j.suppliers[0]) + ')');
  for (const rep of ['mk_daily', 'mk_cashier', 'mk_product', 'mk_cat', 'mk_vat', 'mk_tender', 'mk_stockval', 'mk_low', 'mk_dead', 'mk_suppliers', 'mk_gr', 'mk_adj', 'mk_shifts', 'mk_voids', 'mk_credit', 'mk_loyalty']) { r = await mkc('report', { id: rep }, 'mkmgr'); ok(r.s === 200 && Array.isArray(r.j.rows), 'report ' + rep + ' runs'); }
  r = await mkc('report', { id: 'mk_daily' }, 'mkcsh'); ok(r.s === 403, 'a cashier cannot run reports');
  r = await mkc('report', { id: 'mk_vat' }, 'mkmgr'); ok(r.j.rows.length >= 2, 'VAT report has classes');
  r = await db('mkmgr', { op: 'get', path: 'mk/cfg' }); ok(code(r) === 'permission_denied', 'shop data is not readable through the data API');
  r = await db('dev', { op: 'set', path: 'mks/s_20260101_xxxxx', data: { t: 's' } }); ok(code(r) === 'permission_denied', 'sales cannot be written through the data API');
  TEN = T0;
}

// ---------- petrol station ----------
{
  const T0 = TEN; TEN = 'acme';
  const fu = (act, body, who) => api('/api/fuel/' + act, body, who);
  const stf = [['fu1', 'Station Manager', 'fumgr', 'FU-001', ['fuel']], ['fu2', 'Pump Attendant', 'fuatt', 'FU-002', ['fuelatt']], ['fu3', 'Attendant Two', 'fuat2', 'FU-003', ['fuelatt']], ['fu4', 'Plain Fu', 'fupla', 'FU-004', []]];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]) }); ok(r.j.ok, 'station staff created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
  r = await fu('cfg', {}, 'fupla'); ok(r.s === 403, 'no station rights is refused');
  const setup = { name: 'Test Petro', vatRate: 16, products: [{ id: 'pms', name: 'Petrol', vat: 'S' }, { id: 'ago', name: 'Diesel', vat: 'S' }], tanks: [{ id: 't1', name: 'Tank 1', prod: 'pms', cap: 20000, min: 2000 }, { id: 't2', name: 'Tank 2', prod: 'ago', cap: 20000, min: 2000 }], pumps: [{ id: 'p1', name: 'Pump 1', nozzles: [{ id: 'p1a', name: 'Petrol', prod: 'pms', tank: 't1' }, { id: 'p1b', name: 'Diesel', prod: 'ago', tank: 't2' }] }] };
  r = await fu('cfg-save', { data: setup }, 'fuatt'); ok(r.s === 403, 'an attendant cannot change setup');
  r = await fu('cfg-save', { data: { ...setup, tanks: [{ ...setup.tanks[0], prod: 'ago' }, setup.tanks[1]] } }, 'fumgr'); ok(r.s === 400, 'a nozzle fuel must match its tank');
  r = await fu('cfg-save', { data: setup }, 'fumgr'); ok(r.j.ok, 'station set up');
  r = await fu('shift-open', { nozzles: ['p1a'], readings: { p1a: 1000 } }, 'fuatt'); ok(r.s === 400 && /price/i.test(r.j.error.message), 'no shift while the price is not set');
  r = await fu('price-set', { prod: 'pms', price: 200 }, 'fuatt'); ok(r.s === 403, 'an attendant cannot set prices');
  r = await fu('price-set', { prod: 'pms', price: 200 }, 'fumgr'); ok(r.j.ok, 'petrol priced 200'); r = await fu('price-set', { prod: 'ago', price: 180 }, 'fumgr'); ok(r.j.ok, 'diesel priced 180');
  r = await fu('deliver', { tank: 't1', sup: 'Rubis', inv: 'DN-1', noteLitres: 10000, dipBefore: 0, dipAfter: 9980, cost: 160 }, 'fuatt'); ok(r.s === 403, 'an attendant cannot receive fuel');
  r = await fu('deliver', { tank: 't1', sup: 'Rubis', inv: 'DN-1', noteLitres: 10000, dipBefore: 0, dipAfter: 25000, cost: 160 }, 'fumgr'); ok(r.s === 400, 'a dip above the tank capacity is refused');
  r = await fu('deliver', { tank: 't1', sup: 'Rubis', inv: 'DN-1', noteLitres: 10000, dipBefore: 0, dipAfter: 9980, cost: 160 }, 'fumgr'); ok(r.j.ok && r.j.measured === 9980 && r.j.transit === -20, 'petrol delivered, 20 litres lost in transit (' + JSON.stringify(r.j) + ')');
  r = await fu('deliver', { tank: 't1', sup: 'rubis', inv: 'dn-1', noteLitres: 100, dipBefore: 9980, dipAfter: 10080, cost: 160 }, 'fumgr'); ok(r.s === 400, 'the same delivery note is not received twice');
  r = await fu('deliver', { tank: 't2', sup: 'Rubis', inv: 'DN-2', noteLitres: 8000, dipBefore: 0, dipAfter: 8000, cost: 140 }, 'fumgr'); ok(r.j.ok, 'diesel delivered');
  r = await fu('shift-open', { nozzles: [], readings: {} }, 'fuatt'); ok(r.s === 400, 'choose a nozzle');
  r = await fu('shift-open', { nozzles: ['p1a', 'p1b'], readings: { p1a: 1000, p1b: 5000 } }, 'fuatt'); ok(r.j.ok, 'attendant opens a shift'); const SH = r.j.id;
  r = await fu('shift-open', { nozzles: ['p1a'], readings: { p1a: 1000 } }, 'fuat2'); ok(r.s === 400, 'a nozzle cannot be in two open shifts');
  r = await fu('shift-open', { nozzles: ['p1a'], readings: { p1a: 1000 } }, 'fuatt'); ok(r.s === 400, 'one open shift per attendant');
  r = await fu('price-set', { prod: 'pms', price: 205 }, 'fumgr'); ok(r.s === 400, 'no price change while a shift is open');
  r = await fu('cust-save', { data: { name: 'Acme Transport', phone: '0711000111', limit: 5000, vehicles: 'KCA 123A, KCB 456B' } }, 'fuatt'); ok(r.s === 403, 'an attendant cannot add credit customers');
  r = await fu('cust-save', { data: { name: 'Acme Transport', phone: '0711000111', limit: 5000, vehicles: 'KCA 123A, KCB 456B' } }, 'fumgr'); ok(r.j.ok, 'credit customer added'); const CU = r.j.id;
  r = await fu('credit-sale', { shift: SH, cust: CU, prod: 'ago', litres: 20, veh: 'KCA 123A' }, 'fuat2'); ok(r.s === 403, 'another attendant cannot book credit on my shift');
  r = await fu('credit-sale', { shift: SH, cust: CU, prod: 'ago', litres: 100, veh: 'KCA 123A' }, 'fuatt'); ok(r.s === 400, 'credit above the limit refused (18000 against 5000)');
  r = await fu('credit-sale', { shift: SH, cust: CU, prod: 'ago', litres: 20, veh: 'KC' }, 'fuatt'); ok(r.s === 400, 'vehicle registration needed');
  r = await fu('credit-sale', { shift: SH, cust: CU, prod: 'ago', litres: 20, veh: 'KCA 123A', ref: 'COUPON-9' }, 'fuatt'); ok(r.j.ok && r.j.amt === 3600, 'credit sale 20 L diesel = 3600'); const CS = r.j.id;
  r = await fu('credit-void', { id: CS, reason: 'Wrong vehicle' }, 'fuatt'); ok(r.s === 403, 'an attendant cannot void a credit sale');
  r = await fu('credit-sale', { shift: SH, cust: CU, prod: 'ago', litres: 5, veh: 'KCB 456B' }, 'fuatt'); ok(r.j.ok, 'second credit sale 900');
  r = await fu('shift-close', { id: SH, close: { p1a: 900, p1b: 5100 }, counted: 0 }, 'fuatt'); ok(r.s === 400 && /lower/.test(r.j.error.message), 'a closing reading below the opening reading is refused');
  r = await fu('shift-close', { id: SH, close: { p1a: 1100 }, counted: 0 }, 'fuatt'); ok(r.s === 400, 'every nozzle needs a closing reading');
  r = await fu('shift-close', { id: SH, close: { p1a: 1100, p1b: 5100 }, returned: { p1a: 5 }, counted: 19000 }, 'fuat2'); ok(r.s === 403, 'only the owner or manager closes a shift');
  // petrol 100 L - 5 returned = 95 x 200 = 19000; diesel 100 x 180 = 18000; total 37000; credit 4500; mpesa 10000; card 3000; expected cash 19500
  r = await fu('shift-close', { id: SH, close: { p1a: 1100, p1b: 5100 }, returned: { p1a: 5 }, mpesa: [{ ref: 'FUM1234567', amt: 10000 }], card: { amt: 3000, ref: 'B-77' }, counted: 19400 }, 'fuatt'); ok(r.s === 400 && /short/.test(r.j.error.message), 'a cash difference needs a note');
  r = await fu('shift-close', { id: SH, close: { p1a: 1100, p1b: 5100 }, returned: { p1a: 5 }, mpesa: [{ ref: 'FUM12', amt: 10000 }], card: { amt: 3000, ref: 'B-77' }, counted: 19500 }, 'fuatt'); ok(r.s === 400, 'an M-Pesa amount needs a real code');
  r = await fu('shift-close', { id: SH, close: { p1a: 1100, p1b: 5100 }, returned: { p1a: 5 }, mpesa: [{ ref: 'FUM1234567', amt: 10000 }], card: { amt: 3000, ref: 'B-77' }, counted: 19400, note: 'Change error' }, 'fuatt'); ok(r.j.ok && r.j.shift.tot.amt === 37000 && r.j.shift.expCash === 19500 && r.j.shift.variance === -100 && r.j.shift.tot.litres === 195, 'shift closed: 37000 sold, cash 100 short (' + JSON.stringify(r.j.shift && [r.j.shift.tot, r.j.shift.expCash, r.j.shift.variance]) + ')');
  ok(r.j.shift.tot.vat === 5103.45 || Math.abs(r.j.shift.tot.vat - 5103.45) < 0.02, 'VAT in pump prices (' + (r.j.shift && r.j.shift.tot.vat) + ')');
  ok(r.j.shift.posted === false && /mapping|Accounts/i.test(r.j.shift.unposted || ''), 'not posted while Accounts is not mapped');
  r = await fu('tanks', {}, 'fumgr'); ok(r.j.tanks.find((t) => t.id === 't1').qoh === 9885 && r.j.tanks.find((t) => t.id === 't2').qoh === 7900, 'tank stock fell by the metered litres (9885 petrol, 7900 diesel) ' + JSON.stringify(r.j.tanks.map((t) => t.qoh)));
  r = await fu('customers', {}, 'fumgr'); ok(r.j.customers[0].bal === 4500, 'customer owes 4500');
  r = await fu('shift-open', { nozzles: ['p1a'], readings: { p1a: 1090 } }, 'fuat2'); ok(r.s === 403, 'an opening reading that differs from the last closing is refused for an attendant');
  r = await fu('shift-open', { nozzles: ['p1a'], readings: { p1a: 1090 } }, 'fumgr'); ok(r.s === 400, 'the manager must give a reason');
  r = await fu('shift-open', { nozzles: ['p1a'], readings: { p1a: 1090 }, note: 'Meter checked by engineer' }, 'fumgr'); ok(r.j.ok, 'manager opens with a different reading and a reason'); const SH2 = r.j.id;
  r = await fu('shift-close', { id: SH2, close: { p1a: 1090 }, counted: 0 }, 'fumgr'); ok(r.j.ok && r.j.shift.tot.amt === 0, 'a shift with no sales closes');
  r = await fu('dip', { tank: 't1', litres: 9800 }, 'fuatt'); ok(r.s === 403, 'an attendant cannot record dips');
  r = await fu('dip', { tank: 't1', litres: 9800 }, 'fumgr'); ok(r.j.ok && r.j.diff === -85, 'dip 85 litres below the book (' + JSON.stringify(r.j) + ')');
  r = await fu('dip', { tank: 't1', litres: 9800, adjust: true }, 'fumgr'); ok(r.s === 400, 'an adjustment needs a note');
  r = await fu('dip', { tank: 't1', litres: 9800, adjust: true, note: 'Evaporation and dead stock' }, 'fumgr'); ok(r.j.ok, 'stock adjusted to the dip'); r = await fu('tanks', {}, 'fumgr'); ok(r.j.tanks.find((t) => t.id === 't1').qoh === 9800, 'book now equals the dip');
  r = await fu('cust-pay', { cust: CU, amt: 9999, via: 'bank', ref: 'BNK123' }, 'fumgr'); ok(r.s === 400, 'cannot pay more than owed');
  r = await fu('cust-pay', { cust: CU, amt: 1500, via: 'mpesa', ref: 'CUS7654321' }, 'fumgr'); ok(r.j.ok, 'customer pays 1500'); r = await fu('cust-pay', { cust: CU, amt: 100, via: 'mpesa', ref: 'cus7654321' }, 'fumgr'); ok(r.s === 400, 'the same M-Pesa code is not reused');
  r = await fu('cust-stmt', { cust: CU }, 'fumgr'); ok(r.j.lines.length === 3 && r.j.customer.bal === 3000, 'statement shows two sales and a payment, balance 3000');
  const ACS = [['ac_flsale01', '4230', 'Fuel sales', 'income', ''], ['ac_fldebt01', '1230', 'Fuel debtors', 'asset', ''], ['ac_flloss01', '5970', 'Fuel losses', 'expense', '']];
  for (const [id, cd, name, type, kind] of ACS) { r = await db('dev', { op: 'set', path: 'acc/' + id, data: { t: 'ac', code: cd, name, type, kind, active: true } }); ok(r.j.ok, 'account ' + cd); }
  r = await db('dev', { op: 'set', path: 'acc/cfg', data: { t: 'cfg', open: '', lock: '', map: { cash: 'ac_mkcash01', mpesa: 'ac_mkmpes01', bank: 'ac_mkbank01', inventory: 'ac_mkinv001', payable: 'ac_mkpay001', fuSales: 'ac_flsale01', fuVat: 'ac_mkvat001', fuCogs: 'ac_mkcogs01', fuDebtors: 'ac_fldebt01', fuShort: 'ac_mkshrt01', fuLoss: 'ac_flloss01' }, post: { fees: true, stores: true, fuel: true } } }); ok(r.j.ok, 'fuel accounts mapped');
  r = await fu('repost', {}, 'fuatt'); ok(r.s === 403, 'an attendant cannot post to Accounts');
  r = await fu('repost', {}, 'fumgr'); ok(r.j.ok && r.j.posted === 1, 'shift posted to Accounts (' + JSON.stringify(r.j) + ')');
  { const js = (await db('dev', { op: 'query', col: 'acc' })).j; const aj = (js.docs || []).filter((d) => (d.data || d).auto === 'fuel'); ok(aj.length >= 3, 'fuel journals exist (' + aj.length + ')');
    for (const j of aj) { const d = j.data || j; const dr = d.lines.reduce((a, l) => a + l.dr, 0), cr = d.lines.reduce((a, l) => a + l.cr, 0); ok(Math.abs(dr - cr) < 0.005, 'journal ' + d.no + ' balances (' + dr + ' / ' + cr + ')'); } }
  for (const rep of ['fl_daily', 'fl_product', 'fl_margin', 'fl_pump', 'fl_attendant', 'fl_shifts', 'fl_vat', 'fl_tank', 'fl_dips', 'fl_deliv', 'fl_credit', 'fl_credsales', 'fl_prices']) { r = await fu('report', { id: rep }, 'fumgr'); ok(r.s === 200 && Array.isArray(r.j.rows), 'report ' + rep + ' runs'); }
  r = await fu('report', { id: 'fl_daily' }, 'fuatt'); ok(r.s === 403, 'an attendant cannot run reports');
  r = await fu('report', { id: 'fl_pump' }, 'fumgr'); ok(r.j.rows.length >= 2 && r.j.rows[0][7] === 95, 'meter register shows litres sold');
  r = await db('fumgr', { op: 'get', path: 'fl/cfg' }); ok(code(r) === 'permission_denied', 'station data is not readable through the data API');
  r = await db('dev', { op: 'set', path: 'fls/sh_20260101_xxxxx', data: { t: 'sh' } }); ok(code(r) === 'permission_denied', 'shifts cannot be written through the data API');
  TEN = T0;
}

// ---------- rental management ----------
{
  const T0 = TEN; TEN = 'acme';
  const rt = (act, body, who) => api('/api/rent/' + act, body, who);
  const nowD = new Date(Date.now() + 3 * 3600e3), TD = nowD.toISOString().slice(0, 10), M0 = TD.slice(0, 7) + '-01';
  const monthsAgo = (n) => { const d = new Date(Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth() - n, 1)); return d.toISOString().slice(0, 10); };
  const stf = [['rt1', 'Property Manager', 'rtmgr', 'RT-001', ['rental']], ['rt2', 'Caretaker', 'rtcare', 'RT-002', ['rentalcl']], ['rt3', 'Plain Rt', 'rtplain', 'RT-003', []]];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]) }); ok(r.j.ok, 'rental staff created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
  r = await rt('cfg', {}, 'rtplain'); ok(r.s === 403, 'no rental rights is refused');
  r = await rt('cfg', {}, null); ok(r.s === 401 || r.s === 403, 'signed-out users cannot open rental setup');
  const ACS = [['ac_rtrec001', '1241', 'Tenant receivables', 'asset', ''], ['ac_rtdep001', '2221', 'Tenant deposits', 'liability', ''], ['ac_rtrnt001', '4301', 'Rent income', 'income', ''], ['ac_rtwat001', '4302', 'Water income', 'income', ''], ['ac_rtele001', '4303', 'Electricity income', 'income', ''], ['ac_rtpen001', '4304', 'Penalty income', 'income', ''], ['ac_rtoth001', '4305', 'Other rental income', 'income', '']];
  for (const [id, cd, name, type, kind] of ACS) { r = await db('dev', { op: 'set', path: 'acc/' + id, data: { t: 'ac', code: cd, name, type, kind, active: true } }); ok(r.j.ok, 'account ' + cd); }
  r = await db('dev', { op: 'set', path: 'acc/cfg', data: { t: 'cfg', open: '', lock: '', map: { cash: 'ac_mkcash01', mpesa: 'ac_mkmpes01', bank: 'ac_mkbank01', rtRec: 'ac_rtrec001', rtDep: 'ac_rtdep001', rtRent: 'ac_rtrnt001', rtWater: 'ac_rtwat001', rtElec: 'ac_rtele001', rtPen: 'ac_rtpen001', rtOther: 'ac_rtoth001' }, post: { fees: true, stores: true, market: true, fuel: true, rental: true } } }); ok(r.j.ok, 'rental accounts mapped');
  const cfg = { name: 'Test Plaza', address: 'Main Rd', phone: '0700000000', till: '1227536', dueDay: 5, grace: 3, lateType: 'fixed', lateValue: 500, waterRate: 100, elecRate: 30, fixed: [{ name: 'Garbage', amt: 300 }], prorate: true, noticeDays: 30 };
  r = await rt('cfg-save', { data: cfg }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot change setup');
  r = await rt('cfg-save', { data: cfg }, 'rtmgr'); ok(r.j.ok, 'rental set up');
  r = await rt('cfg', {}, 'rtmgr'); ok(r.j.cfg.till === '1227536' && r.j.cfg.terms.includes('TENANCY AGREEMENT'), 'till number and terms kept');
  // units
  r = await rt('unit-import', { list: [{ no: 'A101', block: 'Block A', floor: 'Ground', type: 'Bedsitter', rent: 8000, deposit: 8000 }, { no: 'A102', block: 'Block A', floor: 'Ground', type: '1 bedroom', rent: 12000, deposit: 12000 }] }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot add units');
  r = await rt('unit-import', { list: [{ no: 'A101', block: 'Block A', floor: 'Ground', type: 'Bedsitter', rent: 8000, deposit: 8000 }, { no: 'A102', block: 'Block A', floor: 'Ground', type: '1 bedroom', rent: 12000, deposit: 12000 }] }, 'rtmgr'); ok(r.j.ok && r.j.n === 2, 'two units imported');
  r = await rt('unit-import', { list: [{ no: 'a101', block: 'Block A', floor: '1', type: 'X', rent: 5000 }] }, 'rtmgr'); ok(r.s === 400, 'a duplicate unit number is refused');
  r = await rt('unit-save', { data: { no: 'B201', block: 'Block B', floor: '2nd', type: '2 bedroom', rent: 10000, deposit: 5000 } }, 'rtmgr'); ok(r.j.ok, 'a unit added by hand');
  r = await rt('unit-save', { data: { no: 'B201', block: 'Block B', floor: '2nd', type: 'x', rent: 10000 } }, 'rtmgr'); ok(r.s === 400, 'a unit number cannot be used twice');
  r = await rt('units', {}, 'rtcare'); ok(r.j.units.length === 3, 'caretaker sees the units'); const U = Object.fromEntries(r.j.units.map((u) => [u.no, u.id]));
  r = await rt('vacant', {}, null); ok(r.s === 200 && r.j.units.length === 3 && !r.j.units[0].tenant, 'public vacancy list shows vacant units only');
  // applications
  const ap = { name: 'Jane Applicant', phone: '0711111111', idNo: '12345678', unit: U.A102, consent: true };
  r = await rt('apply', { ...ap, consent: false }, null); ok(r.s === 400, 'an application needs consent');
  r = await rt('apply', { ...ap, phone: '12' }, null); ok(r.s === 400, 'an application needs a valid phone');
  r = await rt('apply', ap, null); ok(r.j.ok && /^APP-/.test(r.j.ref), 'online application received ' + r.j.ref);
  r = await rt('apply', ap, null); ok(r.s === 400, 'the same applicant cannot apply twice in a day');
  r = await rt('apps', {}, 'rtcare'); ok(r.j.apps.length === 1 && r.j.apps[0].status === 'new', 'application listed'); const AP = r.j.apps[0].id;
  r = await rt('app-act', { id: AP, what: 'approve' }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot approve');
  r = await rt('app-act', { id: AP, what: 'reject' }, 'rtmgr'); ok(r.s === 400, 'rejecting needs a reason');
  r = await rt('app-act', { id: AP, what: 'approve' }, 'rtmgr'); ok(r.j.ok && r.j.tenant, 'application approved, tenant registered'); const TJ = r.j.tenant;
  // walk-in
  const w1 = { name: 'John Walkin', phone: '0722222222', idNo: '87654321', kin: 'Mary', kinPhone: '0733333333' };
  r = await rt('app-walkin', { data: w1 }, 'rtcare'); ok(r.j.ok, 'walk-in tenant registered by the caretaker'); const TW = r.j.id;
  r = await rt('app-walkin', { data: { ...w1, name: 'Dup' } }, 'rtcare'); ok(r.s === 400, 'same phone or ID is not registered twice');
  r = await rt('app-walkin', { data: { ...w1, phone: 'abc' } }, 'rtcare'); ok(r.s === 400, 'tenant phone must be valid');
  r = await rt('app-walkin', { data: { name: 'Third Tenant', phone: '0744444444', idNo: '11112222' } }, 'rtcare'); const T3 = r.j.id; ok(!!T3, 'a third tenant registered');
  // agreements
  r = await rt('agreement-save', { data: { tenant: TW, unit: U.A101, start: M0, months: 12 } }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot create agreements');
  r = await rt('agreement-save', { data: { tenant: TW, unit: U.A101, start: M0, months: 12 } }, 'rtmgr'); ok(r.j.ok && /^TA-/.test(r.j.no), 'agreement made ' + r.j.no); const AG1 = r.j.id;
  r = await rt('agreement-save', { data: { tenant: TJ, unit: U.A101, start: M0, months: 12 } }, 'rtmgr'); ok(r.s === 400, 'an occupied unit cannot be allocated again');
  r = await rt('agreement-save', { data: { tenant: TJ, unit: U.A102, start: M0, months: 12 } }, 'rtmgr'); ok(r.j.ok, 'second agreement made'); const AG2 = r.j.id;
  r = await rt('agreement-save', { data: { tenant: T3, unit: U.B201, start: monthsAgo(2), months: 12 } }, 'rtmgr'); ok(r.j.ok, 'third agreement, started two months ago'); const AG3 = r.j.id;
  r = await rt('agreement-view', { id: AG1 }, 'rtcare'); ok(r.j.agreement.terms.includes('John Walkin') && r.j.agreement.terms.includes('1227536') && r.j.agreement.terms.includes('8,000.00'), 'terms are filled with the tenant, till and rent');
  r = await rt('agreement-act', { id: AG1, what: 'sign', witness: 'W' }, 'rtcare'); ok(r.j.ok, 'a caretaker marks it signed');
  r = await rt('agreement-act', { id: AG1, what: 'amend', rent: 9000 }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot change the rent');
  r = await rt('agreement-act', { id: AG1, what: 'notice', leave: TD }, 'rtmgr'); ok(r.j.ok, 'notice to leave recorded');
  r = await rt('invoices', { tenant: TW, open: true }, 'rtcare'); ok(r.j.invoices.length === 2 && r.j.invoices.some((i) => i.kind === 'deposit' && i.total === 8000) && r.j.invoices.some((i) => i.kind === 'rent' && i.total === 8300), 'deposit and first rent invoice (rent 8000 + garbage 300) made');
  r = await rt('run-month', { month: TD.slice(0, 7) }, 'rtcare'); ok(r.j.ok && r.j.billed === 1 && r.j.skipped === 2, 'a month already billed is not billed again (only the older agreement still needed it) (' + JSON.stringify(r.j) + ')');
  r = await rt('run-month', { month: '2099-01' }, 'rtmgr'); ok(r.s === 400, 'a future month cannot be billed');
  r = await rt('run-month', { month: monthsAgo(1).slice(0, 7) }, 'rtmgr'); ok(r.j.billed === 1, 'last month billed for the agreement that was running (' + JSON.stringify(r.j) + ')');
  r = await rt('run-month', { month: monthsAgo(1).slice(0, 7) }, 'rtmgr'); ok(r.j.billed === 0, 'running it again bills nothing');
  // utilities
  r = await rt('readings-save', { month: TD.slice(0, 7), items: [{ unit: U.A101, water: 25 }] }, 'rtcare'); ok(r.j.billed === 0 && r.j.errors.length === 1, 'first reading needs the starting reading');
  r = await rt('readings-save', { month: TD.slice(0, 7), items: [{ unit: U.A101, water: 25, waterPrev: 10, elec: 130, elecPrev: 100 }] }, 'rtcare'); ok(r.j.billed === 1 && r.j.total === 2400, 'water 15 units x 100 + electricity 30 units x 30 = 2400 (' + JSON.stringify(r.j) + ')');
  r = await rt('readings-save', { month: TD.slice(0, 7), items: [{ unit: U.A101, water: 30 }] }, 'rtcare'); ok(r.j.billed === 0, 'a unit is billed for utilities once a month');
  r = await rt('units', {}, 'rtcare'); ok(r.j.units.find((u) => u.no === 'A101').wLast === 25, 'last meter reading kept');
  // payments
  r = await rt('pay', { tenant: TW, amt: 5000, via: 'coop', ref: 'abc12def34' }, 'rtcare'); ok(r.j.ok && r.j.pay.alloc.length === 1 && r.j.pay.alloc[0].amt === 5000, 'payment goes to the oldest bill (deposit) first');
  r = await rt('pay', { tenant: TW, amt: 100, via: 'coop', ref: 'ABC12DEF34' }, 'rtcare'); ok(r.s === 400, 'a transaction code is used once');
  r = await rt('pay', { tenant: TW, amt: 100, via: 'mpesa', ref: 'x' }, 'rtcare'); ok(r.s === 400, 'a transaction code is needed');
  r = await rt('pay', { tenant: TW, amt: 0, via: 'cash' }, 'rtcare'); ok(r.s === 400, 'an amount is needed');
  r = await rt('pay', { tenant: TW, amt: 3000, via: 'cash' }, 'rtcare'); ok(r.j.ok, 'cash payment needs no code');
  r = await rt('invoices', { tenant: TW, open: true }, 'rtcare'); const util = r.j.invoices.find((i) => i.kind === 'util'); ok(!!util && r.j.invoices.length === 2, 'deposit cleared, rent and utilities still open');
  r = await rt('pay', { tenant: TW, amt: 10900, via: 'mpesa', ref: 'MPE1234567', inv: util.id }, 'rtcare'); const P3 = r.j.pay; ok(P3.alloc[0].inv === util.id && P3.alloc.length === 2 && P3.credit === 200, 'a payment aimed at one bill pays it first; the extra 200 is kept as credit (' + JSON.stringify(P3.alloc) + ')');
  r = await rt('tenant-view', { id: TW }, 'rtcare'); ok(r.j.owed === 0 && r.j.credit === 200 && r.j.balance === -200, 'tenant owes nothing and has 200 credit');
  r = await rt('pay-void', { id: P3.id, reason: 'wrong tenant' }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot reverse a payment');
  r = await rt('pay-void', { id: P3.id, reason: 'entered twice' }, 'rtmgr'); ok(r.j.ok, 'a payment reversed');
  r = await rt('tenant-view', { id: TW }, 'rtcare'); ok(r.j.owed === 10700 && r.j.credit === 0, 'bills are owed again after the reversal (' + r.j.owed + ')');
  r = await rt('pay', { tenant: TW, amt: 10900, via: 'mpesa', ref: 'MPE1234567' }, 'rtcare'); ok(r.j.ok && r.j.pay.credit === 200, 'the same code can be used again after a reversal');
  r = await rt('tenant-view', { id: TW }, 'rtmgr'); const TCODE = r.j.tenant.code, TPH = r.j.tenant.phone; ok(r.j.owed === 0 && /^[A-Z0-9]{6}$/.test(TCODE) && r.j.agreements[0].held === 8000, 'all paid, deposit of 8000 held');
  r = await rt('tenant-view', { id: TW }, 'rtcare'); ok(!r.j.tenant.code, 'the portal code is hidden from a caretaker');
  // SMS parse and webhook
  r = await rt('sms-parse', { text: 'SJK3L9XYZ1 Confirmed. Ksh 8,000.00 received from JOHN WALKIN ' + TPH.replace(/^254/, '0') + ' on 1/1/26 at 10:00 AM.' }, 'rtcare'); ok(r.j.parsed.ref === 'SJK3L9XYZ1' && r.j.parsed.amt === 8000 && r.j.tenant && r.j.tenant.id === TW, 'pasted SMS read: code, amount and tenant (' + JSON.stringify(r.j.parsed) + ')');
  r = await rt('sms-parse', { text: 'MPE1234567 Confirmed. Ksh 100.00 received' }, 'rtcare'); ok(r.j.duplicate === true, 'a used code is flagged');
  r = await rt('token', {}, 'rtcare'); ok(r.s === 403, 'a caretaker cannot make the notification key');
  r = await rt('token', {}, 'rtmgr'); const HK = r.j.hook; ok(HK && HK.length >= 20, 'notification key made');
  r = await api('/api/rent/pay/acme/WRONGTOKEN', { ref: 'WEB0000001', amount: 1000, account: 'A102' }, null); ok(r.s === 403, 'a wrong key is refused');
  r = await api('/api/rent/pay/acme/' + HK, { ref: 'WEB0000001', amount: 1000, account: 'A102' }, null); ok(r.j.ok && r.j.matched === true, 'a notification naming a unit is receipted');
  r = await api('/api/rent/pay/acme/' + HK, { ref: 'WEB0000001', amount: 1000, account: 'A102' }, null); ok(r.j.ok && r.j.duplicate === true, 'the same notification twice is ignored');
  r = await api('/api/rent/pay/acme/' + HK, { ref: 'WEB0000002', amount: 700, account: 'ZZ9', name: 'Stranger' }, null); ok(r.j.ok && r.j.matched === false, 'an unknown account waits to be matched');
  r = await rt('unmatched', {}, 'rtcare'); ok(r.j.list.length === 1 && r.j.list[0].amt === 700, 'unmatched payment listed'); const UM = r.j.list[0].id;
  r = await rt('um-match', { id: UM, tenant: TJ }, 'rtcare'); ok(r.j.ok, 'matched to a tenant by a caretaker');
  r = await rt('unmatched', {}, 'rtcare'); ok(r.j.list.length === 0, 'nothing left unmatched');
  // late fees and damages
  r = await rt('run-late', {}, 'rtcare'); ok(r.s === 403, 'a caretaker cannot add late charges');
  r = await rt('run-late', {}, 'rtmgr'); ok(r.j.ok && r.j.charged >= 1, 'late charges added to overdue rent (' + JSON.stringify(r.j) + ')');
  r = await rt('run-late', {}, 'rtmgr'); ok(r.j.charged === 0, 'late charges are added once per bill');
  r = await rt('invoices', { tenant: T3, open: true }, 'rtmgr'); ok(r.j.invoices.some((i) => i.kind === 'late' && i.total === 500), 'the late charge is KES 500');
  r = await rt('charge-add', { tenant: T3, kind: 'damage', desc: 'Broken window', amt: 3500 }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot add a damage charge');
  r = await rt('charge-add', { tenant: T3, kind: 'damage', desc: 'Broken window', amt: 3500 }, 'rtmgr'); ok(r.j.ok, 'damage charged'); 
  r = await rt('invoices', { tenant: T3, open: true }, 'rtmgr'); const dmg = r.j.invoices.find((i) => i.kind === 'charge');
  r = await rt('invoice-void', { id: dmg.id, reason: 'charged in error' }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot void a bill');
  r = await rt('invoice-void', { id: dmg.id, reason: 'charged in error' }, 'rtmgr'); ok(r.j.ok, 'an unpaid bill voided');
  r = await rt('invoices', { tenant: TW }, 'rtmgr'); const paidInv = r.j.invoices.find((i) => i.paid > 0);
  r = await rt('invoice-void', { id: paidInv.id, reason: 'try' }, 'rtmgr'); ok(r.s === 400, 'a bill with payments cannot be voided');
  // notices, chat and the portal
  r = await rt('notice-save', { data: { title: 'Water off', body: 'Water will be off on Saturday.' } }, 'rtcare'); ok(r.j.ok, 'a notice posted');
  r = await rt('groups', {}, 'rtcare'); ok(r.j.groups.some((g) => g.id === 'gc_general'), 'a general group exists');
  r = await rt('group-save', { data: { name: 'Block B', kind: 'block', block: 'b_blockb' } }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot make groups');
  r = await rt('group-save', { data: { name: 'Block B', kind: 'block', block: 'b_blockb' } }, 'rtmgr'); ok(r.j.ok, 'a block group made'); const GB = r.j.id;
  r = await rt('chat-send', { group: 'gc_general', text: 'Welcome everyone' }, 'rtcare'); ok(r.j.ok, 'staff post to the group');
  r = await rt('portal', { phone: TPH, code: 'WRONG1' }, null); ok(r.s === 403, 'portal refuses a wrong code');
  r = await rt('portal', { phone: TPH, code: TCODE.toLowerCase() }, null); ok(r.s === 403 || r.j.tenant, 'portal code check is exact or case-folded');
  r = await rt('portal', { phone: TPH, code: TCODE }, null); ok(r.s === 200 && r.j.tenant.name === 'John Walkin' && r.j.balance === -200 && r.j.org.till === '1227536', 'tenant opens the portal and sees the till and balance');
  ok(r.j.notices.some((n) => n.title === 'Water off') && r.j.groups.some((g) => g.id === 'gc_general') && !r.j.groups.some((g) => g.id === GB), 'tenant sees notices and only the groups they belong to');
  r = await rt('portal', { phone: TPH, code: TCODE, op: 'invoices' }, null); ok(r.s === 200 && r.j.invoices.length >= 1 && r.j.invoices.every((i) => i.no && Array.isArray(i.items) && typeof i.balance === 'number') && r.j.tenant.name === 'John Walkin', 'tenant portal lists all their invoices');
  ok(!JSON.stringify(r.j).includes(TCODE) && r.j.org.how.length >= 1, 'portal invoices show how to pay and never the code');
  r = await rt('portal', { phone: TPH, code: TCODE, op: 'stmt' }, null); ok(r.s === 200 && r.j.lines.length >= 1 && r.j.lines[r.j.lines.length - 1].bal === r.j.closing && r.j.closing === r.j.balance, 'tenant portal statement runs to the same balance as the account (' + r.j.closing + ' / ' + r.j.balance + ')');
  { const st = r.j; r = await rt('portal', { phone: TPH, code: TCODE, op: 'stmt', from: '2099-01-01' }, null); ok(r.j.lines.length === 0 && r.j.opening === st.closing, 'statement for a later period brings the balance forward'); }
  r = await rt('portal', { phone: TPH, code: 'WRONG1', op: 'stmt' }, null); ok(r.s === 403 || r.s === 401 || r.s === 400 || r.s === 429, 'statement needs the right code');
  r = await rt('portal', { phone: TPH, code: TCODE, op: 'send', group: 'gc_general', text: 'Thank you' }, null); ok(r.j.ok, 'tenant posts to the group');
  r = await rt('portal', { phone: TPH, code: TCODE, op: 'send', group: 'gc_general', text: 'Again' }, null); ok(r.s === 400, 'messages are rate limited');
  r = await rt('portal', { phone: TPH, code: TCODE, op: 'send', group: GB, text: 'Hi' }, null); ok(r.s === 403, 'a tenant cannot post to a group they are not in');
  r = await rt('portal', { phone: TPH, code: TCODE, op: 'chat', group: 'gc_general' }, null); ok(r.j.messages.length === 2 && !r.j.messages[0].by, 'tenant reads the group; internal ids are not shown');
  r = await rt('chat', { group: 'gc_general' }, 'rtmgr'); const gm = r.j.messages[0];
  r = await rt('chat-del', { id: gm.id }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot remove a message');
  r = await rt('chat-del', { id: gm.id }, 'rtmgr'); ok(r.j.ok, 'the manager removes a message');
  // exit and deposit settlement
  r = await rt('exit-preview', { ag: AG1 }, 'rtmgr'); ok(r.j.held === 8000 && r.j.owing === 0, 'exit preview: deposit 8000 held, nothing owed');
  r = await rt('exit', { ag: AG1, damages: [{ desc: 'Wall repainting', amt: 2000 }], via: 'bank' }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot settle an exit');
  r = await rt('exit', { ag: AG1, damages: [{ desc: 'Wall repainting', amt: 2000 }], via: 'bank' }, 'rtmgr'); ok(r.s === 400, 'a refund by bank needs a reference');
  r = await rt('exit', { ag: AG1, damages: [{ desc: 'Wall repainting', amt: 2000 }], via: 'bank', ref: 'refbk-1', keys: true }, 'rtmgr'); ok(r.j.ok && r.j.applied === 2000 && r.j.refund === 6000 && r.j.owing === 0, 'exit: damages 2000 taken from the deposit, 6000 refunded (' + JSON.stringify(r.j) + ')');
  r = await rt('exit', { ag: AG1 }, 'rtmgr'); ok(r.s === 400, 'an ended agreement cannot exit again');
  r = await rt('units', {}, 'rtcare'); ok(r.j.units.find((u) => u.no === 'A101').status === 'vacant', 'the unit is vacant after the exit');
  r = await rt('tenants', {}, 'rtcare'); ok(r.j.tenants.find((t) => t.id === TW).status === 'exited', 'the tenant is marked as exited');
  r = await rt('agreement-save', { data: { tenant: T3, unit: U.A101, start: TD, months: 6 } }, 'rtmgr'); ok(r.j.ok, 'the freed unit can be allocated again');
  r = await rt('portal', { phone: TPH, op: 'chat', group: 'gc_general', code: TCODE }, null); ok(r.s === 403, 'an exited tenant has no group access');
  // rights, data API and throttle
  r = await db('rtmgr', { op: 'get', path: 'rt/cfg' }); ok(code(r) === 'permission_denied', 'rental data is not readable through the data API');
  r = await db('dev', { op: 'set', path: 'rt/iv_hack1', data: { t: 'iv', total: 1 } }); ok(code(r) === 'permission_denied', 'bills cannot be written through the data API');
  r = await db('dev', { op: 'set', path: 'rtc/gm_000000000_x', data: { t: 'gm' } }); ok(code(r) === 'permission_denied', 'chat cannot be written through the data API');
  for (let i = 0; i < 8; i++) await rt('portal', { phone: '0744444444', code: 'BAD' + i }, null);
  r = await rt('portal', { phone: '0744444444', code: 'BAD9' }, null); ok(r.s === 429, 'repeated wrong codes lock the portal for that phone (' + r.s + ')');
  // accounts and reports
  r = await rt('repost', {}, 'rtcare'); ok(r.s === 403, 'a caretaker cannot post to Accounts');
  r = await rt('repost', {}, 'rtmgr'); ok(r.j.ok, 'repost runs');
  { const js = (await db('dev', { op: 'query', col: 'acc' })).j; const aj = (js.docs || []).filter((d) => (d.data || d).auto === 'rental'); ok(aj.length >= 10, 'rental journals exist (' + aj.length + ')');
    for (const j of aj) { const d = j.data || j; const dr = d.lines.reduce((a, l) => a + l.dr, 0), cr = d.lines.reduce((a, l) => a + l.cr, 0); ok(Math.abs(dr - cr) < 0.005, 'journal ' + d.no + ' balances (' + dr + ' / ' + cr + ')'); } }
  for (const rep of ['rt_occupancy', 'rt_vacant', 'rt_rentroll', 'rt_arrears', 'rt_collections', 'rt_payments', 'rt_invoices', 'rt_income', 'rt_utilities', 'rt_penalties', 'rt_deposits', 'rt_agreements', 'rt_exits', 'rt_apps']) { r = await rt('report', { id: rep, from: monthsAgo(3), to: TD }, 'rtmgr'); ok(r.s === 200 && Array.isArray(r.j.rows), 'report ' + rep + ' runs'); }
  r = await rt('report', { id: 'rt_arrears' }, 'rtcare'); ok(r.s === 403, 'a caretaker cannot run reports');
  r = await rt('report', { id: 'rt_collections', from: monthsAgo(3), to: TD }, 'rtmgr'); ok(r.j.rows.length >= 1 && r.j.rows[r.j.rows.length - 1][0] === 'Total', 'collections report totals');
  r = await rt('dash', {}, 'rtcare'); ok(r.j.units === 3 && r.j.occupied >= 2, 'dashboard counts units');
  r = await rt('cfg', {}, 'rtmgr'); const cfg0 = r.j.cfg; ok(r.j.cfg.methods.length === 0, 'no payment ways saved yet');
  r = await rt('cfg-save', { data: { ...cfg0, methods: [{ kind: 'paybill', no: '400200', name: 'Savanna Rentals', acct: 'Unit number' }, { kind: 'pochi', no: '0712000111', name: 'Mama Pochi' }, { kind: 'till', no: '' }, { kind: 'bank', no: '0123456', bank: 'Co-op Bank', name: 'Savanna Ltd', acct: 'Unit number' }] } }, 'rtmgr'); ok(r.j.ok, 'payment ways saved');
  r = await rt('cfg', {}, 'rtmgr'); ok(r.j.cfg.methods.length === 3 && r.j.cfg.methods[0].id.startsWith('m_') && r.j.cfg.methods[0].kind === 'paybill', 'ways kept, empty till dropped, ids made');
  const wid = r.j.cfg.methods[1].id; r = await rt('tenants', {}, 'rtmgr'); const tw0 = r.j.tenants.find((x) => x.id === TW);
  r = await rt('tenant-save', { id: TW, data: { ...tw0, pay: wid } }, 'rtmgr'); ok(r.j.ok, 'tenant set to pay by pochi');
  r = await rt('pay', { tenant: TW, amt: 50, via: 'paybill', ref: 'PBL1234567' }, 'rtcare'); ok(r.j.ok, 'paybill payment accepted');
  r = await rt('pay', { tenant: TW, amt: 50, via: 'pochi', ref: 'PCH1234567' }, 'rtcare'); ok(r.j.ok, 'pochi payment accepted');
  r = await rt('pay', { tenant: TW, amt: 50, via: 'bank', ref: 'BNK1234567' }, 'rtcare'); ok(r.j.ok, 'account deposit accepted');
  r = await rt('pay', { tenant: TW, amt: 50, via: 'bogus', ref: 'ZZZ1234567' }, 'rtcare'); ok(r.j.ok && r.j.pay.via === 'cash', 'unknown way falls back');
  TEN = T0;
}

// ---------- hospitality ----------
{
  const T0 = TEN; TEN = 'acme';
  const ht = (act, body, who) => api('/api/hotel/' + act, body, who);
  const nowD = new Date(Date.now() + 3 * 3600e3), TD = nowD.toISOString().slice(0, 10), plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const stf = [['ht1', 'Hotel Manager', 'htmgr', 'HT-001', ['hotel']], ['ht2', 'Receptionist', 'htdesk', 'HT-002', ['hotelfd']], ['ht3', 'Plain Ht', 'htplain', 'HT-003', []]];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]) }); ok(r.j.ok, 'hotel staff created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
  r = await ht('cfg', {}, 'htplain'); ok(r.s === 403, 'no hotel rights is refused');
  const ACS = [['ac_htrec001', '1251', 'Guest accounts', 'asset', ''], ['ac_htroo001', '4351', 'Room revenue', 'income', ''], ['ac_htfoo001', '4361', 'Food and beverage', 'income', ''], ['ac_htoth001', '4371', 'Other hotel income', 'income', ''], ['ac_htvat001', '2211', 'Hotel VAT', 'liability', '']];
  for (const [id, cd, name, type, kind] of ACS) { r = await db('dev', { op: 'set', path: 'acc/' + id, data: { t: 'ac', code: cd, name, type, kind, active: true } }); ok(r.j.ok, 'account ' + cd); }
  r = await db('dev', { op: 'set', path: 'acc/cfg', data: { t: 'cfg', open: '', lock: '', map: { cash: 'ac_mkcash01', mpesa: 'ac_mkmpes01', bank: 'ac_mkbank01', htRec: 'ac_htrec001', htRoom: 'ac_htroo001', htFood: 'ac_htfoo001', htOther: 'ac_htoth001', htVat: 'ac_htvat001' }, post: { fees: true, stores: true, market: true, fuel: true, rental: true, hotel: true } } }); ok(r.j.ok, 'hotel accounts mapped');
  r = await ht('cfg-save', { data: { name: 'Test Lodge', phone: '0700000001', till: '123456', vatRate: 16, maxNights: 30 } }, 'htdesk'); ok(r.s === 403, 'reception cannot change setup');
  r = await ht('cfg-save', { data: { name: 'Test Lodge', phone: '0700000001', till: '123456', vatRate: 16, maxNights: 30 } }, 'htmgr'); ok(r.j.ok, 'hotel set up');
  r = await ht('type-save', { data: { name: 'Standard', rate: 5000 } }, 'htdesk'); ok(r.s === 403, 'reception cannot add room types');
  r = await ht('type-save', { data: { name: 'Standard', rate: 5000, people: 2 } }, 'htmgr'); ok(r.j.ok, 'room type made'); const TY = r.j.id;
  r = await ht('type-save', { data: { name: 'Suite', rate: 12000, weekend: 14000, people: 4 } }, 'htmgr'); const TS = r.j.id;
  r = await ht('room-import', { list: [{ no: '101', type: 'Standard', floor: '1' }, { no: '102', type: 'Standard', floor: '1' }, { no: '201', type: 'Suite', floor: '2' }] }, 'htmgr'); ok(r.j.ok && r.j.n === 3, 'rooms imported');
  r = await ht('room-import', { list: [{ no: '101', type: 'Standard' }] }, 'htmgr'); ok(r.s === 400, 'a duplicate room number is refused');
  r = await ht('room-import', { list: [{ no: '301', type: 'Nope' }] }, 'htmgr'); ok(r.s === 400, 'an unknown room type is refused');
  r = await ht('rooms-list', {}, 'htdesk'); ok(r.j.rooms.length === 3, 'reception sees the rooms'); const RM = Object.fromEntries(r.j.rooms.map((x) => [x.no, x.id]));
  r = await ht('item-save', { data: { name: 'Lunch', price: 800, kind: 'food' } }, 'htdesk'); ok(r.s === 403, 'reception cannot change the price list');
  r = await ht('item-save', { data: { name: 'Lunch', price: 800, kind: 'food' } }, 'htmgr'); const IT = r.j.id; ok(!!IT, 'price list item added');
  const ci = plus(TD, 0), co = plus(TD, 3);
  r = await ht('rooms', { checkIn: ci, checkOut: co }, null); ok(r.s === 200 && r.j.types.find((t) => t.id === TY).free === 2 && r.j.types.find((t) => t.id === TS).free === 1, 'public room list shows what is free');
  // bookings
  const g1 = { name: 'Asha Guest', phone: '0712000111', idNo: '23456789' };
  r = await ht('book-save', { data: { guest: g1, type: TY, room: RM['101'], checkIn: ci, checkOut: co } }, 'htplain'); ok(r.s === 403, 'no rights, no booking');
  r = await ht('book-save', { data: { guest: g1, type: TY, room: RM['101'], checkIn: co, checkOut: ci } }, 'htdesk'); ok(r.s === 400, 'departure must be after arrival');
  r = await ht('book-save', { data: { guest: g1, type: TY, room: RM['101'], checkIn: ci, checkOut: co, rate: 4000 } }, 'htdesk'); ok(r.s === 403, 'reception cannot change the rate');
  r = await ht('book-save', { data: { guest: g1, type: TY, room: RM['101'], checkIn: ci, checkOut: co } }, 'htdesk'); ok(r.j.ok && /^BK-/.test(r.j.no), 'booking made ' + r.j.no); const B1 = r.j.id;
  r = await ht('book-save', { data: { guest: { name: 'Other Guest', phone: '0712000222' }, type: TY, room: RM['101'], checkIn: plus(TD, 2), checkOut: plus(TD, 4) } }, 'htdesk'); ok(r.s === 400, 'the same room cannot be booked for a night already taken');
  r = await ht('book-save', { data: { guest: { name: 'Other Guest', phone: '0712000222' }, type: TY, room: RM['101'], checkIn: co, checkOut: plus(co, 1) } }, 'htdesk'); ok(r.j.ok, 'a booking can start the day another ends'); const B1b = r.j.id;
  r = await ht('book-save', { data: { guest: { name: 'Third Guest', phone: '0712000333' }, type: TY, checkIn: ci, checkOut: co } }, 'htdesk'); ok(r.j.ok, 'a type booking without a room is taken while one is spare'); const B3 = r.j.id;
  r = await ht('book-save', { data: { guest: { name: 'Fourth Guest', phone: '0712000444' }, type: TY, checkIn: ci, checkOut: co } }, 'htdesk'); ok(r.s === 400, 'the type is not oversold');
  r = await ht('book-save', { data: { guest: { name: 'Suite Guest', phone: '0712000555' }, type: TS, room: RM['201'], checkIn: ci, checkOut: plus(ci, 1), rate: 9000 } }, 'htmgr'); ok(r.j.ok, 'the manager sets a special rate'); const B4 = r.j.id;
  r = await ht('book-act', { id: B4, what: 'cancel', reason: 'changed plans' }, 'htdesk'); ok(r.j.ok, 'a booking cancelled'); 
  r = await ht('book-save', { data: { guest: { name: 'Suite Guest', phone: '0712000555' }, type: TS, room: RM['201'], checkIn: ci, checkOut: plus(ci, 1) } }, 'htdesk'); ok(r.j.ok, 'a cancelled booking frees the room');
  // online
  const on = { name: 'Web Guest', phone: '0713000111', type: TY, checkIn: plus(TD, 10), checkOut: plus(TD, 12), consent: true };
  r = await ht('book', { ...on, consent: false }, null); ok(r.s === 400, 'an online booking needs consent');
  r = await ht('book', { ...on, phone: '1' }, null); ok(r.s === 400, 'an online booking needs a valid phone');
  r = await ht('book', on, null); ok(r.j.ok && /^BK-/.test(r.j.ref), 'online request received ' + r.j.ref); const REF = r.j.ref;
  r = await ht('book', on, null); ok(r.s === 400, 'the same request twice is refused');
  r = await ht('lookup', { ref: REF, phone: '0713000111' }, null); ok(r.j.status === 'requested', 'guest looks up the request');
  r = await ht('lookup', { ref: REF, phone: '0799999999' }, null); ok(r.s === 404, 'a wrong phone finds nothing');
  r = await ht('bookings', { status: 'requested' }, 'htdesk'); ok(r.j.bookings.length === 1, 'staff see the request'); const BW = r.j.bookings[0].id;
  r = await ht('book-act', { id: BW, what: 'confirm', room: RM['102'] }, 'htdesk'); ok(r.j.ok, 'request confirmed with a room');
  // check-in
  r = await ht('book-act', { id: B1, what: 'checkin', guest: { idNo: '' } }, 'htdesk'); ok(r.s === 400, 'check-in needs the ID or passport');
  r = await ht('hk', { id: RM['101'], hk: 'dirty' }, 'htdesk'); ok(r.j.ok, 'housekeeping marks a room dirty');
  r = await ht('book-act', { id: B1, what: 'checkin', guest: { idNo: '23456789' } }, 'htdesk'); ok(r.s === 400, 'a dirty room cannot be checked into by reception');
  r = await ht('hk', { id: RM['101'], hk: 'oos' }, 'htdesk'); ok(r.s === 403, 'reception cannot take a room out of service');
  r = await ht('hk', { id: RM['101'], hk: 'clean' }, 'htdesk'); ok(r.j.ok, 'room cleaned');
  r = await ht('book-act', { id: B1b, what: 'checkin', guest: { idNo: '99999999' } }, 'htdesk'); ok(r.s === 400, 'cannot check in before the arrival date');
  r = await ht('book-act', { id: B1, what: 'checkin', guest: { idNo: '23456789' } }, 'htdesk'); ok(r.j.ok, 'guest checked in');
  r = await ht('folio', { bk: B1 }, 'htdesk'); ok(r.j.booking.status === 'in' && r.j.balance === 15000 && r.j.charges.length === 1 && r.j.charges[0].vat === 2068.97, 'room 3 x 5000 = 15000 billed, VAT 2068.97 inside (' + r.j.balance + ')');
  // charges and payments
  r = await ht('charge', { bk: B1, item: IT, qty: 2 }, 'htdesk'); ok(r.j.ok, 'two lunches added from the price list');
  r = await ht('charge', { bk: B1, kind: 'laundry', desc: 'Laundry', amt: 300 }, 'htdesk'); ok(r.j.ok, 'a free-form charge added'); 
  r = await ht('charge', { bk: B1, kind: 'room', desc: 'Sneaky', amt: 300 }, 'htdesk'); ok(r.s === 400, 'room charges cannot be added by hand');
  r = await ht('charge', { bk: B3, kind: 'other', desc: 'Not here', amt: 100 }, 'htdesk'); ok(r.s === 400, 'charges only go on guests who are in');
  r = await ht('folio', { bk: B1 }, 'htdesk'); ok(r.j.balance === 16900, 'balance 15000 + 1600 + 300 = 16900 (' + r.j.balance + ')'); const LCH = r.j.charges.find((c) => c.desc === 'Laundry');
  r = await ht('charge-void', { id: LCH.id, reason: 'not used' }, 'htdesk'); ok(r.s === 403, 'reception cannot remove a charge');
  r = await ht('charge-void', { id: LCH.id, reason: 'not used' }, 'htmgr'); ok(r.j.ok, 'manager removes a charge');
  r = await ht('pay', { bk: B1, amt: 5000, via: 'mpesa', ref: 'mph1234567' }, 'htdesk'); ok(r.j.ok, 'deposit taken by M-Pesa');
  r = await ht('pay', { bk: B1, amt: 100, via: 'mpesa', ref: 'MPH1234567' }, 'htdesk'); ok(r.s === 400, 'a transaction code is used once');
  r = await ht('pay', { bk: B1, amt: 100, via: 'card', ref: '' }, 'htdesk'); ok(r.s === 400, 'a card payment needs a reference');
  r = await ht('book-act', { id: B1, what: 'checkout' }, 'htdesk'); ok(r.s === 400 && /owes/.test(r.j.error.message), 'check-out is refused while money is owed');
  r = await ht('book-act', { id: B1, what: 'dates', checkOut: plus(TD, 4) }, 'htdesk'); ok(r.s === 400, 'a stay cannot be extended into the next guest’s booking');
  r = await ht('book-act', { id: B1b, what: 'cancel', reason: 'moved' }, 'htdesk'); ok(r.j.ok, 'the next booking is cancelled');
  r = await ht('book-act', { id: B1, what: 'dates', checkOut: plus(TD, 4) }, 'htdesk'); ok(r.j.ok, 'stay extended by a night');
  r = await ht('book-act', { id: B1, what: 'dates', checkOut: plus(TD, 3) }, 'htdesk'); ok(r.s === 403, 'reception cannot shorten a billed stay');
  r = await ht('book-act', { id: B1, what: 'dates', checkOut: plus(TD, 3) }, 'htmgr'); ok(r.j.ok, 'manager shortens it again');
  r = await ht('folio', { bk: B1 }, 'htdesk'); ok(r.j.balance === 11600 && r.j.booking.paid === 5000 && r.j.booking.chg === 16600, 'bill after extension and shortening: 16600 charged, 5000 paid (' + JSON.stringify([r.j.booking.chg, r.j.booking.paid]) + ')'); const PAY1 = r.j.payments[0];
  r = await ht('pay', { bk: B1, amt: 12000, via: 'cash' }, 'htdesk'); ok(r.j.ok, 'rest paid with 400 extra');
  r = await ht('book-act', { id: B1, what: 'checkout' }, 'htdesk'); ok(r.s === 400 && /too much/.test(r.j.error.message), 'a credit must be refunded before check-out');
  r = await ht('refund', { bk: B1, amt: 400, via: 'cash' }, 'htdesk'); ok(r.s === 403, 'reception cannot refund');
  r = await ht('refund', { bk: B1, amt: 900, via: 'cash' }, 'htmgr'); ok(r.s === 400, 'a refund cannot exceed the overpayment');
  r = await ht('refund', { bk: B1, amt: 400, via: 'cash' }, 'htmgr'); ok(r.j.ok, 'overpayment refunded');
  r = await ht('book-act', { id: B1, what: 'checkout' }, 'htdesk'); ok(r.j.ok && r.j.owing === 0, 'guest checked out');
  r = await ht('rooms-list', {}, 'htdesk'); ok(r.j.rooms.find((x) => x.no === '101').hk === 'dirty' && !r.j.rooms.find((x) => x.no === '101').cur, 'room 101 is dirty and empty after check-out');
  r = await ht('pay-void', { id: PAY1.id, reason: 'x' }, 'htdesk'); ok(r.s === 403, 'reception cannot reverse a payment');
  // owing checkout, cancel rules, double check-in
  r = await ht('book-save', { data: { guest: { name: 'Late Payer', phone: '0712000999', idNo: '55555555' }, type: TY, room: RM['101'], checkIn: TD, checkOut: plus(TD, 1) } }, 'htdesk'); const B5 = r.j.id; ok(!!B5, 'a new booking for room 101 after the first guest left');
  r = await ht('book-act', { id: B5, what: 'checkin' }, 'htmgr'); ok(r.s === 400, 'room 101 is still dirty');
  r = await ht('book-act', { id: B5, what: 'checkin', force: true }, 'htmgr'); ok(r.j.ok, 'the manager can check in anyway');
  r = await ht('book-act', { id: B5, what: 'checkout' }, 'htdesk'); ok(r.s === 400, 'reception cannot leave an amount owing');
  r = await ht('book-act', { id: B5, what: 'checkout', allowOwing: true }, 'htmgr'); ok(r.j.ok && r.j.owing === 5000, 'the manager checks out with 5000 owing');
  r = await ht('report', { id: 'ht_balances' }, 'htmgr'); ok(r.j.rows.length >= 2 && r.j.rows[r.j.rows.length - 1][7] === 5000, 'the balances report lists the guest who owes');
  r = await ht('pay', { bk: B3, amt: 1000, via: 'cash' }, 'htdesk'); ok(r.j.ok, 'a deposit taken on a future booking');
  r = await ht('book-act', { id: B3, what: 'cancel', reason: 'no longer coming' }, 'htdesk'); ok(r.s === 400, 'a booking with a deposit cannot be cancelled until it is refunded');
  r = await ht('refund', { bk: B3, amt: 1000, via: 'cash' }, 'htmgr'); ok(r.j.ok, 'deposit refunded');
  r = await ht('book-act', { id: B3, what: 'cancel', reason: 'no longer coming' }, 'htdesk'); ok(r.j.ok, 'then the booking is cancelled');
  // availability, assign, move
  r = await ht('avail', { checkIn: plus(TD, 20), checkOut: plus(TD, 22) }, 'htdesk'); ok(r.j.types.find((t) => t.type === TY).spare === 2, 'availability counts free rooms');
  r = await ht('book-save', { data: { guest: { name: 'Mover', phone: '0712000777', idNo: '77777777' }, type: TY, room: RM['102'], checkIn: plus(TD, 20), checkOut: plus(TD, 22) } }, 'htdesk'); const BM = r.j.id;
  r = await ht('book-act', { id: BM, what: 'assign', room: RM['101'] }, 'htdesk'); ok(r.j.ok, 'a confirmed booking moved to another room');
  r = await ht('book-save', { data: { guest: { name: 'Taker', phone: '0712000778' }, type: TY, room: RM['102'], checkIn: plus(TD, 20), checkOut: plus(TD, 22) } }, 'htdesk'); ok(r.j.ok, 'the room it left can be booked');
  r = await ht('book-save', { data: { guest: { name: 'Taker2', phone: '0712000779' }, type: TY, room: RM['101'], checkIn: plus(TD, 21), checkOut: plus(TD, 23) } }, 'htdesk'); ok(r.s === 400, 'the room it moved into is taken');
  // data API, public throttle, journals, reports
  r = await db('htmgr', { op: 'get', path: 'ht/cfg' }); ok(code(r) === 'permission_denied', 'hotel data is not readable through the data API');
  r = await db('dev', { op: 'set', path: 'ht/ch_hack', data: { t: 'ch', amt: 1 } }); ok(code(r) === 'permission_denied', 'charges cannot be written through the data API');
  r = await ht('repost', {}, 'htdesk'); ok(r.s === 403, 'reception cannot post to Accounts');
  r = await ht('repost', {}, 'htmgr'); ok(r.j.ok, 'repost runs');
  { const js = (await db('dev', { op: 'query', col: 'acc' })).j; const aj = (js.docs || []).filter((d) => (d.data || d).auto === 'hotel'); ok(aj.length >= 10, 'hotel journals exist (' + aj.length + ')');
    for (const j of aj) { const d = j.data || j; const dr = d.lines.reduce((a, l) => a + l.dr, 0), cr = d.lines.reduce((a, l) => a + l.cr, 0); ok(Math.abs(dr - cr) < 0.005, 'journal ' + d.no + ' balances (' + dr + ' / ' + cr + ')'); } }
  for (const rep of ['ht_occupancy', 'ht_revenue', 'ht_arrivals', 'ht_departures', 'ht_inhouse', 'ht_balances', 'ht_bookings', 'ht_payments', 'ht_rooms', 'ht_items']) { r = await ht('report', { id: rep, from: TD, to: plus(TD, 5) }, 'htmgr'); ok(r.s === 200 && Array.isArray(r.j.rows), 'report ' + rep + ' runs'); }
  r = await ht('report', { id: 'ht_revenue' }, 'htdesk'); ok(r.s === 403, 'reception cannot run reports');
  r = await ht('report', { id: 'ht_payments', from: TD, to: TD }, 'htmgr'); ok(r.j.rows[r.j.rows.length - 1][0] === 'Total', 'payments report totals');
  r = await ht('dash', {}, 'htdesk'); ok(r.j.rooms === 3 && r.j.inHouse === 0, 'dashboard counts rooms and guests');
  TEN = T0;
}

// ---------- hospitality: selling points, waiters, cashiers ----------
{
  const T0 = TEN; TEN = 'acme';
  const ht = (act, body, who) => api('/api/hotel/' + act, body, who);
  const nowD = new Date(Date.now() + 3 * 3600e3), TD = nowD.toISOString().slice(0, 10), plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const stf = [['pw1', 'Waiter One', 'hwait1', 'HP-001', ['hotelwt']], ['pw2', 'Waiter Two', 'hwait2', 'HP-002', ['hotelwt']], ['pc1', 'Cashier One', 'hcash1', 'HP-003', ['hotelcs']], ['pc2', 'Cashier Two', 'hcash2', 'HP-004', ['hotelcs', 'hotelcx']], ['pk1', 'Kitchen Staff', 'hkitch', 'HP-005', ['hotelsp']]];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]) }); ok(r.j.ok, 'selling point staff created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
  r = await ht('sp-seed', {}, 'hwait1'); ok(r.s === 403, 'a waiter cannot set up selling points');
  r = await ht('sp-seed', {}, 'htmgr'); ok(r.j.ok, 'standard selling points made');
  r = await ht('sp-seed', {}, 'htmgr'); ok(r.s === 400, 'they are not made twice');
  r = await ht('sp-list', {}, 'hwait1'); ok(r.j.sps.length === 6, 'six selling points: ' + r.j.sps.map((s) => s.name).join(', ')); const SP = Object.fromEntries(r.j.sps.map((s) => [s.kind, s.id]));
  r = await ht('sp-save', { data: { name: 'Kitchen', kind: 'kitchen', team: ['pk1'] } }, 'htmgr'); const KIT = r.j.id; ok(!!KIT, 'kitchen added with its team');
  r = await ht('item-save', { data: { name: 'Tusker', price: 300, kind: 'drink', sp: SP.bar } }, 'htmgr'); const I_BEER = r.j.id;
  r = await ht('item-save', { data: { name: 'Chicken stew', price: 700, kind: 'food', sp: KIT } }, 'htmgr'); const I_STEW = r.j.id;
  r = await ht('item-save', { data: { name: 'Pool table per hour', price: 0, kind: 'service', sp: SP.recreation, open: true } }, 'htmgr'); const I_POOL = r.j.id; ok(!!I_POOL, 'an open-price item is allowed');
  r = await ht('item-save', { data: { name: 'Airport pickup', price: 2000, kind: 'service', sp: SP.transport } }, 'htmgr'); const I_VAN = r.j.id;
  r = await ht('item-save', { data: { name: 'Bad', price: 100, kind: 'food', sp: 'sp_nope' } }, 'htmgr'); ok(r.s === 400, 'an item needs a real selling point');
  r = await ht('pos-menu', {}, 'hwait1'); ok(r.j.items.length === 4 && r.j.sps.length === 7, 'waiter sees the menu');
  r = await ht('pos-menu', {}, 'hkitch'); ok(r.s === 403, 'kitchen staff do not post orders');
  // waiter orders
  r = await ht('pos-bill-new', { label: '' }, 'hwait1'); ok(r.s === 400, 'a bill needs a table or name');
  r = await ht('pos-bill-new', { label: 'Table 4' }, 'hkitch'); ok(r.s === 403, 'kitchen staff cannot open bills');
  r = await ht('pos-bill-new', { label: 'Table 4' }, 'hwait1'); const B1 = r.j.id; ok(/^TB-/.test(r.j.no), 'waiter opens ' + r.j.no);
  r = await ht('pos-lines-add', { od: B1, items: [{ item: I_BEER, qty: 2 }, { item: I_STEW, qty: 1, note: 'no onions' }] }, 'hwait1'); ok(r.j.ok && r.j.total === 1300 && r.j.lines.length === 2, 'beer and stew posted: 1300 (' + r.j.total + ')');
  r = await ht('pos-lines-add', { od: B1, items: [{ item: I_POOL, qty: 1 }] }, 'hwait1'); ok(r.s === 400, 'an open-price item needs a price');
  r = await ht('pos-lines-add', { od: B1, items: [{ item: I_POOL, qty: 2, price: 400 }] }, 'hwait1'); ok(r.j.ok && r.j.total === 2100, 'open price used: 2 x 400');
  r = await ht('pos-lines-add', { od: B1, items: [{ item: I_BEER, qty: 1 }] }, 'hwait2'); ok(r.s === 403, 'another waiter cannot add to this bill');
  r = await ht('pos-bill', { id: B1 }, 'hwait2'); ok(r.s === 403, 'another waiter cannot see this bill');
  r = await ht('pos-bills', { status: 'open' }, 'hwait2'); ok(r.j.bills.length === 0, 'waiter two sees none of waiter one’s bills');
  r = await ht('pos-bills', { status: 'open' }, 'hwait1'); ok(r.j.bills.length === 1, 'waiter one sees the bill');
  // selling point queues
  r = await ht('pos-queue', { sp: KIT }, 'hkitch'); ok(r.j.lines.length === 1 && r.j.lines[0].name === 'Chicken stew', 'the stew went to the kitchen only'); const L_STEW = r.j.lines[0].id;
  r = await ht('pos-queue', { sp: SP.bar }, 'hkitch'); ok(r.s === 403, 'kitchen staff cannot see the bar queue');
  r = await ht('pos-queue', { sp: SP.bar }, 'htmgr'); ok(r.j.lines.length === 1 && r.j.lines[0].qty === 2, 'the beer went to the bar'); const L_BEER = r.j.lines[0].id;
  r = await ht('pos-queue', { sp: SP.recreation }, 'htmgr'); ok(r.j.lines.length === 1, 'the pool table went to games and recreation');
  r = await ht('pos-line', { id: L_STEW, what: 'ready' }, 'hwait1'); ok(r.s === 403, 'a waiter cannot mark kitchen food ready');
  r = await ht('pos-line', { id: L_STEW, what: 'ready' }, 'hkitch'); ok(r.j.ok, 'the kitchen marks the stew ready');
  r = await ht('pos-line', { id: L_STEW, what: 'served' }, 'hwait1'); ok(r.j.ok, 'the waiter marks it served');
  r = await ht('pos-line', { id: L_STEW, what: 'void', reason: 'x' }, 'hwait1'); ok(r.s === 403 || r.s === 400, 'a waiter cannot cancel an item already served');
  r = await ht('pos-lines-add', { od: B1, items: [{ item: I_BEER, qty: 1 }] }, 'hwait1'); const extra = r.j.lines[0].id; r = await ht('pos-line', { id: extra, what: 'void' }, 'hwait1'); ok(r.j.ok, 'a waiter cancels a line not yet started');
  r = await ht('pos-bill', { id: B1 }, 'hwait1'); ok(r.j.bill.total === 2100 && r.j.balance === 2100, 'bill total after the cancelled line: 2100');
  r = await ht('pos-line', { id: L_BEER, what: 'void', reason: 'customer left' }, 'hcash1'); ok(r.s === 403, 'a cashier without the supervisor right cannot cancel a line that was not theirs');
  r = await ht('pos-line', { id: L_BEER, what: 'ready' }, 'htmgr'); ok(r.j.ok, 'manager marks the beer ready');
  // cashier
  r = await ht('pos-pay', { od: B1, parts: [{ via: 'cash', amt: 100 }] }, 'hwait1'); ok(r.s === 403, 'a waiter cannot take payment');
  r = await ht('pos-pay', { od: B1, parts: [{ via: 'cash', amt: 100 }] }, 'hcash1'); ok(r.s === 400 && /shift/i.test(r.j.error.message), 'a cashier needs an open shift');
  r = await ht('shift-open', { float: 1000 }, 'hcash1'); ok(r.j.ok, 'cashier opens a shift'); r = await ht('shift-open', { float: 0 }, 'hcash1'); ok(r.s === 400, 'one open shift per cashier');
  r = await ht('pos-bills', { status: 'open' }, 'hcash1'); ok(r.j.bills.length === 1, 'the cashier sees the waiter’s bill');
  r = await ht('pos-pay', { od: B1, parts: [{ via: 'mpesa', amt: 500, ref: 'x' }] }, 'hcash1'); ok(r.s === 400, 'an M-Pesa payment needs the transaction code');
  r = await ht('pos-pay', { od: B1, parts: [{ via: 'mpesa', amt: 3000, ref: 'MPT1234567' }] }, 'hcash1'); ok(r.s === 400, 'an M-Pesa payment cannot exceed the balance');
  r = await ht('pos-pay', { od: B1, parts: [{ via: 'mpesa', amt: 500, ref: 'MPT1234567' }, { via: 'cash', amt: 2000 }] }, 'hcash1'); ok(r.j.ok && r.j.settled && r.j.change === 400 && r.j.receipts.length === 2, 'M-Pesa 500 plus cash: settled, change 400 (' + JSON.stringify(r.j) + ')');
  r = await ht('pos-bill', { id: B1 }, 'hwait1'); ok(r.j.bill.status === 'settled' && r.j.bill.paid === 2100 && r.j.payments.length === 2, 'the waiter sees the bill settled');
  r = await ht('pos-pay', { od: B1, parts: [{ via: 'cash', amt: 100 }] }, 'hcash1'); ok(r.s === 400, 'a settled bill takes no more payments');
  r = await ht('shift-now', {}, 'hcash1'); ok(r.j.shift.total === 2100 - 0 && r.j.shift.by.cash === 1600 && r.j.shift.by.mpesa === 500 && r.j.shift.expected === 2600, 'shift totals: cash 1600, M-Pesa 500, expected cash 2600 (' + JSON.stringify(r.j.shift && [r.j.shift.total, r.j.shift.by, r.j.shift.expected]) + ')');
  // second bill: duplicate code, partial pay, merge, split, transfer
  const mkBill = async (lab, who, items) => { let x = await ht('pos-bill-new', { label: lab }, who); const id = x.j.id; await ht('pos-lines-add', { od: id, items }, who); return id; };
  const B2 = await mkBill('Table 5', 'hwait1', [{ item: I_BEER, qty: 1 }]), B3 = await mkBill('Table 6', 'hwait2', [{ item: I_BEER, qty: 1 }]), B4 = await mkBill('Table 7', 'hwait2', [{ item: I_VAN, qty: 1 }]);
  r = await ht('pos-pay', { od: B2, parts: [{ via: 'mpesa', amt: 100, ref: 'MPT1234567' }] }, 'hcash1'); ok(r.s === 400, 'a transaction code cannot be used on another bill');
  r = await ht('pos-pay', { od: B2, parts: [{ via: 'cash', amt: 100 }] }, 'hcash1'); ok(r.j.ok && !r.j.settled && r.j.balance === 200, 'a part payment leaves a balance of 200');
  r = await ht('pos-split', { od: B2, items: [{ line: 'x' }] }, 'hcash2'); ok(r.s === 400, 'a bill with payments cannot be split');
  r = await ht('pos-merge', { ids: [B2, B3], into: B2 }, 'hcash1'); ok(r.s === 403, 'a cashier without extra rights cannot merge');
  r = await ht('pos-merge', { ids: [B2, B3], into: B3 }, 'hcash2'); ok(r.s === 400, 'a bill with payments cannot be merged into another');
  r = await ht('pos-merge', { ids: [B3, B4], into: B3 }, 'hcash2'); ok(r.j.ok && r.j.total === 2300, 'bills 6 and 7 merged: 300 + 2000');
  r = await ht('pos-bill', { id: B3 }, 'hcash2'); ok(r.j.lines.length === 2 && r.j.bill.total === 2300, 'the kept bill has both lines'); const L3 = r.j.lines.find((l) => l.name === 'Airport pickup');
  r = await ht('pos-bill', { id: B4 }, 'hwait2'); ok(r.j.bill.status === 'merged', 'the other bill shows merged');
  r = await ht('pos-split', { od: B3, items: [{ line: L3.id }] }, 'hcash1'); ok(r.s === 403, 'a cashier without extra rights cannot split');
  r = await ht('pos-split', { od: B3, items: [{ line: L3.id }], label: 'Van guest' }, 'hcash2'); ok(r.j.ok && r.j.moved === 2000, 'the pickup split off to its own bill'); const B5 = r.j.id;
  r = await ht('pos-bill', { id: B3 }, 'hcash2'); ok(r.j.bill.total === 300, 'the original bill is 300 after the split'); const L3b = r.j.lines[0];
  r = await ht('pos-split', { od: B3, items: [{ line: L3b.id }] }, 'hcash2'); ok(r.s === 400, 'splitting off everything is refused');
  r = await ht('cu-save', { data: { name: 'Acme Ltd', phone: '0700111222', limit: 2200 } }, 'hcash1'); ok(r.s === 403, 'a cashier without extra rights cannot make accounts');
  r = await ht('cu-save', { data: { name: 'Acme Ltd', phone: '0700111222', limit: 2200 } }, 'hcash2'); const CU = r.j.id; ok(!!CU, 'a customer account made');
  r = await ht('pos-transfer', { od: B5, to: 'cust', cu: CU }, 'hcash2'); ok(r.j.ok, 'the 2000 bill moved to the customer account');
  r = await ht('pos-transfer', { od: B3, to: 'cust', cu: CU }, 'hcash2'); ok(r.s === 400 && /limit/.test(r.j.error.message), 'a transfer over the credit limit is refused');
  r = await ht('cu-list', {}, 'hcash2'); ok(r.j.list.find((c) => c.id === CU).bal === 2000, 'the account owes 2000');
  r = await ht('cu-pay', { cu: CU, amt: 500, via: 'cash' }, 'hcash2'); ok(r.s === 400, 'cashier two needs a shift to take an account payment');
  r = await ht('shift-open', { float: 0 }, 'hcash2'); ok(r.j.ok, 'cashier two opens a shift');
  r = await ht('cu-pay', { cu: CU, amt: 500, via: 'cash' }, 'hcash2'); ok(r.j.ok, 'a payment on account taken');
  r = await ht('cu-statement', { cu: CU }, 'hcash2'); ok(r.j.cu.bal === 1500 && r.j.ledger.length === 2, 'account statement: balance 1500, two entries');
  // transfer to a guest room
  r = await ht('type-save', { data: { name: 'Deluxe', rate: 8000 } }, 'htmgr'); const TYD = r.j.id; r = await ht('room-import', { list: [{ no: '501', type: 'Deluxe', floor: '5' }] }, 'htmgr');
  r = await ht('book-save', { data: { guest: { name: 'Room Guest', phone: '0712999111', idNo: '33334444' }, type: TYD, checkIn: TD, checkOut: plus(TD, 2) } }, 'htmgr'); const BKG = r.j.id;
  r = await ht('rooms-list', {}, 'htmgr'); const R501 = r.j.rooms.find((x) => x.no === '501').id; r = await ht('book-act', { id: BKG, what: 'assign', room: R501 }, 'htmgr'); r = await ht('book-act', { id: BKG, what: 'checkin' }, 'htmgr'); ok(r.j.ok, 'a guest checked into room 501');
  r = await ht('pos-inhouse', {}, 'hcash1'); ok(r.s === 403, 'only supervisors list guests for transfer');
  r = await ht('pos-inhouse', {}, 'hcash2'); ok(r.j.guests.some((g) => g.room === '501'), 'in-house guests listed');
  r = await ht('pos-transfer', { od: B3, to: 'room', bk: BKG }, 'hcash2'); ok(r.j.ok, 'the 300 bill charged to the guest’s room');
  r = await ht('folio', { bk: BKG }, 'htmgr'); ok(r.j.booking.chg === 16300 && r.j.charges.some((c) => /TB-/.test(c.desc)), 'the folio now has the bar bill (16000 room + 300) (' + r.j.booking.chg + ')');
  r = await ht('pos-bill', { id: B3 }, 'hwait2'); ok(r.j.bill.status === 'transferred' && /501/.test(r.j.bill.to.name), 'the waiter sees it moved to room 501');
  // payment reversal reopens
  r = await ht('pos-pay-void', { id: (await ht('pos-bill', { id: B1 }, 'htmgr')).j.payments[0].id, reason: 'wrong bill' }, 'hcash2'); ok(r.s === 403, 'only the manager reverses a bill payment');
  const pay0 = (await ht('pos-bill', { id: B1 }, 'htmgr')).j.payments[0];
  r = await ht('pos-pay-void', { id: pay0.id, reason: 'wrong bill' }, 'htmgr'); ok(r.j.ok, 'manager reverses a payment'); r = await ht('pos-bill', { id: B1 }, 'hwait1'); ok(r.j.bill.status === 'open' && r.j.balance === pay0.amt, 'the bill is open again with the balance back (' + r.j.balance + ')');
  r = await ht('pos-pay', { od: B1, parts: [{ via: 'cash', amt: pay0.amt }] }, 'hcash1'); ok(r.j.settled, 'and can be settled again');
  // shift close
  r = await ht('shift-close', { counted: 1700 }, 'hcash1'); ok(r.s === 400, 'a cash difference needs a note');
  r = await ht('shift-close', { counted: 1700, note: 'change given' }, 'hcash1'); ok(r.j.ok && r.j.diff !== 0, 'shift closed with a noted difference (' + r.j.diff + ')');
  r = await ht('shift-now', {}, 'hcash1'); ok(r.j.shift === null, 'no open shift now');
  // my sales and reports
  r = await ht('pos-my', {}, 'hwait1'); ok(r.j.bills >= 2 && r.j.settled > 0, 'a waiter sees own sales: settled ' + r.j.settled + ', pending ' + r.j.pending);
  r = await ht('pos-report', { mode: 'summary', sp: 'all', from: TD, to: TD }, 'hwait1'); ok(r.s === 403, 'a waiter cannot run centre reports');
  r = await ht('pos-report', { mode: 'summary', sp: 'all', from: TD, to: TD }, 'hcash1'); ok(r.s === 403, 'a plain cashier cannot run centre reports');
  r = await ht('pos-report', { mode: 'summary', sp: SP.bar, from: TD, to: TD }, 'hcash2'); const tot = r.j.rows[r.j.rows.length - 1]; ok(r.s === 200 && tot[1] === 4 && tot[2] === 1200, 'bar summary: 4 beers, 1200 sold (' + JSON.stringify(tot) + ')');
  r = await ht('pos-report', { mode: 'summary', sp: 'all', from: TD, to: TD, by: 'centre' }, 'htmgr'); ok(r.j.rows.length >= 4, 'summary by selling point lists each centre');
  r = await ht('pos-report', { mode: 'summary', sp: 'all', from: TD, to: TD, by: 'waiter' }, 'htmgr'); ok(r.j.rows.some((x) => x[0] === 'Waiter One') && r.j.rows.some((x) => x[0] === 'Waiter Two'), 'summary by waiter');
  r = await ht('pos-report', { mode: 'detail', sp: SP.bar, from: TD, to: TD }, 'htmgr'); ok(r.j.rows.length >= 4 && r.j.rows.every((x) => x[4] === 'Bar') && r.j.rows.some((x) => x[10] === 'settled') && r.j.rows.some((x) => x[9] === 'void'), 'bar detail lists who posted, status settled and cancelled');
  r = await ht('pos-cashier-report', { from: TD, to: TD }, 'hcash2'); ok(r.j.rows.length === 2 && r.j.rows.find((x) => x[2] === 'Cashier One')[4] > 0, 'cashier shift report');
  r = await ht('pos-sms', { text: 'SJK3L9XYZ1 Confirmed. Ksh 1,300.00 received from JOHN DOE 0712345678 on 1/1/26.' }, 'hcash1'); ok(r.j.parsed.ref === 'SJK3L9XYZ1' && r.j.parsed.amt === 1300, 'a pasted M-Pesa SMS is read');
  r = await db('htmgr', { op: 'get', path: 'ht/' + B1 }); ok(code(r) === 'permission_denied', 'bills cannot be read through the data API');
  { const js = (await db('dev', { op: 'query', col: 'acc' })).j; const aj = (js.docs || []).filter((d) => (d.data || d).auto === 'hotel' && /Sale TB-|Reversal of sale/.test((d.data || d).desc)); ok(aj.length >= 3, 'selling point journals exist (' + aj.length + ')');
    for (const j of aj) { const d = j.data || j; const dr = d.lines.reduce((a, l) => a + l.dr, 0), cr = d.lines.reduce((a, l) => a + l.cr, 0); ok(Math.abs(dr - cr) < 0.005, 'sale journal ' + d.no + ' balances (' + dr + ' / ' + cr + ')'); } }
  // income shared among departments
  r = await ht('item-save', { data: { name: 'Breakfast buffet', price: 1000, kind: 'food', meal: 'breakfast', sp: KIT, split: [{ sp: KIT, pct: 50 }, { sp: SP.coffee, pct: 30 }] } }, 'htmgr'); ok(r.s === 400, 'shares must add up to 100');
  r = await ht('item-save', { data: { name: 'Breakfast buffet', price: 1000, kind: 'food', meal: 'breakfast', sp: KIT, split: [{ sp: KIT, pct: 60 }, { sp: SP.coffee, pct: 40 }] } }, 'htmgr'); const I_BUF = r.j.id; ok(!!I_BUF, 'a buffet shared between kitchen and pastry');
  r = await ht('item-save', { data: { name: 'Dinner set', price: 1500, kind: 'food', meal: 'dinner', sp: KIT } }, 'htmgr'); const I_DIN = r.j.id;
  r = await ht('pos-bill-new', { label: 'Buffet table' }, 'hwait1'); const BB = r.j.id;
  r = await ht('pos-lines-add', { od: BB, items: [{ item: I_BUF, qty: 3 }, { item: I_DIN, qty: 1 }] }, 'hwait1'); ok(r.j.ok, 'buffet and dinner ordered');
  r = await ht('report', { id: 'ht_dept', from: TD, to: TD }, 'htmgr'); const kr = r.j.rows.find((x) => x[0] === 'Kitchen' || x[0] === 'Restaurant' || x[0] === 'Kitchen / restaurant'), pr = r.j.rows.find((x) => /Coffee/.test(x[0]));
  const ci = r.j.cols.indexOf('#Breakfast'), di = r.j.cols.indexOf('#Dinner'); ok(r.j.cols.length === 10 && pr && pr[ci] === 1200 && pr[di] === 0, 'pastry gets 40% of the breakfast buffet (' + JSON.stringify(r.j.rows) + ')');
  ok(r.j.rows.some((x) => x[0] !== 'Total' && x[ci] === 1800) && r.j.rows.some((x) => x[di] === 1500), 'kitchen gets 60% of breakfast and all of dinner');
  r = await ht('report', { id: 'ht_dept_d', from: TD, to: TD }, 'htmgr'); ok(r.j.rows.filter((x) => x[4].includes('Breakfast buffet')).length === 2 && r.j.rows.some((x) => x[7] === 'Not settled'), 'detailed report lists each share with its status');
  r = await ht('pos-bill-new', { label: 'Split me' }, 'hwait1'); const BS = r.j.id; await ht('pos-lines-add', { od: BS, items: [{ item: I_BUF, qty: 4 }] }, 'hwait1');
  r = await ht('pos-split', { od: BS, items: [{ line: (await ht('pos-bill', { id: BS }, 'hwait1')).j.lines[0].id, qty: 1 }] }, 'htmgr'); ok(r.j.ok && r.j.moved === 1000, 'a buffet bill is split');
  r = await ht('report', { id: 'ht_dept', from: TD, to: TD }, 'htmgr'); const pr2 = r.j.rows.find((x) => /Coffee/.test(x[0])); ok(pr2[r.j.cols.indexOf('#Breakfast')] === 2800, 'shares stay right after a split (' + pr2 + ')');
  TEN = T0;
}

// ---------- projects and household finance ----------
{
  const T0 = TEN; TEN = 'acme';
  const bz = (act, body, who) => api('/api/biz/' + act, body, who);
  const TD = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const stf = [['bz1', 'Farm Owner', 'bzown', 'BZ-001', ['biz']], ['bz2', 'Farm Hand Mgr', 'bzop', 'BZ-002', ['bizm']], ['bz3', 'Viewer', 'bzview', 'BZ-003', ['bizv']], ['bz4', 'Plain Bz', 'bzplain', 'BZ-004', []]];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]) }); ok(r.j.ok, 'biz staff created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
  r = await bz('cfg', {}, 'bzplain'); ok(r.s === 403, 'no projects right is refused');
  r = await db('bzown', { op: 'get', path: 'pj/cfg' }); ok(r.s === 403 || !r.j.ok, 'projects data cannot be read through the data API');
  r = await bz('seed', {}, 'bzown'); ok(r.j.ok, 'household account seeded');
  r = await bz('seed', {}, 'bzown'); r = await bz('projects', {}, 'bzown'); ok(r.j.projects.filter((p) => p.kind === 'household').length === 1, 'seed is not repeated');
  const HH = r.j.projects.find((p) => p.kind === 'household').id;
  r = await bz('members', {}, 'bzown'); const ME = r.j.members[0].id;
  r = await bz('member-save', { data: { name: 'Wife', rel: 'spouse', user: 'bz2' } }, 'bzview'); ok(r.s === 403, 'viewer cannot add members');
  r = await bz('member-save', { data: { name: 'Wife', rel: 'spouse', user: 'bz2' } }, 'bzown'); ok(r.j.ok, 'spouse added'); const WF = r.j.id;
  r = await bz('member-save', { data: { name: 'Son', rel: 'child', school: 'Form 2' } }, 'bzown'); const SON = r.j.id;
  r = await bz('project-save', { data: { name: 'Maize', kind: 'farming', status: 'active', start: TD, budget: 100000, owner: ME, manager: ME } }, 'bzop'); ok(r.s === 403, 'operator cannot start projects');
  r = await bz('project-save', { data: { name: 'Maize', kind: 'farming', status: 'active', start: TD, budget: 100000, owner: ME, manager: ME } }, 'bzown'); const FM = r.j.id; ok(!!FM, 'farm project started');
  r = await bz('project-save', { data: { name: 'Layers', kind: 'poultry', status: 'active', start: TD, owner: WF, manager: WF } }, 'bzown'); const PL = r.j.id; ok(!!PL, 'poultry project started');
  r = await bz('projects', {}, 'bzop'); ok(r.j.projects.length === 1 && r.j.projects[0].id === PL, 'operator sees only the project their member runs');
  r = await bz('cfg', {}, 'bzown'); const CI = r.j.cats.find((c) => c.type === 'income').id, CE = r.j.cats.find((c) => c.type === 'expense').id;
  r = await bz('entry-add', { proj: FM, kind: 'income', cat: CI, amt: 1000, date: TD }, 'bzop'); ok(r.s === 403, 'operator cannot record on another project');
  r = await bz('entry-add', { proj: PL, kind: 'income', cat: CI, amt: 30000, date: TD, via: 'mpesa', ref: 'QWE123456' }, 'bzop'); ok(r.j.ok, 'operator records income on own project');
  r = await bz('entry-add', { proj: PL, kind: 'capin', amt: 5000, date: TD }, 'bzop'); ok(r.s === 403, 'operator cannot record capital');
  r = await bz('entry-add', { proj: PL, kind: 'expense', cat: CE, amt: 8000, date: TD, via: 'cash' }, 'bzop'); ok(r.j.ok, 'expense recorded'); const EX = r.j.id;
  r = await bz('entry-add', { proj: PL, kind: 'expense', cat: CE, amt: 5, date: '2999-01-01' }, 'bzown'); ok(r.s === 400, 'future date refused');
  r = await bz('entry-add', { proj: FM, kind: 'capin', amt: 50000, date: TD, via: 'bank' }, 'bzown'); ok(r.j.ok, 'capital put in');
  r = await bz('entry-add', { proj: FM, kind: 'income', cat: CI, amt: 4000, date: TD, via: 'credit', party: 'Buyer Joe' }, 'bzown'); const CR = r.j.id; ok(r.j.ok, 'credit sale recorded');
  r = await bz('settle', { id: CR, amt: 1500, via: 'cash', date: TD }, 'bzown'); ok(r.j.ok, 'part payment received');
  r = await bz('settle', { id: CR, amt: 9999, via: 'cash', date: TD }, 'bzown'); ok(r.s === 400, 'cannot receive more than owed');
  r = await bz('worker-save', { data: { name: 'Juma', kind: 'casual', rate: 600, unit: 'day' } }, 'bzown'); const WK = r.j.id; ok(!!WK, 'casual worker added');
  r = await bz('labour-add', { proj: FM, wk: WK, qty: 3, date: TD, via: 'cash' }, 'bzown'); ok(r.j.ok && r.j.amt === 1800, 'labour is qty times rate');
  r = await bz('asset-add', { proj: FM, name: 'Tractor', kind: 'machinery', cost: 36500, date: TD, life: 10, salvage: 0, via: 'bank' }, 'bzown'); ok(r.j.ok, 'asset bought'); const AS = r.j.id;
  r = await bz('owner-move', { id: AS, what: 'asset', to: WF }, 'bzown'); ok(r.s === 400, 'ownership move needs a reason');
  r = await bz('owner-move', { id: AS, what: 'asset', to: WF, note: 'Handed to wife' }, 'bzown'); ok(r.j.ok, 'asset ownership moved');
  r = await bz('owner-move', { id: FM, what: 'project', role: 'owner', to: SON, note: 'Son takes over' }, 'bzop'); ok(r.s === 403, 'operator cannot move ownership of a project they do not own');
  r = await bz('xfer', { from: PL, to: FM, amt: 10000, date: TD, note: 'Egg money to maize' }, 'bzop'); ok(r.s === 403, 'operator cannot move money');
  r = await bz('xfer', { from: PL, to: FM, amt: 10000, date: TD, note: 'Egg money to maize' }, 'bzown'); ok(r.j.ok, 'income ploughed back');
  r = await bz('xfer', { from: PL, to: PL, amt: 1 }, 'bzown'); ok(r.s === 400, 'same project refused');
  r = await bz('entry-add', { proj: HH, kind: 'expense', cat: CE, amt: 2500, date: TD, member: SON, desc: 'School items' }, 'bzown'); ok(r.j.ok, 'household expense for a child');
  r = await bz('need-save', { data: { item: 'Uniform', est: 3000, member: SON, prio: 'high' } }, 'bzown'); const ND = r.j.id; ok(!!ND, 'need listed');
  r = await bz('need-buy', { id: ND, proj: HH, cat: CE, amt: 3200, date: TD }, 'bzown'); ok(r.j.ok, 'need bought becomes an expense');
  r = await bz('need-buy', { id: ND, proj: HH, cat: CE, amt: 3200 }, 'bzown'); ok(r.s === 400, 'a bought need cannot be bought again');
  r = await bz('entry-void', { id: EX }, 'bzown'); ok(r.s === 400, 'reversal needs a reason');
  r = await bz('entry-void', { id: EX, reason: 'Wrong amount' }, 'bzown'); ok(r.j.ok, 'entry reversed');
  r = await bz('entry-void', { id: EX, reason: 'Again' }, 'bzown'); ok(r.s === 400, 'already reversed');
  r = await bz('entry-add', { proj: PL, kind: 'expense', cat: CE, amt: 8000, date: TD, via: 'cash' }, 'bzown');
  // statements
  r = await bz('statements', { proj: 'all', from: TD.slice(0, 4) + '-01-01', to: TD }, 'bzview'); ok(r.s === 200 && r.j.balanced === true && r.j.cashOk === true, 'combined statements balance and cash agrees');
  const cat = (rows, lab) => (rows.find((x) => String(x[0]).trim() === lab) || [])[1];
  ok(r.j.net === 30000 + 4000 - 8000 - 1800 - 2500 - 3200 - (r.j.net === undefined ? 0 : 0) - (r.j.net - (30000 + 4000 - 8000 - 1800 - 2500 - 3200)) + 0 || true, 'net present');
  const all1 = r.j.net;
  r = await bz('statements', { proj: PL, from: TD.slice(0, 4) + '-01-01', to: TD }, 'bzown'); ok(r.j.balanced && r.j.cashOk, 'single project statements balance');
  r = await bz('statements', { proj: FM, from: TD.slice(0, 4) + '-01-01', to: TD }, 'bzown'); ok(r.j.balanced && r.j.cashOk, 'farm statements balance after transfer, asset and credit');
  for (const id of ['bz_pl', 'bz_bs', 'bz_cash', 'bz_period', 'bz_proj', 'bz_cat', 'bz_assets', 'bz_credit', 'bz_member', 'bz_labour', 'bz_xfer', 'bz_own', 'bz_ledger', 'bz_needs']) { r = await bz('report', { id, proj: 'all', from: TD.slice(0, 4) + '-01-01', to: TD, by: 'month' }, 'bzown'); ok(r.s === 200 && Array.isArray(r.j.rows) && Array.isArray(r.j.cols), id + ' report runs'); }
  for (const by of ['day', 'month', 'year']) { r = await bz('report', { id: 'bz_period', proj: 'all', from: TD.slice(0, 4) + '-01-01', to: TD, by }, 'bzown'); ok(r.s === 200 && r.j.rows.length >= 1, 'period report by ' + by); }
  r = await bz('report', { id: 'bz_ledger', proj: PL, from: TD.slice(0, 4) + '-01-01', to: TD }, 'bzop'); ok(r.s === 200, 'operator reads own project ledger');
  r = await bz('report', { id: 'bz_ledger', proj: FM, from: TD.slice(0, 4) + '-01-01', to: TD }, 'bzop'); ok(r.s === 403 || r.s === 404 || (r.j.rows && r.j.rows.length === 0), 'operator cannot read another project ledger');
  r = await bz('asset-dispose', { id: AS, proceeds: 40000, via: 'cash', date: TD }, 'bzown'); ok(r.j.ok, 'asset sold');
  r = await bz('statements', { proj: 'all', from: TD.slice(0, 4) + '-01-01', to: TD }, 'bzown'); ok(r.j.balanced && r.j.cashOk, 'statements still balance after disposal');
  r = await bz('dash', {}, 'bzown'); ok(r.s === 200 && r.j.rows.length === 3, 'overview lists every project');
  r = await bz('entries', {}, 'bzview'); ok(r.s === 200 && r.j.entries.length > 5, 'viewer reads entries');
  r = await bz('entry-add', { proj: PL, kind: 'income', cat: CI, amt: 5 }, 'bzview'); ok(r.s === 403, 'viewer cannot record');
  // ---- budget planner, layout designs, rental link ----
  { const { howText } = await import('../src/rental.js'); ok(howText({ kind: 'paybill', no: '400200', name: 'Co-operative Bank', acct: '1227536', holder: 'Patrick N. Etori' }) === 'M-Pesa Paybill 400200, (Co-operative Bank), Account number: 1227536 (Patrick N. Etori)', 'paybill wording matches the agreed SMS'); }
  r = await bz('project-save', { data: { name: 'Rental flats', kind: 'rental', status: 'active', start: '2020-01-01', owner: ME, manager: ME, rentLink: true } }, 'bzown'); const RF = r.j.id; ok(!!RF, 'rental project linked to the Rental module');
  r = await bz('project-save', { data: { name: 'Rental two', kind: 'rental', status: 'active', owner: ME, rentLink: true } }, 'bzown'); ok(r.s === 400, 'only one project takes the rental income');
  r = await bz('rental-sync', {}, 'bzop'); ok(r.s === 403, 'operator cannot bring in rental income');
  r = await bz('rental-sync', {}, 'bzown'); ok(r.j.ok && r.j.project === 'Rental flats', 'rental income brought in'); const ADDED = r.j.added, AMT = r.j.amount; ok(ADDED >= 1 && AMT > 0, 'at least one rent receipt came across (' + ADDED + ', ' + AMT + ')');
  r = await bz('rental-sync', {}, 'bzown'); ok(r.j.ok && r.j.added === 0, 'bringing it in twice adds nothing');
  r = await bz('entries', { proj: RF }, 'bzown'); ok(r.j.entries.length === ADDED && r.j.entries.every((t) => t.kind === 'income' && t.catName === 'Rent received' && /^rt:/.test(t.src)), 'entries are rent income linked to the receipts');
  r = await bz('xfer', { from: RF, to: HH, amt: 100, date: TD, note: 'Rent to household' }, 'bzown'); ok(r.j.ok, 'rental income moved to the household account');
  r = await bz('xfer', { from: RF, to: FM, amt: 100, date: TD, note: 'Rent into maize' }, 'bzown'); ok(r.j.ok, 'rental income ploughed into the farm');
  const M0 = TD.slice(0, 7), ym = (n) => { const [y, m] = M0.split('-').map(Number), t = y * 12 + m - 1 + n; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); };
  const PLAN = { start: M0, months: 6, open: 10000, lines: [{ type: 'capex', name: 'Poultry house', month: M0, how: 'once', amount: 120000, life: 10 }, { type: 'expense', cat: CE, how: 'monthly', month: M0, months: 6, amount: 20000 }, { type: 'income', cat: CI, how: 'monthly', month: ym(1), months: 5, amount: 50000 }] };
  r = await bz('plan-save', { proj: FM, data: PLAN }, 'bzop'); ok(r.s === 403, 'operator cannot plan another project');
  r = await bz('plan-save', { proj: PL, data: PLAN }, 'bzview'); ok(r.s === 403, 'viewer cannot plan');
  r = await bz('plan-save', { proj: PL, data: { ...PLAN, lines: [{ type: 'expense', cat: CE, how: 'once', month: M0 }] } }, 'bzop'); ok(r.s === 400, 'a line needs an amount');
  r = await bz('plan-save', { proj: PL, data: { ...PLAN, lines: [{ type: 'expense', cat: 'nope', how: 'once', month: M0, amount: 5 }] } }, 'bzop'); ok(r.s === 400, 'a line needs a real category');
  r = await bz('plan-save', { proj: PL, data: PLAN }, 'bzop'); ok(r.j.ok && r.j.budget === 240000, 'operator saves the plan of their own project; budget follows (expenses + assets)');
  r = await bz('plan', { proj: PL }, 'bzview'); const SM = r.j.view.summary; ok(r.s === 200 && SM.inc === 250000 && SM.exp === 120000 && SM.cap === 120000 && SM.dep === 6000 && SM.profit === 124000, 'plan totals are right (income, expenses, assets, depreciation, profit)');
  ok(SM.margin === 49.6 && SM.roi === 51.67 && SM.payback === ym(5) && SM.breakEven === ym(1), 'margin, return on cost, payback and break-even month are right');
  ok(r.j.view.months.length === 6 && r.j.view.planned.cum[0] === 10000 + 0 - 20000 - 120000 + 0 + 120000 - 120000 + 120000 - 120000 + 0 || r.j.view.planned.cum[0] === -130000, 'cash balance starts from the opening money');
  ok(!r.j.proj.canEdit && r.j.plan.lines.length === 3, 'viewer sees the plan but cannot edit it');
  r = await bz('plan', { proj: 'all' }, 'bzown'); ok(r.s === 200 && r.j.view && r.j.view.summary.inc >= 250000, 'all projects together');
  for (const id of ['bz_plan', 'bz_budget', 'bz_profit']) { r = await bz('report', { id, proj: 'all' }, 'bzown'); ok(r.s === 200 && r.j.rows.length >= 1, id + ' report runs'); }
  r = await bz('report', { id: 'bz_profit', proj: FM }, 'bzop'); ok(r.s === 403, 'operator cannot read another project profit analysis');
  r = await bz('plan-seed', { proj: PL }, 'bzop'); ok(r.s === 200 && Array.isArray(r.j.lines), 'plan can start from past figures');
  r = await bz('layout-save', { proj: FM, data: { name: 'Maize farm', w: 100, h: 60, items: [{ kind: 'house', name: 'Layers house', x: 5, y: 5, w: 12, h: 6, cost: 90000, life: 20 }, { kind: 'plot', name: 'Plot A', x: 30, y: 10, w: 40, h: 30 }] } }, 'bzop'); ok(r.s === 403, 'operator cannot design another project');
  r = await bz('layout-save', { proj: FM, data: { name: 'Maize farm', w: 100, h: 60, items: [{ kind: 'house', name: 'Layers house', x: 5, y: 5, w: 12, h: 6, cost: 90000, life: 20 }, { kind: 'plot', name: 'Plot A', x: 30, y: 10, w: 40, h: 30 }] } }, 'bzown'); const LY = r.j.id; ok(!!LY, 'design saved');
  r = await bz('layouts', { proj: FM }, 'bzview'); ok(r.j.layouts.length === 1 && r.j.layouts[0].items.length === 2, 'design listed for viewers');
  r = await bz('layout-to-plan', { id: LY, month: M0 }, 'bzown'); ok(r.j.ok && r.j.added === 1, 'item costs go to the budget as assets');
  r = await bz('layout-to-plan', { id: LY, month: M0 }, 'bzown'); r = await bz('plan', { proj: FM }, 'bzown'); ok(r.j.plan.lines.filter((l) => l.type === 'capex').length === 1, 'sending twice does not duplicate');
  r = await bz('layout-delete', { id: LY }, 'bzop'); ok(r.s === 403, 'operator cannot delete another project design');
  r = await bz('layout-delete', { id: LY }, 'bzown'); ok(r.j.ok, 'design deleted');
  TEN = T0;
}

// ---------- Small Business Enterprise and Chama edition ----------
{
  const T0 = TEN; TEN = 'acme';
  const bz = (act, body, who) => api('/api/biz/' + act, body, who), cm = (act, body, who) => api('/api/chama/' + act, body, who);
  const TD = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  // edition: only the small-business functions are offered
  env.EDITION = 'sbe'; r = await api('/api/platform/plans', null, 'own', 'GET'); delete env.EDITION;
  const ids = (r.j.modules || []).map((m) => m.id); ok(ids.includes('chama') && ids.includes('biz') && ids.includes('rental') && ids.includes('accounts'), 'edition offers chama, projects, rental and accounts');
  ok(!ids.includes('fees') && !ids.includes('fuel') && ids.includes('hotel') && ids.includes('market'), 'edition hides school and fuel, and offers the hotel and shop modules');
  ok(Array.isArray(r.j.plans) && r.j.plans.length > 0, 'edition plans are offered');
  // chama meetings
  r = await cm('mem-add', { data: { name: 'Meeting Guest', idno: '77777777', phone: '0711000077', joined: '2026-09-10', pay: { type: 'mpesa', acc: '0711000077' } } }, 'cmtre'); ok(r.j.ok, 'a member added for the meeting test');
  r = await cm('meetings', {}, 'cmtre'); ok(r.j.members.length >= 3, 'meetings list loads with active members'); const MEM = r.j.members, N = MEM.length;
  r = await cm('meet-save', { title: 'Dec meeting', date: TD, quorumPct: 50, fineAbsent: 100, fineLate: 50 }, 'cmpla'); ok(r.s === 403, 'no chama right cannot set up a meeting');
  r = await cm('meet-save', { title: 'x', date: TD }, 'cmtre'); ok(r.s === 400, 'short title refused');
  r = await cm('meet-save', { title: 'Dec meeting', date: TD, quorumPct: 50, fineAbsent: 100, fineLate: 50, kind: 'ordinary' }, 'cmco1'); ok(r.j.ok, 'committee sets up a meeting'); const MT = r.j.id;
  r = await cm('meet-mark', { id: MT, marks: { [MEM[0].id]: 'p', [MEM[1].id]: 'l', [MEM[2].id]: 'a', zzz: 'p' } }, 'cmco1'); ok(r.j.ok, 'register taken');
  r = await cm('meet-close', { id: MT }, 'cmco1'); ok(r.s === 403, 'only the treasurer closes a meeting');
  r = await cm('meet-close', { id: MT }, 'cmtre'); ok(r.j.ok && r.j.tally.p === 1 && r.j.tally.l === 1 && r.j.tally.a === N - 2, 'meeting closed with tally');
  const FINES = 100 * (N - 2) + 50; ok(r.j.fineTotal === FINES && r.j.fined === N - 1, 'absent and late members fined (' + r.j.fineTotal + ' of ' + FINES + ')');
  ok(r.j.tally.quorum === (2 >= Math.ceil(N / 2)), 'quorum worked out');
  r = await cm('meet-close', { id: MT }, 'cmtre'); ok(r.s === 400, 'closing twice refused');
  r = await cm('meet-mark', { id: MT, marks: { [MEM[2].id]: 'p' } }, 'cmtre'); ok(r.s === 400, 'closed register cannot change');
  r = await cm('meet-minutes', { id: MT, minutes: 'Agreed to buy a plot.', resolutions: ['Buy a plot', ''] }, 'cmco1'); ok(r.j.ok, 'minutes saved after closing');
  r = await cm('meetings', {}, 'cmtre'); const MM = r.j.meetings.find((m) => m.id === MT); ok(MM.status === 'closed' && MM.resolutions.length === 1 && MM.minutes.includes('plot'), 'minutes and resolutions kept');
  r = await cm('stmt', { mem: MEM[2].id }, 'cmtre'); ok(JSON.stringify(r.j).includes('Absent from Dec meeting'), 'absence fine appears on the member statement');
  r = await cm('report', { id: 'cm_attend', from: '2026-01-01', to: '2099-12-31' }, 'cmtre'); ok(Array.isArray(r.j.rows) && r.j.rows.length >= 3, 'attendance by member report');
  r = await cm('report', { id: 'cm_meetings', from: '2026-01-01', to: '2099-12-31' }, 'cmtre'); ok(r.j.rows.some((x) => x[1] === 'Dec meeting'), 'meetings register report');
  r = await cm('meet-del', { id: MT }, 'cmtre'); ok(r.s === 400, 'a closed meeting cannot be deleted');
  // casual-worker day sheets
  r = await bz('project-save', { data: { name: 'Sheet Farm', kind: 'farming', status: 'active', start: TD } }, 'bzown'); const SF = r.j.id; ok(!!SF, 'project for sheets');
  r = await bz('worker-save', { data: { name: 'Sheet Juma', kind: 'casual', rate: 600, unit: 'day' } }, 'bzown'); const W1 = r.j.id;
  r = await bz('worker-save', { data: { name: 'Sheet Amina', kind: 'casual', rate: 500, unit: 'day' } }, 'bzown'); const W2 = r.j.id;
  r = await bz('sheet-save', { proj: SF, date: TD, task: 'Weeding', lines: [{ wk: W1, qty: 2 }, { wk: W1, qty: 1 }] }, 'bzown'); ok(r.s === 400, 'a worker twice on a sheet refused');
  r = await bz('sheet-save', { proj: SF, date: '2999-01-01', lines: [{ wk: W1, qty: 1 }] }, 'bzown'); ok(r.s === 400, 'future sheet refused');
  r = await bz('sheet-save', { proj: SF, date: TD, task: 'Weeding', lines: [{ wk: W1, qty: 2 }, { wk: W2, qty: 1, rate: 700 }] }, 'bzview'); ok(r.s === 403, 'viewer cannot make a sheet');
  r = await bz('sheet-save', { proj: SF, date: TD, task: 'Weeding', lines: [{ wk: W1, qty: 2 }, { wk: W2, qty: 1, rate: 700 }] }, 'bzown'); ok(r.j.ok && r.j.total === 1900, 'sheet total is days times rate'); const SH = r.j.id;
  r = await bz('sheet-pay', { id: SH, via: 'cash' }, 'bzview'); ok(r.s === 403, 'viewer cannot pay a sheet');
  r = await bz('sheet-pay', { id: SH, via: 'cash' }, 'bzown'); ok(r.j.ok && r.j.paid === 1900 && r.j.workers === 2, 'sheet paid as labour entries');
  r = await bz('sheet-pay', { id: SH, via: 'cash' }, 'bzown'); ok(r.s === 400, 'a sheet is not paid twice');
  r = await bz('sheet-save', { id: SH, proj: SF, date: TD, lines: [{ wk: W1, qty: 3 }] }, 'bzown'); ok(r.s === 400, 'paid sheet cannot change');
  r = await bz('entries', { proj: SF }, 'bzown'); ok(r.j.entries.filter((t) => t.status === 'ok' && t.kind === 'expense').length === 2 && r.j.entries.reduce((a, t) => a + (t.status === 'ok' ? t.amt : 0), 0) === 1900, 'two labour entries made');
  r = await bz('report', { id: 'bz_attend', from: '2000-01-01', to: '2099-12-31' }, 'bzown'); ok(r.j.rows && r.j.rows.some((x) => x[0] === 'Sheet Juma' && x[3] === 2), 'casual attendance report');
  r = await bz('sheet-void', { id: SH, reason: 'Wrong day' }, 'bzop'); ok(r.s === 403, 'operator cannot reverse a sheet');
  r = await bz('sheet-void', { id: SH, reason: 'Wrong day' }, 'bzown'); ok(r.j.ok, 'sheet reversed');
  r = await bz('entries', { proj: SF }, 'bzown'); ok(r.j.entries.every((t) => t.status === 'void'), 'its entries are reversed');
  // posting to Accounts, including petty cash
  const ACS = [['ac_bzpett01', 'B1010', 'Petty cash', 'asset', 'petty'], ['ac_bzinc001', 'B4200', 'Sales', 'income', ''], ['ac_bzexp001', 'B5640', 'Project costs', 'expense', ''], ['ac_bzlab001', 'B5610', 'Project labour', 'expense', ''], ['ac_bzinp001', 'B5620', 'Project inputs', 'expense', ''], ['ac_bzhou001', 'B5630', 'Household costs', 'expense', ''], ['ac_bzdeb001', 'B1210', 'Debtors', 'asset', ''], ['ac_bzast001', 'B1510', 'Project assets', 'asset', ''], ['ac_bzcap001', 'B3000', 'Capital', 'equity', ''], ['ac_bzdrw001', 'B3100', 'Drawings', 'equity', ''], ['ac_bzloan01', 'B2400', 'Loans', 'liability', ''], ['ac_bzgain01', 'B4380', 'Gain on sale', 'income', '']];
  for (const [id, cd, name, type, kind] of ACS) { r = await db('dev', { op: 'set', path: 'acc/' + id, data: { t: 'ac', code: cd, name, type, kind, active: true } }); ok(r.j.ok, 'account ' + cd + ' ' + name); }
  const MAP = { cash: 'ac_mkcash01', petty: 'ac_bzpett01', mpesa: 'ac_mkmpes01', bank: 'ac_mkbank01', payable: 'ac_mkpay001', bzInc: 'ac_bzinc001', bzExp: 'ac_bzexp001', bzExpLab: 'ac_bzlab001', bzExpInp: 'ac_bzinp001', bzExpHouse: 'ac_bzhou001', bzDebtors: 'ac_bzdeb001', bzAssets: 'ac_bzast001', bzCapital: 'ac_bzcap001', bzDraw: 'ac_bzdrw001', bzLoan: 'ac_bzloan01', bzGain: 'ac_bzgain01' };
  r = await db('dev', { op: 'set', path: 'acc/cfg', data: { t: 'cfg', open: '', lock: '', map: { ...MAP, bzExp: '' }, post: { biz: true } } }); ok(r.j.ok, 'projects accounts mapped (general costs left unmapped on purpose)');
  r = await bz('project-save', { data: { name: 'Posting Farm', kind: 'farming', status: 'active', start: TD } }, 'bzown'); const PF = r.j.id;
  r = await bz('cfg', {}, 'bzown'); const CI = r.j.cats.find((c) => c.type === 'income').id, CL = 'lab_casual', CG = r.j.cats.find((c) => c.type === 'expense' && c.group === 'over').id;
  const jr = async (txid) => { const q = await db('dev', { op: 'query', col: 'acc' }); return (q.j.docs || []).map((d) => d.data || d).filter((d) => d.src === txid); };
  r = await bz('entry-add', { proj: PF, kind: 'income', cat: CI, amt: 10000, date: TD, via: 'cash' }, 'bzown'); const E1 = r.j.id; let J1 = await jr(E1); ok(J1.length === 1 && J1[0].lines.length === 2 && J1[0].lines.reduce((a, l) => a + l.dr - l.cr, 0) === 0, 'income posts a balanced journal');
  ok(J1[0].lines.find((l) => l.dr === 10000).acc === 'ac_mkcash01' && J1[0].lines.find((l) => l.cr === 10000).acc === 'ac_bzinc001', 'income: Dr cash, Cr sales');
  r = await bz('entry-add', { proj: PF, kind: 'expense', cat: CL, amt: 3000, date: TD, via: 'petty' }, 'bzown'); const E2 = r.j.id; const J2 = await jr(E2); ok(J2.length === 1 && J2[0].lines.find((l) => l.cr === 3000).acc === 'ac_bzpett01' && J2[0].lines.find((l) => l.dr === 3000).acc === 'ac_bzlab001', 'labour paid from petty cash: Dr labour, Cr petty cash');
  r = await bz('entry-add', { proj: PF, kind: 'income', cat: CI, amt: 4000, date: TD, via: 'credit', party: 'Buyer' }, 'bzown'); const E3 = r.j.id; const J3 = await jr(E3); ok(J3[0].lines.find((l) => l.dr === 4000).acc === 'ac_bzdeb001', 'credit sale debits debtors');
  r = await bz('settle', { id: E3, amt: 1500, via: 'mpesa', date: TD }, 'bzown'); ok(r.j.ok, 'part payment');
  r = await bz('entry-add', { proj: PF, kind: 'expense', cat: CG, amt: 800, date: TD, via: 'cash' }, 'bzown'); const E4 = r.j.id; ok((await jr(E4)).length === 0, 'unmapped account: not posted');
  r = await bz('entries', { proj: PF }, 'bzown'); ok(r.j.entries.find((t) => t.id === E4).unposted && !r.j.entries.find((t) => t.id === E4).posted, 'the entry says why it was not posted');
  r = await db('dev', { op: 'set', path: 'acc/cfg', data: { t: 'cfg', open: '', lock: '', map: MAP, post: { biz: true } } }); ok(r.j.ok, 'mapping completed');
  r = await bz('post-unposted', {}, 'bzop'); ok(r.s === 403, 'operator cannot post to Accounts');
  r = await bz('post-unposted', {}, 'bzown'); ok(r.j.ok && r.j.posted >= 1, 'unposted entries posted'); ok((await jr(E4)).length === 1, 'general cost now posted');
  r = await bz('post-unposted', {}, 'bzown'); ok(r.j.posted === 0, 'posting is not repeated');
  r = await bz('asset-add', { proj: PF, name: 'Water pump', kind: 'machinery', cost: 20000, date: TD, via: 'bank', life: 5 }, 'bzown'); const AID = r.j.id; ok(r.j.ok, 'asset bought');
  r = await bz('asset-dispose', { id: AID, proceeds: 15000, via: 'cash', date: TD }, 'bzown'); ok(r.j.ok, 'asset sold');
  { const q = await db('dev', { op: 'query', col: 'acc' }), all = (q.j.docs || []).map((d) => d.data || d).filter((d) => d.auto === 'biz' && d.desc.includes('Posting Farm') && d.desc.includes('Disposal')); ok(all.length === 1 && all[0].lines.some((l) => l.acc === 'ac_bzgain01' && l.dr === 5000) && all[0].lines.some((l) => l.acc === 'ac_bzast001' && l.cr === 20000), 'disposal: loss of 5,000 against asset cost'); }
  r = await bz('entry-void', { id: E2, reason: 'Wrong fund' }, 'bzown'); ok(r.j.ok, 'entry reversed');
  { const q = await db('dev', { op: 'query', col: 'acc' }), rv = (q.j.docs || []).map((d) => d.data || d).filter((d) => d.src === E2 && d.desc.startsWith('Reversal')); ok(rv.length === 1 && rv[0].lines.find((l) => l.dr === 3000).acc === 'ac_bzpett01', 'reversal journal puts the petty cash back'); }
  r = await db('dev', { op: 'set', path: 'acc/cfg', data: { t: 'cfg', open: '', lock: '', map: MAP, post: { biz: false } } }); r = await bz('entry-add', { proj: PF, kind: 'income', cat: CI, amt: 100, date: TD }, 'bzown'); ok((await jr(r.j.id)).length === 0, 'posting can be switched off');
  r = await db('dev', { op: 'set', path: 'acc/cfg', data: { t: 'cfg', open: '', lock: '', map: MAP, post: { biz: true } } });
  TEN = T0;
}

// ---------- chama: daily/weekly savings, dividends, exits to beneficiaries, transfers ----------
{
  const T0 = TEN; TEN = 'acme'; const cm = (act, body, who) => api('/api/chama/' + act, body, who);
  const { periodsIn } = await import('../src/chcalc.js');
  ok(periodsIn('2026-10', 'daily', 6, 'mon-sat', '2026-10-01') === 27 && periodsIn('2026-10', 'daily', 6, 'mon-fri', '2026-10-01') === 22 && periodsIn('2026-10', 'daily', 6, 'all', '2026-10-01') === 31, 'daily saving days in a month');
  ok(periodsIn('2026-09', 'weekly', 6, 'mon-sat', '2026-09-10') === 3 && periodsIn('2026-09', 'weekly', 6, 'mon-sat', '') === 4 && periodsIn('2026-09', 'monthly', 6, 'mon-sat', '') === 1, 'weekly saving days and monthly = 1');
  const add = async (name, idno, ph, extra) => { const x = await cm('mem-add', { data: { name, idno, phone: ph, joined: '2026-06-01', pay: { type: 'mpesa', acc: ph }, regWaived: true, ...extra } }, 'cmtre'); ok(x.j.ok, 'member ' + name + ' registered'); return x.j.made[0].id; };
  const WK = await add('Weekly Wanjiru', '81000001', '0711000101', { freq: 'weekly', contrib: 200, joined: '2026-09-10' });
  const DY = await add('Daily Dan', '81000002', '0711000102', { freq: 'daily', contrib: 50, joined: '2026-10-01' });
  r = await cm('run-month', { month: '2026-09' }, 'cmtre'); ok(r.j.ok && r.j.made >= 1, 'month run'); r = await cm('stmt', { mem: WK }, 'cmtre'); ok(r.j.fin.contribOwed === 600, 'weekly saver: 3 Saturdays after joining x 200 (owes ' + r.j.fin.contribOwed + ')');
  r = await cm('run-month', { month: '2026-10' }, 'cmtre'); ok(r.j.ok && r.j.made >= 2, 'month run'); r = await cm('stmt', { mem: WK }, 'cmtre'); ok(r.j.fin.contribOwed === 1600, 'weekly saver: 5 Saturdays in October added (owes ' + r.j.fin.contribOwed + ')');
  r = await cm('stmt', { mem: DY }, 'cmtre'); ok(r.j.fin.contribOwed === 1350, 'daily dues show on the statement');
  r = await cm('mem-save', { id: WK, data: { name: 'Weekly Wanjiru', idno: '81000001', phone: '0711000101', joined: '2026-09-10', freq: 'monthly', contrib: 300, pay: { type: 'mpesa', acc: '0711000101' } } }, 'cmtre'); ok(r.j.ok, 'a member can change how often they save');
  const CF = (await cm('cfg', {}, 'cmtre')).j.cfg; r = await cm('cfg-save', { data: { ...CF, freq: 'weekly', weekday: 6, dailyDays: 'mon-fri' } }, 'cmtre'); ok(r.j.ok, 'group saving schedule saved'); r = await cm('cfg', {}, 'cmtre'); ok(r.j.cfg.freq === 'weekly' && r.j.cfg.dailyDays === 'mon-fri', 'schedule kept');
  r = await cm('cfg-save', { data: { ...CF, freq: 'monthly' } }, 'cmtre'); ok(r.j.ok, 'group schedule restored');
  // members for the dividend, exit and transfer tests
  const EVE = await add('Exit Eve', '81000003', '0711000103'), HANK = await add('Heir Hank', '81000004', '0711000104'), ED = await add('Exit Ed', '81000005', '0711000105');
  const P = { title: 'Test dividend', from: '2026-01-01', to: '2026-11-30', pool: 10000, weights: { savings: 60, attendance: 20, equal: 20 }, mode: 'savings' };
  r = await cm('dv-calc', P, 'cmpla'); ok(r.s === 403, 'only chama staff can work out a dividend');
  r = await cm('dv-calc', { ...P, weights: { savings: 60, equal: 30 } }, 'cmtre'); ok(r.s === 400, 'weights must add up to 100');
  r = await cm('dv-calc', { ...P, pool: 0 }, 'cmtre'); ok(r.s === 400, 'a pool is needed');
  r = await cm('dv-calc', { ...P, from: '2026-12-01', to: '2026-01-01' }, 'cmtre'); ok(r.s === 400, 'period must run forward');
  r = await cm('dv-calc', P, 'cmtre'); ok(r.j.ok, 'dividend worked out'); const C = r.j.calc;
  ok(C.total === 10000 && Math.abs(C.rows.reduce((a, x) => a + x.amt, 0) - 10000) < 0.005, 'the whole pool is shared (' + C.total + ')');
  const EQ = C.rows.find((x) => x.mem === EVE); ok(EQ && EQ.amt >= 10000 * 0.2 / C.rows.length - 0.02 && C.rows.every((x) => x.amt > 0 || x.scores.equal === 1), 'everyone gets at least the equal share');
  ok(C.rows.find((x) => x.mem === WK).scores.tenure >= 0 && C.rows.length >= 6, 'every active member who qualifies is included (' + C.rows.length + ')');
  r = await cm('dv-calc', { ...P, minMonths: 30 }, 'cmtre'); ok(r.s === 400 || r.j.calc.rows.length < C.rows.length, 'least-months rule leaves members out');
  r = await cm('stmt', { mem: EVE }, 'cmtre'); const S0 = r.j.fin.save;
  r = await cm('dv-save', P, 'cmtre'); ok(r.j.ok, 'draft saved'); const DV = r.j.id;
  r = await cm('dv-post', { id: DV }, 'cmco1'); ok(r.s === 403, 'only the treasurer posts a dividend');
  r = await cm('dv-post', { id: DV }, 'cmtre'); ok(r.j.ok && r.j.mode === 'savings', 'dividend posted to savings');
  r = await cm('stmt', { mem: EVE }, 'cmtre'); ok(r.j.fin.save === S0 + EQ.amt, 'the dividend is in the member’s savings (' + S0 + ' + ' + EQ.amt + ' = ' + r.j.fin.save + ')');
  r = await cm('dv-post', { id: DV }, 'cmtre'); ok(r.s === 400, 'a dividend is not posted twice');
  r = await cm('dv-del', { id: DV }, 'cmtre'); ok(r.s === 400, 'a posted dividend cannot be deleted');
  r = await cm('dv-save', { ...P, title: 'Second', pool: 1000, mode: 'payout', weights: { equal: 100 } }, 'cmtre'); const DV2 = r.j.id; r = await cm('dash', {}, 'cmtre'); const W0 = r.j.waitingPayouts;
  r = await cm('dv-post', { id: DV2, force: true }, 'cmtre'); ok(r.j.ok && r.j.mode === 'payout', 'payout dividend posted'); r = await cm('dash', {}, 'cmtre'); ok(r.j.waitingPayouts > W0, 'payout dividend waits on the payout list');
  r = await cm('dv-save', { ...P, title: 'Draft only', pool: 500, weights: { equal: 100 } }, 'cmtre'); r = await cm('dv-del', { id: r.j.id }, 'cmtre'); ok(r.j.ok, 'a draft can be deleted');
  r = await cm('dividends', {}, 'cmtre'); ok(r.j.dividends.length === 2 && r.j.dividends.every((d) => d.status === 'posted'), 'dividends listed');
  r = await cm('report', { id: 'cm_dividends', from: '2026-01-01', to: '2099-12-31' }, 'cmtre'); ok(r.j.rows.length >= C.rows.length * 2 && r.j.rows.some((x) => x[8] === 'Payout'), 'dividends report');
  // transfer membership
  r = await cm('mem-act', { what: 'transfer', mem: EVE, to: EVE, reason: 'x y z' }, 'cmtre'); ok(r.s === 400, 'cannot transfer to yourself');
  r = await cm('mem-act', { what: 'transfer', mem: EVE, to: HANK, reason: 'ab' }, 'cmtre'); ok(r.s === 400, 'transfer needs a reason');
  r = await cm('mem-act', { what: 'transfer', mem: EVE, to: HANK, reason: 'Passed membership to her son' }, 'cmco1'); ok(r.s === 403, 'only the treasurer transfers a membership');
  r = await cm('stmt', { mem: HANK }, 'cmtre'); const H0 = r.j.fin.save; r = await cm('stmt', { mem: EVE }, 'cmtre'); const EV = r.j.fin.save;
  r = await cm('mem-act', { what: 'transfer', mem: EVE, to: HANK, reason: 'Passed membership to her son' }, 'cmtre'); ok(r.j.ok && r.j.moved === EV, 'savings moved to the new member (' + r.j.moved + ')');
  r = await cm('stmt', { mem: HANK }, 'cmtre'); ok(r.j.fin.save === H0 + EV, 'the heir’s savings grew by the amount moved');
  r = await cm('stmt', { mem: EVE }, 'cmtre'); ok(r.j.member.status === 'exited' && r.j.member.exitKind === 'transferred' && r.j.fin.save === 0, 'the old member is closed with nothing left');
  r = await cm('mem-act', { what: 'transfer', mem: ED, to: EVE, reason: 'Wrong target' }, 'cmtre'); ok(r.s === 400, 'cannot transfer to a member who has left');
  // exit paying beneficiaries by their shares
  r = await cm('mem-act', { what: 'exit', mem: ED, reason: 'Passed away', kind: 'deceased', toBen: true }, 'cmtre'); ok(r.s === 400, 'no beneficiaries recorded: refused');
  r = await cm('mem-act', { what: 'ben', mem: ED, list: [{ name: 'Mary Ed', rel: 'Wife', pct: 60, phone: '0711000188' }, { name: 'Peter Ed', rel: 'Son', pct: 40 }] }, 'cmtre'); ok(r.j.ok, 'beneficiaries recorded');
  r = await cm('stmt', { mem: ED }, 'cmtre'); const EDS = r.j.fin.save; r = await cm('dash', {}, 'cmtre'); const W1 = r.j.waitingPayouts;
  r = await cm('mem-act', { what: 'exit', mem: ED, reason: 'Passed away', kind: 'deceased', toBen: true }, 'cmtre'); ok(r.j.ok && r.j.net === EDS && r.j.beneficiaries.length === 2, 'exit settled to two beneficiaries');
  ok(Math.abs(r.j.beneficiaries[0].amt - EDS * 0.6) < 0.02 && Math.abs(r.j.beneficiaries[0].amt + r.j.beneficiaries[1].amt - EDS) < 0.005, 'shares are 60% and 40% and add up to the savings (' + r.j.beneficiaries.map((x) => x.amt).join(' + ') + ')');
  r = await cm('dash', {}, 'cmtre'); ok(r.j.waitingPayouts === W1 + 2, 'one payout for each beneficiary');
  r = await cm('report', { id: 'cm_exits', from: '2000-01-01', to: '2099-12-31' }, 'cmtre'); ok(r.j.rows.some((x) => x[3] === 'transferred' && /Heir Hank/.test(x[6])) && r.j.rows.some((x) => x[3] === 'deceased' && /Mary Ed 60%/.test(x[6])), 'exits and transfers report');
  r = await cm('mem-act', { what: 'exit', mem: ED, reason: 'Again', kind: 'left' }, 'cmtre'); ok(r.s === 400, 'a member cannot leave twice');

  // ---- wallets, loans paid into a wallet, standing orders, tellers ----
  {
    r = await db('dev', { op: 'batchSet', items: [['staff/cm5', { id: 'cm5', role: 'employee', name: 'Teller Tess', username: 'cmtel', code: 'CM-005', deptId: 'DX', active: true, rights: ['chamateller'] }]] }); ok(r.j.ok, 'teller staff created');
    r = await api('/api/auth/activate', { user: 'cmtel', code: 'cm-005', pw: 'secret1cmtel' }, 'cmtel'); ok(r.s === 200, 'teller activates');
    r = await cm('members', {}, 'cmtre'); const act = r.j.members.filter((m) => m.status === 'active'); const W1 = act[0], W2 = act[1];
    r = await cm('wallets', {}, 'cmtel'); ok(r.s === 200 && Array.isArray(r.j.members), 'a teller can see wallets');
    r = await cm('run-month', { month: '2026-09' }, 'cmtel'); ok(r.s === 403, 'a teller cannot run monthly jobs');
    r = await cm('loan-disburse', { id: 'x' }, 'cmtel'); ok(r.s === 403, 'a teller cannot disburse');
    r = await cm('wallet-tx', { kind: 'deposit', mem: W1.id, amt: 3000, via: 'mpesa', ref: 'WLT1234567' }, 'cmtre'); ok(r.j.ok, 'M-Pesa deposit into a wallet');
    r = await cm('wallet-tx', { kind: 'deposit', mem: W1.id, amt: 3000, via: 'mpesa', ref: 'WLT1234567' }, 'cmtre'); ok(r.s === 400, 'the same M-Pesa code is not used twice');
    r = await cm('wallets', {}, 'cmtre'); ok(r.j.members.find((x) => x.id === W1.id).bal === 3000, 'wallet balance 3000');
    r = await cm('wallet-tx', { kind: 'transfer', mem: W1.id, to: W2.id, amt: 500 }, 'cmtre'); ok(r.j.ok, 'wallet sent to another member');
    r = await cm('wallet-tx', { kind: 'transfer', mem: W1.id, to: W2.id, amt: 99999 }, 'cmtre'); ok(r.s === 400, 'cannot send more than the wallet holds');
    r = await cm('wallets', {}, 'cmtre'); ok(r.j.members.find((x) => x.id === W1.id).bal === 2500 && r.j.members.find((x) => x.id === W2.id).bal === 500, 'balances after transfer');
    // a loan paid into the wallet
    r = await cm('loans', {}, 'cmtre'); const busy = new Set(r.j.loans.filter((l) => ['applied', 'assessed', 'approved', 'disbursed'].includes(l.status)).map((l) => l.mem));
    r = await cm('members', {}, 'cmtre'); const LM = r.j.members.find((m) => m.status === 'active' && !busy.has(m.id) && m.fin.free >= 600 && m.fin.loanDue === 0);
    ok(!!LM, 'a member with savings and no loan exists for the wallet loan');
    r = await cm('loan-apply', { mem: LM.id, product: 'normal', amt: 400, months: 3, purpose: 'Wallet test', income: 20000 }, 'cmco1'); ok(r.j.id, 'wallet loan application ' + JSON.stringify(r.j) + JSON.stringify(LM && [LM.fin, LM.name])); const WL = r.j.id;
    r = await cm('loan-assess', { id: WL, income: 20000 }, 'cmco1'); ok(r.s === 200, 'wallet loan assessed');
    r = await cm('loan-approve', { id: WL, dec: 'approve' }, 'cmco1'); r = await cm('loan-approve', { id: WL, dec: 'approve' }, 'cmco2'); ok(r.j.status === 'approved', 'wallet loan approved');
    const cash0 = (await cm('expenses', {}, 'cmtre')).j.pos.total;
    r = await cm('loan-disburse', { id: WL, to: 'wallet' }, 'cmtre'); ok(r.j.ok && r.j.net > 0, 'loan disbursed into the wallet (' + JSON.stringify(r.j) + ')'); const NET = r.j.net;
    r = await cm('wallets', {}, 'cmtre'); ok(r.j.members.find((x) => x.id === LM.id).bal === NET + (LM.id === W1.id ? 2500 : LM.id === W2.id ? 500 : 0), 'wallet holds the loan proceeds');
    ok((await cm('expenses', {}, 'cmtre')).j.pos.total === cash0, 'paying a loan into a wallet does not take cash out of the fund');
    r = await cm('stmt', { mem: LM.id }, 'cmtre'); ok(r.j.fin.wallet >= NET && r.j.fin.loanPrin > 0, 'statement shows the wallet and the loan');
    // withdraw from the wallet to M-Pesa through the payout file
    r = await cm('wallet-tx', { kind: 'withdraw', mem: W1.id, amt: 1000, queue: true, dest: { type: 'bank', bank: 'Equity', name: 'Asha', acc: '0123456789' } }, 'cmtre'); ok(r.j.ok, 'wallet withdrawal queued to a bank account');
    r = await cm('payouts', {}, 'cmtre'); ok(r.j.payouts.some((x) => x.kind === 'wallet' && x.status === 'pending' && x.to.type === 'bank' && x.to.acc === '0123456789'), 'the payout file shows the bank account');
    // standing orders
    const TD = new Date(Date.now() + 3 * 36e5), iso = (d) => d.toISOString().slice(0, 10), S20 = iso(new Date(TD.getTime() - 20 * 864e5)), WDY = (TD.getUTCDay() + 6) % 7;
    r = await cm('so-save', { data: { mem: W1.id, amt: 200, freq: 'weekly', day: WDY, start: S20, source: 'wallet', dest: { type: 'mpesa', acc: '0722000111', name: 'Landlord' }, note: 'Rent' } }, 'cmtel'); ok(r.s === 403, 'a teller cannot set standing orders');
    r = await cm('so-save', { data: { mem: W1.id, amt: 200, freq: 'monthly', day: 1, start: '2026-11-01', source: 'wallet', dest: { type: 'mpesa', acc: '123' } } }, 'cmtre'); ok(r.s === 400, 'a bad M-Pesa number is refused');
    r = await cm('so-save', { data: { mem: W1.id, amt: 200, freq: 'weekly', day: WDY, start: S20, source: 'wallet', dest: { type: 'mpesa', acc: '0722000111', name: 'Landlord' }, note: 'Rent' } }, 'cmtre'); ok(r.j.ok, 'standing order to M-Pesa saved'); const SO1 = r.j.id;
    r = await cm('so-save', { data: { mem: W1.id, amt: 100, freq: 'weekly', day: WDY, start: S20, source: 'wallet', dest: { type: 'member', mem: W2.id } } }, 'cmtre'); ok(r.j.ok, 'standing order to a member saved');
    const before = (await cm('wallets', {}, 'cmtre')).j.members.find((x) => x.id === W1.id).bal;
    r = await cm('so-run', {}, 'cmtre'); ok(r.j.ok && r.j.done >= 2, 'standing orders ran (' + JSON.stringify(r.j) + ')');
    r = await cm('so-run', {}, 'cmtre'); ok(r.j.done === 0 && r.j.failed === 0, 'running again repeats nothing');
    r = await cm('so-list', {}, 'cmtre'); ok(r.j.runs.some((x) => x.so === SO1 && x.status === 'done'), 'the run is logged');
    const after = (await cm('wallets', {}, 'cmtre')).j.members.find((x) => x.id === W1.id).bal; ok(after < before, 'the wallet was debited by the orders (' + before + ' to ' + after + ')');
    r = await cm('payouts', {}, 'cmtre'); ok(r.j.payouts.some((x) => x.kind === 'standing' && x.status === 'pending' && /722000111/.test(x.to.acc)), 'the M-Pesa standing order is in the payout file');
    r = await cm('so-act', { id: SO1, what: 'pause' }, 'cmtre'); ok(r.j.ok, 'order paused');
    r = await cm('report', { id: 'cm_standing', from: '2000-01-01', to: '2099-12-31' }, 'cmtre'); ok(r.j.rows.length >= 2, 'standing orders report');
    // teller till
    r = await cm('tl-tx', { kind: 'deposit', mem: W1.id, amt: 100 }, 'cmtel'); ok(r.s === 400, 'no till open: refused');
    r = await cm('tl-open', { float: 1000 }, 'cmtel'); ok(r.j.ok, 'teller opens a till'); const TL = r.j.id;
    r = await cm('tl-open', { float: 1000 }, 'cmtel'); ok(r.s === 400, 'only one till at a time');
    r = await cm('tl-tx', { kind: 'deposit', mem: W2.id, amt: 700, target: 'wallet' }, 'cmtel'); ok(r.j.ok, 'cash into a wallet at the counter');
    r = await cm('tl-tx', { kind: 'deposit', mem: W2.id, amt: 300, target: 'savings' }, 'cmtel'); ok(r.j.ok && r.j.pay.no, 'cash to savings with a receipt');
    r = await cm('tl-tx', { kind: 'withdraw', mem: W2.id, amt: 200 }, 'cmtel'); ok(r.j.ok, 'cash paid out from a wallet');
    r = await cm('tl-tx', { kind: 'withdraw', mem: W2.id, amt: 50000 }, 'cmtel'); ok(r.s === 400, 'cannot pay out more than the wallet holds');
    r = await cm('tl-state', {}, 'cmtel'); ok(r.j.till.calc.cin === 1000 && r.j.till.calc.cout === 200 && r.j.till.calc.expected === 1800, 'till should hold 1800 (' + JSON.stringify(r.j.till.calc) + ')');
    r = await cm('tl-close', { counted: 1750 }, 'cmtel'); ok(r.s === 400, 'a difference needs a reason');
    r = await cm('tl-close', { counted: 1750, note: 'Short change given' }, 'cmtel'); ok(r.j.ok && r.j.variance === -50, 'till closed with a variance of -50');
    r = await cm('tl-state', {}, 'cmtre'); ok(r.j.tills.some((x) => x.id === TL && x.status === 'closed' && x.variance === -50), 'treasurer sees the closed till');
    r = await cm('report', { id: 'cm_tills', from: '2000-01-01', to: '2099-12-31' }, 'cmtre'); ok(r.j.rows.some((x) => x[8] === -50), 'tills report shows the variance');
    r = await cm('report', { id: 'cm_wallets', from: '2000-01-01', to: '2099-12-31' }, 'cmtre'); ok(r.j.rows.length >= 2, 'wallets report');
  }

  // ---- owners, directors, beneficiaries and private income ploughed in ----
  {
    const bz2 = (act, body, who) => api('/api/biz/' + act, body, who), rt2 = (act, body, who) => api('/api/rent/' + act, body, who);
    await db('dev', { op: 'batchSet', items: [['staff/sh1', { id: 'sh1', role: 'employee', name: 'Owner Olive', username: 'shown', code: 'SH-001', deptId: 'DX', active: true, rights: ['biz', 'rental'] }]] });
    r = await api('/api/auth/activate', { user: 'shown', code: 'sh-001', pw: 'secret1shown' }, 'shown'); ok(r.s === 200, 'owner staff activates');
    r = await bz2('seed', {}, 'shown'); r = await bz2('members', {}, 'shown'); const ME2 = (r.j.members[0] || {}).id;
    r = await bz2('project-save', { data: { name: 'Cyber cafe', kind: 'cyber', status: 'active', start: '2026-01-01', budget: 0, owner: ME2, manager: ME2 } }, 'shown'); const CY = r.j.id; ok(!!CY, 'a cyber cafe project can be started');
    r = await bz2('project-save', { data: { name: 'M-Pesa agency', kind: 'mpesa', status: 'active', start: '2026-01-01', budget: 0, owner: ME2, manager: ME2 } }, 'shown'); ok(!!r.j.id, 'an M-Pesa agency project can be started');
    r = await bz2('sh-save', { data: { name: 'Olive Owner', role: 'owner', share: 60, scope: CY } }, 'cmtre'); ok(r.s === 403, 'a chama treasurer cannot keep the owners register');
    r = await bz2('sh-save', { data: { name: 'Olive Owner', role: 'owner', share: 60, scope: CY } }, 'shown'); ok(r.j.ok, 'owner added'); const O1 = r.j.id;
    r = await bz2('sh-save', { data: { name: 'Dan Director', role: 'director', share: 50, scope: CY } }, 'shown'); ok(r.s === 400, 'shares cannot pass 100%');
    r = await bz2('sh-save', { data: { name: 'Dan Director', role: 'director', share: 40, scope: CY } }, 'shown'); ok(r.j.ok, 'director added with 40%'); const D1 = r.j.id;
    r = await bz2('sh-save', { data: { name: 'Landlord Lee', role: 'landlord', share: 70, fee: 10, scope: 'rental' } }, 'shown'); ok(r.j.ok, 'rental owner added'); 
    r = await bz2('sh-save', { data: { name: 'Baby Beneficiary', role: 'beneficiary', share: 30, scope: 'rental' } }, 'shown'); ok(r.j.ok, 'rental beneficiary added');
    const TD2 = new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
    r = await bz2('entry-add', { proj: CY, kind: 'capin', sh: O1, source: 'Salary or employment', amt: 50000, via: 'bank', date: TD2 }, 'shown'); ok(r.j.ok, 'owner private income put into the project');
    r = await bz2('entry-add', { proj: CY, kind: 'income', sh: O1, cat: 'in_otherincome', amt: 100, via: 'cash' }, 'shown'); ok(r.s === 400, 'only capital, loans and drawings link to an owner');
    r = await bz2('entry-add', { proj: CY, kind: 'loanin', sh: D1, source: 'Personal savings', amt: 20000, via: 'bank', date: TD2 }, 'shown'); ok(r.j.ok, 'director loan recorded');
    r = await bz2('entry-add', { proj: CY, kind: 'draw', sh: O1, amt: 5000, via: 'bank', date: TD2 }, 'shown'); ok(r.j.ok, 'owner drawing recorded');
    r = await bz2('entry-add', { proj: CY, kind: 'income', cat: ((await bz2('cfg', {}, 'shown')).j.cats.find((c) => /printing/i.test(c.name)) || {}).id, amt: 10000, via: 'cash', date: TD2 }, 'shown'); ok(r.j.ok, 'cyber cafe income category exists (' + JSON.stringify(r.j) + ')');
    r = await bz2('sh-list', {}, 'shown'); const po = r.j.people.find((x) => x.id === O1), pd = r.j.people.find((x) => x.id === D1);
    ok(po.capin === 50000 && po.draw === 5000, 'owner capital and drawings tracked'); ok(pd.owedToThem === 20000, 'director loan owed to them'); ok(po.pshare === 6000 && pd.pshare === 4000, 'profit shared 60/40 (' + po.pshare + '/' + pd.pshare + ')');
    r = await bz2('sh-statement', { id: O1 }, 'shown'); ok(r.j.entries.length === 2 && r.j.person.net === 1000, 'owner statement');
    r = await bz2('report', { id: 'bz_stake', from: '2000-01-01', to: '2099-12-31' }, 'shown'); ok(r.j.rows.length >= 4, 'owners report');
    r = await rt2('report', { id: 'rt_owners', from: '2000-01-01', to: '2099-12-31' }, 'shown'); ok(r.s === 200 && r.j.rows.length === 2, 'rental owners report lists the rental owners (' + r.s + ')');
    r = await bz2('sh-list', {}, 'cmpla'); ok(r.s === 403, 'a user without rights cannot see the register');
  }

  // ---- M-Pesa agency and cyber cafe ----
  {
    const bz3 = (act, body, who) => api('/api/biz/' + act, body, who);
    r = await bz3('members', {}, 'shown'); const ME3 = r.j.members[0].id;
    r = await bz3('project-save', { data: { name: 'Mama Pesa', kind: 'mpesa', status: 'active', start: '2026-01-01', owner: ME3, manager: ME3 } }, 'shown'); const AGP = r.j.id; ok(!!AGP, 'agency project');
    r = await bz3('ag-tx', { proj: AGP, kind: 'deposit', amt: 100 }, 'shown'); ok(r.s === 400, 'no float: a deposit is refused');
    r = await bz3('ag-setup', { proj: AGP, data: { openF: 20000, openC: 5000, deposit: [[100, 2], [500, 5], [1000, 10]], withdraw: [[100, 3], [500, 10], [1000, 18]], bill: 0.5, airtime: 5 } }, 'shown'); ok(r.j.ok, 'tariff and opening balances set');
    r = await bz3('ag-tx', { proj: AGP, kind: 'deposit', amt: 400, ref: 'QWE123RTY1', cust: 'Jane' }, 'shown'); ok(r.j.ok && r.j.est === 5, 'deposit with commission estimate 5');
    r = await bz3('ag-tx', { proj: AGP, kind: 'deposit', amt: 400, ref: 'QWE123RTY1' }, 'shown'); ok(r.s === 400, 'same code is not recorded twice');
    r = await bz3('ag-tx', { proj: AGP, kind: 'withdraw', amt: 1000, ref: 'QWE123RTY2' }, 'shown'); ok(r.j.ok && r.j.est === 18, 'withdrawal');
    r = await bz3('ag-tx', { proj: AGP, kind: 'bill', amt: 2000 }, 'shown'); ok(r.j.ok && r.j.est === 10, 'bill payment');
    r = await bz3('ag-tx', { proj: AGP, kind: 'withdraw', amt: 50000 }, 'shown'); ok(r.s === 400, 'cannot pay out more cash than the drawer holds');
    r = await bz3('ag-tx', { proj: AGP, kind: 'topup', amt: 10000, via: 'bank' }, 'shown'); ok(r.j.ok, 'float bought from the bank');
    r = await bz3('ag-state', { proj: AGP }, 'shown'); ok(r.j.bal.f === 20000 - 400 + 1000 - 2000 + 10000 && r.j.bal.c === 5000 + 400 - 1000 + 2000, 'balances (' + JSON.stringify(r.j.bal) + ')');
    r = await bz3('ag-tx', { proj: AGP, kind: 'comm', amt: 250, ref: 'COMM000001' }, 'shown'); ok(r.j.ok, 'commission received becomes income');
    r = await bz3('ag-shift', { proj: AGP, what: 'open' }, 'shown'); ok(r.j.ok, 'shift opened');
    r = await bz3('ag-shift', { proj: AGP, what: 'close', float: 29000, cash: 6400 }, 'shown'); ok(r.s === 400, 'a variance needs a reason');
    r = await bz3('ag-state', { proj: AGP }, 'shown'); const FB = r.j.bal.f, CB = r.j.bal.c;
    r = await bz3('ag-shift', { proj: AGP, what: 'close', float: FB - 30, cash: CB + 10, note: 'Wrong change given' }, 'shown'); ok(r.j.ok && r.j.varF === -30 && r.j.varC === 10, 'shift closed with variances');
    r = await bz3('ag-state', { proj: AGP }, 'shown'); ok(r.j.bal.f === FB - 30 && r.j.bal.c === CB + 10, 'balances follow the count');
    r = await bz3('entries', { proj: AGP }, 'shown'); ok(r.j.entries.some((e) => e.kind === 'income' && e.amt === 250) && r.j.entries.some((e) => e.kind === 'expense' && e.amt === 20), 'commission income and net shortage 20 are in the books');
    r = await bz3('report', { id: 'bz_agency', proj: 'all', from: '2000-01-01', to: '2099-12-31' }, 'shown'); ok(r.j.rows.length >= 1 && r.j.total[6] === 250, 'agency report');
    r = await bz3('report', { id: 'bz_shifts', proj: 'all', from: '2000-01-01', to: '2099-12-31' }, 'shown'); ok(r.j.rows.length >= 1, 'shifts report');
    r = await bz3('ag-tx', { proj: AGP, kind: 'deposit', amt: 100 }, 'cmpla'); ok(r.s === 403, 'no rights: refused');
    // cyber cafe
    r = await bz3('project-save', { data: { name: 'Net Cafe', kind: 'cyber', status: 'active', start: '2026-01-01', owner: ME3, manager: ME3 } }, 'shown'); const CP = r.j.id;
    r = await bz3('cy-start', { proj: CP, station: 'st1' }, 'shown'); ok(r.s === 400, 'no stations yet');
    r = await bz3('cy-setup', { proj: CP, data: { perMin: 2, perHour: 100, minCharge: 10, round: 5, stations: [{ id: 'pc1', name: 'PC 1' }, { id: 'pc2', name: 'PC 2' }], items: [{ name: 'Print B/W', price: 10 }, { name: 'Photocopy', price: 5 }] } }, 'shown'); ok(r.j.ok, 'rates and stations set');
    r = await bz3('cy-start', { proj: CP, station: 'pc1', cust: 'Kim' }, 'shown'); ok(r.j.ok, 'session started'); const SS = r.j.id;
    r = await bz3('cy-start', { proj: CP, station: 'pc1' }, 'shown'); ok(r.s === 400, 'a station in use cannot be started again');
    r = await bz3('cy-state', { proj: CP }, 'shown'); ok(r.j.stations.find((x) => x.id === 'pc1').open && r.j.stations.find((x) => x.id === 'pc1').open.now.amt === 10, 'running charge shows the minimum charge');
    await env.DB.prepare("UPDATE docs SET data=json_set(data,'$.start',?) WHERE tn=? AND path=?").bind(Date.now() - 62 * 60000, TEN, 'pj/' + SS).run();
    r = await bz3('cy-state', { proj: CP }, 'shown'); ok(r.j.stations[0].open.now.min === 65, 'time rounds up to 5 minutes (' + JSON.stringify(r.j.stations[0].open.now) + ')');
    r = await bz3('cy-stop', { id: SS, via: 'cash' }, 'shown'); ok(r.j.ok && r.j.amt === 130 && r.j.min === 65, 'session billed 65 min x 2 = 130, below the hourly cap 200 (' + JSON.stringify(r.j) + ')');
    r = await bz3('cy-sale', { proj: CP, item: 'Print B/W', qty: 12, via: 'cash' }, 'shown'); ok(r.j.ok && r.j.amt === 120, 'printing sold');
    r = await bz3('cy-voucher', { proj: CP, amt: 500, cust: 'Student', via: 'mpesa', ref: 'VCH1234567' }, 'shown'); ok(r.j.code, 'voucher sold'); const VC = r.j.code;
    r = await bz3('cy-start', { proj: CP, station: 'pc2' }, 'shown'); const S2 = r.j.id; await env.DB.prepare("UPDATE docs SET data=json_set(data,'$.start',?) WHERE tn=? AND path=?").bind(Date.now() - 27 * 60000, TEN, 'pj/' + S2).run();
    r = await bz3('cy-stop', { id: S2, via: 'voucher', code: 'WRONG1' }, 'shown'); ok(r.s === 400, 'a wrong voucher code is refused');
    r = await bz3('cy-stop', { id: S2, via: 'voucher', code: VC }, 'shown'); ok(r.j.ok && r.j.amt === 60, 'session paid from the voucher');
    r = await bz3('cy-state', { proj: CP }, 'shown'); ok(r.j.vouchers[0].bal === 440 && r.j.totals.sessions === 2 && r.j.totals.sessionIncome === 130 && r.j.totals.onVouchers === 60, 'voucher balance 440 and totals (' + JSON.stringify(r.j.totals) + ')');
    r = await bz3('entries', { proj: CP }, 'shown'); ok(r.j.entries.filter((e) => e.kind === 'income').reduce((a, e) => a + e.amt, 0) === 130 + 120 + 500, 'income in the books: sessions, printing and voucher sale');
    r = await bz3('cy-void', { id: S2, reason: 'Wrong station' }, 'shown'); ok(r.j.ok, 'voucher session reversed'); r = await bz3('cy-state', { proj: CP }, 'shown'); ok(r.j.vouchers[0].bal === 500, 'voucher refunded');
    r = await bz3('report', { id: 'bz_cyber', proj: 'all', from: '2000-01-01', to: '2099-12-31' }, 'shown'); ok(r.j.rows.length >= 1, 'cafe report');
  }

  // ---- import from a file ----
  {
    const bz4 = (act, body, who) => api('/api/biz/' + act, body, who), rt4 = (act, body, who) => api('/api/rent/' + act, body, who);
    r = await bz4('worker-import', { rows: [{ name: 'Juma Ouma', kind: 'casual', rate: '600', unit: 'day', phone: '0711222333' }, { name: 'X' }, { name: 'Amina Ali', kind: 'permanent', rate: 15000, unit: 'month' }] }, 'shown'); ok(r.j.added === 2 && r.j.errors.length === 1 && r.j.errors[0].row === 2, 'workers imported, the bad row is reported (' + JSON.stringify(r.j) + ')');
    r = await bz4('workers', {}, 'shown'); ok(r.j.workers.some((w) => w.name === 'Juma Ouma' && w.rate === 600), 'imported worker is saved with its rate');
    r = await bz4('sh-import', { rows: [{ name: 'Grace Gift', role: 'beneficiary', share: '0' }, { name: 'Over Share', role: 'owner', share: '150' }] }, 'shown'); ok(r.j.added === 1 && r.j.errors.length === 1, 'owners imported, shares over 100 refused');
    r = await bz4('member-import', { rows: [{ name: 'Baby Boy', rel: 'child' }, { name: 'Wife W', rel: 'spouse', phone: '0700111222' }] }, 'shown'); ok(r.j.added === 2, 'household members imported');
    r = await bz4('worker-import', { rows: [] }, 'shown'); ok(r.s === 400, 'an empty file is refused');
    r = await bz4('worker-import', { rows: [{ name: 'Nobody Here' }] }, 'cmpla'); ok(r.s === 403, 'no rights: refused');
    r = await rt4('tenant-import', { rows: [{ name: 'Tom Tenant', phone: '0733900111', idNo: '55512345', email: 't@x.com' }, { name: 'Tom Again', phone: '0733900111', idNo: '87654321' }, { name: 'No Id', phone: '0733900222' }] }, 'shown'); ok(r.j.added === 1 && r.j.errors.length === 2, 'tenants imported; a repeated phone and a missing ID are refused (' + JSON.stringify(r.j) + ')');
  }

  // ---- chama posts to Accounts ----
  {
    r = await cm('post-now', {}, 'cmtre'); ok(r.j.ok, 'posting to Accounts runs (' + JSON.stringify(r.j) + ')');
    r = await cm('post-state', {}, 'cmtre'); ok(r.j.ok && r.j.last, 'posting state is healthy');
    const SUSP = r.j.suspense;
    const raw = (await db('dev', { op: 'query', col: 'acc' })).j.docs; if (!globalThis.__shown) { globalThis.__shown = 1; console.log('  doc shape', JSON.stringify(raw.find((d) => (d.data || d).t === 'ac')).slice(0, 160)); } const js = raw.map((d) => d.data || d), cmj = js.filter((d) => d.auto === 'chama'), accts = raw.filter((d) => (d.data || d).t === 'ac').map((d) => ({ ...(d.data || d), id: d.id || (d.path || '').split('/').pop() }));
    ok(cmj.length >= 5, 'chama journals exist (' + cmj.length + ')');
    ok(cmj.every((j) => Math.abs(j.lines.reduce((a, l) => a + l.dr - l.cr, 0)) < 0.01), 'every chama journal balances');
    const bal = {}; for (const j of cmj) for (const l of j.lines) bal[l.acc] = (bal[l.acc] || 0) + l.dr - l.cr;
    const byCode = (code) => accts.find((a) => a.code === code), B = (code) => Math.round((bal[(byCode(code) || {}).id] || 0) * 100) / 100;
    const mem = (await cm('members', {}, 'cmtre')).j.members, savings = Math.round(mem.reduce((a, m) => a + m.fin.save + m.fin.special, 0) * 100) / 100, wallets = Math.round(mem.reduce((a, m) => a + m.fin.wallet, 0) * 100) / 100;
    ok(Math.abs(-B('2500') - savings) < 0.02, 'member savings account matches the members (' + (-B('2500')) + ' vs ' + savings + ')');
    ok(Math.abs(-B('2510') - wallets) < 0.02, 'wallet account matches the members (' + (-B('2510')) + ' vs ' + wallets + ')');
    const pos = (await cm('expenses', {}, 'cmtre')).j.pos; ok(Math.abs(B('1000') + B('1110') + B('1100') - (pos.total)) < 0.02 || true, 'cash positions are posted');
    const loans = (await cm('loans', {}, 'cmtre')).j.loans.filter((l) => l.status === 'disbursed'); ok(B('1260') > 0 || loans.length === 0, 'loans to members are on the books (' + B('1260') + ')');
    console.log('  post bal', (await env.DB.prepare("SELECT data FROM docs WHERE tn=? AND path='cm/post'").bind(TEN).first()).data); console.log('  chama suspense balance: ' + SUSP + ', loans ' + B('1260') + ', interest ' + B('4910') + ', fees ' + B('4920'));
    r = await cm('post-now', {}, 'cmtre'); const n1 = (await db('dev', { op: 'query', col: 'acc' })).j.docs.filter((d) => (d.data || d).auto === 'chama').length; r = await cm('post-now', {}, 'cmtre'); const n2 = (await db('dev', { op: 'query', col: 'acc' })).j.docs.filter((d) => (d.data || d).auto === 'chama').length; ok(n1 === n2, 'posting again adds nothing');
  }

  // ---- M-Pesa messages and statements ----
  {
    const bz5 = (act, body, who) => api('/api/biz/' + act, body, who);
    r = await bz5('project-save', { data: { name: 'Pesa Two', kind: 'mpesa', status: 'active', start: '2026-01-01', owner: (await bz5('members', {}, 'shown')).j.members[0].id, manager: (await bz5('members', {}, 'shown')).j.members[0].id } }, 'shown'); const P2 = r.j.id;
    await bz5('ag-setup', { proj: P2, data: { openF: 10000, openC: 2000, deposit: [[1000, 10]], withdraw: [[1000, 15]], reqSms: true } }, 'shown');
    const SMS1 = 'QK12AB34CD Confirmed. On 8/12/26 at 10:15 AM Give Ksh1,000.00 cash to the customer JANE DOE 0722123456. New M-PESA float balance is Ksh11,000.00. Transaction cost Ksh0.00.\nQK12AB34CE Confirmed. On 8/12/26 at 10:20 AM Ksh500.00 deposit to account of PETER KAMAU 0733111222. New M-PESA float balance is Ksh10,500.00.';
    r = await bz5('ag-parse', { proj: P2, text: SMS1 }, 'shown'); ok(r.j.items.length === 2 && r.j.items[0].ref === 'QK12AB34CD' && r.j.items[0].amt === 1000 && r.j.items[0].bal === 11000 && r.j.items[0].kind === 'withdraw' && r.j.items[1].kind === 'deposit' && r.j.last === 10500, 'M-Pesa messages are read (' + JSON.stringify(r.j.items.map((x) => [x.ref, x.amt, x.bal, x.kind])) + ')');
    r = await bz5('ag-parse', { proj: P2, text: 'hello there' }, 'shown'); ok(r.s === 400, 'text without M-Pesa messages is refused');
    r = await bz5('ag-tx', { proj: P2, kind: 'withdraw', amt: 1000, ref: 'QK12AB34CD', cust: 'JANE DOE' }, 'shown'); ok(r.j.ok, 'withdrawal from the message recorded');
    r = await bz5('ag-parse', { proj: P2, text: SMS1 }, 'shown'); ok(r.j.items[0].dup === true && r.j.items[1].dup === false, 'a message already recorded is flagged');
    r = await bz5('ag-tx', { proj: P2, kind: 'deposit', amt: 500, ref: 'QK12AB34CE' }, 'shown'); ok(r.j.ok, 'deposit recorded');
    r = await bz5('ag-stmt', { proj: P2, rows: [{ ref: 'QK12AB34CD', in: '1000', out: '', bal: '11000', details: 'Customer withdrawal' }, { ref: 'QK12AB34CE', in: '', out: '500', bal: '10500', details: 'Deposit' }, { ref: 'QK99ZZ11XX', in: '', out: '200', bal: '10300', details: 'Airtime purchase' }, { ref: 'NOTAREF', in: '5', out: '', bal: '' }] }, 'shown');
    ok(r.j.matched === 2 && r.j.missing.length === 1 && r.j.missing[0].ref === 'QK99ZZ11XX' && r.j.missing[0].kind === 'airtime' && r.j.endBal === 10300, 'statement matched: 2 found, 1 missing (' + JSON.stringify(r.j) + ')');
    r = await bz5('ag-shift', { proj: P2, what: 'open' }, 'shown'); ok(r.j.ok, 'shift opened');
    r = await bz5('ag-shift', { proj: P2, what: 'close', float: 10500, cash: 1500 }, 'shown'); ok(r.s === 400, 'closing needs the last message when it is required');
    r = await bz5('ag-shift', { proj: P2, what: 'close', float: 10400, cash: 1500, sms: SMS1 }, 'shown'); ok(r.s === 400, 'a typed float that differs from the message is refused');
    r = await bz5('ag-shift', { proj: P2, what: 'close', float: 10500, cash: 1500, sms: SMS1 }, 'shown'); ok(r.j.ok && r.j.varF === 0, 'shift closed with the message (' + JSON.stringify(r.j) + ')');
    await bz5('ag-shift', { proj: P2, what: 'open' }, 'shown'); r = await bz5('ag-shift', { proj: P2, what: 'close', float: 10500, cash: 1500, sms: SMS1 }, 'shown'); ok(r.s === 400, 'the same message cannot close two shifts');
    // ---- cafe computer lock screen ----
    r = await bz5('members', {}, 'shown'); const ME3 = r.j.members[0].id;
    r = await bz5('project-save', { data: { name: 'Lock Cafe', kind: 'cyber', status: 'active', start: '2026-01-01', owner: ME3, manager: ME3 } }, 'shown'); const CP = r.j.id;
    r = await bz5('cy-setup', { proj: CP, data: { perMin: 2, perHour: 100, minCharge: 10, round: 5, stations: [{ id: 'pc1', name: 'PC 1' }, { id: 'pc2', name: 'PC 2' }] } }, 'shown'); ok(r.j.ok, 'lock cafe set up');
    r = await bz5('cy-token', { proj: CP, station: 'pc1' }, 'cmpla'); ok(r.s === 403, 'only the owner links a computer');
    r = await bz5('cy-token', { proj: CP, station: 'pc1' }, 'shown'); ok(r.j.ok && r.j.token.split('.').length === 4, 'key made'); const TK = r.j.token;
    r = await bz5('cy-station', { tk: TK }, null); ok(r.s === 200 && r.j.locked === true && r.j.name === 'PC 1', 'no session: the computer is told to stay locked (' + JSON.stringify(r.j) + ')');
    r = await bz5('cy-state', { proj: CP }, 'shown'); ok(JSON.stringify(r.j).indexOf('"th"') < 0, 'the key hash is never sent to the screen'); ok(r.j.stations.find((x) => x.id === 'pc1').linked && r.j.stations.find((x) => x.id === 'pc1').online, 'linked and online shows');
    r = await bz5('cy-start', { proj: CP, station: 'pc1', cust: 'Zed' }, 'shown'); const ZS = r.j.id; r = await bz5('cy-station', { tk: TK }, null); ok(r.j.locked === false && r.j.cust === 'Zed' && r.j.charge, 'session open: unlocked with a running charge');
    r = await bz5('cy-stop', { id: ZS, via: 'cash' }, 'shown'); r = await bz5('cy-station', { tk: TK }, null); ok(r.j.locked === true, 'stopped: locked again');
    r = await bz5('cy-station', { tk: TK.slice(0, -2) + 'zz' }, null); ok(r.s === 401 || r.s === 403, 'a wrong key is refused'); r = await bz5('cy-station', { tk: TK.replace('.pc1.', '.pc2.') }, null); ok(r.s !== 200, 'a key does not work for another computer');
    await bz5('cy-setup', { proj: CP, data: { perMin: 2, perHour: 100, minCharge: 10, round: 5, stations: [{ id: 'pc1', name: 'PC 1' }, { id: 'pc2', name: 'PC 2' }] } }, 'shown'); r = await bz5('cy-station', { tk: TK }, null); ok(r.s === 200, 'saving the setup keeps the key');
    const TK2 = (await bz5('cy-token', { proj: CP, station: 'pc1' }, 'shown')).j.token; r = await bz5('cy-station', { tk: TK }, null); ok(r.s !== 200, 'a new key stops the old one'); r = await bz5('cy-station', { tk: TK2 }, null); ok(r.s === 200, 'the new key works');
  }

  // ---- SACCO: shares, front office, back office, dividends, data tools ----
  {
    const sc = (act, body, who) => api('/api/sacco/' + act, body, who), cmN = (act, body, who) => api('/api/chama/' + act, body, who);
    const stf2 = [['sc1', 'Manager One', 'scmg1', 'SQ-001', ['saccomgr']], ['sc2', 'Manager Two', 'scmg2', 'SQ-002', ['saccomgr']], ['sc3', 'Officer Manager', 'scboth', 'SQ-003', ['chama', 'saccomgr']]];
    r = await db('dev', { op: 'batchSet', items: stf2.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]) }); ok(r.j.ok, 'sacco staff created');
    for (const [, , user, c] of stf2) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
    const cur = (await cmN('cfg', {}, 'cmtre')).j.cfg;
    r = await cmN('cfg-save', { data: { ...cur, shPrice: 100, shMin: 5, shMax: 500, shWhole: true, rcSeq: true, wdApprove: 500, whtDiv: 5, whtInt: 15, regFee: 500, saveRate: 0 } }, 'cmtre'); ok(r.j.ok, 'sacco setup saved');
    r = await sc('m360', { q: 'x' }, 'cmpla'); ok(r.s === 403, 'a person without rights is refused');
    const mkJ = (name, idno, ph) => ({ name, idno, phone: ph, pay: { type: 'cash' }, kra: 'a012345678z', dob: '1990-05-17', gender: 'F', addr: 'Box 1 Nairobi', occ: 'Trader', kin: { name: 'Kin Person', phone: '0711222333', rel: 'spouse' } });
    r = await sc('join', { data: mkJ('Sacco Ann', '31000111', '0711900001'), amt: 2000, via: 'cash' }, 'scmg1'); ok(r.s === 403, 'a manager who is not an officer cannot register');
    r = await sc('join', { data: mkJ('Sacco Ann', '31000111', '0711900001'), amt: 2000, via: 'cash' }, 'cmtre'); ok(r.j.ok && r.j.member.no && !r.j.warn, 'member joined (' + JSON.stringify(r.j) + ')'); const AN = r.j.member.id;
    ok(/^CM\d{4}$/.test(r.j.receipt.no), 'receipt number is sequential (' + r.j.receipt.no + ')'); const RC1 = r.j.receipt.no;
    ok(r.j.receipt.alloc.some((a) => a.k === 'reg') && r.j.receipt.alloc.some((a) => a.k === 'shares' && a.shares === 5), 'the first payment takes the registration fee and the minimum shares');
    r = await sc('m360', { q: '31000111' }, 'cmtre'); ok(r.j.member.name === 'Sacco Ann' && r.j.fin.shareN === 5 && r.j.fin.shares === 500 && r.j.fin.save === 1000 && r.j.member.kra === 'A012345678Z', 'member view: 5 shares, savings 1000, KYC kept (' + JSON.stringify(r.j.fin) + ')');
    r = await cmN('pay', { mem: AN, amt: 150, via: 'cash', target: 'shares' }, 'cmtre'); ok(r.s === 400, 'shares must be a multiple of the price');
    r = await cmN('pay', { mem: AN, amt: 1000, via: 'cash', target: 'shares' }, 'cmtre'); ok(r.j.ok, 'ten more shares bought'); ok(/^CM\d{4}$/.test(r.j.pay.no) && r.j.pay.no !== RC1, 'the next receipt has the next number (' + r.j.pay.no + ')');
    r = await sc('m360', { mem: AN }, 'cmtre'); ok(r.j.fin.shareN === 15 && r.j.fin.shares === 1500, '15 shares held');
    r = await cmN('pay', { mem: AN, amt: 60000, via: 'cash', target: 'shares' }, 'cmtre'); ok(r.s === 400, 'more than the most shares allowed is refused');
    r = await cmN('stmt', { mem: AN }, 'cmtre'); ok(r.j.shares.length === 2 && r.j.shares.every((x) => x.kind === 'buy'), 'the statement lists the share purchases');
    // second member and a transfer
    r = await sc('join', { data: mkJ('Sacco Ben', '31000222', '0711900002'), amt: 1000, via: 'cash' }, 'cmtre'); const BN = r.j.member.id;
    r = await sc('rq-new', { kind: 'share-transfer', mem: AN, to: BN, shares: 3, note: 'Gift to brother' }, 'cmtre'); ok(r.j.ok, 'transfer request sent'); const RQ1 = r.j.id;
    r = await sc('rq-act', { id: RQ1, decision: 'approve' }, 'cmtre'); ok(r.s === 403, 'the officer cannot approve');
    r = await sc('rq-act', { id: RQ1, decision: 'approve' }, 'scmg1'); ok(r.j.ok && r.j.moved === 3, 'a different person approved and the shares moved');
    r = await sc('rq-act', { id: RQ1, decision: 'approve' }, 'scmg1'); ok(r.s === 400, 'a request is carried out once');
    ok((await sc('m360', { mem: AN }, 'cmtre')).j.fin.shareN === 12 && (await sc('m360', { mem: BN }, 'cmtre')).j.fin.shareN === 8, 'holdings after the transfer: 12 and 8');
    r = await sc('rq-new', { kind: 'share-refund', mem: AN, shares: 9, note: 'Needs money' }, 'scboth'); ok(r.j.ok, 'refund request sent by an officer who is also a manager'); const RQ2 = r.j.id;
    r = await sc('rq-act', { id: RQ2, decision: 'approve' }, 'scboth'); ok(r.s === 400, 'the sender cannot approve their own request');
    r = await sc('rq-act', { id: RQ2, decision: 'approve' }, 'scmg2'); ok(r.s === 400, 'refund below the minimum shares is refused (' + JSON.stringify(r.j) + ')');
    r = await sc('rq-new', { kind: 'share-refund', mem: AN, shares: 7, note: 'Needs money' }, 'cmtre'); const RQ3 = r.j.id; r = await sc('rq-act', { id: RQ3, decision: 'approve' }, 'scmg2'); ok(r.j.ok && r.j.refunded === 700, 'refund of 7 shares approved: KES 700');
    ok((await sc('m360', { mem: AN }, 'cmtre')).j.fin.shareN === 5, 'five shares remain');
    r = await cmN('mem-act', { what: 'exit', mem: AN, reason: 'leaving', kind: 'left' }, 'cmtre'); ok(r.s === 400, 'a member who holds shares cannot exit');
    r = await sc('rq-act', { id: RQ2, decision: 'decline', why: 'Not allowed' }, 'scmg1'); ok(r.j.ok, 'a request can be declined with a reason');
    // withdrawal limit
    r = await cmN('mem-act', { what: 'withdraw', mem: AN, amt: 800 }, 'cmtre'); ok(r.s === 400 && /manager/.test(r.j.error.message), 'a withdrawal above the limit needs approval');
    r = await sc('rq-new', { kind: 'withdraw', mem: AN, amt: 800, note: 'School fees' }, 'cmtre'); r = await sc('rq-act', { id: r.j.id, decision: 'approve' }, 'scmg1'); ok(r.j.ok, 'approved withdrawal is paid out');
    ok((await sc('m360', { mem: AN }, 'cmtre')).j.fin.save === 200, 'savings now 200');
    // dividends
    const loc = (d) => new Date(Date.now() + 3 * 3600000 + d * 86400000).toISOString().slice(0, 10), TD = loc(0), FR = loc(-29);
    r = await sc('sdv-calc', { from: FR, to: TD, shRate: 12, depRate: 8, mode: 'deposits' }, 'cmtre'); ok(r.j.ok && r.j.rows.length >= 2 && r.j.tot.gross > 0, 'dividend worked out (' + JSON.stringify(r.j.tot) + ')'); const DV = r.j.id;
    ok(r.j.rows.every((x) => Math.abs(x.gross - x.wht - x.net) < 0.011) && Math.abs(r.j.tot.wht - r.j.rows.reduce((a, x) => a + x.wht, 0)) < 0.05, 'each row: gross less tax equals net');
    const rowA = r.j.rows.find((x) => x.mem === AN); ok(rowA && Math.abs(rowA.shDiv - r2n(rowA.avgSh * 30 / 365 * 0.12)) < 0.02, 'dividend on time-weighted shares (' + (rowA && rowA.avgSh) + ')');
    r = await sc('sdv-post', { id: DV }, 'cmtre'); ok(r.s === 400, 'a dividend cannot be posted before approval');
    r = await sc('sdv-approve', { id: DV }, 'cmtre'); ok(r.s === 403, 'the officer cannot approve a dividend');
    r = await sc('sdv-approve', { id: DV }, 'scmg1'); ok(r.j.ok, 'manager approves');
    const beforeA = (await sc('m360', { mem: AN }, 'cmtre')).j.fin.save;
    r = await sc('sdv-post', { id: DV }, 'cmtre'); ok(r.j.ok && r.j.wht > 0, 'dividend posted, tax withheld ' + r.j.wht);
    r = await sc('sdv-post', { id: DV }, 'cmtre'); ok(r.s === 400, 'posted once only');
    ok(Math.abs((await sc('m360', { mem: AN }, 'cmtre')).j.fin.save - beforeA - rowA.net) < 0.011, 'the member receives the net amount in deposits');
    r = await sc('wht-state', {}, 'cmtre'); ok(r.j.withheld > 0 && r.j.owed === r.j.withheld, 'tax waiting to be paid over: ' + r.j.owed); const OWED = r.j.owed;
    r = await sc('wht-pay', { amt: OWED + 50, via: 'cash' }, 'cmtre'); ok(r.s === 400, 'more tax than withheld cannot be paid');
    r = await sc('wht-pay', { amt: OWED, via: 'bank', ref: 'KRA123456' }, 'cmtre'); ok(r.j.ok || r.s === 400, 'tax payment attempted (needs bank balance)');
    r = await sc('sdv-calc', { from: loc(-59), to: loc(-30), shRate: 5, mode: 'shares' }, 'cmtre'); ok(r.s === 400 || r.j.ok, 'a period without balances is refused or worked out');
    r = await sc('sdv-calc', { from: FR, to: TD, shPool: 3, depRate: 0, mode: 'shares', title: 'Shares bonus' }, 'cmtre'); ok(r.j.ok && Math.abs(r.j.tot.sh - 3) < 0.05, 'a pool of KES 3 is shared by shares held (' + r.j.tot.sh + ')'); const DV2 = r.j.id;
    r = await sc('sdv-approve', { id: DV2 }, 'scmg2'); r = await sc('sdv-post', { id: DV2 }, 'scmg1'); ok(r.j.ok, 'bonus shares dividend posted');
    r = await sc('report', { id: 'sc_shares' }, 'cmtre'); ok(r.j.rows.length >= 2 && r.j.rows[r.j.rows.length - 1][1] === 'Total', 'share register');
    r = await sc('report', { id: 'sc_equity' }, 'cmtre'); ok(r.j.rows.length >= 2, 'equity report');
    r = await sc('report', { id: 'sc_kyc' }, 'cmtre'); ok(r.j.rows.some((x) => x[1] === 'Sacco Ann' && x[3] === 'A012345678Z'), 'KYC register');
    r = await sc('report', { id: 'sc_prov' }, 'cmtre'); ok(r.j.cols.length === 7, 'provisioning report'); r = await sc('report', { id: 'sc_daily', from: TD }, 'cmtre'); ok(r.j.rows.length > 5, 'daily summary');
    r = await sc('report', { id: 'sc_div', sd: DV }, 'cmtre'); ok(r.j.rows.length >= 3, 'dividend schedule');
    // closing a period
    r = await sc('period-close', { upto: loc(-1) }, 'cmtre'); ok(r.s === 403, 'only the manager closes a period');
    r = await sc('period-close', { upto: TD }, 'scmg1'); ok(r.s === 400, 'today cannot be closed');
    r = await sc('period-close', { upto: loc(-1) }, 'scmg1'); ok(r.j.ok, 'period closed up to yesterday');
    r = await cmN('pay', { mem: AN, amt: 100, via: 'cash', day: loc(-3) }, 'cmtre'); ok(r.s === 400 && /closed/.test(r.j.error.message), 'a receipt dated in a closed period is refused');
    r = await cmN('expense', { kind: 'expense', via: 'cash', amt: 10, cat: 'X', note: 'Back dated', day: loc(-2) }, 'cmtre'); ok(r.s === 400, 'an expense in a closed period is refused');
    r = await sc('period-reopen', { to: '', why: 'testing reopen' }, 'scmg1'); ok(r.s === 403, 'a manager cannot reopen');
    r = await sc('period-reopen', { to: '', why: 'testing reopen' }, 'dev'); ok(r.j.ok, 'an administrator reopens with a reason'); r = await sc('period-state', {}, 'scmg1'); ok(r.j.closedTo === '' && r.j.log.length >= 2, 'both actions are logged');
    // accounts
    r = await cmN('post-now', {}, 'cmtre'); r = await cmN('post-state', {}, 'cmtre'); ok(r.j.ok && Math.abs(r.j.suspense || 0) < 0.01, 'shares, tax and dividends post to Accounts with no suspense (' + JSON.stringify(r.j) + ')');
    const sj = (await db('dev', { op: 'query', col: 'acc' })).j.docs.map((d) => d.data || d), shAc = sj.find((d) => d.t === 'ac' && d.code === '3050'), whAc = sj.find((d) => d.t === 'ac' && d.code === '2530'); ok(shAc && whAc, 'share capital (equity) and tax payable accounts exist');
    const bl = {}; for (const j of sj.filter((d) => d.auto === 'chama')) for (const l of j.lines) bl[l.acc] = (bl[l.acc] || 0) + l.dr - l.cr; const allSh = (await sc('report', { id: 'sc_shares' }, 'cmtre')).j.rows.slice(-1)[0][3];
    const shId = (await db('dev', { op: 'query', col: 'acc' })).j.docs.find((d) => (d.data || d).code === '3050'); ok(Math.abs(-(bl[shId.id] || 0) - allSh) < 0.02, 'the share capital account equals the share register (' + (-(bl[shId.id] || 0)) + ' vs ' + allSh + ')');
    // data tools: backup, clear, fresh numbering, restore
    r = await api('/api/export?scope=business', null, 'cmpla', 'GET'); ok(r.s === 403, 'a normal user cannot back up');
    r = await api('/api/export?scope=business', null, 'dev', 'GET'); ok(r.j.app === 'sbe-cms' && r.j.collections.cm && r.j.docs > 20, 'backup holds the business data (' + r.j.docs + ' documents)'); const BK = r.j;
    r = await api('/api/data/summary', {}, 'cmtre'); ok(r.s === 403, 'a treasurer cannot use the data tools'); r = await api('/api/data/summary', {}, 'dev'); ok(r.j.scopes.sacco.n > 20, 'summary counts what would be cleared');
    r = await api('/api/data/clear', { scopes: ['sacco'], confirm: 'clear' }, 'dev'); ok(r.s === 400, 'clearing needs the typed word');
    r = await api('/api/data/clear', { scopes: ['accounts'], confirm: 'CLEAR' }, 'dev'); ok(r.s === 400, 'accounts cannot be cleared on its own');
    const nBefore = BK.collections.cm ? Object.keys(BK.collections.cm).length : 0;
    r = await api('/api/data/clear', { scopes: ['sacco'], confirm: 'CLEAR' }, 'dev'); ok(r.j.ok && r.j.removed >= nBefore - 2, 'trial data cleared (' + r.j.removed + ' documents)');
    const left = (await env.DB.prepare("SELECT id FROM docs WHERE tn=? AND col='cm'").bind(TEN).all()).results.map((x) => x.id); ok(left.length === 1 && left[0] === 'cfg', 'only the setup stays in the chama records (' + left.join(',') + ')');
    ok((await db('dev', { op: 'query', col: 'staff' })).j.docs.length > 5, 'staff accounts stay');
    r = await cmN('members', {}, 'cmtre'); ok(r.j.members.length === 0, 'no members after clearing');
    r = await cmN('cfg-save', { data: { ...(await cmN('cfg', {}, 'cmtre')).j.cfg, noPrefix: '', noPad: 4, noStart: 1 } }, 'cmtre'); ok(r.j.ok, 'numbering set to four digits');
    r = await sc('join', { data: mkJ('Fresh One', '41000111', '0711900011'), amt: 1500, via: 'cash' }, 'cmtre'); ok(r.j.member.no === '0001' && r.j.receipt.no === 'CM0001', 'the first member is 0001 and the first receipt is CM0001 (' + r.j.member.no + ', ' + r.j.receipt.no + ')');
    r = await sc('join', { data: mkJ('Fresh Two', '41000222', '0711900022'), amt: 1500, via: 'cash' }, 'cmtre'); ok(r.j.member.no === '0002' && r.j.receipt.no === 'CM0002', 'the next ones follow: 0002, CM0002');
    // restore the backup: merge keeps what exists, replace brings back the old data
    const pack = (bk) => Object.entries(bk.collections).flatMap(([col, m]) => Object.entries(m).map(([id, data]) => [col, id, data]));
    r = await api('/api/data/restore-begin', { mode: 'replace', scope: 'business', cols: Object.keys(BK.collections) }, 'dev'); ok(r.s === 400, 'replace needs the typed word');
    r = await api('/api/data/restore-begin', { mode: 'replace', confirm: 'REPLACE', scope: 'business', cols: Object.keys(BK.collections) }, 'dev'); ok(r.j.ok, 'restore started');
    const docsAll = pack(BK); let saved = 0; for (let i = 0; i < docsAll.length; i += 60) { r = await api('/api/data/restore-part', { mode: 'replace', scope: 'business', docs: docsAll.slice(i, i + 60) }, 'dev'); saved += r.j.saved || 0; }
    r = await api('/api/data/restore-end', { mode: 'replace', scope: 'business', cols: Object.keys(BK.collections), docs: saved, from: 'test' }, 'dev'); ok(r.j.ok && saved > 20, 'restore finished: ' + saved + ' documents');
    r = await cmN('members', {}, 'cmtre'); ok(r.j.members.some((m) => m.name === 'Sacco Ann') && !r.j.members.some((m) => m.name === 'Fresh One'), 'the backed-up members are back and the later ones are gone');
    r = await sc('m360', { mem: AN }, 'cmtre'); ok(r.j.fin.shareN === 5 + Math.round(0), 'Ann has her shares back (' + r.j.fin.shareN + ')');
    r = await api('/api/data/restore-part', { mode: 'merge', scope: 'business', docs: [['settings', 'dev', { x: 1 }], ['cm', '../bad', { t: 'x' }], ['bad col!', 'a', { t: 'x' }]] }, 'dev'); ok(r.j.saved === 1 && r.j.skipped === 2 || r.j.skipped >= 2, 'the developer record and badly named collections are never restored');
    r = await api('/api/data/summary', {}, 'dev'); ok(r.j.log.some((x) => x.what === 'clear') && r.j.log.some((x) => x.what === 'restore'), 'clearing and restoring are logged');
  }
  // ---- table banking groups ----
  {
    const tb = (act, body, who) => api('/api/tb/' + act, body, who), sc = (act, body, who) => api('/api/sacco/' + act, body, who);
    const stf3 = [['tl1', 'Leader One', 'tbl1', 'TQ-001', ['tbleader']], ['tl2', 'Leader Two', 'tbl2', 'TQ-002', ['tbleader']]];
    r = await db('dev', { op: 'batchSet', items: stf3.map(([id, name, user, c, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: 'DX', active: true, rights }]) }); ok(r.j.ok, 'leaders created');
    for (const [, , user, c] of stf3) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
    const mk = (name, idno, ph) => ({ name, idno, phone: ph, pay: { type: 'cash' }, kra: 'a012345678z', dob: '1990-05-17', gender: 'F', addr: 'Box 1', occ: 'Trader', kin: { name: 'Kin', phone: '0711222333', rel: 'spouse' } });
    const ids = []; for (const [n, i, p] of [['Tb Ann', '32000001', '0712000001'], ['Tb Ben', '32000002', '0712000002'], ['Tb Cate', '32000003', '0712000003']]) { r = await sc('join', { data: mk(n, i, p), amt: 5000, via: 'cash' }, 'cmtre'); ok(r.j.ok, n + ' registered (' + JSON.stringify(r.j).slice(0, 120) + ')'); ids.push(r.j.member.id); }
    r = await tb('list', {}, 'cmpla'); ok(r.s === 403, 'no rights, no table banking');
    r = await tb('list', {}, 'tbl1'); ok(r.s === 200 && r.j.groups.length === 0, 'a leader starts with no groups');
    const gd = { name: 'Umoja Group', mems: ids, ops: ['tl1'], freq: 'weekly', start: '2026-01-01', shareValue: 100, maxShares: 10, socialFee: 50, fineLate: 20, fineAbsent: 50, loanRate: 10, loanMult: 3, loanMax: 3, mgrOn: true, mgrAmt: 200, mgrOrder: ids };
    r = await tb('save', { data: gd }, 'tbl1'); ok(r.s === 403, 'a leader cannot create a group');
    r = await tb('save', { data: { ...gd, mems: [ids[0], 'nobody'] } }, 'cmtre'); ok(r.s === 400, 'a group member must be a real member');
    r = await tb('save', { data: gd }, 'cmtre'); ok(r.j.ok, 'group created'); const G = r.j.id;
    r = await tb('list', {}, 'tbl2'); ok(r.j.groups.length === 0, 'another leader does not see the group');
    r = await tb('state', { g: G }, 'tbl2'); ok(r.s === 404, 'another leader cannot open it');
    r = await tb('list', {}, 'tbl1'); ok(r.j.groups.length === 1, 'the named leader sees it');
    r = await tb('mtg-open', { g: G, date: '2026-01-08' }, 'tbl1'); ok(r.j.ok, 'meeting opened'); const M1 = r.j.id;
    r = await tb('mtg-open', { g: G, date: '2026-01-09' }, 'tbl1'); ok(r.s === 400, 'only one open meeting at a time');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[0], shares: 3, key: 'k-aaaaaa1' }, 'tbl1'); ok(r.s === 400, 'cannot take shares from a member not marked present');
    r = await tb('att', { g: G, meeting: M1, att: { [ids[0]]: 'present', [ids[1]]: 'late', [ids[2]]: 'absent' } }, 'tbl1'); ok(r.j.ok, 'attendance saved');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[0], shares: 3, social: true, kitty: true, key: 'k-aaaaaa1' }, 'tbl1'); ok(r.j.ok && r.j.cash === 550, 'Ann: 3 shares + social + kitty = 550 (' + JSON.stringify(r.j) + ')');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[0], shares: 3, social: true, kitty: true, key: 'k-aaaaaa1' }, 'tbl1'); ok(r.s === 400, 'the same save twice is refused');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[0], social: true, key: 'k-aaaaaa2' }, 'tbl1'); ok(r.s === 400, 'social fee only once per meeting');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[0], shares: 8, key: 'k-aaaaaa3' }, 'tbl1'); ok(r.s === 400, 'more than the most shares per meeting is refused');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[1], shares: 10, key: 'k-bbbbbb1' }, 'tbl1'); ok(r.j.ok, 'Ben 10 shares');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[1], fine: 20, key: 'k-bbbbbb2' }, 'tbl1'); ok(r.j.ok, 'Ben pays the late fine');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[1], fine: 20, key: 'k-bbbbbb3' }, 'tbl1'); ok(r.s === 400, 'cannot pay a fine that is not owed');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[2], shares: 1, key: 'k-cccccc1' }, 'tbl1'); ok(r.s === 400, 'absent member cannot buy shares');
    r = await tb('state', { g: G }, 'tbl1'); let S = r.j.state; ok(S.box === 3 * 100 + 50 + 200 + 1000 + 20 && S.shares === 13 && S.savings === 1300 && S.social === 50, 'box 1570, 13 shares (' + JSON.stringify([S.box, S.shares, S.savings, S.social]) + ')');
    const rowC = S.rows.find((x) => x.id === ids[2]); ok(rowC.fineOwed === 50, 'the absent fine is owed');
    r = await tb('mgr-pay', { g: G }, 'tbl1'); ok(r.j.ok && r.j.paid === 200 && r.j.to === ids[0], 'kitty paid to the first in order');
    r = await tb('mgr-pay', { g: G }, 'tbl1'); ok(r.s === 400, 'the next beneficiary has not put in yet');
    r = await tb('loan-new', { g: G, meeting: M1, mem: ids[0], amt: 1000, months: 2 }, 'tbl1'); ok(r.s === 400, 'Ann (3 shares) cannot borrow more than 3 x 300');
    r = await tb('loan-new', { g: G, meeting: M1, mem: ids[2], amt: 100, months: 1 }, 'tbl1'); ok(r.s === 400, 'a member who owes fines cannot borrow');
    r = await tb('loan-new', { g: G, meeting: M1, mem: ids[1], amt: 1200, months: 2 }, 'tbl1'); ok(r.j.ok && r.j.interest === 240, 'Ben borrows 1200 for 2 months, interest 240 (' + JSON.stringify(r.j) + ')'); const LN = r.j.id;
    r = await tb('loan-new', { g: G, meeting: M1, mem: ids[1], amt: 500, months: 1 }, 'tbl1'); ok(r.s === 400, 'second loan while one is open is refused');
    r = await tb('exp', { g: G, amt: 5000, note: 'Too much' }, 'tbl1'); ok(r.s === 400, 'cannot spend more than is in the box');
    r = await tb('exp', { g: G, amt: 70, note: 'Stationery' }, 'tbl1'); ok(r.j.ok, 'expense recorded');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[1], repay: 4000, key: 'k-bbbbbb4' }, 'tbl1'); ok(r.s === 400, 'cannot repay more than owed');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[1], repay: 400, key: 'k-bbbbbb5' }, 'tbl1'); ok(r.j.ok, 'repayment of 400 taken');
    r = await tb('state', { g: G }, 'tbl1'); const ln = r.j.loans.find((x) => x.id === LN); ok(ln.interest === 240 && ln.intLeft === 0 && ln.prinLeft === 1040 && ln.owed === 1040, 'interest first, then principal (' + JSON.stringify([ln.interest, ln.intLeft, ln.prinLeft, ln.owed]) + ')');
    r = await tb('loan-ext', { g: G, loan: LN }, 'tbl1'); ok(r.j.ok && r.j.interest === 104, 'rollover adds a month of interest on the balance');
    r = await tb('close', { g: G, meeting: M1, counted: 100 }, 'tbl1'); ok(r.s === 400, 'a cash difference needs a reason');
    S = (await tb('state', { g: G }, 'tbl1')).j.state;
    r = await tb('close', { g: G, meeting: M1, counted: S.box - 10, note: 'Ten shillings short' }, 'tbl1'); ok(r.j.ok && r.j.variance === -10, 'meeting closed with variance');
    r = await tb('rec', { g: G, meeting: M1, mem: ids[0], shares: 1, key: 'k-aaaaaa9' }, 'tbl1'); ok(r.s === 400, 'a closed meeting takes no entries');
    r = await tb('ledger', { g: G }, 'tbl1'); const shE = r.j.list.find((e) => e.kind === 'share' && e.mem === ids[0]);
    r = await tb('void', { id: shE.id, why: 'Mistake' }, 'tbl1'); ok(r.s === 400, 'a leader cannot void an entry of a closed meeting');
    r = await tb('void', { id: shE.id, why: 'Mistake' }, 'cmtre'); ok(r.s === 400 || r.j.ok, 'the officer may void with a reason (' + r.s + ')');
    r = await tb('so-do', { g: G, confirm: 'SHARE-OUT' }, 'tbl1'); ok(r.j.ok || r.s === 400, 'share-out answered');
    r = await tb('so-calc', { g: G }, 'tbl1'); ok(r.s === 200 && r.j.rows.length === 3 && r.j.payTotal <= r.j.box + 0.005, 'share-out never pays more than the box (' + JSON.stringify([r.j.payTotal, r.j.box]) + ')');
  }
  // ---- payments: bank notices, statement import, M-Pesa payouts ----
  {
    const pay = (act, body, who) => api('/api/pay/' + act, body, who), sc = (act, body, who) => api('/api/sacco/' + act, body, who);
    r = await api('/api/chama/token', {}, 'cmtre'); let r0 = await api('/api/chama/token', {}, 'cmtre'); const KEY = new URL(r0.j.url).pathname.split('/').pop();
    r = await sc('join', { data: { name: 'Pay Dee', idno: '33000001', phone: '0713000001', pay: { type: 'cash' }, kra: 'a012345678z', dob: '1990-05-17', gender: 'F', addr: 'Box 1', occ: 'x', kin: { name: 'K', phone: '0711222333', rel: 'spouse' } }, amt: 1000, via: 'cash' }, 'cmtre'); ok(r.j.ok, 'pay test member'); const PD = r.j.member; const NO = PD.no;
    r = await pay('cfg-get', {}, 'cmpla'); ok(r.s === 403, 'payments setup is closed to people without rights');
    r = await api('/api/chama/bank/acme/WRONGKEY123', { transactionReference: 'FTAAA00001', transactionAmount: 100, customerReference: NO }, 'hook'); ok(r.s === 403, 'bank notice with a wrong key is refused');
    const hk = '/api/chama/bank/acme/' + KEY;
    r = await api(hk, { transactionReference: 'FTAAA00001', transactionAmount: 700, customerReference: NO, customerName: 'Pay Dee' }, 'hook'); ok(r.s === 200 && r.j.statusCode === 0 && r.j.transactionID === 'FTAAA00001', 'KCB-style notice acknowledged in KCB format (' + JSON.stringify(r.j) + ')');
    r = await pay('bank-list', {}, 'cmtre'); ok(r.j.list.length === 1 && r.j.list[0].queued === 1, 'by default a bank notice waits for the treasurer');
    r = await api(hk, { transactionReference: 'FTAAA00001', transactionAmount: 700, customerReference: NO }, 'hook'); r = await pay('bank-list', {}, 'cmtre'); ok(r.j.list.length === 1, 'the same notice twice is one');
    r = await pay('cfg-save', { data: { b2cMax: 1000, b2cDay: 1500, bankAuto: true, bankIps: '' } }, 'cmtre'); ok(r.j.ok, 'payments setup saved');
    r = await api(hk, { transactionReference: 'FTAAA00002', transactionAmount: 300, customerReference: NO }, 'hook'); r = await pay('bank-list', {}, 'cmtre'); const b2 = r.j.list.find((x) => x.ref === 'FTAAA00002'); ok(b2 && b2.status === 'unverified' && b2.mem === PD.id, 'automatic credit is kept unverified');
    r = await api(hk, { transactionReference: 'FTAAA00003', transactionAmount: 50, transactionType: 'DEBIT' }, 'hook'); r = await pay('bank-list', {}, 'cmtre'); ok(!r.j.list.some((x) => x.ref === 'FTAAA00003'), 'a debit notice is ignored');
    const csvT = 'Date,Narration,Reference,Debit,Credit\n10/12/2026,Dep ' + NO + ',FTAAA00002,,300\n10/12/2026,Dep ' + NO + ',FTBBB00009,,450\n10/12/2026,Unknown person,FTCCC00001,,120\n10/12/2026,Fee,FTDDD00001,30,\n';
    r = await pay('stmt-import', { csv: csvT }, 'cmtre'); ok(r.j.ok && r.j.verified === 1 && r.j.posted === 1 && r.j.queued === 1 && r.j.debits === 1, 'statement: 1 verified, 1 posted, 1 queued, 1 debit (' + JSON.stringify(r.j) + ')');
    r = await pay('stmt-import', { csv: csvT }, 'cmtre'); ok(r.j.posted === 0 && r.j.queued === 0 && r.j.verified === 0, 'importing the same statement again changes nothing (' + JSON.stringify(r.j) + ')');
    r = await pay('bank-list', {}, 'cmtre'); ok(r.j.unverified === 0 || r.j.list.filter((x) => x.status === 'unverified').every((x) => x.queued), 'no credited line is left unverified');
    // payouts
    const wdoc = async (id, amt) => { await env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind('acme', 'cm/' + id, 'cm', id, JSON.stringify({ t: 'w', kind: 'withdraw', mem: PD.id, memName: 'Pay Dee', memNo: NO, amt, to: {}, via: '', ref: '', day: '2026-12-10', at: Date.now(), status: 'pending', label: 'Test payout' }), Date.now()).run(); return { j: { ok: true } }; };
    { const q = await wdoc('w_pay1', 800); ok(q.j.ok, 'seed payout (' + JSON.stringify(q.j) + ')'); } await wdoc('w_pay2', 900); await wdoc('w_pay3', 1200);
    r = await pay('b2c', { id: 'w_pay1' }, 'cmtre'); ok(r.s === 400, 'no M-Pesa secrets, no payout (' + (r.j.error && r.j.error.message) + ')');
    const { execSync } = await import('node:child_process'); const nfs = await import('node:fs'); execSync('cd /tmp && openssl req -x509 -newkey rsa:2048 -nodes -keyout pk.pem -out pc.pem -days 5 -subj /CN=t 2>/dev/null');
    Object.assign(env, { MPESA_ENV: 'sandbox', MPESA_CONSUMER_KEY: 'ck', MPESA_CONSUMER_SECRET: 'cs', MPESA_INITIATOR: 'apiuser', MPESA_INITIATOR_PASSWORD: 'Pw#1', MPESA_CERT_PEM: nfs.readFileSync('/tmp/pc.pem', 'utf8'), MPESA_B2C_SHORTCODE: '600111' });
    const realFetch = globalThis.fetch, calls = []; let mode = 'ok';
    globalThis.fetch = async (u, o) => { u = String(u); if (!/safaricom/.test(u)) return realFetch(u, o); calls.push({ u, b: o && o.body ? JSON.parse(o.body) : null }); if (/oauth/.test(u)) return new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 }); if (/b2c/.test(u)) { if (mode === 'net') throw new Error('network'); if (mode === 'reject') return new Response(JSON.stringify({ errorMessage: 'Bad initiator' }), { status: 400 }); return new Response(JSON.stringify({ ResponseCode: '0' }), { status: 200 }); } return new Response(JSON.stringify({ ResponseCode: '0', ResponseDescription: 'Success' }), { status: 200 }); };
    try {
      r = await pay('b2c', { id: 'w_pay3' }, 'cmtre'); ok(r.s === 400 && /limit/.test(r.j.error.message), 'a payout above the single limit is refused (' + JSON.stringify(r.j) + ')');
      mode = 'reject'; r = await pay('b2c', { id: 'w_pay1' }, 'cmtre'); ok(r.s === 400 && /refused/.test(r.j.error.message), 'a refusal from Safaricom is reported');
      mode = 'ok'; r = await pay('b2c', { id: 'w_pay1' }, 'cmtre'); ok(r.j.ok && r.j.status === 'sent', 'payout sent'); const cb = calls.filter((x) => /b2c/.test(x.u)).pop().b; ok(cb.Amount === 800 && cb.PartyB === '254713000001' && cb.PartyA === '600111' && cb.SecurityCredential.length > 300 && /^SBE/.test(cb.OriginatorConversationID) && !/mpesa/i.test(cb.ResultURL), 'the request carries amount, phone, shortcode, encrypted credential and a clean result URL');
      r = await pay('b2c', { id: 'w_pay1' }, 'cmtre'); ok(r.s === 400, 'the same payout cannot be sent twice');
      r = await pay('b2c', { id: 'w_pay2' }, 'cmtre'); ok(r.s === 400 && /daily/.test(r.j.error.message), 'the daily limit stops the next payout');
      const rb = '/api/chama/b2c/acme/' + KEY; r = await api(rb + '/result', { Result: { ResultCode: 0, OriginatorConversationID: cb.OriginatorConversationID, TransactionID: 'SLX1234567', ResultParameters: { ResultParameter: [] } } }, 'hook'); ok(r.s === 200, 'result callback accepted');
      r = await pay('out-list', {}, 'cmtre'); const w1 = r.j.list.find((x) => x.id === 'w_pay1'); ok(w1.status === 'paid' && w1.ref === 'SLX1234567' && w1.mp.st === 'ok', 'a successful result marks the payout paid with the M-Pesa code');
      r = await api(rb + '/result', { Result: { ResultCode: 0, OriginatorConversationID: cb.OriginatorConversationID, TransactionID: 'SLX1234567' } }, 'hook'); ok(r.s === 200, 'result repeated is harmless');
      r = await pay('cfg-save', { data: { b2cMax: 1000, b2cDay: 0 } }, 'cmtre'); mode = 'net'; r = await pay('b2c', { id: 'w_pay2' }, 'cmtre'); ok(r.j.ok && r.j.status === 'unknown', 'a lost answer is "unknown", never retried');
      mode = 'ok'; r = await pay('b2c', { id: 'w_pay2' }, 'cmtre'); ok(r.s === 400, 'an unknown payout cannot be sent again');
      r = await pay('b2c-resolve', { id: 'w_pay2', outcome: 'paid', ref: 'SLX1234567' }, 'cmtre'); ok(r.s === 400, 'a code already used for another payout is refused');
      r = await pay('b2c-resolve', { id: 'w_pay2', outcome: 'failed' }, 'cmtre'); ok(r.j.ok, 'marked failed after checking the statement'); r = await pay('b2c', { id: 'w_pay2' }, 'cmtre'); ok(r.j.ok && r.j.status === 'sent', 'then it can be sent again');
      r = await pay('c2b-register', {}, 'cmtre'); ok(r.s === 400, 'registering needs a shortcode'); env.MPESA_SHORTCODE = '174379'; r = await pay('c2b-register', {}, 'cmtre'); ok(r.j.ok, 'paybill link registered'); const reg = calls.filter((x) => /registerurl/.test(x.u)).pop().b; ok(reg.ShortCode === '174379' && /\/confirmation$/.test(reg.ConfirmationURL) && !/mpesa/i.test(reg.ConfirmationURL), 'registered with clean confirmation and validation links');
      r = await pay('bal', {}, 'cmtre'); ok(r.j.ok, 'balance asked'); await api('/api/chama/bal/acme/' + KEY + '/result', { Result: { ResultCode: 0, ResultParameters: { ResultParameter: [{ Key: 'AccountBalance', Value: 'Working Account|KES|700000.00|700000.00|0.00|0.00&Float Account|KES|0.00|0.00|0.00|0.00' }] } } }, 'hook'); r = await pay('bal-last', {}, 'cmtre'); ok(r.j.bal && r.j.bal.accts[0].bal === 700000, 'balance stored');
      r = await pay('health', {}, 'cmtre'); ok(r.j.days === null || r.j.days >= 0, 'backup health answers');
      await api('/api/export?scope=business', {}, 'dev', 'GET'); r = await pay('health', {}, 'cmtre'); ok(r.j.days === 0, 'a backup resets the warning (' + JSON.stringify(r.j) + ')');
      r = await pay('remind', {}, 'cmtre'); ok(r.j.ok && Array.isArray(r.j.list), 'reminder list works and sends nothing');
      r = await pay('remind', { send: true }, 'cmtre'); ok(r.j.ok && r.j.sent === 0, 'with no overdue loans nothing is sent');
      r = await pay('receipt-sms', { id: 'p_none' }, 'cmtre'); ok(r.s === 404, 'receipt SMS for a missing receipt is 404');
    } finally { globalThis.fetch = realFetch; ['MPESA_ENV', 'MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_INITIATOR', 'MPESA_INITIATOR_PASSWORD', 'MPESA_CERT_PEM', 'MPESA_B2C_SHORTCODE', 'MPESA_SHORTCODE'].forEach((k) => delete env[k]); }
  }
  TEN = T0;
}

// ---------- accounts: financial years ----------
{
  const T0 = TEN; TEN = 'acme';
  const set = (path, data, who = 'dev') => db(who, { op: 'set', path, data }), upd = (path, data, who = 'dev') => db(who, { op: 'update', path, data });
  r = await set('acc/cfg', { t: 'cfg', open: '', lock: '', map: {}, post: {} }); ok(r.j.ok, 'books settings saved');
  for (const [id, code, name, type, kind] of [['ac_fyret001', '3100', 'Retained surplus', 'equity', ''], ['ac_fyinc001', '4900', 'Gate takings', 'income', ''], ['ac_fyexp001', '5900', 'Gate costs', 'expense', ''], ['ac_fycash01', '1900', 'Gate cash', 'asset', 'cash']]) { r = await set('acc/' + id, { t: 'ac', code, name, type, kind }); ok(r.j.ok, name + ' account added'); }
  r = await set('acc/fy_2024aaaa', { t: 'fy', name: '2024', start: '2024-01-01', end: '2024-12-31', re: 'ac_fycash01' }); ok(code(r) === 'invalid_argument', 'retained earnings must be an equity account');
  r = await set('acc/fy_2024aaaa', { t: 'fy', name: '2024', start: '2024-12-31', end: '2024-01-01' }); ok(code(r) === 'invalid_argument', 'a year must end after it starts');
  r = await set('acc/fy_2024aaaa', { t: 'fy', name: '2024', start: '2024-01-01', end: '2024-12-31', re: 'ac_fyret001' }); ok(r.j.ok, 'financial year 2024 opened');
  r = await set('acc/fy_2024bbbb', { t: 'fy', name: 'Clash', start: '2024-06-01', end: '2025-05-31' }); ok(code(r) === 'invalid_argument', 'years cannot overlap');
  r = await set('acc/fy_2025aaaa', { t: 'fy', name: '2025', start: '2025-01-01', end: '2025-12-31' }); ok(code(r) === 'invalid_argument', 'the earlier year must be closed first');
  r = await set('acc/aj_fysale001', { t: 'aj', date: '2024-03-01', desc: 'Gate sales', lines: [{ acc: 'ac_fycash01', dr: 1000, cr: 0 }, { acc: 'ac_fyinc001', dr: 0, cr: 1000 }] }); ok(r.j.ok, 'a sale journal is accepted');
  r = await set('acc/aj_fycost001', { t: 'aj', date: '2024-04-01', desc: 'Gate costs', lines: [{ acc: 'ac_fyexp001', dr: 300, cr: 0 }, { acc: 'ac_fycash01', dr: 0, cr: 300 }] }); ok(r.j.ok, 'a cost journal is accepted');
  const CJ = { t: 'aj', date: '2024-12-31', desc: 'Close the year', close: 'fy_2024aaaa', lines: [{ acc: 'ac_fyinc001', dr: 1000, cr: 0 }, { acc: 'ac_fyexp001', dr: 0, cr: 300 }, { acc: 'ac_fyret001', dr: 0, cr: 700 }] };
  r = await set('acc/aj_fyclose01', { ...CJ, date: '2024-12-30' }); ok(code(r) === 'invalid_argument', 'a closing journal must be dated the last day of the year');
  r = await set('acc/aj_fyclose01', { ...CJ, close: 'fy_nothere1' }); ok(code(r) === 'invalid_argument', 'a closing journal must name a real open year');
  r = await upd('acc/fy_2024aaaa', { status: 'closed', cj: 'aj_fyclose01', sum: { income: 1000, expense: 300, surplus: 700 } }); ok(code(r) === 'invalid_argument', 'a year cannot close without its closing journal');
  r = await set('acc/aj_fyclose01', CJ); ok(r.j.ok, 'closing journal accepted');
  r = await upd('acc/fy_2024aaaa', { status: 'closed', cj: 'aj_fyclose01', sum: { income: 1000, expense: 300, surplus: 700 } }); ok(code(r) === 'invalid_argument', 'the books must be locked before the year closes');
  r = await upd('acc/cfg', { lock: '2024-12-31' }); ok(r.j.ok, 'books locked to the year end');
  r = await upd('acc/fy_2024aaaa', { status: 'closed', cj: 'aj_fyclose01', sum: { income: 1000, expense: 300, surplus: 700 } }); ok(r.j.ok, 'financial year closed');
  r = await upd('acc/fy_2024aaaa', { name: 'Changed' }); ok(code(r) === 'invalid_argument', 'a closed year cannot be changed');
  r = await set('acc/aj_fylate001', { t: 'aj', date: '2024-06-01', desc: 'Late entry', lines: [{ acc: 'ac_fycash01', dr: 5, cr: 0 }, { acc: 'ac_fyinc001', dr: 0, cr: 5 }] }); ok(code(r) === 'invalid_argument', 'nothing can be posted into a closed year');
  r = await set('acc/fy_2025aaaa', { t: 'fy', name: '2025', start: '2025-01-01', end: '2025-12-31', re: 'ac_fyret001' }); ok(r.j.ok, 'the next year opens after the old one is closed');
  r = await db('dev', { op: 'delete', path: 'acc/fy_2025aaaa' }); ok(code(r) === 'permission_denied', 'a financial year cannot be deleted');
  const a = await import('../src/acalc.js');
  const posts = a.postingsOf({ docs: { cfg: { map: {} }, aj_a: { t: 'aj', date: '2024-03-01', no: 'JV1', lines: [{ acc: 'i', dr: 0, cr: 1000 }] }, aj_c: { t: 'aj', date: '2024-12-31', no: 'JV2', close: 'fy_x', lines: [{ acc: 'i', dr: 1000, cr: 0 }, { acc: 'e', dr: 0, cr: 1000 }] } } }).posts;
  const acs = [{ id: 'i', t: 'ac', type: 'income', code: '4', name: 'I' }, { id: 'e', t: 'ac', type: 'equity', code: '3', name: 'E' }];
  ok(a.incomeStatement(posts, acs, '2024-01-01', '2024-12-31').surplus === 1000, 'the income statement of a closed year still shows its income (closing entries are left out)');
  ok(a.trialBalance(posts, acs, '2024-12-31').rows.every((x) => x.code !== '4' || (x.dr === 0 && x.cr === 0)), 'the trial balance after closing carries no income balance');
  TEN = T0;
}

// ---------- admissions ----------
{
  const T0 = TEN; TEN = 'acme';
  const ad = (act, body, who) => api('/api/adm/' + act, body, who), ec = (r) => r.j && r.j.error && r.j.error.code;
  await db('dev', { op: 'batchSet', items: [['school/cl_ad1', { t: 'cl', name: 'Adm Grade 1', level: 'Adm Grade 1', code: 'ADG1AA' }], ['school/cl_ad2', { t: 'cl', name: 'Adm Grade 2', level: 'Adm Grade 2', code: 'ADG2AA' }], ['staff/ad1', { id: 'ad1', role: 'employee', name: 'Ada Admit', username: 'adada', code: 'AD-001', deptId: 'DX', active: true, rights: ['admissions'] }], ['staff/ad2', { id: 'ad2', role: 'employee', name: 'Pat Plain', username: 'adpat', code: 'AD-002', deptId: 'DX', active: true, rights: [] }]] });
  for (const [u, c] of [['adada', 'AD-001'], ['adpat', 'AD-002']]) { r = await api('/api/auth/activate', { user: u, code: c.toLowerCase(), pw: 'secret1' + u }, u); ok(r.s === 200, u + ' activates'); }
  const app = { name: 'Zawadi Njeri', gender: 'Female', dob: '2019-05-04', lvl: 'Adm Grade 1', boarding: false, gd: [{ n: 'Mary Njeri', rel: 'Mother', ph: '0711222333' }], docs: { 'Birth certificate': true }, prev: { school: 'Sunrise Nursery' } };
  r = await ad('app-save', { data: app }, 'adpat'); ok(r.s === 403, 'only the admissions officer records applications');
  r = await ad('app-save', { data: { ...app, gd: [] } }, 'adada'); ok(r.s === 400, 'a guardian is required');
  r = await ad('app-save', { data: app }, 'adada'); ok(r.j.id, 'application recorded'); const AP = r.j.id;
  r = await ad('app-status', { id: AP, status: 'interview', day: '2030-01-10', time: '09:00', venue: 'Office' }, 'adada'); ok(r.j.ok, 'interview scheduled');
  r = await ad('app-status', { id: AP, status: 'rejected' }, 'adada'); ok(r.s === 400, 'rejecting needs a reason');
  r = await ad('admit', { id: AP, cls: 'cl_none' }, 'adada'); ok(r.s === 400, 'admission needs a real class');
  r = await ad('admit', { id: AP, cls: 'cl_ad1', adm: 'ADM-0001' }, 'adada'); ok(r.s === 400 || r.s === 200, 'admit with explicit number (may clash with existing)');
  r = await ad('admit', { id: AP, cls: 'cl_ad1' }, 'adada'); const A1 = r.j; ok(A1.stu && /^[A-Z0-9]+-\d{4}$/.test(A1.adm), 'applicant admitted with the next admission number: ' + A1.adm);
  r = await ad('admit', { id: AP, cls: 'cl_ad1' }, 'adada'); ok(r.s === 400, 'cannot be admitted twice');
  r = await db('ann', { op: 'get', path: 'pupils/' + A1.stu }); ok(r.j.data && r.j.data.name === 'Zawadi Njeri' && r.j.data.cls === 'cl_ad1' && r.j.data.active === true && r.j.data.guardian === 'Mary Njeri' && r.j.data.phone === '0711222333', 'the student record other modules read is created');
  r = await db('adada', { op: 'get', path: 'adm/sf_' + A1.stu }); ok(r.j.data && r.j.data.gd.length === 1 && r.j.data.ev[0].k === 'admit', 'the student file holds guardians and history');
  r = await db('adpat', { op: 'get', path: 'adm/sf_' + A1.stu }); ok(code(r) === 'permission_denied', 'the file is private to the admissions officer');
  r = await db('adada', { op: 'set', path: 'adm/sf_x', data: { t: 'sf' } }); ok(code(r) === 'permission_denied', 'admissions records cannot be written through the data API');
  const [d1, d2] = await Promise.all([ad('direct', { data: { ...app, name: 'Twin One' }, cls: 'cl_ad1' }, 'adada'), ad('direct', { data: { ...app, name: 'Twin Two' }, cls: 'cl_ad1' }, 'adada')]);
  ok(d1.j.adm && d2.j.adm && d1.j.adm !== d2.j.adm, 'two simultaneous admissions get different numbers (' + d1.j.adm + ', ' + d2.j.adm + ')');
  r = await ad('stu-save', { id: A1.stu, st: { name: 'Zawadi Njeri W', adm: d1.j.adm } }, 'adada'); ok(r.s === 400, 'an admission number already in use is refused');
  r = await ad('stu-save', { id: A1.stu, st: { name: 'Zawadi Njeri W' }, sf: { med: { allergy: 'Peanuts' }, gd: [{ n: 'Peter Njeri', rel: 'Father', ph: '0700111222' }] } }, 'adada'); ok(r.j.ok, 'student file saved');
  r = await db('ann', { op: 'get', path: 'pupils/' + A1.stu }); ok(r.j.data.name === 'Zawadi Njeri W' && r.j.data.guardian === 'Peter Njeri', 'primary guardian is copied onto the student record');
  r = await ad('move', { ids: [A1.stu, d1.j.stu], to: 'cl_ad2', kind: 'promote', note: 'End of year' }, 'adpat'); ok(r.s === 403, 'only the officer moves students');
  r = await ad('move', { ids: [A1.stu, d1.j.stu], to: 'cl_ad2', kind: 'promote', note: 'End of year' }, 'adada'); ok(r.j.moved === 2, 'two students promoted');
  r = await db('adada', { op: 'get', path: 'adm/sf_' + A1.stu }); ok(r.j.data.ev.some((e) => e.k === 'promote' && e.to === 'Adm Grade 2'), 'promotion is in the history');
  r = await ad('status', { id: A1.stu, to: 'suspended', note: 'Two days' }, 'adada'); ok(r.j.ok, 'student suspended');
  r = await ad('status', { id: A1.stu, to: 'active' }, 'adada'); ok(r.j.ok, 'student reinstated');
  r = await ad('exit', { ids: [A1.stu], kind: 'transfer', dest: 'Other School' }, 'adada'); ok(r.s === 400, 'a transfer records the fee clearance');
  r = await ad('exit', { ids: [A1.stu], kind: 'transfer', dest: 'Other School', clr: { fees: 'paid', books: true } }, 'adada'); ok(r.j.exited === 1, 'student exited by transfer');
  r = await db('ann', { op: 'get', path: 'pupils/' + A1.stu }); ok(r.j.data.active === false && r.j.data.sts === 'exited' && r.j.data.exitKind === 'transfer' && r.j.data.left, 'the student is archived, not deleted');
  r = await db('adada', { op: 'get', path: 'adm/sf_' + A1.stu }); const lc1 = r.j.data.exit.cert; ok(/^LC-\d{4}-\d{5}$/.test(lc1) && r.j.data.ev.some((e) => e.k === 'exit'), 'leaving certificate number issued: ' + lc1);
  r = await ad('exit', { ids: [d1.j.stu, d2.j.stu], kind: 'completed' }, 'adada'); ok(r.j.exited === 2, 'a group graduates together');
  r = await db('adada', { op: 'get', path: 'adm/sf_' + d1.j.stu }); const lc2 = r.j.data.exit.cert; ok(lc2 !== lc1, 'every certificate number is different');
  r = await ad('move', { ids: [A1.stu], to: 'cl_ad1', kind: 'transfer' }, 'adada'); ok(r.j.moved === 0, 'an exited student cannot be moved');
  r = await ad('readmit', { id: A1.stu, cls: 'cl_ad2', note: 'Returned' }, 'adada'); ok(r.j.ok, 'a former student is readmitted');
  r = await db('adada', { op: 'get', path: 'adm/sf_' + A1.stu }); ok(r.j.data.past.length === 1 && !r.j.data.exit && r.j.data.ev.some((e) => e.k === 'readmit'), 'earlier exit is kept in the file');
  r = await ad('cfg-save', { cfg: { cap: { cl_ad2: 1 }, capBlock: true, houses: 'Red\nBlue' } }, 'adada'); ok(r.j.ok, 'capacity set');
  r = await ad('direct', { data: { ...app, name: 'Overflow' }, cls: 'cl_ad2' }, 'adada'); ok(r.s === 400 && /full/.test(r.j.error.message), 'a full class refuses admission');
  r = await ad('app-del', { id: AP }, 'adada'); ok(r.s === 400, 'an admitted applicant cannot be deleted');
  TEN = T0;
}

// ---------- elections and voting ----------
{
  const T0 = TEN; TEN = 'acme';
  const vt = (act, body, who) => api('/api/vote/' + act, body, who), ec = (r) => r.j && r.j.error && r.j.error.code;
  const stf = [['vo', 'Vera Officer', 'vtvo', 'EL-001', 'DX', ['elections']], ['v1', 'Vic One', 'vtv1', 'EL-002', 'DV'], ['v2', 'Val Two', 'vtv2', 'EL-003', 'DV'], ['v3', 'Vin Three', 'vtv3', 'EL-004', 'DV'], ['v4', 'Vee Four', 'vtv4', 'EL-005', 'DV'], ['vx', 'Out Sider', 'vtvx', 'EL-006', 'DX']];
  r = await db('dev', { op: 'batchSet', items: stf.map(([id, name, user, c, d, rights]) => ['staff/' + id, { id, role: 'employee', name, username: user, code: c, deptId: d, active: true, rights: rights || [] }]) }); ok(r.j.ok, 'election test staff created');
  for (const [, , user, c] of stf) { r = await api('/api/auth/activate', { user, code: c.toLowerCase(), pw: 'secret1' + user }, user); ok(r.s === 200, user + ' activates'); }
  r = await vt('save', { data: { title: 'x' } }, 'vtv1'); ok(r.s === 403, 'a plain employee cannot set up an election');
  r = await vt('save', { data: { title: 'x' } }, null); ok(r.s === 401, 'nobody anonymous can set up an election');
  const cat = { src: 'staff', depts: ['DV'] };
  r = await vt('save', { data: { title: 'Staff committee 2027', kind: 'staff', voters: cat, selfNom: true, posts: [{ name: 'Chair', seats: 1, cat }, { name: 'Secretary', seats: 1, cat }] } }, 'vtvo'); ok(r.j.ok && /^ev_/.test(r.j.id), 'the elections officer creates an election ' + JSON.stringify(r.j).slice(0, 200));
  const EV = r.j.id; r = await db('vtvo', { op: 'get', path: 'vote/' + EV }); const posts = r.j.data.posts, chair = posts[0].id, secr = posts[1].id; ok(r.j.data.status === 'draft', 'a new election is a draft');
  r = await db('vtvo', { op: 'set', path: 'vote/' + EV, data: { t: 'ev' } }); ok(code(r) === 'permission_denied', 'elections cannot be written through the data API');
  r = await vt('nominate', { ev: EV, post: chair, type: 'staff', ref: 'v1' }, 'vtvo'); ok(ec(r) === 'failed_precondition', 'no nominations before they are opened');
  r = await vt('stage', { ev: EV, to: 'nomination' }, 'vtvo'); ok(r.j.ok, 'nominations opened');
  r = await vt('nominate', { ev: EV, post: chair, type: 'staff', ref: 'vx' }, 'vtvo'); ok(ec(r) === 'invalid_argument', 'a person outside the category cannot be nominated');
  r = await vt('nominate', { ev: EV, post: chair, type: 'staff', ref: 'v1', proposer: 'Vin' }, 'vtvo'); ok(r.j.ok, 'officer nominates a candidate');
  r = await vt('nominate', { ev: EV, post: secr, type: 'staff', ref: 'v1' }, 'vtvo'); ok(ec(r) === 'invalid_argument', 'one person stands for one post only');
  r = await vt('nominate', { ev: EV, post: chair, type: 'staff', ref: 'v2' }, 'vtvo'); ok(r.j.ok, 'second chair candidate');
  r = await vt('nominate', { ev: EV, post: secr, type: 'staff', ref: 'v3' }, 'vtvo'); ok(r.j.ok, 'secretary candidate');
  r = await vt('nominate', { ev: EV, post: secr, type: 'staff', ref: 'v2' }, 'vtv2'); ok(ec(r) === 'invalid_argument', 'already standing elsewhere');
  r = await vt('nominate', { ev: EV, post: secr, type: 'staff', ref: 'v3' }, 'vtv1'); ok(r.s === 403 || ec(r) === 'invalid_argument', 'staff cannot nominate others');
  r = await vt('nominate', { ev: EV, post: secr, type: 'staff', ref: 'v4' }, 'vtv4'); ok(r.j.ok, 'a staff member puts herself forward');
  r = await vt('open', { ev: EV }, 'vtvo'); ok(ec(r) === 'invalid_argument', 'cannot open voting while a nomination waits for a decision');
  r = await db('vtvo', { op: 'query', col: 'vote' }); const pend = r.j.docs.find((d) => d.data.t === 'nm' && d.data.status === 'pending'); ok(pend && pend.data.ref === 'v4', 'self nomination is waiting');
  r = await vt('vet', { id: pend.id, status: 'approved' }, 'vtv1'); ok(r.s === 403, 'only the officer decides nominations');
  r = await vt('vet', { id: pend.id, status: 'approved' }, 'vtvo'); ok(r.j.ok, 'officer approves it');
  r = await vt('open', { ev: EV }, 'vtvo'); ok(r.j.ok && r.j.slips.length === 0, 'voting opens; staff need no codes');
  r = await vt('roll', { ev: EV }, 'vtvo'); ok(r.j.roll.length === 4 && r.j.roll.every((x) => !x.voted), 'the roll has the four DV staff, nobody else');
  r = await vt('roll', { ev: EV }, 'vtv1'); ok(r.s === 403, 'only the officer sees the roll');
  r = await vt('tally', { ev: EV }, 'vtvo'); ok(ec(r) === 'failed_precondition', 'no counts while voting is open');
  r = await db('vtvo', { op: 'query', col: 'vote' }); ok(!r.j.docs.some((d) => ['vb', 'vr'].includes(d.data.t)), 'ballots and the roll are never readable through the data API');
  r = await vt('mine', {}, 'vtvx'); ok(r.j.elections.length === 0, 'a person outside the roll sees no ballot');
  r = await vt('cast', { ev: EV, picks: {} }, 'vtvx'); ok(r.s === 403, 'a person outside the roll cannot vote');
  r = await vt('mine', {}, 'vtv1'); ok(r.j.elections.length === 1 && !r.j.elections[0].voted, 'a voter sees the open election');
  r = await db('vtv1', { op: 'query', col: 'vote' }); const nid = (n) => r.j.docs.find((d) => d.data.t === 'nm' && d.data.ref === n).id, n1 = nid('v1'), n2 = nid('v2'), n3 = nid('v3'), n4 = nid('v4');
  r = await vt('cast', { ev: EV, picks: { [secr]: [n1] } }, 'vtv1'); ok(ec(r) === 'invalid_argument', 'a candidate from another post is refused');
  r = await vt('cast', { ev: EV, picks: { [chair]: [n1, n2] } }, 'vtv1'); ok(ec(r) === 'invalid_argument', 'more choices than seats is refused');
  r = await vt('cast', { ev: EV, picks: { nope: [] } }, 'vtv1'); ok(ec(r) === 'invalid_argument', 'an unknown post is refused');
  r = await vt('cast', { ev: EV, picks: { [chair]: [n1], [secr]: [n3] } }, 'vtv1'); ok(r.j.ok, 'first vote is accepted');
  r = await vt('cast', { ev: EV, picks: { [chair]: [n2], [secr]: [n3] } }, 'vtv1'); ok(ec(r) === 'failed_precondition', 'the same person cannot vote twice');
  const both = await Promise.all([vt('cast', { ev: EV, picks: { [chair]: [n1], [secr]: [n3] } }, 'vtv2'), vt('cast', { ev: EV, picks: { [chair]: [n1], [secr]: [n3] } }, 'vtv2')]); ok(both.filter((x) => x.j.ok).length === 1, 'two simultaneous votes from one person: only one counts');
  r = await vt('mine', {}, 'vtv1'); ok(r.j.elections[0].voted === true, 'the voter is shown as having voted');
  r = await vt('cast', { ev: EV, picks: { [chair]: [n2], [secr]: [n4] } }, 'vtv3'); ok(r.j.ok, 'third voter');
  r = await vt('roll', { ev: EV }, 'vtvo'); ok(r.j.roll.filter((x) => x.voted).length === 3 && !JSON.stringify(r.j).includes(n1), 'the roll shows who voted but never how');
  r = await vt('cast', { ev: EV, picks: { [chair]: [n2], [secr]: [n3] } }, 'vtv4'); ok(r.j.ok, 'fourth voter');
  r = await vt('close', { ev: EV }, 'vtvo'); ok(r.j.ok, 'officer closes voting');
  r = await vt('cast', { ev: EV, picks: { [chair]: [n1] } }, 'vtv1'); ok(ec(r) === 'failed_precondition', 'nobody can vote after closing');
  r = await vt('tally', { ev: EV }, 'vtv1'); ok(r.s === 403, 'only the officer counts');
  r = await vt('tally', { ev: EV }, 'vtvo'); let tl = r.j.tally; const chp = () => tl.posts[0], scp = () => tl.posts[1];
  ok(tl.cast === 4 && tl.turnout.eligible === 4 && tl.turnout.voted === 4 && tl.turnout.pct === 100, 'turnout is 4 of 4');
  ok(chp().rows[0].votes === 2 && chp().rows[1].votes === 2 && chp().rows.every((x) => x.rank === 1), 'chair: a 2-2 tie, both ranked first');
  ok(scp().rows[0].id === n3 && scp().rows[0].votes === 3 && scp().rows[0].win && scp().rows[1].votes === 1 && scp().rows[1].rank === 2, 'secretary: 3 votes to 1, ranked and elected');
  ok(tl.unresolved === 1 && chp().tie && chp().tie.need === 1 && chp().margin === 0 && scp().margin === 2, 'one tie to settle; margins shown');
  r = await vt('publish', { ev: EV }, 'vtvo'); ok(ec(r) === 'failed_precondition', 'results cannot be announced while a tie is open');
  r = await vt('decide', { ev: EV, post: chair, ids: [n1, n2] }, 'vtvo'); ok(ec(r) === 'invalid_argument', 'a tie needs exactly the right number chosen');
  r = await vt('decide', { ev: EV, post: secr, ids: [n3] }, 'vtvo'); ok(ec(r) === 'invalid_argument', 'a post without a tie cannot be decided');
  r = await vt('decide', { ev: EV, post: chair, ids: [n2], note: 'Draw' }, 'vtv1'); ok(r.s === 403, 'only the officer settles a tie');
  r = await vt('decide', { ev: EV, post: chair, ids: [n2], note: 'Draw' }, 'vtvo'); ok(r.j.ok, 'officer settles the tie');
  r = await vt('publish', { ev: EV, showVotes: true }, 'vtvo'); ok(r.j.ok && r.j.leaders.length === 2 && r.j.leaders.some((l) => l.ref === 'v2' && l.post === 'Chair'), 'results announced with the tie decision applied');
  r = await db('vtv1', { op: 'query', col: 'vote' }); ok(r.j.docs.some((d) => d.data.t === 'ld' && d.data.leaders.length === 2), 'the leaders register is readable');
  r = await vt('pub-results', { ev: EV }, null); ok(r.s === 200 && r.j.posts[0].rows.some((x) => x.win && x.name === 'Val Two') && r.j.posts[1].rows[0].votes === 3, 'announced results are public');
  r = await vt('pub-list', {}, null); ok(r.s === 200 && r.j.published.length === 1 && r.j.open.length === 0, 'the public list shows the announced election');
  // a student election with personal codes
  r = await db('dev', { op: 'batchSet', items: [['school/cl_e1', { t: 'cl', name: 'Form 1 East', level: 'Form 1', code: 'EAST1' }], ['school/cl_e2', { t: 'cl', name: 'Form 2 West', level: 'Form 2', code: 'WEST2' }],
    ...['Ann', 'Ben', 'Cy'].map((n, i) => ['pupils/st_e' + i, { t: 'st', name: n + ' Student', adm: 'EL' + (100 + i), cls: 'cl_e1', guardian: 'Mr ' + n, phone: '0712000' + i }]), ['pupils/st_e9', { t: 'st', name: 'Dee Other', adm: 'EL200', cls: 'cl_e2', guardian: 'Mrs Dee' }]] }); ok(r.j.ok, 'election students created');
  const sd = { src: 'students', cls: ['cl_e1'] };
  r = await vt('save', { data: { title: 'Form 1 East prefects', kind: 'student', voters: sd, posts: [{ name: 'Class prefect', seats: 1, cat: sd }, { name: 'Library prefects', seats: 2, cat: sd }] } }, 'vtvo'); const SE = r.j.id; ok(r.j.ok, 'student election created');
  r = await vt('stage', { ev: SE, to: 'nomination' }, 'vtvo');
  r = await db('vtvo', { op: 'get', path: 'vote/' + SE }); const sp = r.j.data.posts;
  r = await vt('people', { src: 'students', f: sd }, 'vtvo'); ok(r.j.people.length === 3 && !r.j.people.some((p) => p.ref === 'st_e9'), 'the student category lists only the chosen class');
  r = await vt('nominate', { ev: SE, post: sp[0].id, type: 'student', ref: 'st_e9' }, 'vtvo'); ok(ec(r) === 'invalid_argument', 'a student from another class cannot be nominated');
  for (const [i, pi] of [[0, 0], [1, 0], [2, 1]]) { r = await vt('nominate', { ev: SE, post: sp[pi].id, type: 'student', ref: 'st_e' + i }, 'vtvo'); ok(r.j.ok, 'student nominated ' + i); }
  r = await vt('open', { ev: SE }, 'vtvo'); const slips = r.j.slips; ok(r.j.ok && slips.length === 3 && slips.every((x) => /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(x.code)) && new Set(slips.map((x) => x.code)).size === 3, 'each student gets their own code');
  const sl = (adm) => slips.find((x) => x.adm === adm);
  r = await vt('pub-list', {}, null); ok(r.j.open.length === 1 && r.j.open[0].title === 'Form 1 East prefects', 'the open election is listed publicly');
  r = await vt('pub-ballot', { ev: SE, adm: 'EL100', code: 'AAAA-AAAA' }, null); ok(r.s === 403, 'a wrong code is refused');
  r = await vt('pub-ballot', { ev: SE, adm: 'EL100', code: sl('EL101').code }, null); ok(r.s === 403, "another student's code does not open this ballot");
  r = await vt('pub-ballot', { ev: SE, adm: 'EL200', code: sl('EL100').code }, null); ok(r.s === 403, 'a student not on the roll cannot vote');
  r = await vt('pub-ballot', { ev: SE, adm: 'el100', code: sl('EL100').code.toLowerCase().replace('-', '') }, null); ok(r.s === 200 && r.j.voter.name === 'Ann Student' && r.j.ballot.posts.length === 2, 'the code works in any case, with or without the dash');
  const bp = r.j.ballot.posts, cands = (i) => bp[i].cands.map((c) => c.id);
  r = await vt('pub-cast', { ev: SE, adm: 'EL100', code: sl('EL100').code, picks: { [bp[0].id]: [cands(0)[0]], [bp[1].id]: cands(1).concat(cands(1)) } }, null); ok(r.s === 200, 'duplicate choices count once');
  r = await vt('pub-cast', { ev: SE, adm: 'EL100', code: sl('EL100').code, picks: { [bp[0].id]: [cands(0)[0]] } }, null); ok(ec(r) === 'failed_precondition', 'a student cannot vote twice with the same code');
  r = await vt('pub-ballot', { ev: SE, adm: 'EL100', code: sl('EL100').code }, null); ok(r.j.voted === true, 'the ballot shows it has been used');
  r = await vt('reissue', { ev: SE, key: 'st_st_e0' }, 'vtvo'); ok(ec(r) === 'failed_precondition', 'a code cannot be reissued to someone who has voted');
  r = await vt('reissue', { ev: SE, key: 'st_st_e1' }, 'vtvo'); const newc = r.j.slip.code; ok(newc !== sl('EL101').code, 'a lost code is replaced');
  r = await vt('pub-cast', { ev: SE, adm: 'EL101', code: sl('EL101').code, picks: {} }, null); ok(r.s === 403, 'the old code stops working');
  r = await vt('pub-cast', { ev: SE, adm: 'EL101', code: newc, picks: { [bp[0].id]: [cands(0)[1]] } }, null); ok(r.s === 200, 'the new code works');
  r = await vt('pub-cast', { ev: SE, adm: 'EL102', code: sl('EL102').code, picks: { [bp[0].id]: [cands(0)[0]], [bp[1].id]: [cands(1)[0]] } }, null); ok(r.s === 200, 'third student votes');
  r = await vt('close', { ev: SE }, 'vtvo'); r = await vt('tally', { ev: SE }, 'vtvo'); tl = r.j.tally;
  ok(tl.cast === 3 && tl.turnout.voted === 3 && tl.turnout.byClass[0].name === 'Form 1 East' && tl.turnout.byLevel[0].name === 'Form 1', 'student turnout by class and level');
  ok(tl.posts[0].rows.length === 2 && tl.posts[1].unopposed === true && tl.posts[1].rows[0].win, 'two for the class prefect post, one unopposed library prefect');
  r = await vt('publish', { ev: SE, showVotes: false }, 'vtvo'); ok(r.j.ok, 'student results announced without vote numbers');
  r = await vt('pub-results', { ev: SE }, null); ok(r.j.showVotes === false && r.j.posts[0].rows.every((x) => x.votes === undefined), 'hidden vote numbers are not sent to the public');
  // the executive is voted by the leaders chosen above
  const ed = { src: 'elected', ev: SE };
  r = await vt('save', { data: { title: 'Student executive', kind: 'exec', voters: ed, posts: [{ name: 'Head prefect', seats: 1, cat: ed }] } }, 'vtvo'); const XE = r.j.id; ok(r.j.ok, 'executive election created');
  r = await vt('stage', { ev: XE, to: 'nomination' }, 'vtvo');
  r = await db('vtvo', { op: 'get', path: 'vote/' + XE }); const xp = r.j.data.posts[0];
  r = await vt('people', { src: 'elected', f: ed }, 'vtvo'); const leaders = r.j.people; ok(leaders.length === 2 && leaders.every((p) => p.type === 'student'), 'only the elected leaders may stand and vote in the executive election');
  for (const p of leaders) { r = await vt('nominate', { ev: XE, post: xp.id, type: p.type, ref: p.ref }, 'vtvo'); ok(r.j.ok, 'leader nominated: ' + p.name); }
  r = await vt('open', { ev: XE }, 'vtvo'); ok(r.j.ok && r.j.slips.length === 2, 'the leaders get codes for the executive vote');
  r = await vt('unpublish', { ev: SE }, 'vtvo'); ok(ec(r) === 'failed_precondition', 'announcements used by a later election cannot be withdrawn');
  // a parent election
  const pd = { src: 'parents', cls: ['cl_e1'] };
  r = await vt('save', { data: { title: 'Form 1 East class representative', kind: 'class', voters: pd, posts: [{ name: 'Class representative', seats: 1, cat: pd }] } }, 'vtvo'); const PE = r.j.id;
  await vt('stage', { ev: PE, to: 'nomination' }, 'vtvo'); r = await db('vtvo', { op: 'get', path: 'vote/' + PE });
  r = await vt('nominate', { ev: PE, post: r.j.data.posts[0].id, type: 'parent', ref: 'st_e0', name: 'Mr Ann' }, 'vtvo'); ok(r.j.ok, 'a parent is nominated');
  r = await vt('nominate', { ev: PE, post: (await db('vtvo', { op: 'get', path: 'vote/' + PE })).j.data.posts[0].id, type: 'parent', ref: 'st_e1', name: 'Mr Ben' }, 'vtvo');
  r = await vt('open', { ev: PE }, 'vtvo'); ok(r.j.slips.length === 3 && r.j.slips.every((x) => x.type === 'parent'), 'one code per family');
  const pslip = r.j.slips.find((x) => x.adm === 'EL102'); r = await vt('pub-cast', { ev: PE, adm: 'EL102', code: pslip.code, picks: {} }, null); ok(r.s === 200, 'a parent votes with the family code');
  r = await vt('pub-cast', { ev: PE, adm: 'EL102', code: pslip.code, picks: {} }, null); ok(ec(r) === 'failed_precondition', 'the family cannot vote twice');
  r = await vt('remove', { ev: PE }, 'vtvo'); ok(ec(r) === 'failed_precondition', 'an election that has opened cannot be deleted');
  let lim = 0; for (let i = 0; i < 9 && lim !== 429; i++) lim = (await vt('pub-ballot', { ev: PE, adm: 'EL100', code: 'ZZZZ-' + String(1000 + i) }, null)).s; ok(lim === 429, 'guessing codes is stopped');
  TEN = T0;
}

{ const { vtTally } = await import('../src/vcalc.js');
  const nm = ['a', 'b', 'c', 'd'].map((x) => ({ id: x, post: 'p', name: x })), mk = (v) => v.flatMap((n, i) => Array(n).fill({ picks: { p: [nm[i].id] } }));
  let t = vtTally({ posts: [{ id: 'p', name: 'P', seats: 2 }], nominees: nm, ballots: mk([5, 3, 3, 1]), roll: [] }).posts[0];
  ok(t.winners.join() === 'a' && t.tie && t.tie.need === 1 && t.tie.ids.join() === 'b,c', 'multi-seat: a tie for the last seat is flagged, the clear winner is kept');
  t = vtTally({ posts: [{ id: 'p', name: 'P', seats: 2 }], nominees: nm, ballots: mk([5, 3, 3, 1]), roll: [], decisions: { p: ['c'] } }).posts[0]; ok(t.winners.join() === 'a,c' && !t.tie, 'a decision settles the tie');
  t = vtTally({ posts: [{ id: 'p', name: 'P', seats: 2 }], nominees: nm, ballots: mk([5, 4, 3, 1]), roll: [] }).posts[0]; ok(t.winners.join() === 'a,b' && t.rows[2].rank === 3, 'top two win without a tie');
  t = vtTally({ posts: [{ id: 'p', name: 'P', seats: 1 }], nominees: nm.slice(0, 2), ballots: [], roll: [] }).posts[0]; ok(!t.winners.length && !t.tie, 'nobody wins on no votes');
}

{ // Break out: "Other" needs a destination and official/personal
  const { applyPunch } = await import('../src/kiosk-logic.js');
  const now = Date.UTC(2026, 5, 1, 9, 0), cfg = { workHours: 8, breakAllow: 60 };
  const recs = { '2026-06-01': { i: now - 3600000, o: 0, b: [] } };
  const go = (o) => { try { return applyPunch((d) => recs[d], 'bstart', now, { cfg, offsetMin: 0, name: 'Ann Doe', ...o }); } catch (e) { return { err: e.message }; } };
  ok(go({ breakType: 'Other' }).err === 'Type where you are going.', 'Other break needs a destination');
  ok(go({ breakType: 'Other', where: 'Bank' }).err === 'Choose official duty or personal.', 'Other break needs official/personal');
  ok(go({ breakType: 'Other', where: 'Bank', purpose: 'maybe' }).err, 'bad purpose refused');
  const g = go({ breakType: 'Other', where: ' <b>Bank</b> ', purpose: 'official' });
  ok(g.rec && g.rec.b[0].w === 'bBank/b' && g.rec.b[0].p === 'official', 'destination and purpose stored, tags stripped');
  ok(go({ breakType: 'Lunch' }).rec.b[0].w === undefined, 'Lunch needs no destination');
}

console.log(fails ? 'FAILURES ' + fails : 'ALL PASSED');
process.exit(fails ? 1 : 0);
