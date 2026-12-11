// Shared helpers for the Worker: responses, errors, passwords, sessions and document access.

export const COLS = ['settings', 'departments', 'staff', 'auth', 'payroll', 'runs', 'leaves', 'attendance', 'audit', 'kiosk', 'stations', 'photos', 'welfare', 'patrol', 'punches', 'school', 'pupils', 'rolls', 'fees', 'feepay', 'disc', 'sick', 'smslog', 'stk', 'acc', 'ast', 'vote', 'idp', 'tix', 'adm', 'lev', 'cm', 'mk', 'mks', 'fl', 'fls', 'rt', 'rtc', 'ht', 'roster', 'pj'];
export const COOKIE = 'stk';
export const cookieName = (env) => COOKIE + '_' + env.T;   // one cookie per organisation, so one browser can hold several
export const SESSION_MS = 12 * 3600 * 1000;
export const SKEW_MS = 5 * 60 * 1000;          // staff punches must be within 5 min of server time
export const MAX_DOC = 400000;                 // bytes per document
export const enc = new TextEncoder();

/* ---------- small helpers ---------- */
export const J = (o, status = 200, headers = {}) =>
  new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
export const STATUS = { unauthenticated: 401, permission_denied: 403, invalid_argument: 400, not_found: 404, clock_skew: 409, resource_exhausted: 429, module_off: 403, failed_precondition: 412, unavailable: 503 };
export class Err extends Error { constructor(code, message) { super(message || code); this.code = code } }
export const fail = (code, message) => { throw new Err(code, message) };
// Imports from a file are done row by row so one bad row never blocks the rest; the reply lists what was added and what was refused, and why.
export async function importRows(rows, one) {
  if (!Array.isArray(rows) || !rows.length) fail('invalid_argument', 'The file has no rows.'); if (rows.length > 300) fail('invalid_argument', 'Import up to 300 rows at a time.');
  const out = { added: 0, errors: [] }; for (let i = 0; i < rows.length; i++) { try { await one(rows[i] && typeof rows[i] === 'object' ? rows[i] : {}); out.added++; } catch (e) { out.errors.push({ row: i + 1, msg: (e && e.message) || 'Invalid row' }); } } return out;
}
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const rnd = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
export const same = (a, b) => { a = String(a); b = String(b); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0 };

/* ---------- passwords (same scheme as the browser code) ---------- */
export async function hashPw(pw, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 60000, hash: 'SHA-256' }, key, 256);
  return 'p1:' + hex(bits);
}
export async function makeCred(pw) { const salt = rnd(12); return { salt, hash: await hashPw(pw, salt) } }
/* a tenant-wide fingerprint of a password, so two accounts cannot choose the same one (same cost as the password hash itself) */
export const pwFp = (env, pw) => hashPw(pw, 'fp|' + env.T);
export async function checkCred(c, pw) { return !!(c && c.hash && c.salt && same(await hashPw(pw, c.salt), c.hash)) }

