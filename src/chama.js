// Chama: member savings, monthly contributions, interest, fines, loans with guarantors, securities, approvals, disbursement, advances,
// special savings, beneficiaries, payouts and M-Pesa payments. Members do not sign in: treasurers and committee members (staff with the chama
// rights) operate it on their behalf. Rules the server enforces:
//  - only the treasurer (right 'chama') receives money, runs the monthly jobs, disburses and reverses; the loans committee ('chamacom') assesses and approves
//  - a payment is shared out in a fixed order (fines and penalties, registration fee, loan instalments due, contributions oldest first, then savings);
//    a payment can also be aimed at one loan or one special savings account
//  - an M-Pesa code, a bank reference, a month's dues, a month's interest and a member number can each be used once only (unique markers in the database)
//  - interest runs one month at a time, in order, only for a finished month; penalties are charged once per late due
//  - a loan needs the committee's approvals from different people, enough cover (own savings, accepted guarantors, secured value), and cash in the fund
//  - savings that guarantee a live loan, or that cover a member's own loan, cannot be withdrawn
//  - nothing is deleted: reversed payments and waived fines stay on record
import { J, fail, hasRight, hasMod, needMod, getDoc, putStmt, bump, rnd } from './lib.js';
import { localDate } from './kiosk-logic.js';
import { saccoReport } from './sacco.js';
import { r2, periodsIn, schedule, standing, addMonths, monthOf, daysBetween, loanLimit, aging, totals, METHODS } from './chcalc.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const need = (ok, m) => { if (!ok) fail('permission_denied', m || 'Your role does not allow this.'); };
const get = async (env, id) => { const d = await getDoc(env, 'cm/' + id); return d ? { ...d, id } : d; };
const insStmt = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, 'cm/' + id, 'cm', id, JSON.stringify(data), Date.now());
const put = (env, id, d) => { const { id: _x, ...rest } = d; return putStmt(env, 'cm', id, rest); };
const nameOf = (w) => (w.staff && w.staff.name) || (w.dev ? 'Developer' : 'User');
const DAY = /^\d{4}-\d{2}-\d{2}$/, MON = /^\d{4}-\d{2}$/;
const isOfficer = (w) => hasRight(w, 'chama');
const isCommittee = (w) => hasRight(w, 'chamacom');
const money = (v, max) => { const n = r2(Number(v)); return Number.isFinite(n) && n > 0 && n <= (max || 100000000) ? n : bad('Enter a valid amount.'); };
const today = async (env) => { const off = ((await getDoc(env, 'settings/main')) || {}).tzOffset; return localDate(Date.now(), off == null ? 180 : +off); };
const lastDay = (mon) => { const y = +mon.slice(0, 4), m = +mon.slice(5, 7); return mon + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0'); };
const phone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1); else if (/^[17]\d{8}$/.test(d)) d = '254' + d; return /^254[17]\d{8}$/.test(d) ? d : ''; };
const VIAS = ['cash', 'mpesa', 'bank', 'cheque'];

/* ---------- settings ---------- */
export const SAC = { noPrefix: 'M', noPad: 3, noStart: 1, rcSeq: false, rcPrefix: 'CM', rcStart: 1, shPrice: 0, shMin: 0, shMax: 0, shWhole: true, shInCover: false, shTransferFee: 0, wdApprove: 0, closedTo: '', whtDiv: 5, whtInt: 15, prov: [1, 5, 25, 50, 100], sacco: false };
export const DEF = { ...SAC, regFee: 0, contrib: 0, freq: 'monthly', weekday: 6, dailyDays: 'mon-sat', dueDay: 5, grace: 5, penFlat: 0, penPct: 0, saveRate: 0, spRate: 0, loanMult: 3, maxGuar: 5, secPct: 70, coverReq: true, approvals: 2, loanPen: 0, procFee: 0, insPct: 0, advRate: 10, advMaxPct: 50, allowWithdraw: true, minKeep: 0, minMonths: 0, start: '', shortcode: '', accountHelp: 'Use your member number as the account number', c2bToken: '',
  products: [{ id: 'normal', name: 'Normal loan', rate: 12, method: 'reducing', maxMonths: 36, mult: 3 }, { id: 'emerg', name: 'Emergency loan', rate: 10, method: 'reducing', maxMonths: 6, mult: 1 }, { id: 'dev', name: 'Development loan', rate: 14, method: 'reducing', maxMonths: 60, mult: 4 }] };
const cfgOf = async (env) => ({ ...DEF, ...((await getDoc(env, 'cm/cfg')) || {}) });
function cfgClean(d, old) {
  const base = cfgClean0(d, old), n = (v, lo, hi, def) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : def; }, o = old || {}, g = (k) => (d[k] === undefined ? (o[k] === undefined ? SAC[k] : o[k]) : d[k]);
  const pv = Array.isArray(d.prov) ? d.prov : o.prov || SAC.prov;
  return { ...base, noPrefix: str(g('noPrefix'), 6).replace(/[^A-Za-z0-9-]/g, ''), noPad: Math.floor(n(g('noPad'), 1, 8, 3)), noStart: Math.floor(n(g('noStart'), 1, 99999999, 1)), rcSeq: g('rcSeq') === true, rcPrefix: str(g('rcPrefix'), 6).replace(/[^A-Za-z0-9-]/g, '') || 'CM', rcStart: Math.floor(n(g('rcStart'), 1, 99999999, 1)), shPrice: n(g('shPrice'), 0, 1e7, 0), shMin: n(g('shMin'), 0, 1e6, 0), shMax: n(g('shMax'), 0, 1e7, 0), shWhole: g('shWhole') !== false, shInCover: g('shInCover') === true, shTransferFee: n(g('shTransferFee'), 0, 1e6, 0), wdApprove: n(g('wdApprove'), 0, 1e9, 0), closedTo: o.closedTo || '', whtDiv: n(g('whtDiv'), 0, 50, 5), whtInt: n(g('whtInt'), 0, 50, 15), prov: [0, 1, 2, 3, 4].map((i) => n(pv[i], 0, 100, SAC.prov[i])), sacco: g('sacco') === true };
}
function cfgClean0(d, old) {
  const n = (v, lo, hi, def) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : def; };
  const prods = (Array.isArray(d.products) ? d.products : []).slice(0, 12).map((p, i) => ({ id: str(p.id, 20) || 'p' + i, name: str(p.name, 40), rate: n(p.rate, 0, 120, 12), method: METHODS[p.method] ? p.method : 'reducing', maxMonths: Math.floor(n(p.maxMonths, 1, 360, 12)), mult: n(p.mult, 0, 20, 3) })).filter((p) => p.name.length >= 2);
  if (!prods.length) bad('Keep at least one loan type.');
  return { ...old, t: 'cfg', regFee: n(d.regFee, 0, 1e7, 0), contrib: n(d.contrib, 0, 1e7, 0), dueDay: Math.floor(n(d.dueDay, 1, 28, 5)), grace: Math.floor(n(d.grace, 0, 60, 5)), penFlat: n(d.penFlat, 0, 1e6, 0), penPct: n(d.penPct, 0, 100, 0), saveRate: n(d.saveRate, 0, 100, 0), spRate: n(d.spRate, 0, 100, 0), loanMult: n(d.loanMult, 0, 20, 3), maxGuar: Math.floor(n(d.maxGuar, 0, 10, 5)), secPct: n(d.secPct, 0, 100, 70), coverReq: d.coverReq !== false, approvals: Math.floor(n(d.approvals, 1, 5, 2)), loanPen: n(d.loanPen, 0, 100, 0), procFee: n(d.procFee, 0, 20, 0), insPct: n(d.insPct, 0, 20, 0), advRate: n(d.advRate, 0, 100, 10), advMaxPct: n(d.advMaxPct, 0, 100, 50), allowWithdraw: d.allowWithdraw !== false, minKeep: n(d.minKeep, 0, 1e7, 0), minMonths: Math.floor(n(d.minMonths, 0, 120, 0)), start: MON.test(String(d.start || '')) ? d.start : '', freq: ['daily', 'weekly', 'monthly'].includes(d.freq) ? d.freq : 'monthly', weekday: Math.floor(n(d.weekday, 0, 6, 6)), dailyDays: ['all', 'mon-fri', 'mon-sat'].includes(d.dailyDays) ? d.dailyDays : 'mon-sat', shortcode: str(d.shortcode, 12), accountHelp: str(d.accountHelp, 100) || DEF.accountHelp, products: prods };
}

/* ---------- loading and money positions ---------- */
const all = (env, t) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='cm' AND json_extract(data,'$.t')=? LIMIT 50000", t);
const live = (x) => x.status !== 'void';
async function load(env) {
  const [mem, sv, due, ch, loans, lr, sa, pay, w, x, shl] = await Promise.all(['m', 'sv', 'cd', 'ch', 'l', 'lr', 'sa', 'p', 'w', 'x', 'shl'].map((t) => all(env, t)));
  const c = { mem, shl: shl.filter(live), sv: sv.filter(live), due, ch: ch.filter((q) => q.status === 'ok'), chAll: ch, loans, lr: lr.filter(live), sa, pay, w: w.filter(live), x: x.filter(live), by: {} };
  mem.forEach((m) => (c.by[m.id] = m)); return c;
}
const bal = (c, mem, acct, upto) => r2(c.sv.filter((s) => s.mem === mem && s.acct === (acct || 'main') && (!upto || s.day <= upto)).reduce((a, s) => a + s.amt, 0));
const loanStand = (c, l, asat, cfg) => (l.sched ? standing(l.sched, r2(c.lr.filter((r) => r.loan === l.id).reduce((a, r) => a + r.amt, 0)), asat, cfg.grace) : null);
const isOpen = (l) => l.status === 'disbursed';
const locksOf = (c, mem) => r2(c.loans.filter((l) => (l.status === 'approved' || isOpen(l))).reduce((a, l) => a + (l.guarantors || []).filter((g) => g.mem === mem && g.status === 'accepted').reduce((s, g) => s + g.amt, 0), 0));
const owedOf = (c, mem, asat, cfg) => r2(c.loans.filter((l) => l.mem === mem && isOpen(l)).reduce((a, l) => a + ((loanStand(c, l, asat, cfg) || {}).prinLeft || 0), 0));
const dueDate = (d, cfg) => d.due || d.month + '-' + String(cfg.dueDay).padStart(2, '0');
function finOf(c, m, asat, cfg) {
  const save = bal(c, m.id, 'main'), wallet = bal(c, m.id, 'wallet'), special = r2(c.sv.filter((s) => s.mem === m.id && s.acct !== 'main' && s.acct !== 'wallet').reduce((a, s) => a + s.amt, 0));
  const dues = c.due.filter((d) => d.mem === m.id && d.amt - d.paid > 0.004), contribOwed = r2(dues.reduce((a, d) => a + d.amt - d.paid, 0));
  const lateDues = dues.filter((d) => daysBetween(dueDate(d, cfg), asat) > cfg.grace), contribLate = r2(lateDues.reduce((a, d) => a + d.amt - d.paid, 0));
  const chOwed = r2(c.ch.filter((q) => q.mem === m.id).reduce((a, q) => a + Math.max(0, q.amt - q.paid), 0));
  const regOwed = m.regWaived ? 0 : r2(Math.max(0, cfg.regFee - (m.regPaid || 0)));
  const ls = c.loans.filter((l) => l.mem === m.id && isOpen(l)).map((l) => ({ l, s: loanStand(c, l, asat, cfg) }));
  const loanBal = r2(ls.reduce((a, x) => a + x.s.balance, 0)), prin = r2(ls.reduce((a, x) => a + x.s.prinLeft, 0)), loanDue = r2(ls.reduce((a, x) => a + x.s.dueNow, 0));
  const locks = locksOf(c, m.id), free = r2(Math.max(0, save - prin - locks - cfg.minKeep)), shares = r2(c.shl.filter((q) => q.mem === m.id).reduce((a, q) => a + q.amt, 0)), shareN = r2(c.shl.filter((q) => q.mem === m.id).reduce((a, q) => a + q.shares, 0)), shortN = cfg.shMin > 0 ? r2(Math.max(0, cfg.shMin - shareN)) : 0;
  return { shares, shareN, shortN, save, wallet, special, contribOwed, contribLate, lateMonths: lateDues.length, chOwed, regOwed, loanBal, loanPrin: prin, loanDue, locks, free, months: dues.length };
}

/* ---------- members ---------- */
function memClean(d, old, cfg) {
  const o = memClean0(d, old, cfg), g = (k, n) => (d[k] === undefined ? (old ? old[k] : '') || '' : str(d[k], n));
  return { ...o, kra: g('kra', 20).toUpperCase(), dob: DAY.test(String(d.dob === undefined ? (old || {}).dob : d.dob)) ? (d.dob === undefined ? old.dob : d.dob) : '', gender: ['', 'F', 'M', 'O'].includes(d.gender === undefined ? (old || {}).gender || '' : d.gender) ? (d.gender === undefined ? (old || {}).gender || '' : d.gender) : '', addr: g('addr', 120), occ: g('occ', 60), empl: g('empl', 80) };
}
function memClean0(d, old, cfg) {
  const name = str(d.name, 80); if (name.length < 3) bad('Type the member’s full name.');
  const idno = str(d.idno, 20); if (idno.length < 5) bad('Type the ID or passport number.');
  const ph = phone(d.phone); if (d.phone && !ph) bad('The phone number is not valid. Use 07xx xxx xxx or 01xx xxx xxx.');
  const joined = DAY.test(String(d.joined || '')) ? d.joined : (old ? old.joined : '');
  const pay = d.pay || {}; const pt = ['mpesa', 'bank', 'cash'].includes(pay.type) ? pay.type : 'mpesa';
  const pacc = pt === 'mpesa' ? (phone(pay.acc) || ph) : str(pay.acc, 40);
  if (pt !== 'cash' && !pacc) bad('Give the payout account: an M-Pesa number or a bank account number.');
  const kin = d.kin || {};
  const o = { ...(old || {}), t: 'm', name, idno, phone: ph, email: str(d.email, 80), joined, group: str(d.group, 40), contrib: d.contrib === '' || d.contrib == null ? null : Math.max(0, r2(Number(d.contrib) || 0)), freq: ['daily', 'weekly', 'monthly'].includes(d.freq) ? d.freq : '', regWaived: d.regWaived === true, kin: { name: str(kin.name, 80), phone: phone(kin.phone), rel: str(kin.rel, 30) }, pay: { type: pt, bank: pt === 'bank' ? str(pay.bank, 40) : '', name: str(pay.name, 80) || name, acc: pacc }, note: str(d.note, 200) };
  if (!old) { o.status = 'active'; o.regPaid = 0; o.ben = []; }
  return o;
}
async function addMembers(env, list, w, cfg) {
  need(isOfficer(w), 'Only the treasurer registers members.');
  const c = await load(env), day = await today(env); if (!list.length) bad('No members to add.'); if (list.length > 300) bad('Add up to 300 members at a time.');
  const ids = new Set(c.mem.filter((m) => m.status !== 'exited').map((m) => m.idno.toLowerCase())), phs = new Set(c.mem.filter((m) => m.status !== 'exited' && m.phone).map((m) => m.phone));
  const sq = (await get(env, 'sq')) || { n: 0 }; let n = Math.max(sq.n || 0, Math.floor(cfg.noStart || 1) - 1); const stm = [], made = [];
  for (const d of list) {
    const o = memClean({ ...d, joined: d.joined || day }, null, cfg);
    if (ids.has(o.idno.toLowerCase())) bad(o.name + ': a member with this ID number already exists.'); ids.add(o.idno.toLowerCase());
    if (o.phone && phs.has(o.phone)) bad(o.name + ': this phone number belongs to another member.'); if (o.phone) phs.add(o.phone);
    n++; const id = 'm_' + rnd(5); o.no = (cfg.noPrefix == null ? 'M' : cfg.noPrefix) + String(n).padStart(cfg.noPad || 3, '0'); o.created = Date.now(); o.by = nameOf(w);
    stm.push(insStmt(env, 'mn_' + n, { t: 'mn' }), insStmt(env, id, o)); made.push({ id, no: o.no, name: o.name });
  }
  stm.push(put(env, 'sq', { t: 'sq', n }), bump(env, 'cm'));
  try { await env.DB.batch(stm); } catch (e) { bad('Someone else registered a member at the same moment. Try again.'); }
  return { ok: true, made };
}

/* ---------- receiving money ---------- */
function waterfall(c, cfg, m, amt, target, asat, day, pid) {
  let left = r2(amt); const al = [], puts = [], inserts = [];
  const take = (x) => { const t = r2(Math.min(left, x)); left = r2(left - t); return t; };
  const lrAdd = (l, t) => { const id = 'lr_' + rnd(6), d = { t: 'lr', loan: l.id, mem: m.id, day, amt: t, pid }; inserts.push([id, d]); c.lr.push({ id, ...d }); const s = loanStand(c, l, asat, cfg); if (s.balance <= 0.004) { l.status = 'cleared'; l.cleared = day; puts.push(['l', l]); } al.push({ k: 'loan', id: l.id, amt: t, lr: id, label: l.no }); };
  const svAdd = (acct, t, kind, month, id2, label) => { const id = 'sv_' + rnd(6), d = { t: 'sv', mem: m.id, acct, day, amt: t, kind, month: month || '', pid }; inserts.push([id, d]); c.sv.push({ id, ...d }); return id; };
  const shN = () => r2(c.shl.filter((q) => q.mem === m.id).reduce((a, q) => a + q.shares, 0));
  const shBuy = (maxAmt) => { const pr = cfg.shPrice; if (!(pr > 0)) return 0; let cnt = cfg.shWhole !== false ? Math.floor(maxAmt / pr + 1e-9) : r2(maxAmt / pr); if (cfg.shMax > 0) cnt = Math.min(cnt, Math.max(0, cfg.shMax - shN())); if (!(cnt > 0)) return 0; const cost = r2(cnt * pr), t = take(cost), id = 'shl_' + rnd(6), d = { t: 'shl', mem: m.id, day, kind: 'buy', shares: cnt, amt: t, price: pr, pid, status: 'ok' }; inserts.push([id, d]); c.shl.push({ id, ...d }); al.push({ k: 'shares', amt: t, shl: id, shares: cnt, label: 'Share capital (' + cnt + ' shares)' }); return t; };
  const loans = c.loans.filter((l) => l.mem === m.id && isOpen(l));
  const target0 = String(target || 'auto');
  if (target0 === 'auto') {
    for (const q of c.ch.filter((q) => q.mem === m.id && q.amt - q.paid > 0.004).sort((a, b) => a.day.localeCompare(b.day))) { if (left <= 0) break; const t = take(q.amt - q.paid); if (t > 0) { q.paid = r2(q.paid + t); puts.push(['ch', q]); al.push({ k: 'charge', id: q.id, amt: t, label: q.kind + ': ' + q.why }); } }
    if (left > 0 && !m.regWaived) { const owe = r2(Math.max(0, cfg.regFee - (m.regPaid || 0))), t = take(owe); if (t > 0) { m.regPaid = r2((m.regPaid || 0) + t); puts.push(['m', m]); al.push({ k: 'reg', amt: t, label: 'Registration fee' }); } }
    for (const l of loans) { if (left <= 0) break; const s = loanStand(c, l, asat, cfg), t = take(s.dueToDate); if (t > 0) lrAdd(l, t); }
    if (left > 0 && cfg.shMin > 0 && cfg.shPrice > 0) { const lack = r2(Math.max(0, cfg.shMin - shN()) * cfg.shPrice); if (lack > 0) shBuy(Math.min(left, lack)); }
    for (const d of c.due.filter((d) => d.mem === m.id && d.amt - d.paid > 0.004).sort((a, b) => a.month.localeCompare(b.month))) { if (left <= 0) break; const t = take(d.amt - d.paid); if (t > 0) { d.paid = r2(d.paid + t); puts.push(['cd', d]); al.push({ k: 'due', id: d.id, amt: t, sv: svAdd('main', t, 'contrib', d.month), label: 'Contribution ' + d.month }); } }
  } else if (target0.startsWith('loan:')) {
    const l = loans.find((x) => x.id === target0.slice(5)); if (!l) bad('That loan is not open for repayment.');
    const s = loanStand(c, l, asat, cfg), t = take(s.balance); if (t > 0) lrAdd(l, t);
  } else if (target0 === 'shares') {
    if (!(cfg.shPrice > 0)) bad('Set the price of one share in Setup first.'); if (cfg.shMax > 0 && shN() + Math.floor(left / cfg.shPrice + 1e-9) > cfg.shMax) bad('The most shares a member may hold is ' + cfg.shMax + '; this member holds ' + shN() + '.'); if (!shBuy(left)) bad('The amount is less than the price of one share (KES ' + cfg.shPrice + '), or the member is at the most shares allowed.');
  } else if (target0 === 'wallet') {
    const t = take(left); al.push({ k: 'wallet', amt: t, sv: svAdd('wallet', t, 'deposit'), label: 'Wallet' });
  } else if (target0.startsWith('sa:')) {
    const a = c.sa.find((x) => x.id === target0.slice(3) && x.mem === m.id && x.status === 'open'); if (!a) bad('That special savings account is not open.');
    const t = take(left); al.push({ k: 'special', id: a.id, amt: t, sv: svAdd(a.id, t, 'deposit'), label: a.name });
  }
  if (left > 0 && (target0 === 'auto' || target0 === 'savings')) { const t = take(left); al.push({ k: 'save', amt: t, sv: svAdd('main', t, 'deposit'), label: 'Savings' }); }
  if (left > 0.004) bad(target0 === 'shares' ? 'The amount must be a multiple of the share price (KES ' + cfg.shPrice + '). Keep ' + left + ' for savings instead.' : 'That is more than the member owes on this loan. Keep ' + left + ' for savings instead.');
  return { al, puts, inserts };
}
async function receive(env, c, cfg, o, w) {
  const m = c.by[o.mem]; if (!m || m.t !== 'm') fail('not_found', 'Member not found.'); if (m.status === 'exited') bad('This member has left the group.');
  const amt = money(o.amt), asat = await today(env), day = DAY.test(String(o.day || '')) ? o.day : asat; if (day > asat) bad('The date cannot be in the future.'); if (cfg.closedTo && day <= cfg.closedTo) bad('That date is in a closed period (up to ' + cfg.closedTo + '). Use today’s date.');
  const via = VIAS.includes(o.via) ? o.via : 'cash', ref = str(o.ref, 40).toUpperCase().replace(/\s+/g, '');
  if (via !== 'cash' && ref.length < 6) bad('Type the ' + (via === 'mpesa' ? 'M-Pesa code' : 'reference') + ' (at least 6 characters).');
  const pid = 'p_' + rnd(6), { al, puts, inserts } = waterfall(c, cfg, m, amt, o.target, asat, day, pid);
  const n = c.pay.filter((p) => p.mem === m.id).length + 1; let no = 'CM' + rnd(4).toUpperCase(), seqStm = [];
  if (cfg.rcSeq) { const rc = (await get(env, 'rcn')) || { n: 0 }, seq = Math.max(rc.n || 0, Math.floor(cfg.rcStart || 1) - 1) + 1; no = (cfg.rcPrefix || 'CM') + String(seq).padStart(4, '0'); seqStm = [insStmt(env, 'rcm_' + seq, { t: 'rcm' }), put(env, 'rcn', { t: 'rcn', n: seq })]; }
  const pay = { t: 'p', mem: m.id, memNo: m.no, memName: m.name, day, at: Date.now(), amt, via, ref, no, alloc: al, status: 'ok', by: w.id || '', byName: o.byName || nameOf(w), src: o.src || 'officer', note: str(o.note, 120), till: o.till || '' };
  const stm = [insStmt(env, 'pq_' + m.id + '_' + n, { t: 'pq' }), ...seqStm];
  if (ref) stm.push(insStmt(env, 'rf_' + via + '_' + ref, { t: 'rf', p: pid }));
  stm.push(insStmt(env, pid, pay)); inserts.forEach(([id, d]) => stm.push(insStmt(env, id, d)));
  const seen = new Set(); puts.reverse().forEach(([, d]) => { if (!seen.has(d.id)) { seen.add(d.id); stm.push(put(env, d.id, d)); } });
  if (o.after) stm.push(...o.after);
  try { await env.DB.batch(stm.concat([bump(env, 'cm')])); } catch (e) { bad(ref ? 'This ' + (via === 'mpesa' ? 'M-Pesa code' : 'reference') + ' has already been recorded, or another payment for this member was saved at the same moment. Refresh and check the statement.' : 'Another payment for this member was saved at the same moment. Refresh and try again.'); }
  c.pay.push({ id: pid, ...pay }); return { id: pid, ...pay };
}
async function voidPay(env, b, w) {
  need(isOfficer(w), 'Only the treasurer reverses a payment.');
  const p = await get(env, str(b.id, 40)); if (!p || p.t !== 'p') fail('not_found', 'Payment not found.'); if (p.status === 'void') bad('Already reversed.');
  const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.');
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env), m = c.by[p.mem], stm = []; if (cfg.closedTo && p.day <= cfg.closedTo) bad('That payment is in a closed period (up to ' + cfg.closedTo + '). The manager must reopen the period, or record a correction today.');
  for (const a of p.alloc) if (a.k === 'shares' && finOf(c, m, asat, cfg).shareN < a.shares - 0.004) bad('The member has already moved or refunded the shares from this payment.');
  for (const a of p.alloc) if (a.k === 'wallet' && bal(c, m.id, 'wallet') < a.amt - 0.004) bad('The member has already spent the wallet money from this payment.');
  let svBack = 0; for (const a of p.alloc) if (a.sv && a.k !== 'wallet') { const s = c.sv.find((x) => x.id === a.sv); if (s) svBack = r2(svBack + s.amt); }
  if (svBack > 0 && finOf(c, m, asat, cfg).free < svBack - 0.004) bad('The savings from this payment are already tied up (a guarantee, a loan or a withdrawal). Reverse those first.');
  for (const a of p.alloc) {
    if (a.k === 'charge') { const q = await get(env, a.id); stm.push(put(env, q.id, { ...q, paid: r2(Math.max(0, q.paid - a.amt)) })); }
    else if (a.k === 'reg') { m.regPaid = r2(Math.max(0, (m.regPaid || 0) - a.amt)); }
    else if (a.k === 'due') { const d = await get(env, a.id); stm.push(put(env, d.id, { ...d, paid: r2(Math.max(0, d.paid - a.amt)) })); }
    else if (a.k === 'loan') { const l = await get(env, a.id); if (l.status === 'cleared') stm.push(put(env, l.id, { ...l, status: 'disbursed', cleared: '' })); }
    if (a.lr) { const r = await get(env, a.lr); if (r) stm.push(put(env, r.id, { ...r, status: 'void' })); }
    if (a.sv) { const s = await get(env, a.sv); if (s) stm.push(put(env, s.id, { ...s, status: 'void' })); }
    if (a.shl) { const s = await get(env, a.shl); if (s) stm.push(put(env, s.id, { ...s, status: 'void' })); }
  }
  if (p.alloc.some((a) => a.k === 'reg')) stm.push(put(env, m.id, m));
  stm.push(put(env, p.id, { ...p, status: 'void', voidBy: nameOf(w), voidAt: Date.now(), voidWhy: why }));
  await env.DB.batch(stm.concat([bump(env, 'cm')])); return { ok: true };
}

/* ---------- monthly jobs ---------- */
async function runMonth(env, b, w) {
  need(isOfficer(w), 'Only the treasurer runs the monthly jobs.');
  const cfg = await cfgOf(env), asat = await today(env), mon = String(b.month || ''); if (!MON.test(mon)) bad('Choose the month.'); if (mon > monthOf(asat)) bad('That month has not started.');
  if (cfg.contrib <= 0 && !(await all(env, 'm')).some((m) => m.contrib > 0)) bad('Set the monthly contribution in Setup first.');
  const c = await load(env), have = new Set(c.due.map((d) => d.id)), stm = []; let n = 0, sum = 0;
  c.mem.filter((m) => m.status === 'active' && monthOf(m.joined) <= mon).forEach((m) => {
    const id = 'cd_' + m.id + '_' + mon, per = m.contrib != null ? m.contrib : cfg.contrib, fq = m.freq || cfg.freq || 'monthly', cnt = periodsIn(mon, fq, cfg.weekday, cfg.dailyDays, m.joined), amt = r2(per * cnt); if (have.has(id) || !(amt > 0)) return;
    stm.push(insStmt(env, id, { t: 'cd', mem: m.id, month: mon, amt, paid: 0, due: mon + '-' + String(cfg.dueDay).padStart(2, '0'), freq: fq, per, cnt })); n++; sum += amt;
  });
  if (!stm.length) return { ok: true, made: 0, total: 0, note: 'Every member already has this month’s contribution.' };
  try { await env.DB.batch(stm.concat([bump(env, 'cm')])); } catch (e) { bad('This month was already being run. Refresh.'); } return { ok: true, made: n, total: r2(sum) };
}
async function runPenalty(env, w) {
  need(isOfficer(w), 'Only the treasurer runs the penalty job.');
  const cfg = await cfgOf(env), asat = await today(env), c = await load(env), have = new Set(c.chAll.map((q) => q.id)), stm = []; let n = 0, tot = 0;
  const mk = (id, mem, kind, amt, why) => { if (have.has(id) || !(amt > 0)) return; have.add(id); stm.push(insStmt(env, id, { t: 'ch', mem, kind, amt, paid: 0, why, day: asat, at: Date.now(), status: 'ok', by: nameOf(w), auto: true })); n++; tot += amt; };
  c.due.filter((d) => d.amt - d.paid > 0.004 && !d.pen && daysBetween(dueDate(d, cfg), asat) > cfg.grace).forEach((d) => {
    const m = c.by[d.mem]; if (!m || m.status !== 'active') return; const owe = d.amt - d.paid, amt = r2(cfg.penFlat + owe * cfg.penPct / 100);
    mk('ch_pn_' + d.id, d.mem, 'penalty', amt, 'Late contribution ' + d.month); stm.push(put(env, d.id, { ...d, pen: true }));
  });
  c.loans.filter(isOpen).forEach((l) => { const s = loanStand(c, l, asat, cfg); if (s.dueNow > 0 && cfg.loanPen > 0) mk('ch_lp_' + l.id + '_' + monthOf(asat), l.mem, 'penalty', r2(s.dueNow * cfg.loanPen / 100), 'Late loan instalment ' + l.no + ' (' + monthOf(asat) + ')'); });
  if (!stm.length) return { ok: true, made: 0, total: 0 };
  await env.DB.batch(stm.concat([bump(env, 'cm')])); return { ok: true, made: n, total: r2(tot) };
}
async function runInterest(env, b, w) {
  need(isOfficer(w), 'Only the treasurer runs interest.');
  const cfg = await cfgOf(env), asat = await today(env), mon = String(b.month || ''); if (!MON.test(mon)) bad('Choose the month.'); if (mon >= monthOf(asat)) bad('Interest is run only for a month that has finished.');
  if (!(cfg.saveRate > 0 || cfg.spRate > 0)) bad('Set the savings interest rate in Setup first.');
  const done = (await all(env, 'ir')).map((x) => x.month).sort(), prev = addMonths(mon + '-01', -1).slice(0, 7);
  if (done.includes(mon)) bad('Interest for ' + mon + ' has already been run.');
  if (done.length && prev > done[done.length - 1]) bad('Run interest for the month after ' + done[done.length - 1] + ' first, then the months after it in order.');
  if (done.length && mon < done[done.length - 1]) bad('Interest has already been run for later months.');
  if (!done.length && cfg.start && mon > cfg.start) bad('Interest starts in ' + cfg.start + '. Run that month first.');
  const c = await load(env), st = mon + '-01', end = lastDay(mon), stm = [insStmt(env, 'ir_' + mon, { t: 'ir', month: mon, at: Date.now(), by: nameOf(w) })]; let tot = 0, n = 0;
  c.mem.filter((m) => m.status !== 'exited' || bal(c, m.id, 'main') > 0).forEach((m) => {
    const accts = [{ id: 'main', rate: cfg.saveRate }].concat(c.sa.filter((a) => a.mem === m.id).map((a) => ({ id: a.id, rate: a.rate != null && a.rate !== '' ? a.rate : cfg.spRate })));
    accts.forEach((a) => {
      const open = r2(c.sv.filter((s) => s.mem === m.id && s.acct === a.id && s.day < st).reduce((x, s) => x + s.amt, 0)), int = r2(open * a.rate / 1200);
      if (int > 0) { stm.push(insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: a.id, day: end, amt: int, kind: 'interest', month: mon })); tot += int; n++; }
    });
  });
  await env.DB.batch(stm.concat([bump(env, 'cm')])); return { ok: true, month: mon, credited: n, total: r2(tot) };
}