/* ---------- sessions: signed cookie ---------- */
let SECRET = null;
export async function secret(env) {
  if (SECRET) return SECRET;
  let r = await env.DB.prepare("SELECT v FROM meta WHERE k='secret'").first();
  if (!r) { await env.DB.prepare("INSERT OR IGNORE INTO meta(k,v) VALUES('secret',?)").bind(rnd(32)).run(); r = await env.DB.prepare("SELECT v FROM meta WHERE k='secret'").first() }
  return (SECRET = r.v);
}
export async function hmac(env, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(await secret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
export const b64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
export async function cookieFor(env, sess, name = cookieName(env), ms = SESSION_MS) {
  const body = b64(JSON.stringify({ ...sess, t: env.T, exp: Date.now() + ms }));
  return `${name}=${body}.${await hmac(env, body)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${ms / 1000}`;
}
export const clearCookie = (env, name = cookieName(env)) => `${name}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
export async function readCookie(req, env, name) {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  if (!m) return null;
  const [body, sig] = m[1].split('.');
  if (!body || !sig || !same(await hmac(env, body), sig)) return null;
  try { const p = JSON.parse(unb64(body)); return p.exp && p.exp > Date.now() ? p : null } catch { return null }
}
export async function readSess(req, env) {
  const p = await readCookie(req, env, cookieName(env));
  if (!p || p.t !== env.T) return null;           // a cookie from another organisation is worthless here
  if (p.dev) {                                   // a developer sign-in made before the password was last set at the platform is void
    const d = await getDoc(env, 'settings/dev');
    if (d && d.at && p.exp - SESSION_MS < d.at) return null;
    return { dev: true };
  }
  return { id: p.id };
}

/* ---------- data access ---------- */
export const docPath = (path) => { const p = String(path || '').split('/'); if (p.length !== 2 || !COLS.includes(p[0]) || !/^[A-Za-z0-9_\-.~:@+]{1,200}$/.test(p[1]) || p[1] === '.' || p[1] === '..') fail('invalid_argument', 'Bad document path'); return p };
export async function getDoc(env, path) { const r = await env.DB.prepare('SELECT data FROM docs WHERE tn=? AND path=?').bind(env.T, path).first(); return r ? JSON.parse(r.data) : null }
export const bump = (env, col) => env.DB.prepare('INSERT INTO revs(tn,col,n) VALUES(?,?,1) ON CONFLICT(tn,col) DO UPDATE SET n=n+1').bind(env.T, col);
export const putStmt = (env, col, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?) ON CONFLICT(tn,path) DO UPDATE SET data=excluded.data, ver=ver+1, upd=excluded.upd').bind(env.T, col + '/' + id, col, id, JSON.stringify(data), Date.now());
export function sized(data) { if (!data || typeof data !== 'object' || Array.isArray(data)) fail('invalid_argument', 'A document must be an object'); if (JSON.stringify(data).length > MAX_DOC) fail('resource_exhausted', 'Document too large') }

export const ROLE_LEVEL = { admin: 3, hr: 3, supervisor: 2 };
export async function levelOf(env, sess) {
  if (!sess) return { lvl: 0 };
  if (sess.dev) return { lvl: 4, dev: true };
  const s = await getDoc(env, 'staff/' + sess.id);
  if (!s || s.active === false) return { lvl: 0 };
  return { lvl: ROLE_LEVEL[s.role] || 1, id: sess.id, staff: s, rights: Array.isArray(s.rights) ? s.rights.filter((x) => RIGHT_IDS.includes(x)) : [] };
}


/* sign-in and kiosk rate limits */
export async function throttle(env, key, failed) {
  key = env.T + '|' + key;
  const now = Date.now(), r = await env.DB.prepare('SELECT n,until FROM throttle WHERE k=?').bind(key).first();
  if (!failed) { if (r && r.until > now) fail('resource_exhausted', 'Too many attempts. Wait a few minutes and try again.'); return }
  const n = (r && r.until <= now ? r.n : r ? r.n : 0) + 1, until = n >= 8 ? now + 10 * 60000 : 0;
  await env.DB.prepare('INSERT INTO throttle(k,n,until) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET n=?, until=?').bind(key, until ? 0 : n, until, until ? 0 : n, until).run();
}
export const clearThrottle = (env, key) => env.DB.prepare('DELETE FROM throttle WHERE k=?').bind(env.T + '|' + key).run();

export const tenantState = (t) => (t.status !== 'active' ? 'suspended' : t.expires && t.expires < Date.now() ? 'expired' : 'active');

/* ---------- packages: which functions an organisation may use ---------- */
export const MODULES = [
  { id: 'clock', name: 'Clock portal', desc: 'Staff clock in and out on their phone, with GPS and breaks' },
  { id: 'station', name: 'Clock station', desc: 'Entrance tablet: PIN, QR badge, phone fingerprint, photo' },
  { id: 'face', name: 'Face recognition', desc: 'Camera face clocking at the station', needs: ['station'] },
  { id: 'attendance', name: 'Attendance records', desc: 'Attendance page, daily and monthly sheets' },
  { id: 'leave', name: 'Leave', desc: 'Leave requests, balances and decisions' },
  { id: 'approvals', name: 'Leave approvals page', desc: 'Queue of requests waiting for a decision', needs: ['leave'] },
  { id: 'payroll', name: 'Payroll and payslips', desc: 'Pay, statutory deductions, payslips (A4 and receipt)' },
  { id: 'reports', name: 'Reports', desc: 'Reports with preview, print, PDF and Excel' },
  { id: 'audit', name: 'Audit log', desc: 'Who did what and when' },
  { id: 'welfare', name: 'Staff welfare', desc: 'Welfare members, beneficiaries, bereavement contributions, treasurer and reports' },
  { id: 'patrol', name: 'Security patrol and incidents', desc: 'Guards punch patrol points on a phone every hour, duty register, incident register, live board and patrol reports' },
  { id: 'sms', name: 'Bulk SMS', desc: 'Send SMS to parents, staff or any list, through Africa\'s Talking or a phone with a SIM card' },
  { id: 'discipline', name: 'Discipline and guidance', desc: 'Discipline, welfare and counselling notes on students, with follow-up and reports', needs: ['school'] },
  { id: 'health', name: 'Sick bay and health', desc: 'Sick-bay visits, student health profiles (allergies, conditions) and health reports', needs: ['school'] },
  { id: 'fees', name: 'School fees', desc: 'Fee structure by term and level, payments and receipts, balances, arrears and fee reports', needs: ['school'] },
  { id: 'stores', name: 'Stores and inventory', desc: 'Stock items, several stores with transfers between them, suppliers, goods received with delivery and invoice numbers, issues, stock balances, supplier accounts, and fees paid in kind (when school fees is also on)' },
  { id: 'procure', name: 'Procurement', desc: 'Requisitions, purchase orders (LPO) with approval, supplier accounts and payments, and receiving goods against an order', needs: ['stores'] },
  { id: 'assets', name: 'Assets register', desc: 'Fixed assets with tag numbers, place and custodian, movements, maintenance, depreciation and disposal' },
  { id: 'accounts', name: 'Accounts and finance', desc: 'Chart of accounts, payment and receipt vouchers, petty cash, transfers, journals, bank reconciliation, ledgers and the final statements (trial balance, income statement, balance sheet, cash flow)' },
  { id: 'levies', name: 'Class levies and collections', desc: 'Revision papers, remedial classes, tours and activity levies per class and term, collected by teachers, handed over to the bursar, with reports', needs: ['school'] },
  { id: 'biz', name: 'Projects and household finance (farming, poultry, any project)', desc: 'Each project on its own books: preparation, labour (casuals, temporary, contract), inputs, machinery, assets and structures, overheads, income and expansion. Daily, monthly and yearly income against expenses, budgets, income ploughed back into other projects, household and education accounts, members as owners and managers with ownership transfers, final statements' },
  { id: 'hotel', name: 'Hospitality (hotel, lodge)', desc: 'Room types and rooms, online and walk-in bookings without double booking, check-in and check-out, guest bills with food, drinks and laundry, payments and refunds, housekeeping, reports. Posts to Accounts' },
  { id: 'rental', name: 'Rental management', desc: 'Blocks, floors and units, tenant applications (online or walk-in), tenancy agreements with terms, rent, water and electricity bills, penalties and damages, receipts for payments to the Co-op till, exits with deposit settlement, notices, bulk messages and group chat, and rental reports. Posts to Accounts' },
  { id: 'fuel', name: 'Petrol station', desc: 'Pumps and nozzle meters, attendant shifts with cash-up, fuel prices, tanks with deliveries and dips, credit and fleet customers, and station reports. Posts takings to Accounts' },
  { id: 'market', name: 'Supermarket and retail', desc: 'Products with barcodes and VAT, stock, suppliers and goods received, stock counts, the till with cashier shifts and cash-up, refunds, promotions, customers with loyalty points and credit accounts, and shop reports. Posts takings to Accounts' },
  { id: 'chama', name: 'Chama, SACCO and welfare savings', desc: 'Members, registration fees, monthly contributions with interest, fines and penalties, loans with assessment, guarantors, securities, approvals and disbursement, advances, special savings, beneficiaries, M-Pesa payments and reports. For a chama, a staff or teachers welfare group, or any savings group' },
  { id: 'elections', name: 'Elections and voting', desc: 'Nominations, voter roll with one vote per person, secret ballots for students, parents, staff, welfare members and clubs, counting, ranking, tie handling, reports and announcing results' },
  { id: 'tickets', name: 'Ticketing and gate', desc: 'Entry, dinner and transport tickets and packages, sales desk, payment approval (cash, M-Pesa, bank, cheque, card, gift voucher), numbered receipts, QR vouchers, gate scanner, receipt validation and voiding, reports' },
  { id: 'admissions', name: 'Student admissions and records', desc: 'Applications, admission, the student file, promotion and transfers, exit, leaving certificates and the archive of former students. Feeds academics, exams, fees, discipline, health and the portal', needs: ['school'] },
  { id: 'school', name: 'School academics', desc: 'Timetable, lesson reports, syllabus coverage, student roll call and attendance, and class performance' },
];
export const MODULE_IDS = MODULES.map((m) => m.id);
/* editions: the same engine can be deployed as a narrower product. EDITION="sbe" (wrangler [vars]) keeps only these functions. */
export const SBE_MODS = ['clock', 'station', 'attendance', 'leave', 'approvals', 'payroll', 'reports', 'audit', 'sms', 'stores', 'procure', 'assets', 'accounts', 'biz', 'rental', 'chama', 'market', 'hotel'];
let ED = null;
export const setEdition = (env) => { ED = env && env.EDITION === 'sbe' ? SBE_MODS : null; };
export const editionMods = () => ED;
export const modList = () => (ED ? MODULES.filter((m) => ED.includes(m.id)) : MODULES);
/* individual rights an administrator can give one person, on top of their role (and only for functions in the package) */
export const RIGHTS = [
  { id: 'employees', name: 'Manage employees and departments', desc: 'Add and edit employees and departments. Cannot change roles, rights or passwords.' },
  { id: 'attendance', name: 'See and correct everyone\'s attendance', desc: 'All staff attendance, with corrections' },
  { id: 'leave', name: 'See and decide all leave', desc: 'All leave requests in any department, approve or decline' },
  { id: 'payroll', name: 'Payroll and payslips', desc: 'Pay details, payroll runs and payslips' },
  { id: 'reports', name: 'Reports', desc: 'Open reports (payroll reports also need the payroll right)' },
  { id: 'audit', name: 'Audit log', desc: 'Read who did what and when' },
  { id: 'welfare', name: 'Welfare officer', desc: 'Run the welfare scheme like the treasurer' },
  { id: 'school', name: 'Academic head', desc: 'Set up classes, subjects, students and the timetable, and see every teacher\'s lessons, roll calls, syllabus and marks' },
  { id: 'sms', name: 'Messaging (SMS)', desc: 'Send bulk SMS to parents, staff and other lists' },
  { id: 'discipline', name: 'Discipline and guidance', desc: 'Record discipline, welfare and counselling notes on students and follow them up' },
  { id: 'health', name: 'School nurse (sick bay)', desc: 'Record sick-bay visits and keep students\' health profiles' },
  { id: 'fees', name: 'Bursar (school fees)', desc: 'Set fee structures, receive payments, issue receipts, see balances and arrears, and open fee reports' },
  { id: 'stores', name: 'Storekeeper (stores and inventory)', desc: 'Keep items and suppliers, receive deliveries (purchases and fees paid in kind), issue stock and record supplier payments' },
  { id: 'procure', name: 'Procurement officer', desc: 'Raise purchase orders, keep suppliers and record supplier payments' },
  { id: 'assets', name: 'Assets officer', desc: 'Keep the assets register: register, move, maintain and report on assets' },
  { id: 'accounts', name: 'Accountant (accounts and finance)', desc: 'Keep the chart of accounts, enter vouchers, petty cash, transfers and journals, reconcile the bank, lock periods and open the financial statements' },
  { id: 'patrol', name: 'Security supervisor', desc: 'Manage patrol points, the patrol team and incidents, see every guard\'s punches, and open patrol reports' },
  { id: 'admissions', name: 'Admissions officer', desc: 'Admit students, keep the student file, promote, transfer and exit students, keep the archive' },
  { id: 'tickets', name: 'Ticket sales', desc: 'Sell tickets and packages, receive cash, see sales and print receipts and vouchers' },
  { id: 'tixfin', name: 'Ticket payment approval', desc: 'Approve M-Pesa, bank, cheque and card payments, void receipts, issue gift vouchers (accountant)' },
  { id: 'tixgate', name: 'Gate scanner', desc: 'Scan entry vouchers at the gate and check receipts' },
  { id: 'levies', name: 'Levies officer', desc: 'Set class levies, receive handovers from collectors, waive and reverse payments' },
  { id: 'levcol', name: 'Levy collector', desc: 'Collect levy money for the classes the levies officer gives you and hand it over to the bursar' },
  { id: 'biz', name: 'Projects and household: owner / finance', desc: 'Start projects, record everything, move money between projects, transfer ownership, reverse entries, manage household members and categories, run all reports and statements' },
  { id: 'bizm', name: 'Project operator', desc: 'Record income, expenses, labour and assets, and see the reports, for only the projects where their household member is the owner or manager' },
  { id: 'bizv', name: 'Projects and household: view only', desc: 'See all projects, entries and reports without changing anything' },
  { id: 'hotel', name: 'Hotel manager', desc: 'Set up room types, rooms, rates and the price list; change rates; remove charges; reverse payments and refund; take rooms out of service; run hotel reports' },
  { id: 'hotelwt', name: 'Waiter / sales attendant', desc: 'Open bills and post orders to the selling points (bar, kitchen, coffee shop, events, recreation, transport); see only own bills and their payment status' },
  { id: 'hotelcs', name: 'Cashier', desc: 'Open a shift, see all waiters’ bills, receipt payments (cash, M-Pesa till, card, cheque, several at once), customer account payments, own sales' },
  { id: 'hotelcx', name: 'Cashier supervisor extras', desc: 'With Cashier: merge, split and transfer bills to a guest’s room or a customer account, cancel started items, centre reports' },
  { id: 'hotelsp', name: 'Selling point staff (kitchen, bar…)', desc: 'See and prepare the orders sent to the selling points they are assigned to' },
  { id: 'hotelfd', name: 'Front desk / reception', desc: 'Make and confirm bookings, check guests in and out, add charges, take payments, update housekeeping' },
  { id: 'rental', name: 'Property manager', desc: 'Set up blocks, units and rates; approve applications; create agreements; bill rent and utilities; add penalties; reverse payments; settle exits; run rental reports' },
  { id: 'rentalcl', name: 'Rental clerk / caretaker', desc: 'Register tenants and applications, record payments, enter meter readings, send notices, view tenants and units' },
  { id: 'fuel', name: 'Station manager', desc: 'Set up pumps, tanks and prices; receive fuel; record dips; manage credit customers; close any shift; run station reports' },
  { id: 'fuelatt', name: 'Pump attendant', desc: 'Open a shift with meter readings, record credit sales, close own shift with the cash-up' },
  { id: 'market', name: 'Shop manager', desc: 'Manage products, prices, stock, suppliers, promotions and setup; refund and void sales; close shifts; run shop reports' },
  { id: 'marketcash', name: 'Shop cashier', desc: 'Open a shift, sell at the till, take customer payments, close own shift' },
  { id: 'chama', name: 'Chama treasurer', desc: 'Register members, receive contributions and loan repayments, run monthly interest and penalties, disburse loans, record payouts and expenses' },
  { id: 'chamacom', name: 'Chama loans committee', desc: 'Assess loan applications, add guarantors and securities, approve or decline loans' },
  { id: 'chamateller', name: 'Chama teller', desc: 'Open a till with a float, take cash deposits and loan repayments, pay cash withdrawals from member wallets, count the till at the close' },
  { id: 'saccomgr', name: 'SACCO manager', desc: 'Approve refunds, share transfers and large withdrawals sent by the officer, approve dividends, pay tax over, close a period' },
  { id: 'tbleader', name: 'Table banking leader', desc: 'Run the table banking groups you are named leader of: meetings, shares, loans, kitty and share-out' },
  { id: 'elections', name: 'Elections officer', desc: 'Set up elections, enter and vet nominations, open and close voting, count and announce results' },
];
export const RIGHT_IDS = RIGHTS.map((r) => r.id);
export const hasRight = (who, r) => !!who && (who.lvl >= 3 || (Array.isArray(who.rights) && who.rights.includes(r)));
export function normMods(list) {
  const s = new Set((Array.isArray(list) ? list : []).filter((x) => MODULE_IDS.includes(x) && (!ED || ED.includes(x))));
  MODULES.forEach((m) => { if (s.has(m.id) && m.needs) m.needs.forEach((n) => s.add(n)); });
  return MODULE_IDS.filter((x) => s.has(x));
}
/* the tenant row carries its package as JSON in `pkg` (joined from the platform's own documents). null means every function. */
export const TENANT_SQL = "SELECT t.*, d.data AS pkg FROM tenants t LEFT JOIN docs d ON d.tn='~platform' AND d.path='pkg/'||t.slug";
export const modsOf = (ten) => { try { const p = ten && ten.pkg ? JSON.parse(ten.pkg) : null; const m = p && Array.isArray(p.mods) ? p.mods : null; return ED ? (m ? m.filter((x) => ED.includes(x)) : ED) : m; } catch { return ED; } };
export const hasMod = (env, m) => !env.MODS || env.MODS.includes(m);
export const needMod = (env, m) => { if (!hasMod(env, m)) fail('module_off', 'This function is not part of your package. Ask your provider to add it.'); };