/* ---------- loans ---------- */
const loanNo = async (env) => { const sq = (await get(env, 'lq')) || { n: 0 }; return sq.n || 0; };
function assess(c, cfg, l, m, asat, income) {
  const prod = l.kind === 'advance' ? { mult: 1, rate: cfg.advRate * 12, method: 'flat' } : cfg.products.find((p) => p.id === l.product) || cfg.products[0];
  const f = finOf(c, m, asat, cfg), mult = l.kind === 'advance' ? cfg.advMaxPct / 100 : prod.mult, owed = f.loanPrin;
  const lim = loanLimit({ savings: f.save + (cfg.shInCover ? f.shares : 0), mult, owed }), dues = c.due.filter((d) => d.mem === m.id && d.due <= asat), late = dues.filter((d) => d.paid < d.amt - 0.004 && daysBetween(dueDate(d, cfg), asat) > cfg.grace).length, paidFull = dues.filter((d) => d.paid >= d.amt - 0.004).length;
  const rows = schedule({ principal: l.amt, months: l.months, rate: prod.rate, method: prod.method }), inst = rows.length ? Math.max(...rows.map((r) => r.pay)) : 0;
  const guar = r2((l.guarantors || []).filter((g) => g.status === 'accepted').reduce((a, g) => a + g.amt, 0)), sec = r2((l.securities || []).reduce((a, s) => a + s.value, 0) * cfg.secPct / 100);
  const own = Math.min(f.free + 0, f.save), cover = r2(own + guar + sec), ratio = income > 0 ? r2(inst / income) : null, flags = [];
  if (f.loanDue > 0) flags.push('Member has overdue loan instalments.');
  if (late >= 2) flags.push('Late on ' + late + ' monthly contributions.');
  if (f.chOwed > 0) flags.push('Unpaid fines and charges of ' + f.chOwed + '.');
  if (f.regOwed > 0) flags.push('Registration fee not fully paid.');
  if (l.amt > lim.free && l.kind !== 'advance') flags.push('Amount is above the limit of ' + lim.free + ' (' + mult + ' times savings less loans).');
  if (cfg.coverReq && l.kind !== 'advance' && cover < l.amt - 0.004) flags.push('Cover is ' + cover + ': below the amount asked (' + l.amt + '). Add guarantors or securities.');
  if (ratio != null && ratio > 0.5) flags.push('Instalment is ' + Math.round(ratio * 100) + '% of income.');
  if (cfg.minMonths && monthsOld(m.joined, asat) < cfg.minMonths) flags.push('Member has been in the group for under ' + cfg.minMonths + ' months.');
  const score = Math.max(0, Math.min(100, 100 - flags.length * 18 - (dues.length ? Math.round((late / dues.length) * 30) : 0)));
  const recAmt = r2(Math.max(0, Math.min(l.amt, l.kind === 'advance' ? lim.cap - owed : lim.free, cfg.coverReq && l.kind !== 'advance' ? Math.max(cover, 0) : l.amt)));
  return { savings: f.save, owed, limit: lim.free, mult, cover: { own, guar, sec, total: cover }, instalment: r2(inst), income: income || 0, ratio, history: { due: dues.length, paid: paidFull, late }, flags, score, recAmt, rec: score >= 60 && recAmt >= l.amt - 0.004 ? 'approve' : recAmt > 0 ? 'reduce' : 'reject' };
}
const monthsOld = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
async function loanApply(env, b, w) {
  need(isOfficer(w) || isCommittee(w), 'Only the treasurer or a committee member records a loan application.');
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env), m = c.by[str(b.mem, 40)]; if (!m || m.status !== 'active') bad('Choose an active member.');
  const kind = b.kind === 'advance' ? 'advance' : 'loan', amt = money(b.amt);
  const prod = kind === 'advance' ? null : cfg.products.find((p) => p.id === b.product); if (kind === 'loan' && !prod) bad('Choose the loan type.');
  const months = kind === 'advance' ? 1 : Math.floor(Number(b.months)); if (!(months >= 1 && months <= (prod ? prod.maxMonths : 1))) bad('Repayment months must be between 1 and ' + (prod ? prod.maxMonths : 1) + '.');
  const f = finOf(c, m, asat, cfg); if (f.loanDue > 0) bad('This member has overdue loan instalments. Clear them first.');
  if (c.loans.some((l) => l.mem === m.id && ['applied', 'assessed', 'approved'].includes(l.status) && l.kind === kind)) bad('This member already has a ' + kind + ' waiting. Finish or reject it first.');
  const n = (await loanNo(env)) + 1, id = 'l_' + rnd(6), no = (kind === 'advance' ? 'ADV-' : 'LN-') + String(n).padStart(4, '0');
  const l = { t: 'l', no, mem: m.id, memNo: m.no, memName: m.name, kind, product: prod ? prod.id : 'advance', prodName: prod ? prod.name : 'Advance', amt, months, purpose: str(b.purpose, 160), income: Math.max(0, r2(Number(b.income) || 0)), status: 'applied', day: asat, at: Date.now(), by: nameOf(w), guarantors: [], securities: [], approvals: [] };
  await env.DB.batch([insStmt(env, 'lnn_' + n, { t: 'lnn' }), put(env, 'lq', { t: 'lq', n }), insStmt(env, id, l), bump(env, 'cm')]).catch(() => bad('Another application was saved at the same moment. Try again.')); return { ok: true, id, no };
}
async function loanAct(env, act, b, w) { const pend = []; const r = await loanAct0(env, act, b, w, pend); await Promise.all(pend); return r; }
async function loanAct0(env, act, b, w, pend) {
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env), l = c.loans.find((x) => x.id === str(b.id, 40)); if (!l) fail('not_found', 'Loan not found.');
  const m = c.by[l.mem], save = (extra) => { pend.push(env.DB.batch([put(env, l.id, { ...l, ...extra }), bump(env, 'cm')])); }, pre = ['applied', 'assessed'].includes(l.status);
  if (act === 'guar-add') {
    need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee.'); if (!pre) bad('Guarantors can be added only before approval.');
    const g = c.by[str(b.gmem, 40)]; if (!g || g.status !== 'active' || g.id === l.mem) bad('Choose another active member as guarantor.'); if ((l.guarantors || []).some((x) => x.mem === g.id)) bad('This member is already a guarantor.'); if ((l.guarantors || []).length >= cfg.maxGuar) bad('At most ' + cfg.maxGuar + ' guarantors.');
    const amt = money(b.amt), fg = finOf(c, g, asat, cfg); if (amt > fg.free + 0.004) bad(g.name + ' has only ' + fg.free + ' of free savings to pledge.');
    return save({ guarantors: [...(l.guarantors || []), { mem: g.id, name: g.name, no: g.no, amt, status: 'pending' }], status: 'applied' }), { ok: true };
  }
  if (act === 'guar-reply') {
    need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee.'); if (!pre) bad('This loan is past the guarantor stage.');
    const gs = (l.guarantors || []).map((g) => (g.mem === str(b.gmem, 40) ? (b.accept === true ? (() => { const fg = finOf(c, c.by[g.mem], asat, cfg); if (g.amt > fg.free + 0.004) bad('The guarantor no longer has ' + g.amt + ' of free savings.'); return { ...g, status: 'accepted', day: asat, by: nameOf(w), note: str(b.note, 100) }; })() : { ...g, status: 'declined', day: asat, by: nameOf(w), note: str(b.note, 100) }) : g));
    return save({ guarantors: gs, status: 'applied' }), { ok: true };
  }
  if (act === 'guar-del') { need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee.'); if (!pre) bad('Not now.'); return save({ guarantors: (l.guarantors || []).filter((g) => g.mem !== str(b.gmem, 40)), status: 'applied' }), { ok: true }; }
  if (act === 'sec-add') {
    need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee.'); if (!pre) bad('Securities can be added only before approval.');
    const kind = str(b.kind, 30), desc = str(b.desc, 120), value = money(b.value); if (desc.length < 3) bad('Describe the security, for example Land title LR 1234.'); if ((l.securities || []).length >= 8) bad('At most 8 securities.');
    return save({ securities: [...(l.securities || []), { id: rnd(4), kind, desc, value, ref: str(b.ref, 40), day: asat }], status: 'applied' }), { ok: true };
  }
  if (act === 'sec-del') { need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee.'); if (!pre) bad('Not now.'); return save({ securities: (l.securities || []).filter((s) => s.id !== str(b.sid, 20)), status: 'applied' }), { ok: true }; }
  if (act === 'assess') {
    need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee assesses.'); if (!pre) bad('This loan is already ' + l.status + '.');
    const a = assess(c, cfg, l, m, asat, Math.max(0, r2(Number(b.income) || l.income || 0))); a.note = str(b.note, 300); a.by = nameOf(w); a.day = asat;
    const ok = b.amtOk != null && b.amtOk !== '' ? money(b.amtOk) : a.recAmt; if (ok > l.amt + 0.004) bad('The amount to approve cannot be above the amount asked.'); if (cfg.coverReq && l.kind !== 'advance' && ok > a.cover.total + 0.004) bad('Cover is only ' + a.cover.total + '. Reduce the amount or add guarantors and securities.');
    return save({ assessment: a, amtOk: ok, income: a.income, status: 'assessed', approvals: [] }), { ok: true, assessment: a };
  }
  if (act === 'approve') {
    need(isCommittee(w) || isOfficer(w), 'Only the committee approves.'); if (l.status !== 'assessed') bad('Assess the application first.');
    const who = w.id || 'dev'; if ((l.approvals || []).some((x) => x.by === who)) bad('You have already given your decision on this loan.');
    if (m.staff && m.staff === who) bad('You cannot approve your own loan.');
    const dec = b.dec === 'reject' ? 'reject' : 'approve', note = str(b.note, 200); if (dec === 'reject' && note.length < 3) bad('Write the reason for declining.');
    const ap = [...(l.approvals || []), { by: who, name: nameOf(w), dec, note, day: asat, at: Date.now() }], need2 = l.kind === 'advance' ? 1 : cfg.approvals;
    const st = dec === 'reject' ? 'rejected' : ap.filter((x) => x.dec === 'approve').length >= need2 ? 'approved' : 'assessed';
    return save({ approvals: ap, status: st, decided: st === 'assessed' ? '' : asat }), { ok: true, status: st };
  }
  if (act === 'cancel') { need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee.'); if (!['applied', 'assessed', 'approved'].includes(l.status)) bad('This loan cannot be cancelled now.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.'); return save({ status: 'rejected', cancelWhy: why }), { ok: true }; }
  if (act === 'disburse') {
    need(isOfficer(w), 'Only the treasurer disburses.'); if (l.status !== 'approved') bad('Only an approved loan is disbursed.');
    const day = DAY.test(String(b.day || '')) ? b.day : asat; if (day > asat) bad('The date cannot be in the future.');
    const toW = b.to === 'wallet', via = toW ? 'wallet' : VIAS.includes(b.via) ? b.via : 'mpesa', ref = toW ? '' : str(b.ref, 40).toUpperCase().replace(/\s+/g, ''), queue = !toW && b.queue === true;
    if (!queue && !toW && via !== 'cash' && ref.length < 6) bad('Type the ' + (via === 'mpesa' ? 'M-Pesa code' : 'reference') + ', or choose “Add to the payout file”.');
    const f = finOf(c, m, asat, cfg); if (f.loanDue > 0) bad('This member has overdue loan instalments.');
    const a = assess(c, cfg, { ...l, amt: l.amtOk }, m, asat, l.income); if (cfg.coverReq && l.kind !== 'advance' && a.cover.total < l.amtOk - 0.004) bad('Cover has dropped to ' + a.cover.total + ' since approval (guarantor savings or securities changed).');
    const prod = l.kind === 'advance' ? { rate: cfg.advRate * 12, method: 'flat' } : cfg.products.find((p) => p.id === l.product) || cfg.products[0];
    const fee = r2(l.amtOk * (cfg.procFee + cfg.insPct) / 100), net = r2(l.amtOk - fee), cash = cashPos(c);
    if (!queue && !toW && net > cash.ch[via] + 0.004) bad('The ' + via + ' balance is only ' + cash.ch[via] + ', which is not enough to pay ' + net + '.');
    if (net > cash.available + 0.004) bad('The fund has only ' + cash.available + ' available (cash, M-Pesa and bank, less payouts waiting). Disbursing ' + net + ' would overdraw it.');
    const sched = schedule({ principal: l.amtOk, months: l.months, rate: prod.rate, method: prod.method, start: day });
    const wid = 'w_' + rnd(6), wd = { t: 'w', kind: 'loan', mem: m.id, memName: m.name, memNo: m.no, loan: l.id, amt: net, to: destOf(b.dest) || m.pay, via: queue ? '' : via, ref: queue ? '' : ref, day, at: Date.now(), status: queue ? 'pending' : 'paid', by: nameOf(w), label: l.no, ...(toW ? { internal: true } : {}) };
    const stm = [insStmt(env, wid, wd), put(env, l.id, { ...l, status: 'disbursed', disb: { day, via, ref, fee, net, w: wid, by: nameOf(w) }, rate: prod.rate, method: prod.method, sched, start: day, principal: l.amtOk }), bump(env, 'cm')];
    if (toW) stm.unshift(insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: 'wallet', day, amt: net, kind: 'loan', month: '', loan: l.id }));
    if (!queue && ref) stm.unshift(insStmt(env, 'rf_out_' + via + '_' + ref, { t: 'rf', w: wid }));
    try { await env.DB.batch(stm); } catch (e) { bad('That reference has already been used for another payout.'); } return { ok: true, net, fee };
  }
  if (act === 'writeoff') { need(isOfficer(w), 'Only the treasurer writes off.'); if (!isOpen(l)) bad('Only an open loan is written off.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.'); return save({ status: 'writtenoff', woWhy: why, woDay: asat, woBy: nameOf(w), woBal: loanStand(c, l, asat, cfg).balance }), { ok: true }; }
  bad('Unknown action.');
}

/* ---------- special savings, fines, payouts, expenses ---------- */
function cashPos(c) {
  const ch = { cash: 0, mpesa: 0, bank: 0, cheque: 0 }; c.pay.filter(live).forEach((p) => (ch[p.via] = r2((ch[p.via] || 0) + p.amt)));
  c.w.filter((x) => x.status === 'paid' && !x.internal).forEach((x) => (ch[x.via] = r2((ch[x.via] || 0) - x.amt)));
  c.x.forEach((x) => { if (x.kind === 'expense') ch[x.via] = r2((ch[x.via] || 0) - x.amt); else { ch[x.from] = r2((ch[x.from] || 0) - x.amt); ch[x.to] = r2((ch[x.to] || 0) + x.amt); } });
  const reserved = r2(c.w.filter((x) => x.status === 'pending').reduce((a, x) => a + x.amt, 0)), total = r2(Object.values(ch).reduce((a, x) => a + x, 0));
  return { ch, reserved, total, available: r2(total - reserved) };
}
async function payoutCreate(env, c, cfg, m, kind, amt, asat, label, extra) {
  const wid = 'w_' + rnd(6), wd = { t: 'w', kind, mem: m.id, memName: m.name, memNo: m.no, amt, to: m.pay, via: '', ref: '', day: asat, at: Date.now(), status: 'pending', label, ...extra };
  return [insStmt(env, wid, wd)];
}
async function memberAct(env, act, b, w, internal) {
  need(isOfficer(w), 'Only the treasurer does this.');
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env), m = c.by[str(b.mem, 40)]; if (!m || m.t !== 'm') fail('not_found', 'Member not found.');
  if ((act === 'exit' || act === 'transfer') && finOf(c, m, asat, cfg).shareN > 0.004) bad('The member still holds shares. Refund or transfer them first (Back office, Shares).');
  if (act === 'withdraw') {
    if (!cfg.allowWithdraw) bad('Withdrawing savings is switched off in Setup.'); if (m.status !== 'active') bad('This member is not active.');
    const amt = money(b.amt), f = finOf(c, m, asat, cfg); if (cfg.wdApprove > 0 && amt > cfg.wdApprove && !(internal && internal.approved)) bad('A withdrawal above KES ' + cfg.wdApprove + ' needs the manager’s approval. Send it as a request (Back office, Requests).'); if (amt > f.free + 0.004) bad('The member can withdraw at most ' + f.free + ' (savings less loans, guarantees and the minimum kept).');
    const stm = await payoutCreate(env, c, cfg, m, 'withdraw', amt, asat, 'Savings withdrawal', { by: nameOf(w) }); stm.push(insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: 'main', day: asat, amt: -amt, kind: 'withdraw', month: '' }), bump(env, 'cm')); await env.DB.batch(stm); return { ok: true };
  }
  if (act === 'exit') {
    if (m.status !== 'active') bad('This member is not active.'); if (c.loans.some((l) => l.mem === m.id && ['approved', 'disbursed', 'applied', 'assessed'].includes(l.status))) bad('Clear or cancel the member’s loans first.');
    if (locksOf(c, m.id) > 0) bad('This member guarantees a loan that is still running. Replace the guarantor first.');
    const f = finOf(c, m, asat, cfg), net = r2(f.save + f.wallet + f.special - f.chOwed - f.contribLate), why = str(b.reason, 160); if (why.length < 3) bad('Write the reason for leaving.');
    if (net < 0) bad('The member owes ' + r2(-net) + ' more than the savings held (fines, late contributions). Collect or waive it first.');
    const stm = [];
    c.sv.filter((s) => s.mem === m.id).reduce((a, s) => { a[s.acct] = r2((a[s.acct] || 0) + s.amt); return a; }, {}) && Object.entries(c.sv.filter((s) => s.mem === m.id).reduce((a, s) => { a[s.acct] = r2((a[s.acct] || 0) + s.amt); return a; }, {})).forEach(([ac, v]) => { if (v > 0) stm.push(insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: ac, day: asat, amt: -v, kind: 'exit', month: '' })); });
    const kind = ['left', 'deceased', 'expelled', 'other'].includes(b.kind) ? b.kind : 'left', toBen = b.toBen === true; let paidTo = [];
    if (toBen) { if (!(m.ben || []).length) bad('This member has no beneficiaries recorded. Add them first, or pay the member.'); }
    if (net > 0 && toBen) {
      let left = net; (m.ben || []).forEach((bn, i, a) => { const amt = i === a.length - 1 ? left : r2(Math.floor(net * bn.pct) / 100); left = r2(left - amt); if (!(amt > 0)) return;
        const wid = 'w_' + rnd(6), to = bn.phone ? { type: 'mpesa', bank: '', name: bn.name, acc: bn.phone } : { type: 'cash', bank: '', name: bn.name, acc: '' };
        stm.push(insStmt(env, wid, { t: 'w', kind: 'benefit', mem: m.id, memName: m.name, memNo: m.no, amt, to, via: '', ref: '', day: asat, at: Date.now(), status: 'pending', label: 'Benefit to ' + bn.name + (bn.rel ? ' (' + bn.rel + ')' : '') + ' from ' + m.name, by: nameOf(w), ben: bn.name, pct: bn.pct })); paidTo.push({ name: bn.name, rel: bn.rel, pct: bn.pct, amt }); });
    } else if (net > 0) stm.push(...(await payoutCreate(env, c, cfg, m, 'exit', net, asat, 'Exit settlement', { by: nameOf(w) })));
    stm.push(put(env, m.id, { ...m, status: 'exited', exited: asat, exitWhy: why, exitNet: net, exitKind: kind, exitBen: paidTo }), bump(env, 'cm')); await env.DB.batch(stm); return { ok: true, net, beneficiaries: paidTo };
  }
  if (act === 'transfer') {
    if (m.status !== 'active') bad('This member is not active.'); const to = c.by[str(b.to, 40)]; if (!to || to.t !== 'm' || to.status !== 'active' || to.id === m.id) bad('Choose another active member to take over. Register the beneficiary first if they are not a member yet.');
    if (c.loans.some((l) => l.mem === m.id && ['approved', 'disbursed', 'applied', 'assessed'].includes(l.status))) bad('Clear or cancel the member’s loans first.'); if (locksOf(c, m.id) > 0) bad('This member guarantees a loan that is still running. Replace the guarantor first.');
    const f = finOf(c, m, asat, cfg), why = str(b.reason, 160); if (why.length < 3) bad('Write the reason for the transfer.'); if (f.chOwed > 0.004 || f.contribOwed > 0.004) bad('Collect or waive the member’s fines and contributions first.');
    const stm = [], per = c.sv.filter((q) => q.mem === m.id).reduce((a, q) => { a[q.acct] = r2((a[q.acct] || 0) + q.amt); return a; }, {}); let moved = 0;
    Object.entries(per).forEach(([ac, v]) => { if (v > 0.004) { moved = r2(moved + v); stm.push(insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: ac, day: asat, amt: -v, kind: 'transfer-out', month: '', to: to.id })); } });
    if (moved > 0) stm.push(insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: to.id, acct: 'main', day: asat, amt: moved, kind: 'transfer-in', month: '', from: m.id }));
    stm.push(put(env, m.id, { ...m, status: 'exited', exited: asat, exitWhy: why, exitNet: 0, exitKind: 'transferred', transferTo: to.id, transferToName: to.name, transferred: moved }), bump(env, 'cm')); await env.DB.batch(stm); return { ok: true, moved, to: to.name };
  }
  if (act === 'status') { if (!['active', 'suspended'].includes(b.status) || m.status === 'exited') bad('Not allowed.'); await env.DB.batch([put(env, m.id, { ...m, status: b.status }), bump(env, 'cm')]); return { ok: true }; }
  if (act === 'ben') {
    const list = (Array.isArray(b.list) ? b.list : []).slice(0, 8).map((x) => ({ name: str(x.name, 80), rel: str(x.rel, 30), pct: Math.round(Number(x.pct) * 100) / 100, phone: phone(x.phone), idno: str(x.idno, 20), dob: DAY.test(String(x.dob || '')) ? x.dob : '' })).filter((x) => x.name.length >= 3);
    if (list.some((x) => !(x.pct > 0 && x.pct <= 100))) bad('Each beneficiary needs a share between 1 and 100.'); if (list.length && Math.abs(list.reduce((a, x) => a + x.pct, 0) - 100) > 0.01) bad('The shares must add up to exactly 100%.');
    await env.DB.batch([put(env, m.id, { ...m, ben: list, benDay: asat }), bump(env, 'cm')]); return { ok: true };
  }
  if (act === 'sa-open') {
    const name = str(b.name, 60); if (name.length < 3) bad('Name the account, for example School fees or Land.'); const id = 'sa_' + rnd(5);
    const rt = b.rate === '' || b.rate == null ? null : Math.max(0, Math.min(100, Number(b.rate) || 0));
    await env.DB.batch([insStmt(env, id, { t: 'sa', mem: m.id, name, target: Math.max(0, r2(Number(b.target) || 0)), monthly: Math.max(0, r2(Number(b.monthly) || 0)), rate: rt, lock: DAY.test(String(b.lock || '')) ? b.lock : '', status: 'open', day: asat }), bump(env, 'cm')]); return { ok: true, id };
  }
  if (act === 'sa-out') {
    const a = c.sa.find((x) => x.id === str(b.sa, 40) && x.mem === m.id && x.status === 'open'); if (!a) bad('That account is not open.'); if (a.lock && a.lock > asat) bad('This account is locked until ' + a.lock + '.');
    const have = bal(c, m.id, a.id), amt = b.all === true ? have : money(b.amt); if (!(amt > 0) || amt > have + 0.004) bad('The account holds ' + have + '.');
    const stm = await payoutCreate(env, c, cfg, m, 'special', amt, asat, a.name, { by: nameOf(w) }); stm.push(insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: a.id, day: asat, amt: -amt, kind: 'withdraw', month: '' }));
    if (b.close === true && amt >= have - 0.004) stm.push(put(env, a.id, { ...a, status: 'closed', closed: asat })); stm.push(bump(env, 'cm')); await env.DB.batch(stm); return { ok: true };
  }
  if (act === 'charge') {
    const kind = ['fine', 'fee', 'penalty', 'other'].includes(b.kind) ? b.kind : 'fine', why = str(b.why, 120); if (why.length < 3) bad('Write what the charge is for, for example Absent from meeting.');
    await env.DB.batch([insStmt(env, 'ch_' + rnd(6), { t: 'ch', mem: m.id, kind, amt: money(b.amt, 10000000), paid: 0, why, day: asat, at: Date.now(), status: 'ok', by: nameOf(w) }), bump(env, 'cm')]); return { ok: true };
  }
  bad('Unknown action.');
}
async function chargeAct(env, b, w) {
  need(isOfficer(w), 'Only the treasurer waives a charge.');
  const q = await get(env, str(b.id, 40)); if (!q || q.t !== 'ch' || q.status !== 'ok') fail('not_found', 'Charge not found.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason for waiving.');
  const owed = r2(q.amt - q.paid); if (owed <= 0) bad('This charge is already paid.');
  await env.DB.batch([put(env, q.id, { ...q, amt: q.paid, waived: owed, waiveWhy: why, waiveBy: nameOf(w), status: q.paid > 0 ? 'ok' : 'void' }), bump(env, 'cm')]); return { ok: true };
}
async function payoutAct(env, b, w) {
  need(isOfficer(w), 'Only the treasurer records payouts.');
  const x = await get(env, str(b.id, 40)); if (!x || x.t !== 'w' || x.status !== 'pending') bad('This payout is not waiting.');
  const via = VIAS.includes(b.via) ? b.via : 'mpesa', ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, ''); if (via !== 'cash' && ref.length < 6) bad('Type the transaction code or reference.');
  const c = await load(env); if (cashPos(c).ch[via] < x.amt - 0.004 && b.force !== true) bad('The ' + via + ' balance is only ' + cashPos(c).ch[via] + '.');
  try { await env.DB.batch([insStmt(env, 'rf_out_' + via + '_' + (ref || rnd(4)), { t: 'rf', w: x.id }), put(env, x.id, { ...x, status: 'paid', via, ref, paidDay: await today(env), paidBy: nameOf(w) }), bump(env, 'cm')]); } catch (e) { bad('That reference has already been used for another payout.'); } return { ok: true };
}
async function expenseAdd(env, b, w) {
  need(isOfficer(w), 'Only the treasurer records expenses and bank transfers.');
  const asat = await today(env), day = DAY.test(String(b.day || '')) ? b.day : asat; if (day > asat) bad('The date cannot be in the future.'); if (((await cfgOf(env)).closedTo || '') >= day) bad('That date is in a closed period. Use today’s date.');
  const c = await load(env), pos = cashPos(c);
  if (b.kind === 'bank') {
    const from = VIAS.includes(b.from) ? b.from : '', to = VIAS.includes(b.to) ? b.to : ''; if (!from || !to || from === to) bad('Choose two different accounts.'); const amt = money(b.amt); if (amt > pos.ch[from] + 0.004) bad('The ' + from + ' balance is only ' + pos.ch[from] + '.');
    await env.DB.batch([insStmt(env, 'x_' + rnd(6), { t: 'x', kind: 'bank', from, to, amt, day, ref: str(b.ref, 40), note: str(b.note, 120), at: Date.now(), by: nameOf(w) }), bump(env, 'cm')]); return { ok: true };
  }
  const via = VIAS.includes(b.via) ? b.via : 'cash', amt = money(b.amt), cat = str(b.cat, 40) || 'General'; if (amt > pos.ch[via] + 0.004) bad('The ' + via + ' balance is only ' + pos.ch[via] + '.');
  const note = str(b.note, 120); if (note.length < 3) bad('Write what it was for.');
  await env.DB.batch([insStmt(env, 'x_' + rnd(6), { t: 'x', kind: 'expense', cat, via, amt, day, ref: str(b.ref, 40), note, at: Date.now(), by: nameOf(w) }), bump(env, 'cm')]); return { ok: true };
}
async function voidDoc(env, b, w) {
  need(isOfficer(w), 'Only the treasurer reverses this.'); const x = await get(env, str(b.id, 40)); if (!x || !['x'].includes(x.t) || x.status === 'void') fail('not_found', 'Record not found.');
  const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.'); await env.DB.batch([put(env, x.id, { ...x, status: 'void', voidWhy: why, voidBy: nameOf(w) }), bump(env, 'cm')]); return { ok: true };
}

/* ---------- M-Pesa ---------- */
const tokOk = (a, b) => { a = String(a || ''); b = String(b || ''); if (!a || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function findMember(c, ref, ph) {
  const r = norm(ref); let m = c.mem.filter((x) => x.status !== 'exited' && (norm(x.no) === r || (/^\d{1,5}$/.test(r) && norm(x.no) === 'M' + r.padStart(3, '0'))));
  if (m.length === 1) return m[0]; const p = phone(ph); if (p) { m = c.mem.filter((x) => x.status !== 'exited' && x.phone === p); if (m.length === 1) return m[0]; } return null;
}
export async function c2bConfirm(env, body) {
  const cfg = await cfgOf(env), code = norm(body.TransID), amt = r2(Number(body.TransAmount)); if (code.length < 8 || !(amt > 0)) return { ResultCode: 'C2B00012', ResultDesc: 'Rejected' };
  const asat = await today(env), who = { id: '', staff: { name: 'M-Pesa' } };
  if (await env.DB.prepare('SELECT 1 x FROM docs WHERE tn=? AND path=?').bind(env.T, 'cm/rf_mpesa_' + code).first()) return { ResultCode: 0, ResultDesc: 'Accepted' };
  const c = await load(env), m = findMember(c, body.BillRefNumber, body.MSISDN), nm = str([body.FirstName, body.MiddleName, body.LastName].filter(Boolean).join(' '), 60);
  if (m && m.status === 'active') { try { await receive(env, c, cfg, { mem: m.id, amt, via: 'mpesa', ref: code, day: asat, src: 'mpesa', byName: 'M-Pesa', note: 'Paybill ' + str(body.BillRefNumber, 20) }, who); return { ResultCode: 0, ResultDesc: 'Accepted' }; } catch (e) { /* falls through to the unmatched queue */ } }
  try { await env.DB.batch([insStmt(env, 'rf_mpesa_' + code, { t: 'rf', u: 1 }), insStmt(env, 'u_' + code, { t: 'u', code, amt, name: nm, acct: str(body.BillRefNumber, 30), phone: str(body.MSISDN, 20), day: asat, at: Date.now(), status: 'open' }), bump(env, 'cm')]); } catch (e) { /* already queued */ }
  return { ResultCode: 0, ResultDesc: 'Accepted' };
}
async function darajaToken(env) {
  const base = env.MPESA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
  const r = await fetch(base + '/oauth/v1/generate?grant_type=client_credentials', { headers: { authorization: 'Basic ' + btoa(env.MPESA_CONSUMER_KEY + ':' + env.MPESA_CONSUMER_SECRET) } }); if (!r.ok) bad('M-Pesa refused the credentials (' + r.status + '). Check the Cloudflare secrets.');
  return { base, token: (await r.json()).access_token };
}
async function stkPush(env, b, w, origin) {
  need(isOfficer(w), 'Only the treasurer requests payments.');
  if (!(env.MPESA_CONSUMER_KEY && env.MPESA_CONSUMER_SECRET && env.MPESA_PASSKEY && env.MPESA_SHORTCODE)) bad('M-Pesa prompts are not set up. The provider must add the M-Pesa keys as Cloudflare secrets.');
  const cfg = await cfgOf(env), c = await load(env), m = c.by[str(b.mem, 40)]; if (!m || m.status !== 'active') bad('Choose an active member.'); const ph = phone(b.phone || m.phone); if (!ph) bad('This member has no valid M-Pesa phone number.'); const amt = Math.round(money(b.amt, 250000));
  if (!cfg.c2bToken) bad('Create the payment link key in Setup first.');
  const { base, token } = await darajaToken(env), ts = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const r = await fetch(base + '/mpesa/stkpush/v1/processrequest', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ BusinessShortCode: env.MPESA_SHORTCODE, Password: btoa(env.MPESA_SHORTCODE + env.MPESA_PASSKEY + ts), Timestamp: ts, TransactionType: 'CustomerPayBillOnline', Amount: amt, PartyA: ph, PartyB: env.MPESA_SHORTCODE, PhoneNumber: ph, CallBackURL: origin + '/api/chama/stk/' + env.T + '/' + cfg.c2bToken, AccountReference: m.no, TransactionDesc: 'Chama contribution' }) });
  const j = await r.json().catch(() => ({})); if (!r.ok || j.ResponseCode !== '0') bad('M-Pesa did not accept the request: ' + str(j.errorMessage || j.ResponseDescription || r.status, 120));
  await env.DB.batch([insStmt(env, 'sr_' + norm(j.CheckoutRequestID), { t: 'sr', mem: m.id, amt, target: str(b.target, 40) || 'auto', at: Date.now() }), bump(env, 'cm')]); return { ok: true, note: 'The prompt was sent to ' + ph + '. The payment appears automatically once the member enters the PIN.' };
}
export async function stkCallback(env, body) {
  const cb = (body && body.Body && body.Body.stkCallback) || {}, id = norm(cb.CheckoutRequestID), req = id ? await get(env, 'sr_' + id) : null; if (!req || cb.ResultCode !== 0) return { ResultCode: 0, ResultDesc: 'Accepted' };
  const items = (cb.CallbackMetadata && cb.CallbackMetadata.Item) || [], val = (n) => (items.find((i) => i.Name === n) || {}).Value, code = norm(val('MpesaReceiptNumber')), amt = r2(Number(val('Amount')));
  if (!code || !(amt > 0) || (await env.DB.prepare('SELECT 1 x FROM docs WHERE tn=? AND path=?').bind(env.T, 'cm/rf_mpesa_' + code).first())) return { ResultCode: 0, ResultDesc: 'Accepted' };
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env);
  try { await receive(env, c, cfg, { mem: req.mem, amt, via: 'mpesa', ref: code, day: asat, target: req.target, src: 'mpesa', byName: 'M-Pesa prompt' }, { id: '', staff: { name: 'M-Pesa' } }); } catch (e) { await env.DB.batch([insStmt(env, 'rf_mpesa_' + code, { t: 'rf', u: 1 }), insStmt(env, 'u_' + code, { t: 'u', code, amt, name: '', acct: '', phone: '', day: asat, at: Date.now(), status: 'open' }), bump(env, 'cm')]).catch(() => 0); }
  return { ResultCode: 0, ResultDesc: 'Accepted' };
}
async function matchU(env, b, w) {
  need(isOfficer(w), 'Only the treasurer matches payments.');
  const u = await get(env, str(b.id, 40)); if (!u || u.t !== 'u' || u.status !== 'open') bad('This payment is already matched.');
  const cfg = await cfgOf(env), c = await load(env), m = c.by[str(b.mem, 40)]; if (!m || m.status !== 'active') bad('Choose an active member.');
  const p = await receive(env, { ...c }, cfg, { mem: m.id, amt: u.amt, via: u.via === 'bank' ? 'bank' : 'mpesa', ref: 'U' + u.code, day: u.day, target: b.target || 'auto', src: u.via === 'bank' ? 'bank' : 'mpesa', byName: (u.via === 'bank' ? 'Bank' : 'M-Pesa') + ' (matched by ' + nameOf(w) + ')', note: 'Code ' + u.code, after: [put(env, u.id, { ...u, status: 'matched', mem: m.id, pay: '' })] }, w);
  return { ok: true, no: p.no };
}

/* ---------- statement and reports ---------- */
async function statement(env, b, who) {
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env), m = c.by[str(b.mem, 40)]; if (!m) fail('not_found', 'Member not found.');
  const f = finOf(c, m, asat, cfg), sv = c.sv.filter((s) => s.mem === m.id).sort((a, x) => a.day.localeCompare(x.day) || (a.at || 0) - (x.at || 0));
  return { member: m, fin: f, asat, shares: c.shl.filter((q) => q.mem === m.id).sort((a, x) => a.day.localeCompare(x.day)), cfg: { regFee: cfg.regFee, contrib: cfg.contrib, saveRate: cfg.saveRate, shPrice: cfg.shPrice }, savings: sv.filter((s) => s.acct === 'main'), special: c.sa.filter((a) => a.mem === m.id).map((a) => ({ ...a, bal: bal(c, m.id, a.id) })), dues: c.due.filter((d) => d.mem === m.id).sort((a, x) => x.month.localeCompare(a.month)).slice(0, 60), charges: c.chAll.filter((q) => q.mem === m.id).sort((a, x) => x.day.localeCompare(a.day)).slice(0, 100), pays: c.pay.filter((p) => p.mem === m.id).sort((a, x) => (x.at || 0) - (a.at || 0)).slice(0, 200), loans: c.loans.filter((l) => l.mem === m.id).sort((a, x) => (x.at || 0) - (a.at || 0)).map((l) => ({ ...l, stand: l.sched ? (() => { const s = loanStand(c, l, asat, cfg); return { rows: s.rows, balance: s.balance, dueNow: s.dueNow, prinLeft: s.prinLeft, intLeft: s.intLeft, daysLate: s.daysLate }; })() : null })), guaranteeing: c.loans.filter((l) => ['approved', 'disbursed'].includes(l.status) && (l.guarantors || []).some((g) => g.mem === m.id && g.status === 'accepted')).map((l) => ({ no: l.no, who: l.memName, amt: (l.guarantors.find((g) => g.mem === m.id) || {}).amt, status: l.status })) };
}
const between = (f, t) => [DAY.test(String(f)) ? f : '0000-00-00', DAY.test(String(t)) ? t : '9999-99-99'];
async function report(env, b, w) {
  if (String(b.id || '').startsWith('sc_')) return saccoReport(env, b);
  const id = String(b.id || ''), [f, t] = between(b.from, b.to), cfg = await cfgOf(env), c = await load(env), asat = await today(env), mn = (i) => (c.by[i] || {}).name || '', no = (i) => (c.by[i] || {}).no || '';
  const act = c.mem.filter((m) => m.status !== 'exited');
  if (id === 'cm_members') return { cols: ['No', 'Name', 'ID no', 'Phone', 'Joined', 'Status', '#Monthly contribution', '#Savings', '#Loan balance', 'Payout'], rows: c.mem.sort((a, x) => a.no.localeCompare(x.no)).map((m) => { const q = finOf(c, m, asat, cfg); return [m.no, m.name, m.idno, m.phone, m.joined, m.status, m.contrib != null ? m.contrib : cfg.contrib, q.save, q.loanBal, m.pay.type + ' ' + m.pay.acc]; }) };
  if (id === 'cm_savings') return { cols: ['No', 'Name', '#Contributions', '#Other deposits', '#Interest', '#Withdrawn', '#Savings balance', '#Special savings', '#Locked as guarantee'], rows: act.map((m) => { const s = c.sv.filter((x) => x.mem === m.id && x.acct === 'main'), sum = (k) => r2(s.filter((x) => x.kind === k).reduce((a, x) => a + x.amt, 0)); return [m.no, m.name, sum('contrib'), sum('deposit'), sum('interest'), r2(-s.filter((x) => x.amt < 0).reduce((a, x) => a + x.amt, 0)), bal(c, m.id), finOf(c, m, asat, cfg).special, locksOf(c, m.id)]; }) };
  if (id === 'cm_arrears') return { cols: ['No', 'Name', 'Phone', '#Months behind', '#Contributions owed', '#Late (past grace)', '#Fines owed', '#Registration owed', '#Loan instalments due'], rows: act.map((m) => ({ m, q: finOf(c, m, asat, cfg) })).filter((x) => x.q.contribOwed + x.q.chOwed + x.q.regOwed + x.q.loanDue > 0).map((x) => [x.m.no, x.m.name, x.m.phone, x.q.months, x.q.contribOwed, x.q.contribLate, x.q.chOwed, x.q.regOwed, x.q.loanDue]) };
  if (id === 'cm_contrib') { const mons = {}; c.due.forEach((d) => { mons[d.month] = mons[d.month] || { n: 0, e: 0, p: 0 }; mons[d.month].n++; mons[d.month].e += d.amt; mons[d.month].p += d.paid; }); return { cols: ['Month', '#Members', '#Expected', '#Collected', '#Outstanding', '#% collected'], rows: Object.keys(mons).sort().reverse().map((k) => [k, mons[k].n, r2(mons[k].e), r2(mons[k].p), r2(mons[k].e - mons[k].p), mons[k].e ? Math.round(mons[k].p / mons[k].e * 100) : 0]) }; }
  if (id === 'cm_interest') { const rs = {}; c.sv.filter((s) => s.kind === 'interest').forEach((s) => { const k = s.month + '|' + (s.acct === 'main' ? 'Savings' : 'Special savings'); rs[k] = rs[k] || { n: 0, a: 0 }; rs[k].n++; rs[k].a += s.amt; }); return { cols: ['Month', 'Account', '#Members credited', '#Interest credited'], rows: Object.keys(rs).sort().reverse().map((k) => [k.split('|')[0], k.split('|')[1], rs[k].n, r2(rs[k].a)]) }; }
  if (id === 'cm_loans') return { cols: ['Loan no', 'Member', 'Type', '#Amount', 'Months', '#Rate %', 'Applied', 'Status', 'Disbursed', '#Balance', '#Due now'], rows: c.loans.filter((l) => l.day >= f && l.day <= t).sort((a, x) => (x.at || 0) - (a.at || 0)).map((l) => { const s = l.sched ? loanStand(c, l, asat, cfg) : null; return [l.no, l.memNo + ' ' + l.memName, l.prodName, l.principal || l.amt, l.months, l.rate != null ? l.rate : '', l.day, l.status, l.disb ? l.disb.day : '', s && isOpen(l) ? s.balance : 0, s && isOpen(l) ? s.dueNow : 0]; }) };
  if (id === 'cm_par') { const rs = c.loans.filter(isOpen).map((l) => ({ l, s: loanStand(c, l, asat, cfg) })); const tot = rs.reduce((a, x) => a + x.s.prinLeft, 0), bk = {}; rs.forEach((x) => { const k = aging(x.s.daysLate); bk[k] = bk[k] || { n: 0, p: 0, d: 0 }; bk[k].n++; bk[k].p += x.s.prinLeft; bk[k].d += x.s.dueNow; });
    return { cols: ['Age of arrears', '#Loans', '#Principal outstanding', '#Overdue now', '#% of portfolio'], rows: ['Current', '1-30 days', '31-60 days', '61-90 days', 'Over 90 days'].filter((k) => bk[k]).map((k) => [k, bk[k].n, r2(bk[k].p), r2(bk[k].d), tot ? Math.round(bk[k].p / tot * 100) : 0]).concat([['Total', rs.length, r2(tot), r2(rs.reduce((a, x) => a + x.s.dueNow, 0)), 100]]) }; }
  if (id === 'cm_late') return { cols: ['Loan no', 'Member', 'Phone', '#Overdue', 'Days late', 'Oldest due', '#Balance', 'Guarantors'], rows: c.loans.filter(isOpen).map((l) => ({ l, s: loanStand(c, l, asat, cfg) })).filter((x) => x.s.dueNow > 0).sort((a, x) => x.s.daysLate - a.s.daysLate).map((x) => [x.l.no, x.l.memNo + ' ' + x.l.memName, (c.by[x.l.mem] || {}).phone || '', x.s.dueNow, x.s.daysLate, x.s.oldestDue, x.s.balance, (x.l.guarantors || []).filter((g) => g.status === 'accepted').map((g) => g.name).join('; ')]) };
  if (id === 'cm_guar') return { cols: ['Guarantor', 'Loan no', 'Borrower', '#Pledged', 'Loan status', '#Loan balance'], rows: c.loans.filter((l) => ['approved', 'disbursed'].includes(l.status)).flatMap((l) => (l.guarantors || []).filter((g) => g.status === 'accepted').map((g) => [g.no + ' ' + g.name, l.no, l.memName, g.amt, l.status, isOpen(l) ? loanStand(c, l, asat, cfg).balance : l.amtOk])) };
  if (id === 'cm_secur') return { cols: ['Loan no', 'Borrower', 'Security', 'Description', 'Reference', '#Value', 'Loan status'], rows: c.loans.filter((l) => (l.securities || []).length && ['approved', 'disbursed', 'cleared', 'writtenoff'].includes(l.status)).flatMap((l) => l.securities.map((s) => [l.no, l.memName, s.kind, s.desc, s.ref, s.value, l.status === 'cleared' ? 'Cleared (release)' : l.status])) };
  if (id === 'cm_fines') return { cols: ['Date', 'Member', 'Kind', 'Reason', '#Amount', '#Paid', '#Waived', '#Owed', 'Charged by'], rows: c.chAll.filter((q) => q.day >= f && q.day <= t).sort((a, x) => x.day.localeCompare(a.day)).map((q) => [q.day, no(q.mem) + ' ' + mn(q.mem), q.kind, q.why, r2(q.amt + (q.waived || 0)), q.paid, q.waived || 0, q.status === 'ok' ? r2(q.amt - q.paid) : 0, q.by]) };
  if (id === 'cm_cash') return { cols: ['Date', 'Receipt', 'Member', 'Paid by', '#Amount', 'Ref', 'Shared out', 'Status'], rows: c.pay.filter((p) => p.day >= f && p.day <= t).sort((a, x) => (x.at || 0) - (a.at || 0)).map((p) => [p.day, p.no, p.memNo + ' ' + p.memName, p.via, p.amt, p.ref, (p.alloc || []).map((a) => a.label + ' ' + a.amt).join('; '), p.status === 'void' ? 'Reversed' : 'OK']) };
  if (id === 'cm_payout') return { cols: ['Date', 'Member', 'Kind', 'For', '#Amount', 'To', 'Status', 'Ref'], rows: c.w.filter((x) => x.day >= f && x.day <= t).sort((a, x) => (x.at || 0) - (a.at || 0)).map((x) => [x.day, x.memNo + ' ' + x.memName, x.kind, x.label, x.amt, (x.to || {}).type + ' ' + ((x.to || {}).acc || ''), x.status === 'paid' ? 'Paid' : 'Waiting', x.ref || '']) };
  if (id === 'cm_unalloc') return { cols: ['Date', 'M-Pesa code', 'Name', 'Account typed', 'Phone', '#Amount', 'Status'], rows: (await all(env, 'u')).sort((a, x) => (x.at || 0) - (a.at || 0)).map((u) => [u.day, u.code, u.name, u.acct, u.phone, u.amt, u.status === 'open' ? 'Not matched' : 'Matched to ' + no(u.mem)]) };
  if (id === 'cm_exp') return { cols: ['Date', 'Kind', 'Category', 'Details', 'Paid from', '#Amount', 'Ref'], rows: c.x.filter((x) => x.day >= f && x.day <= t).sort((a, x) => x.day.localeCompare(a.day)).map((x) => [x.day, x.kind === 'bank' ? 'Transfer' : 'Expense', x.cat || '', x.note, x.kind === 'bank' ? x.from + ' to ' + x.to : x.via, x.amt, x.ref || '']) };
  if (id === 'cm_wallets') { const ms = c.mem.map((m) => [m.no, m.name, m.status, bal(c, m.id, 'wallet')]).filter((r) => r[3] !== 0); return { cols: ['No', 'Name', 'Status', '#Wallet balance'], rows: ms, total: ['', 'Total', '', r2(ms.reduce((a, r) => a + r[3], 0))] }; }
  if (id === 'cm_standing') { const rs = (await all(env, 'sx')).filter((x) => x.day >= f && x.day <= t).sort((a, x) => x.day.localeCompare(a.day)); return { cols: ['Date', 'Member', 'To', '#Amount', 'Result', 'Reason'], rows: rs.map((x) => [x.day, x.memName, x.to, x.amt, x.status === 'done' ? 'Done' : 'Failed', x.why || '']) }; }
  if (id === 'cm_tills') { const ts = (await all(env, 'tl')).filter((x) => x.day >= f && x.day <= t).sort((a, x) => x.day.localeCompare(a.day)); return { cols: ['Date', 'Teller', 'Status', '#Float', '#Cash in', '#Cash out', '#Expected', '#Counted', '#Variance', 'Note'], rows: ts.map((x) => { const k = x.status === 'open' ? tillCalc(c, x) : null; return [x.day, x.name, x.status, x.float, k ? k.cin : x.cashIn, k ? k.cout : x.cashOut, k ? k.expected : x.expected, x.counted == null ? '' : x.counted, x.variance == null ? '' : x.variance, x.closeNote || '']; }) }; }
  if (id === 'cm_exits') return { cols: ['No', 'Name', 'Left on', 'Reason kind', 'Reason', '#Savings paid or moved', 'Paid or moved to'], rows: c.mem.filter((m) => m.status === 'exited' && m.exited >= f && m.exited <= t).sort((a, x) => (x.exited || '').localeCompare(a.exited || '')).map((m) => [m.no, m.name, m.exited, m.exitKind || 'left', m.exitWhy || '', m.exitKind === 'transferred' ? m.transferred || 0 : m.exitNet || 0, m.exitKind === 'transferred' ? 'Member ' + (m.transferToName || '') : (m.exitBen && m.exitBen.length ? m.exitBen.map((x) => x.name + ' ' + x.pct + '%').join(', ') : 'Member')]) };
  if (id === 'cm_dividends') { const ds = (await all(env, 'dv')).filter((d) => d.status === 'posted' && d.postedDay >= f && d.postedDay <= t); return { cols: ['Dividend', 'Period', 'No', 'Name', '#Average savings', '#Contributions paid', '#Meetings', '#Dividend', 'Paid as'], rows: ds.flatMap((d) => d.rows.map((r) => [d.title, d.from + ' to ' + d.to, r.no, r.name, r.scores.savings, r.scores.contrib, r.scores.attendance, r.amt, d.mode === 'payout' ? 'Payout' : 'Added to savings'])) }; }
  if (id === 'cm_ben') return { cols: ['Member', 'Beneficiary', 'Relationship', '#Share %', 'Phone', 'ID no', 'Date nominated'], rows: act.flatMap((m) => (m.ben || []).map((x) => [m.no + ' ' + m.name, x.name, x.rel, x.pct, x.phone, x.idno, m.benDay || ''])).concat(act.filter((m) => !(m.ben || []).length).map((m) => [m.no + ' ' + m.name, '(none nominated)', '', '', '', '', ''])) };
  if (id === 'cm_income') {
    const inP = (k) => r2(c.pay.filter((p) => live(p) && p.day >= f && p.day <= t).reduce((a, p) => a + (p.alloc || []).filter((x) => x.k === k).reduce((s, x) => s + x.amt, 0), 0));
    const chg = (kind) => r2(c.ch.filter((q) => q.day >= f && q.day <= t && (kind === 'fine' ? q.kind !== 'penalty' && q.kind !== 'fee' : q.kind === kind)).reduce((a, q) => a + q.paid, 0));
    let li = 0; c.loans.filter((l) => l.sched).forEach((l) => { const ti = l.sched.reduce((a, r) => a + r.int, 0), tp = l.sched.reduce((a, r) => a + r.pay, 0), rs = c.lr.filter((r) => r.loan === l.id && r.day >= f && r.day <= t).reduce((a, r) => a + r.amt, 0); li += tp ? rs * ti / tp : 0; });
    const fees = r2(c.loans.filter((l) => l.disb && l.disb.day >= f && l.disb.day <= t).reduce((a, l) => a + l.disb.fee, 0)), intPaid = r2(c.sv.filter((s) => s.kind === 'interest' && s.day >= f && s.day <= t).reduce((a, s) => a + s.amt, 0)), exp = r2(c.x.filter((x) => x.kind === 'expense' && x.day >= f && x.day <= t).reduce((a, x) => a + x.amt, 0)), wo = r2(c.loans.filter((l) => l.status === 'writtenoff' && l.woDay >= f && l.woDay <= t).reduce((a, l) => a + (l.woBal || 0), 0));
    const inc = [['Registration fees', inP('reg')], ['Loan interest received (estimate)', r2(li)], ['Loan processing fees and insurance', fees], ['Penalties paid', chg('penalty')], ['Fines and other charges paid', chg('fine')]], tin = r2(inc.reduce((a, x) => a + x[1], 0));
    const out = [['Interest credited to member savings', intPaid], ['Expenses', exp], ['Loans written off', wo]], tout = r2(out.reduce((a, x) => a + x[1], 0));
    return { cols: ['Line', '#Amount'], rows: [['INCOME', ''], ...inc, ['Total income', tin], ['EXPENDITURE', ''], ...out, ['Total expenditure', tout], ['SURPLUS / (DEFICIT) for the period', r2(tin - tout)]] };
  }
  if (id === 'cm_meetings') { const ms = (await all(env, 'mt')).filter((m) => m.date >= f && m.date <= t).sort((a, x) => x.date.localeCompare(a.date)); return { cols: ['Date', 'Meeting', 'Kind', '#Members', '#Present', '#Late', '#Apology', '#Absent', 'Quorum', '#Fines charged', 'Status'], rows: ms.map((m) => { const q = m.status === 'closed' ? m.tally : tally(m, act); return [m.date, m.title, m.kind, q.n, q.p, q.l, q.x, q.a, q.quorum ? 'Met (' + q.came + ' of ' + q.need + ')' : 'Not met (' + q.came + ' of ' + q.need + ')', m.fineTotal || 0, m.status]; }) }; }
  if (id === 'cm_attend') { const ms = (await all(env, 'mt')).filter((m) => m.status === 'closed' && m.date >= f && m.date <= t); return { cols: ['No', 'Name', '#Meetings', '#Present', '#Late', '#Apology', '#Absent', '#Attendance %'], rows: act.sort((a, x) => a.no.localeCompare(x.no)).map((x) => { const k = { p: 0, l: 0, x: 0, a: 0 }, mine = ms.filter((m) => !(x.joined && x.joined > m.date)); mine.forEach((m) => { k[(m.marks && m.marks[x.id]) || 'a']++; }); return [x.no, x.name, mine.length, k.p, k.l, k.x, k.a, mine.length ? r2(((k.p + k.l) / mine.length) * 100) : 0]; }) }; }
  if (id === 'cm_fund') {
    const p = cashPos(c), sv = r2(c.sv.reduce((a, s) => a + s.amt, 0)), lb = r2(c.loans.filter(isOpen).reduce((a, l) => a + loanStand(c, l, asat, cfg).prinLeft, 0));
    return { cols: ['Line', '#Amount'], rows: [['Cash in hand', p.ch.cash], ['M-Pesa', p.ch.mpesa], ['Bank', p.ch.bank], ['Cheques not yet banked', p.ch.cheque], ['Total cash and bank', p.total], ['Payouts waiting to be paid', p.reserved], ['Available to lend', p.available], ['Loans out (principal)', lb], ['Members’ savings (all accounts)', sv], ['Payments not yet matched (M-Pesa)', r2((await all(env, 'u')).filter((u) => u.status === 'open').reduce((a, u) => a + u.amt, 0))]] };
  }
  bad('Unknown report.');
}

/* ---------- dashboard ---------- */
async function dash(env, who) {
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env), act = c.mem.filter((m) => m.status === 'active'), fins = act.map((m) => ({ m, f: finOf(c, m, asat, cfg) }));
  const open = c.loans.filter(isOpen), pend = c.loans.filter((l) => ['applied', 'assessed', 'approved'].includes(l.status)), cash = cashPos(c), un = (await all(env, 'u')).filter((u) => u.status === 'open');
  const irDone = (await all(env, 'ir')).map((x) => x.month).sort();
  return { asat, members: act.length, exited: c.mem.length - act.length, savings: r2(c.sv.reduce((a, s) => a + s.amt, 0)), loansOut: r2(open.reduce((a, l) => a + loanStand(c, l, asat, cfg).prinLeft, 0)), overdue: r2(open.reduce((a, l) => a + loanStand(c, l, asat, cfg).dueNow, 0)), arrears: r2(fins.reduce((a, x) => a + x.f.contribLate, 0)), fines: r2(fins.reduce((a, x) => a + x.f.chOwed, 0)), pendingLoans: pend.length, waitingPayouts: c.w.filter((x) => x.status === 'pending').length, unmatched: un.length, unmatchedAmt: r2(un.reduce((a, u) => a + u.amt, 0)), cash, lastInterest: irDone[irDone.length - 1] || '', lastMonth: c.due.reduce((a, d) => (d.month > a ? d.month : a), '') };
}

/* ---------- public webhooks (Safaricom): the key in the address is the only credential ---------- */
export async function chamaHook(env, kind, token, act, body) {
  if (!hasMod(env, 'chama')) return J({ ResultCode: 1, ResultDesc: 'Not available' }, 403);
  const cfg = await cfgOf(env); if (!tokOk(cfg.c2bToken, token)) return J({ ResultCode: 1, ResultDesc: 'Denied' }, 403);
  if (kind === 'c2b') { const r = J(act === 'validation' ? { ResultCode: 0, ResultDesc: 'Accepted' } : await c2bConfirm(env, body || {})); await chamaSync(env); return r; }
  return J(await stkCallback(env, body || {}));
}

/* ---------- dividends: pool shared by weighted factors (savings kept, contributions paid, meeting attendance, time as member, equal) ---------- */
const FACTORS = { savings: 'Average savings kept', contrib: 'Contributions paid', attendance: 'Meetings attended', tenure: 'Time as a member', equal: 'Equal share' };
function avgBal(c, mem, from, to) {
  const mv = c.sv.filter((s) => s.mem === mem && s.day <= to).sort((a, b) => a.day.localeCompare(b.day)); let bal = 0, prev = from, tot = 0;
  mv.filter((s) => s.day < from).forEach((s) => (bal += s.amt));
  mv.filter((s) => s.day >= from).forEach((s) => { tot += bal * daysBetween(prev, s.day); bal += s.amt; prev = s.day; });
  tot += bal * (daysBetween(prev, to) + 1); return r2(tot / (daysBetween(from, to) + 1));
}
async function divCalc(env, b) {
  const from = DAY.test(String(b.from || '')) ? b.from : bad('Choose the first day of the period.'), to = DAY.test(String(b.to || '')) ? b.to : bad('Choose the last day of the period.'); if (to < from) bad('The period must end after it starts.');
  const pool = money(b.pool), wt = {}; let sum = 0; Object.keys(FACTORS).forEach((k) => { const v = Math.max(0, Number((b.weights || {})[k]) || 0); if (v > 0) { wt[k] = v; sum += v; } });
  if (Math.abs(sum - 100) > 0.01) bad('The factor weights must add up to 100 (they add up to ' + r2(sum) + ').');
  const mode = b.mode === 'payout' ? 'payout' : 'savings', minMonths = Math.floor(Math.max(0, Number(b.minMonths) || 0)), noArrears = b.noArrears === true;
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env), meets = (await all(env, 'mt')).filter((m) => m.status === 'closed' && m.date >= from && m.date <= to);
  const fm = from.slice(0, 7), tm = to.slice(0, 7), days = daysBetween(from, to) + 1;
  let pool0 = c.mem.filter((m) => m.status === 'active' && m.joined <= to); const skipped = [];
  pool0 = pool0.filter((m) => { const ten = daysBetween(m.joined > from ? m.joined : from, to) / 30.4; if (ten < minMonths) { skipped.push([m.no, m.name, 'Member for less than ' + minMonths + ' months in the period']); return false; }
    if (noArrears) { const f = finOf(c, m, asat, cfg); if (f.contribLate > 0.004 || f.chOwed > 0.004 || f.loanDue > 0.004) { skipped.push([m.no, m.name, 'Has arrears, fines or overdue loan instalments']); return false; } } return true; });
  if (!pool0.length) bad('No member qualifies for a dividend with these rules.');
  const sc = pool0.map((m) => ({ m, s: { savings: avgBal(c, m.id, from, to), contrib: r2(c.due.filter((d) => d.mem === m.id && d.month >= fm && d.month <= tm).reduce((a, d) => a + d.paid, 0)),
    attendance: meets.filter((x) => !(m.joined > x.date) && ['p', 'l'].includes((x.marks || {})[m.id])).length, tenure: Math.max(0, r2(daysBetween(m.joined > from ? m.joined : from, to) / 30.4)), equal: 1 } }));
  const tot = {}; Object.keys(wt).forEach((k) => { tot[k] = sc.reduce((a, x) => a + x.s[k], 0); if (!(tot[k] > 0)) bad('Nobody scores on “' + FACTORS[k] + '”. Set its weight to 0 or choose another period.'); });
  const raw = sc.map((x) => ({ x, v: Object.keys(wt).reduce((a, k) => a + pool * (wt[k] / 100) * (x.s[k] / tot[k]), 0) })), rows = raw.map((q) => ({ mem: q.x.m.id, no: q.x.m.no, name: q.x.m.name, scores: q.x.s, amt: Math.floor(q.v * 100) / 100, frac: q.v * 100 - Math.floor(q.v * 100) }));
  let left = Math.round((pool - rows.reduce((a, r) => a + r.amt, 0)) * 100); rows.slice().sort((a, b) => b.frac - a.frac).forEach((r) => { if (left > 0) { r.amt = r2(r.amt + 0.01); left--; } });
  rows.forEach((r) => { delete r.frac; r.amt = r2(r.amt); const sv = r.scores.savings; r.pctOfSavings = sv > 0 ? r2(r.amt / sv * 100) : 0; });
  return { from, to, pool, weights: wt, mode, minMonths, noArrears, rows: rows.sort((a, b) => a.no.localeCompare(b.no)), total: r2(rows.reduce((a, r) => a + r.amt, 0)), skipped, days, meetings: meets.length };
}
async function divAct(env, act, b, w) {
  need(isOfficer(w), 'Only the treasurer works out and pays dividends.');
  if (act === 'dv-calc') return { ok: true, calc: await divCalc(env, b) };
  if (act === 'dv-save') { const calc = await divCalc(env, b), id = 'dv_' + rnd(6); await env.DB.batch([insStmt(env, id, { t: 'dv', title: str(b.title, 80) || 'Dividend ' + calc.to.slice(0, 4), ...calc, status: 'draft', at: Date.now(), by: nameOf(w) }), bump(env, 'cm')]); return { ok: true, id }; }
  const d = await get(env, str(b.id, 40)); if (!d || d.t !== 'dv') fail('not_found', 'Dividend not found.');
  if (act === 'dv-del') { if (d.status !== 'draft') bad('A paid dividend stays on record.'); await env.DB.batch([env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'cm/' + d.id), bump(env, 'cm')]); return { ok: true }; }
  if (act === 'dv-post') {
    if (d.status !== 'draft') bad('This dividend has already been posted.'); const cfg = await cfgOf(env), c = await load(env), asat = await today(env), stm = [insStmt(env, 'dvp_' + d.id, { t: 'dp', dv: d.id })];
    for (const r of d.rows) { const m = c.by[r.mem]; if (!m || m.status !== 'active') bad(r.name + ' is no longer an active member. Calculate again.'); }
    if (d.mode === 'payout' && cashPos(c).available < d.total - 0.004 && b.force !== true) bad('The fund holds only ' + cashPos(c).available + ' after pending payouts. Choose “add to savings” or confirm to continue.');
    for (const r of d.rows) { if (!(r.amt > 0)) continue; const m = c.by[r.mem];
      if (d.mode === 'payout') stm.push(...(await payoutCreate(env, c, cfg, m, 'dividend', r.amt, asat, d.title, { by: nameOf(w), dv: d.id })));
      else stm.push(insStmt(env, 'sv_dv_' + d.id.slice(3) + '_' + m.id.slice(2), { t: 'sv', mem: m.id, acct: 'main', day: asat, amt: r.amt, kind: 'dividend', month: '', dv: d.id })); }
    stm.push(put(env, d.id, { ...d, status: 'posted', postedDay: asat, postedBy: nameOf(w) }), bump(env, 'cm'));
    try { await env.DB.batch(stm); } catch (e) { bad('This dividend was already posted.'); } return { ok: true, total: d.total, mode: d.mode };
  }
  bad('Unknown action.');
}
async function divList(env) { return { dividends: (await all(env, 'dv')).sort((a, b) => b.at - a.at).slice(0, 100), factors: FACTORS }; }

/* ---------- meetings: attendance, quorum, fines for absence and lateness, minutes ---------- */
const MARKS = ['p', 'l', 'x', 'a'];   // present, late, apology (excused), absent
const MKINDS = ['ordinary', 'agm', 'committee', 'special'];
async function meetSave(env, b, w) {
  need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee sets up meetings.');
  const old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'mt')) fail('not_found', 'Meeting not found.');
  if (old && old.status === 'closed') bad('A closed meeting cannot be changed. You can still add minutes.');
  const title = str(b.title, 80); if (title.length < 3) bad('Write the meeting title, for example Monthly meeting.');
  const date = DAY.test(String(b.date)) ? b.date : bad('Choose the meeting date.');
  const n = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? r2(x) : d; };
  const d = { ...(old || { marks: {}, minutes: '', resolutions: [], at: Date.now(), by: nameOf(w) }), t: 'mt', title, date, time: str(b.time, 8), venue: str(b.venue, 80), kind: MKINDS.includes(b.kind) ? b.kind : 'ordinary', agenda: str(b.agenda, 1500),
    quorumPct: n(b.quorumPct, 1, 100, 50), fineAbsent: n(b.fineAbsent, 0, 1000000, 0), fineLate: n(b.fineLate, 0, 1000000, 0), status: 'open' };
  const id = old ? old.id : 'mt_' + rnd(6);
  await env.DB.batch([old ? put(env, id, d) : insStmt(env, id, d), bump(env, 'cm')]); return { ok: true, id };
}
async function meetMark(env, b, w) {
  need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee takes the register.');
  const m = await get(env, str(b.id, 40)); if (!m || m.t !== 'mt') fail('not_found', 'Meeting not found.'); if (m.status === 'closed') bad('This meeting is closed.');
  const c = await load(env), marks = { ...m.marks }, set = b.marks && typeof b.marks === 'object' ? b.marks : {};
  Object.keys(set).slice(0, 2000).forEach((k) => { const mem = c.by[k]; if (!mem || mem.status === 'exited') return; if (set[k] === '' || set[k] == null) delete marks[k]; else if (MARKS.includes(set[k])) marks[k] = set[k]; });
  await env.DB.batch([put(env, m.id, { ...m, marks }), bump(env, 'cm')]); return { ok: true };
}
const tally = (m, act) => { const t = { p: 0, l: 0, x: 0, a: 0, n: act.length }; act.forEach((x) => { t[m.marks && m.marks[x.id] ? m.marks[x.id] : 'a']++; }); t.need = Math.ceil((m.quorumPct || 50) / 100 * t.n); t.came = t.p + t.l; t.quorum = t.came >= t.need && t.n > 0; return t; };
async function meetClose(env, b, w) {
  need(isOfficer(w), 'Only the treasurer closes a meeting and charges fines.');
  const m = await get(env, str(b.id, 40)); if (!m || m.t !== 'mt') fail('not_found', 'Meeting not found.'); if (m.status === 'closed') bad('This meeting is already closed.');
  const c = await load(env), act = c.mem.filter((x) => x.status === 'active' && !(x.joined && x.joined > m.date)), t = tally(m, act), stm = [], asat = await today(env); let fined = 0, fineTotal = 0;
  if (b.fines !== false) act.forEach((x) => { const mk = (m.marks && m.marks[x.id]) || 'a', amt = mk === 'a' ? m.fineAbsent : mk === 'l' ? m.fineLate : 0; if (amt > 0) { fined++; fineTotal += amt;
    stm.push(insStmt(env, 'ch_' + m.id.slice(3) + '_' + x.id.slice(-8), { t: 'ch', mem: x.id, kind: 'fine', amt, paid: 0, why: (mk === 'a' ? 'Absent from ' : 'Late for ') + m.title + ' ' + m.date, day: asat, at: Date.now(), status: 'ok', by: nameOf(w), meeting: m.id })); } });
  await env.DB.batch([...stm, put(env, m.id, { ...m, status: 'closed', closedAt: Date.now(), closedBy: nameOf(w), tally: t, fined, fineTotal: r2(fineTotal), finesOn: b.fines !== false }), bump(env, 'cm')]).catch(() => bad('These fines were already charged.')); return { ok: true, tally: t, fined, fineTotal: r2(fineTotal) };
}
async function meetMinutes(env, b, w) {
  need(isOfficer(w) || isCommittee(w), 'Only the treasurer or the committee writes minutes.');
  const m = await get(env, str(b.id, 40)); if (!m || m.t !== 'mt') fail('not_found', 'Meeting not found.');
  const res = (Array.isArray(b.resolutions) ? b.resolutions : []).slice(0, 30).map((r) => str(r, 300)).filter(Boolean);
  await env.DB.batch([put(env, m.id, { ...m, minutes: str(b.minutes, 8000), resolutions: res, minutesBy: nameOf(w), minutesAt: Date.now() }), bump(env, 'cm')]); return { ok: true };
}
async function meetDel(env, b, w) {
  need(isOfficer(w), 'Only the treasurer deletes a meeting.');
  const m = await get(env, str(b.id, 40)); if (!m || m.t !== 'mt') fail('not_found', 'Meeting not found.'); if (m.status === 'closed') bad('A closed meeting stays on record.');
  await env.DB.batch([env.DB.prepare("DELETE FROM docs WHERE tn=? AND path=?").bind(env.T, 'cm/' + m.id), bump(env, 'cm')]); return { ok: true };
}
async function meetList(env, b) {
  const c = await load(env), ms = (await all(env, 'mt')).sort((a, x) => x.date.localeCompare(a.date) || (x.at || 0) - (a.at || 0)).slice(0, 200);
  const act = c.mem.filter((x) => x.status === 'active');
  return { meetings: ms.map((m) => ({ ...m, live: m.status === 'closed' ? m.tally : tally(m, act) })), members: act.sort((a, x) => a.no.localeCompare(x.no)).map((x) => ({ id: x.id, no: x.no, name: x.name })) };
}


/* ---------- member wallets, standing orders and tellers ---------- */
// A member's wallet is a savings-type account ('wallet') the chama holds on the member's behalf. Loans can be paid into it, money can be put in
// (M-Pesa, bank or cash at the counter), sent out (M-Pesa, bank, cash) or moved to another member. Standing orders move wallet or savings money on a
// schedule to a member wallet or to an M-Pesa, paybill or bank account: outward orders join the payout file, where the treasurer records the real
// transfer. Tellers work a till: they open it with a float, take cash in and pay cash out, then count it at the close and the variance is kept.
const isTeller = (w) => hasRight(w, 'chamateller');
const DEST = ['mpesa', 'bank', 'paybill', 'cash'];
function destOf(d) {
  if (!d || !DEST.includes(d.type)) return null;
  const acc = d.type === 'mpesa' ? phone(d.acc) : str(d.acc, 40); if (d.type !== 'cash' && !acc) bad(d.type === 'mpesa' ? 'The M-Pesa number is not valid.' : 'Type the account number.');
  if (d.type === 'bank' && str(d.bank, 40).length < 2) bad('Type the bank name.');
  return { type: d.type, bank: str(d.bank, 40), name: str(d.name, 60), acc };
}
const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
async function walletList(env, b) {
  const c = await load(env), mem = str(b.mem, 40);
  const bals = c.mem.map((m) => ({ id: m.id, no: m.no, name: m.name, status: m.status, bal: bal(c, m.id, 'wallet') })).filter((x) => x.status !== 'exited' || x.bal !== 0).sort((a, x) => a.no.localeCompare(x.no));
  const ent = c.sv.filter((s) => s.acct === 'wallet' && (!mem || s.mem === mem)).sort((a, x) => x.day.localeCompare(a.day)).slice(0, 300).map((s) => ({ ...s, memName: (c.by[s.mem] || {}).name || '', memNo: (c.by[s.mem] || {}).no || '' }));
  return { members: bals, total: r2(bals.reduce((a, x) => a + x.bal, 0)), entries: ent };
}
function tillCalc(c, t) {
  const ins = c.pay.filter((p) => p.till === t.id && live(p) && p.via === 'cash'), outs = c.w.filter((x) => x.till === t.id && x.status === 'paid' && x.via === 'cash');
  const cin = r2(ins.reduce((a, p) => a + p.amt, 0)), cout = r2(outs.reduce((a, x) => a + x.amt, 0));
  const tx = ins.map((p) => ({ at: p.at, kind: 'in', mem: p.memNo + ' ' + p.memName, amt: p.amt, what: (p.alloc || []).map((a) => a.label || a.k).join(', ') || 'Deposit', no: p.no }))
    .concat(outs.map((x) => ({ at: x.at, kind: 'out', mem: x.memNo + ' ' + x.memName, amt: x.amt, what: x.label || 'Withdrawal', no: x.id }))).sort((a, x) => x.at - a.at);
  return { cin, cout, expected: r2(t.float + cin - cout), tx };
}
async function walletTx(env, b, w, till) {
  const off = isOfficer(w); need(off || till, 'Only the treasurer, or a teller with an open till, does this.');
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env), m = c.by[str(b.mem, 40)]; if (!m || m.t !== 'm') fail('not_found', 'Member not found.'); if (m.status !== 'active') bad('This member is not active.');
  const kind = String(b.kind || ''), amt = money(b.amt);
  if (kind === 'deposit') return { ok: true, pay: await receive(env, c, cfg, { mem: m.id, amt, via: till ? 'cash' : b.via, ref: b.ref, target: 'wallet', note: b.note, till: till ? till.id : '', day: asat }, w) };
  if (kind === 'transfer') {
    const to = c.by[str(b.to, 40)]; if (!to || to.t !== 'm' || to.status !== 'active' || to.id === m.id) bad('Choose another active member to send to.');
    if (amt > bal(c, m.id, 'wallet') + 0.004) bad('The wallet holds only ' + bal(c, m.id, 'wallet') + '.');
    await env.DB.batch([insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: 'wallet', day: asat, amt: -amt, kind: 'transfer-out', month: '', to: to.id }), insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: to.id, acct: 'wallet', day: asat, amt, kind: 'transfer-in', month: '', from: m.id }), bump(env, 'cm')]); return { ok: true };
  }
  if (kind !== 'withdraw') bad('Choose deposit, withdraw or transfer.');
  if (amt > bal(c, m.id, 'wallet') + 0.004) bad('The wallet holds only ' + bal(c, m.id, 'wallet') + '.');
  const via = till ? 'cash' : VIAS.includes(b.via) ? b.via : 'cash', ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, ''), queue = !till && b.queue === true, cash = cashPos(c), dest = destOf(b.dest);
  if (!queue && via !== 'cash' && ref.length < 6) bad('Type the transaction code, or choose “Add to the payout file”.');
  if (!queue && amt > cash.ch[via] + 0.004) bad('The ' + via + ' balance is only ' + cash.ch[via] + '.'); if (amt > cash.available + 0.004) bad('The fund has only ' + cash.available + ' available.');
  if (till) { const tc = tillCalc(c, till); if (amt > tc.expected + 0.004) bad('The till holds only ' + tc.expected + '. Ask the treasurer for more float.'); }
  const wid = 'w_' + rnd(6), stm = [insStmt(env, wid, { t: 'w', kind: 'wallet', mem: m.id, memName: m.name, memNo: m.no, amt, to: dest || m.pay, via: queue ? '' : via, ref: queue ? '' : ref, day: asat, at: Date.now(), status: queue ? 'pending' : 'paid', by: nameOf(w), label: 'Wallet withdrawal', till: till ? till.id : '' }),
    insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: 'wallet', day: asat, amt: -amt, kind: 'withdraw', month: '', w: wid }), bump(env, 'cm')];
  if (!queue && ref) stm.unshift(insStmt(env, 'rf_out_' + via + '_' + ref, { t: 'rf', w: wid }));
  try { await env.DB.batch(stm); } catch (e) { bad('That reference has already been used for another payout.'); } return { ok: true };
}
/* standing orders */
async function soSave(env, b, w) {
  need(isOfficer(w), 'Only the treasurer sets up standing orders.');
  const d = b.data || {}, c = await load(env), asat = await today(env), m = c.by[str(d.mem, 40)]; if (!m || m.t !== 'm' || m.status !== 'active') bad('Choose an active member.');
  const old = d.id ? await get(env, str(d.id, 40)) : null; if (d.id && (!old || old.t !== 'so')) fail('not_found', 'Standing order not found.');
  const freq = d.freq === 'weekly' ? 'weekly' : 'monthly', n = Math.floor(Number(d.day)), day = freq === 'monthly' ? (n >= 1 && n <= 28 ? n : 1) : (n >= 0 && n <= 6 ? n : 6);
  const start = DAY.test(String(d.start || '')) ? d.start : asat, end = DAY.test(String(d.end || '')) ? d.end : ''; if (end && end < start) bad('The end date is before the start date.');
  let dest; if (d.dest && d.dest.type === 'member') { const t = c.by[str(d.dest.mem, 40)]; if (!t || t.t !== 'm' || t.status !== 'active' || t.id === m.id) bad('Choose another active member to receive.'); dest = { type: 'member', mem: t.id, name: t.name }; } else dest = destOf(d.dest) || bad('Choose where the money goes.');
  const rec = { t: 'so', mem: m.id, memName: m.name, memNo: m.no, amt: money(d.amt), freq, day, start, end, source: d.source === 'savings' ? 'savings' : 'wallet', dest, note: str(d.note, 120), status: old ? old.status : 'active', last: old ? old.last : '', runs: old ? old.runs : 0, at: old ? old.at : Date.now(), by: old ? old.by : nameOf(w) };
  const id = old ? old.id : 'so_' + rnd(6); await env.DB.batch([old ? put(env, id, rec) : insStmt(env, id, rec), bump(env, 'cm')]); return { ok: true, id };
}
async function soAct(env, b, w) {
  need(isOfficer(w), 'Only the treasurer changes standing orders.'); const o = await get(env, str(b.id, 40)); if (!o || o.t !== 'so') fail('not_found', 'Standing order not found.');
  const what = { pause: 'paused', resume: 'active', cancel: 'cancelled' }[b.what]; if (!what) bad('Unknown action.'); if (o.status === 'cancelled') bad('This order is cancelled.');
  await env.DB.batch([put(env, o.id, { ...o, status: what }), bump(env, 'cm')]); return { ok: true };
}
async function soList(env) {
  const orders = (await all(env, 'so')).sort((a, x) => (x.at || 0) - (a.at || 0)), runs = (await all(env, 'sx')).sort((a, x) => x.day.localeCompare(a.day) || (x.at || 0) - (a.at || 0)).slice(0, 300);
  return { orders, runs };
}
function soDates(o, from, to) {
  const out = []; let d = from < plus(to, -120) ? plus(to, -120) : from;
  for (; d <= to && out.length < 40; d = plus(d, 1)) { if (o.end && d > o.end) break; if (d < o.start) continue; if (o.freq === 'monthly' ? Number(d.slice(8)) === o.day : new Date(d + 'T00:00:00Z').getUTCDay() === o.day) out.push(d); }
  return out;
}
async function soRun(env, w) {
  need(isOfficer(w), 'Only the treasurer runs standing orders.');
  const cfg = await cfgOf(env), c = await load(env), asat = await today(env), orders = (await all(env, 'so')).filter((o) => o.status === 'active'); let ok = 0, failed = 0;
  for (const o of orders) {
    const m = c.by[o.mem]; let last = o.last, okN = 0;
    for (const d of soDates(o, o.last ? plus(o.last, 1) : o.start, asat)) {
      const sid = o.id.slice(3) + '_' + d, base = { t: 'sx', so: o.id, mem: o.mem, memName: o.memName, day: d, amt: o.amt, at: Date.now(), to: o.dest.type === 'member' ? 'Member ' + o.dest.name : (o.dest.bank ? o.dest.bank + ' ' : '') + o.dest.type + ' ' + o.dest.acc };
      let why = ''; const cash = cashPos(c);
      if (!m || m.status !== 'active') why = 'Member is no longer active.';
      else if (o.source === 'wallet' && bal(c, m.id, 'wallet') < o.amt - 0.004) why = 'Wallet balance too low (' + bal(c, m.id, 'wallet') + ').';
      else if (o.source === 'savings' && finOf(c, m, asat, cfg).free < o.amt - 0.004) why = 'Free savings too low.';
      else if (o.dest.type !== 'member' && o.amt > cash.available + 0.004) why = 'Not enough in the fund.';
      const stm = [];
      if (why) stm.push(insStmt(env, 'sx_' + sid, { ...base, status: 'failed', why }));
      else {
        const acct = o.source === 'wallet' ? 'wallet' : 'main', wid = 'w_' + rnd(6);
        stm.push(insStmt(env, 'sx_' + sid, { ...base, status: 'done', w: o.dest.type === 'member' ? '' : wid }), insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct, day: d, amt: -o.amt, kind: 'standing', month: '', so: o.id }));
        c.sv.push({ mem: m.id, acct, day: d, amt: -o.amt, status: 'ok' });
        if (o.dest.type === 'member') { stm.push(insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: o.dest.mem, acct: 'wallet', day: d, amt: o.amt, kind: 'standing-in', month: '', from: m.id, so: o.id })); c.sv.push({ mem: o.dest.mem, acct: 'wallet', day: d, amt: o.amt, status: 'ok' }); }
        else { stm.push(insStmt(env, wid, { t: 'w', kind: 'standing', mem: m.id, memName: m.name, memNo: m.no, amt: o.amt, to: o.dest, via: '', ref: '', day: d, at: Date.now(), status: 'pending', by: 'Standing order', label: 'Standing order ' + (o.note || o.dest.name || ''), so: o.id })); c.w.push({ amt: o.amt, status: 'pending' }); }
      }
      try { await env.DB.batch(stm); why ? failed++ : (ok++, okN++); last = d; } catch (e) { last = d; }
    }
    if (last !== o.last) await env.DB.batch([put(env, o.id, { ...o, last, runs: (o.runs || 0) + okN }), bump(env, 'cm')]);
  }
  return { ok: true, done: ok, failed };
}
/* tellers */
async function myTill(env, w) { const id = w.id || 'dev'; return (await all(env, 'tl')).find((t) => t.user === id && t.status === 'open') || null; }
async function tillAct(env, act, b, w) {
  need(isOfficer(w) || isTeller(w), 'You are not a teller.');
  const asat = await today(env), c = await load(env);
  if (act === 'tl-open') {
    if (await myTill(env, w)) bad('You already have a till open. Close it first.');
    const fl = Number(b.float || 0); if (!(fl >= 0 && fl <= 1e7)) bad('Enter the opening float.');
    const id = 'tl_' + rnd(6); await env.DB.batch([insStmt(env, id, { t: 'tl', user: w.id || 'dev', name: nameOf(w), day: asat, float: r2(fl), status: 'open', at: Date.now(), note: str(b.note, 100) }), bump(env, 'cm')]); return { ok: true, id };
  }
  if (act === 'tl-state') {
    const t = await myTill(env, w), all2 = isOfficer(w) ? (await all(env, 'tl')).sort((a, x) => (x.at || 0) - (a.at || 0)).slice(0, 100).map((q) => ({ ...q, ...(q.status === 'open' ? { calc: (({ cin, cout, expected }) => ({ cin, cout, expected }))(tillCalc(c, q)) } : {}) })) : [];
    return { till: t ? { ...t, calc: tillCalc(c, t) } : null, tills: all2, asat };
  }
  if (act === 'tl-tx') {
    const t = await myTill(env, w); if (!t) bad('Open your till first.');
    const kind = String(b.kind || '');
    if (kind === 'withdraw' || (kind === 'deposit' && (b.target || 'wallet') === 'wallet')) return walletTx(env, { ...b, kind, via: 'cash' }, w, t);
    if (kind !== 'deposit') bad('Choose deposit or withdraw.');
    const cfg = await cfgOf(env); return { ok: true, pay: await receive(env, c, cfg, { mem: str(b.mem, 40), amt: b.amt, via: 'cash', target: b.target || 'auto', till: t.id, note: b.note, day: asat }, w) };
  }
  if (act === 'tl-close') {
    const t = (isOfficer(w) && b.id ? await get(env, str(b.id, 40)) : await myTill(env, w)); if (!t || t.t !== 'tl' || t.status !== 'open') bad('There is no open till to close.');
    if (!isOfficer(w) && t.user !== (w.id || 'dev')) bad('That is not your till.');
    const counted = Number(b.counted); if (!(counted >= 0)) bad('Enter the cash you counted.'); const tc = tillCalc(c, t), vr = r2(counted - tc.expected), note = str(b.note, 160);
    if (Math.abs(vr) > 0.004 && note.length < 3) bad('The count differs from the expected cash by ' + vr + '. Write the reason.');
    await env.DB.batch([put(env, t.id, { ...t, status: 'closed', closed: Date.now(), closeDay: asat, cashIn: tc.cin, cashOut: tc.cout, expected: tc.expected, counted: r2(counted), variance: vr, closeNote: note, closedBy: nameOf(w) }), bump(env, 'cm')]); return { ok: true, variance: vr };
  }
  fail('not_found', 'Unknown action.');
}


/* ---------- posting to Accounts ----------
   The chama's own records are the books. After every change the system works out, as at each date, what the chama holds and owes (cash, M-Pesa, bank,
   loans to members, member savings, wallets, payouts waiting) and what it has earned and spent (loan interest, fees, fines and penalties, interest and
   dividends paid, benefits, running costs, bad debts). The difference from what was last posted becomes a balanced journal dated that day. If an old entry
   is later reversed, the correction is posted on the day it is made. Anything the engine cannot explain goes to a visible “Chama suspense” account. */
const CMACC = { cmLoans: ['1260', 'Loans to chama members', 'asset'], cmSavings: ['2500', 'Member savings held', 'liability'], cmWallet: ['2510', 'Member wallet accounts', 'liability'], cmPayable: ['2520', 'Payouts due to members', 'liability'], cmShares: ['3050', 'Member share capital', 'equity'], cmWht: ['2530', 'Withholding tax payable on dividends and interest', 'liability'], cmSusp: ['2590', 'Chama suspense (to be explained)', 'liability'], cmIntInc: ['4910', 'Loan interest from members', 'income'], cmFeeInc: ['4920', 'Chama fees, fines and penalties', 'income'], cmDivExp: ['5910', 'Interest and dividends paid to members', 'expense'], cmExp: ['5930', 'Chama running costs', 'expense'], cmBad: ['5940', 'Loans written off', 'expense'] };
const CMKEYS = ['cash', 'mpesa', 'bank', ...Object.keys(CMACC)];
function loanRatio(l) { const sc = l.sched || [], pr = sc.reduce((a, r) => a + (r.prin || 0), 0), it = sc.reduce((a, r) => a + (r.int || 0), 0); return pr + it > 0 ? pr / (pr + it) : 1; }
function cmTarget(c, D) {
  const T = {}; CMKEYS.forEach((k) => (T[k] = 0)); const chn = (v) => (v === 'cheque' ? 'bank' : v === 'mpesa' || v === 'bank' ? v : 'cash');
  for (const p of c.pay) if (live(p) && p.day <= D) { T[chn(p.via)] += p.amt; for (const a of p.alloc || []) if (a.k === 'charge' || a.k === 'reg') T.cmFeeInc -= a.amt; }
  for (const s of c.sv) if (s.day <= D) { if (s.acct === 'wallet') T.cmWallet -= s.amt; else T.cmSavings -= s.amt; if (s.kind === 'interest' || s.kind === 'dividend') T.cmDivExp += s.amt; if (s.wht) { T.cmDivExp += s.wht; T.cmWht -= s.wht; } }
  for (const s of c.shl) if (s.day <= D) { T.cmShares -= s.amt; if (s.kind === 'bonus') { T.cmDivExp += s.amt + (s.wht || 0); T.cmWht -= s.wht || 0; } }
  for (const x of c.w) {
    if (x.internal || x.day > D) continue; const paid = x.status === 'paid' && (x.paidDay || x.day) <= D;
    if (paid) T[chn(x.via)] -= x.amt; else T.cmPayable -= x.amt;
    if (x.kind === 'dividend') { T.cmDivExp += x.amt + (x.wht || 0); T.cmWht -= x.wht || 0; }
  }
  for (const x of c.x) if (x.day <= D) { if (x.kind === 'expense') { T[chn(x.via)] -= x.amt; T.cmExp += x.amt; } else if (x.kind === 'whtpay') { T[chn(x.via)] -= x.amt; T.cmWht += x.amt; } else { T[chn(x.from)] -= x.amt; T[chn(x.to)] += x.amt; } }
  for (const l of c.loans) {
    if (!l.disb || l.disb.day > D || !['disbursed', 'cleared', 'writtenoff'].includes(l.status)) continue; const P = l.principal || l.amtOk || 0, ratio = loanRatio(l), wo = l.status === 'writtenoff' ? l.woDay : '';
    T.cmLoans += P; T.cmFeeInc -= l.disb.fee || 0;
    const reps = c.lr.filter((r) => r.loan === l.id && r.day <= D); let prin = 0, rest = 0;
    for (const r of reps) { if (wo && r.day > wo) rest += r.amt; else prin += r.amt * ratio; }
    const cleared = l.status === 'cleared' && l.cleared && l.cleared <= D; if (cleared) prin = P;
    const paidAll = reps.filter((r) => !(wo && r.day > wo)).reduce((a, r) => a + r.amt, 0);
    prin = Math.min(prin, P); T.cmLoans -= prin; T.cmIntInc -= Math.max(0, paidAll - prin);
    if (wo && wo <= D) { const bad = Math.max(0, P - prin); T.cmLoans -= bad; T.cmBad += bad - rest; }
  }
  Object.keys(T).forEach((k) => (T[k] = r2(T[k]))); T.cmSusp = r2(-Object.keys(T).filter((k) => k !== 'cmSusp').reduce((a, k) => a + T[k], 0)); return T;
}
async function cmEnsureAccounts(env, acc) {
  const rows = (await env.DB.prepare("SELECT id, data FROM docs WHERE tn=? AND col='acc' AND id LIKE 'ac\\_%' ESCAPE '\\'").bind(env.T).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) })), M = { ...acc.map }, stm = []; let changed = false;
  for (const [k, [code, name, type]] of Object.entries(CMACC)) {
    if (M[k] && rows.some((a) => a.id === M[k])) continue; let a = rows.find((x) => x.code === code && x.type === type);
    if (!a) { const id = 'ac_CM' + code + rnd(3); a = { id, t: 'ac', code, name, type, kind: '', active: true }; stm.push(putStmt(env, 'acc', id, { t: 'ac', code, name, type, kind: '', active: true })); }
    M[k] = a.id; changed = true;
  }
  for (const k of ['cash', 'mpesa', 'bank']) if (!M[k]) return { reason: 'Map the cash, M-Pesa and bank accounts in Accounts, Setup, first.' };
  return { map: M, stm, changed };
}
export async function chamaSync(env, o) {
  try {
    if (!hasMod(env, 'chama') || !hasMod(env, 'accounts')) return { skipped: true };
    const acc = await getDoc(env, 'acc/cfg'); if (!acc || !acc.map) return { reason: 'Accounts is not set up yet.' }; if (acc.post && acc.post.chama === false) return { skipped: true };
    const st = (await getDoc(env, 'cm/post')) || {}, rv = (await env.DB.prepare("SELECT n FROM revs WHERE tn=? AND col='cm'").bind(env.T).first()) || { n: 0 };
    if (!(o && o.force) && st.rev === rv.n && st.ok) return { same: true };
    const ens = await cmEnsureAccounts(env, acc); if (ens.reason) { await env.DB.batch([putStmt(env, 'cm', 'post', { ...st, ok: false, reason: ens.reason })]); return { reason: ens.reason }; }
    const c = await load(env); c.loans = c.loans; const asat = await today(env), last = st.last || '0000-00-00';
    const days = [...new Set([...c.pay.map((p) => p.day), ...c.sv.map((s) => s.day), ...c.w.map((x) => x.day), ...c.w.map((x) => x.paidDay), ...c.x.map((x) => x.day), ...c.loans.map((l) => l.disb && l.disb.day), ...c.loans.map((l) => l.cleared), ...c.loans.map((l) => l.woDay), ...c.lr.map((r) => r.day)].filter((d) => d && d > last && d <= asat))].sort();
    let P = st.bal ? { ...st.bal } : {}; const stm = [], jn = []; const M = ens.map;
    const post = (date, T, why) => {
      const lines = []; for (const k of Object.keys(T)) { const d = r2(T[k] - (P[k] || 0)); if (Math.abs(d) > 0.004) lines.push({ acc: M[k], dr: d > 0 ? d : 0, cr: d < 0 ? -d : 0 }); }
      if (lines.length) { const lock = acc.lock && date <= acc.lock, dt = lock ? asat : date; stm.push(putStmt(env, 'acc', 'aj_cm' + dt.replace(/-/g, '') + rnd(4), { t: 'aj', date: dt, no: 'CH-' + dt, desc: 'Chama ' + why + (lock ? ' (period closed: posted today)' : ''), lines, auto: 'chama', src: 'chama', at: Date.now(), by: 'Chama' })); jn.push(date); }
      P = { ...T };
    };
    if (st.last) post(asat, cmTarget(c, st.last), 'correction of earlier records');
    for (const d of days) post(d, cmTarget(c, d), 'day ' + d);
    const lastDay = days.length ? days[days.length - 1] : st.last || '';
    await env.DB.batch([...ens.stm, ...(ens.changed ? [putStmt(env, 'acc', 'cfg', { ...acc, map: M })] : []), ...stm, ...(stm.length ? [bump(env, 'acc')] : []), putStmt(env, 'cm', 'post', { t: 'post', ok: true, rev: rv.n, last: lastDay, bal: P, at: Date.now(), susp: P.cmSusp || 0, reason: '' })]);
    return { ok: true, journals: jn.length, suspense: P.cmSusp || 0 };
  } catch (e) { try { await env.DB.batch([putStmt(env, 'cm', 'post', { t: 'post', ok: false, reason: 'Posting failed: ' + ((e && e.message) || 'error') })]); } catch (e2) {} return { reason: 'failed' }; }
}
export async function chamaRoute(req, env, path, b, who) {
  const r = await chamaRoute0(req, env, path, b, who);
  if (req.method === 'POST' && !/\/(cfg|members|loans|stmt|wallets|so-list|tl-state|payouts|expenses|dividends|meetings|report|post-state)$/.test(path)) await chamaSync(env);
  return r;
}

/* ---------- route ---------- */
async function chamaRoute0(req, env, path, b, who) {
  needMod(env, 'chama');
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.');
  const isMgr = hasRight(who, 'saccomgr'); need(isOfficer(who) || isCommittee(who) || isTeller(who) || isMgr, 'You have no chama rights.');
  const act = path.replace(/^\/api\/chama\//, ''), origin = new URL(req.url).origin;
  if (!isOfficer(who) && !isCommittee(who)) need(['cfg', 'members', 'stmt', 'wallets', 'tl-open', 'tl-state', 'tl-tx', 'tl-close', ...(isMgr ? ['dash', 'loans', 'report', 'post-state', 'payments', 'payouts', 'expenses', 'dividends', 'meetings'] : [])].includes(act), 'Tellers can only use the counter.');
  switch (act) {
    case 'cfg': { const cfg = await cfgOf(env); return J({ cfg: { ...cfg, c2bToken: isOfficer(who) ? cfg.c2bToken : '' }, me: { tb: hasRight(who, 'tbleader'), mgr: isMgr, teller: isTeller(who), officer: isOfficer(who), committee: isCommittee(who), id: who.id || '' }, c2bUrl: cfg.c2bToken && isOfficer(who) ? origin + '/api/chama/c2b/' + env.T + '/' + cfg.c2bToken : '', stkReady: !!(env.MPESA_CONSUMER_KEY && env.MPESA_CONSUMER_SECRET && env.MPESA_PASSKEY && env.MPESA_SHORTCODE), asat: await today(env) }); }
    case 'cfg-save': { need(isOfficer(who), 'Only the treasurer changes setup.'); const old = (await getDoc(env, 'cm/cfg')) || {}; await env.DB.batch([put(env, 'cfg', cfgClean(b.data || {}, old)), bump(env, 'cm')]); return J({ ok: true }); }
    case 'token': { need(isOfficer(who), 'Only the treasurer makes the key.'); const old = (await getDoc(env, 'cm/cfg')) || {}, t = rnd(16) + rnd(16); await env.DB.batch([put(env, 'cfg', { ...DEF, ...old, t: 'cfg', c2bToken: t }), bump(env, 'cm')]); return J({ ok: true, url: origin + '/api/chama/c2b/' + env.T + '/' + t }); }
    case 'dash': return J(await dash(env, who));
    case 'members': { const cfg = await cfgOf(env), c = await load(env), asat = await today(env); return J({ members: c.mem.sort((a, x) => a.no.localeCompare(x.no)).map((m) => ({ ...m, fin: finOf(c, m, asat, cfg) })), asat }); }
    case 'mem-add': return J(await addMembers(env, [b.data || {}], who, await cfgOf(env)));
    case 'mem-import': return J(await addMembers(env, Array.isArray(b.list) ? b.list : [], who, await cfgOf(env)));
    case 'mem-save': { need(isOfficer(who), 'Only the treasurer edits a member.'); const m = await get(env, str(b.id, 40)); if (!m || m.t !== 'm') fail('not_found', 'Member not found.'); const o = memClean(b.data || {}, m, await cfgOf(env)); const dup = (await all(env, 'm')).find((x) => x.id !== m.id && x.status !== 'exited' && x.idno.toLowerCase() === o.idno.toLowerCase()); if (dup) bad('Another member has this ID number.'); await env.DB.batch([put(env, m.id, o), bump(env, 'cm')]); return J({ ok: true }); }
    case 'mem-act': return J(await memberAct(env, str(b.what, 20), b, who));
    case 'stmt': return J(await statement(env, b, who));
    case 'pay': { need(isOfficer(who), 'Only the treasurer receives money.'); const cfg = await cfgOf(env), c = await load(env); return J({ ok: true, pay: await receive(env, c, cfg, b, who) }); }
    case 'pay-void': return J(await voidPay(env, b, who));
    case 'payments': { const c = await all(env, 'p'); return J({ pays: c.sort((a, x) => (x.at || 0) - (a.at || 0)).slice(0, 300), unmatched: (await all(env, 'u')).filter((u) => u.status === 'open') }); }
    case 'u-match': return J(await matchU(env, b, who));
    case 'stk': return J(await stkPush(env, b, who, origin));
    case 'run-month': return J(await runMonth(env, b, who));
    case 'run-penalty': return J(await runPenalty(env, who));
    case 'run-interest': return J(await runInterest(env, b, who));
    case 'charges': return J({ items: (await all(env, 'ch')).filter((q) => q.status === 'ok' || q.waived).sort((a, x) => x.day.localeCompare(a.day) || (x.at || 0) - (a.at || 0)).slice(0, 500) });
    case 'charge-waive': return J(await chargeAct(env, b, who));
    case 'loans': { const cfg = await cfgOf(env), c = await load(env), asat = await today(env); return J({ loans: c.loans.sort((a, x) => (x.at || 0) - (a.at || 0)).map((l) => ({ ...l, sched: undefined, stand: l.sched ? (() => { const s = loanStand(c, l, asat, cfg); return { balance: s.balance, dueNow: s.dueNow, daysLate: s.daysLate, prinLeft: s.prinLeft }; })() : null })), asat }); }
    case 'loan-apply': return J(await loanApply(env, b, who));
    case 'loan-preview': { const cfg = await cfgOf(env), c = await load(env), asat = await today(env), m = c.by[str(b.mem, 40)]; if (!m) fail('not_found', 'Member not found.'); const f = finOf(c, m, asat, cfg); return J({ fin: f, products: cfg.products, advMax: r2(f.save * cfg.advMaxPct / 100) }); }
    case 'loan-guar-add': case 'loan-guar-reply': case 'loan-guar-del': case 'loan-sec-add': case 'loan-sec-del': case 'loan-assess': case 'loan-approve': case 'loan-cancel': case 'loan-disburse': case 'loan-writeoff':
      return J(await loanAct(env, act.slice(5), b, who));
    case 'payout-paid': return J(await payoutAct(env, b, who));
    case 'payouts': { const c = await all(env, 'w'); return J({ payouts: c.filter(live).sort((a, x) => (x.at || 0) - (a.at || 0)).slice(0, 300) }); }
    case 'expense': return J(await expenseAdd(env, b, who));
    case 'void-x': return J(await voidDoc(env, b, who));
    case 'expenses': return J({ items: (await all(env, 'x')).filter(live).sort((a, x) => (x.at || 0) - (a.at || 0)).slice(0, 300), pos: cashPos(await load(env)) });
    case 'dividends': return J(await divList(env));
    case 'dv-calc': case 'dv-save': case 'dv-post': case 'dv-del': return J(await divAct(env, act, b, who));
    case 'meetings': return J(await meetList(env, b));
    case 'meet-save': return J(await meetSave(env, b, who));
    case 'meet-mark': return J(await meetMark(env, b, who));
    case 'meet-close': return J(await meetClose(env, b, who));
    case 'meet-minutes': return J(await meetMinutes(env, b, who));
    case 'meet-del': return J(await meetDel(env, b, who));
    case 'post-state': { const st = (await getDoc(env, 'cm/post')) || {}; return J({ ok: st.ok === true, reason: st.reason || '', last: st.last || '', suspense: st.susp || 0, at: st.at || 0 }); }
    case 'post-now': { need(isOfficer(who), 'Only the treasurer posts to Accounts.'); const r = await chamaSync(env, { force: true }); return J({ ok: !r.reason, ...r }); }
    case 'wallets': return J(await walletList(env, b));
    case 'wallet-tx': return J(await walletTx(env, b, who, null));
    case 'so-list': return J(await soList(env));
    case 'so-save': return J(await soSave(env, b, who));
    case 'so-act': return J(await soAct(env, b, who));
    case 'so-run': return J(await soRun(env, who));
    case 'tl-open': case 'tl-state': case 'tl-tx': case 'tl-close': return J(await tillAct(env, act, b, who));
    case 'report': return J(await report(env, b, who));
    default: fail('not_found', 'Unknown action.');
  }
}

/* the SACCO layer (src/sacco.js) works on the same records, through these */
export const CM = { darajaToken, load, receive, cfgOf, finOf, bal, payoutCreate, insStmt, put, get, all, today, need, isOfficer, isCommittee, nameOf, loanStand, memberAct, addMembers, cashPos, between, money, live, locksOf, isOpen, DAY };
