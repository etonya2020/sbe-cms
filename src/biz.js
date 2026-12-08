// Projects and household finance: farming, poultry, rental, trading or any project run on its own books, plus the household and education accounts.
// Every project is independent (its own income, expenses, assets, budget and statements) and can be joined to the others by transfers
// (income ploughed back into another project, or a project supporting the household). Members of the household can own or manage a project, and ownership can be transferred.
// Rules the server enforces:
//  - entries go to one project; a closed project takes no new entries; entries are never deleted, only reversed by the owner (biz right) with a reason
//  - income and expenses are on credit or paid by cash, M-Pesa or bank; a credit is cleared by later collections or payments, never more than what is owed
//  - a purchase of land, structures, machinery or stock-in-trade of lasting value is an asset (depreciated in a straight line), not an expense; an asset can be disposed of with a gain or loss
//  - a transfer between two projects is one pair of entries (out and in) that cancel in the combined statements; it is not income and not an expense
//  - the project operator right (bizm) sees and records only for the projects its member owns or manages; ownership moves are logged with who, when and why
import { throttle, importRows, J, fail, hasRight, needMod, getDoc, putStmt, bump, rnd } from './lib.js';
import { localDate } from './kiosk-logic.js';
import { r2 } from './chcalc.js';
import { YM, ymAdd, ymDiff, lineAmt, planCalc } from './bizplan.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const need = (ok, m) => { if (!ok) fail('permission_denied', m || 'Your role does not allow this.'); };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const nameOf = (w) => (w && w.staff && w.staff.name) || (w && w.dev ? 'Developer' : (w && w.sys) || 'User');
const get = async (env, id) => { const d = await getDoc(env, 'pj/' + id); return d ? { ...d, id } : d; };
const mk = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, 'pj/' + id, 'pj', id, JSON.stringify(data), Date.now());
const put = (env, id, d) => { const { id: _x, ...rest } = d; return putStmt(env, 'pj', id, rest); };
const inc = (env, id, field, delta) => env.DB.prepare("UPDATE docs SET data=json_set(data,'$." + field + "',round(COALESCE(json_extract(data,'$." + field + "'),0)+?,2)),ver=ver+1,upd=? WHERE tn=? AND path=?").bind(delta, Date.now(), env.T, 'pj/' + id);
const all = async (env, t) => (await env.DB.prepare("SELECT id,data FROM docs WHERE tn=? AND col='pj' AND json_extract(data,'$.t')=? LIMIT 60000").bind(env.T, t).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const today = async (env) => { const off = ((await getDoc(env, 'settings/main')) || {}).tzOffset; return localDate(Date.now(), off == null ? 180 : +off); };
const money = (v, max) => { const n = r2(Number(v)); return Number.isFinite(n) && n > 0 && n <= (max || 1e9) ? n : bad('Enter a valid amount.'); };
const num = (v, lo, hi, d) => { if (v === '' || v == null) return d; const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : d; };
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const pad = (n, w) => String(n).padStart(w, '0');
async function seq(env, key, off) { const q = (await getDoc(env, 'pj/sq_' + key)) || { n: 0 }, n = (q.n || 0) + 1 + (off || 0); return { n, stm: [mk(env, 'n_' + key + '_' + n, { t: 'mn' }), putStmt(env, 'pj', 'sq_' + key, { t: 'sq', n })] }; }

/* ---------- categories ---------- */
const G = { prep: 'Preparation', labour: 'Labour', inputs: 'Inputs', mach: 'Machinery and tools', over: 'Overheads', house: 'Household', edu: 'Education', other: 'Other' };
const X = (g, list) => list.map((n) => ({ id: g + '_' + n.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 14), name: n, type: 'expense', group: g }));
const I = (list) => list.map((n) => ({ id: 'in_' + n.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 14), name: n, type: 'income', group: 'income' }));
export const CATS = [
  ...X('prep', ['Land clearing and preparation', 'Ploughing and tilling', 'Survey, design and planning', 'Licences and permits']),
  { id: 'lab_casual', name: 'Casual labour (daily)', type: 'expense', group: 'labour' }, { id: 'lab_temp', name: 'Temporary and contract labour', type: 'expense', group: 'labour' }, { id: 'lab_perm', name: 'Permanent staff wages', type: 'expense', group: 'labour' }, { id: 'lab_family', name: 'Family labour allowance', type: 'expense', group: 'labour' },
  ...X('inputs', ['Seeds and seedlings', 'Fertilizer', 'Chemicals and pesticides', 'Animal feed', 'Chicks, calves and stock', 'Veterinary and medicine', 'Water and irrigation', 'Packaging']),
  ...X('mach', ['Machinery hire', 'Fuel and oil', 'Repairs and maintenance', 'Small tools']),
  ...X('over', ['Electricity', 'Transport and delivery', 'Insurance', 'Land rent or lease', 'Phone and internet', 'Bank and M-Pesa charges', 'Taxes and levies', 'Administration', 'Security', 'Marketing', 'Loan interest']),
  ...X('house', ['Food and groceries', 'Household rent', 'Water, power and gas', 'Medical and health', 'Clothing', 'Household transport', 'Insurance and savings', 'Social and church', 'Other household']),
  ...X('edu', ['School fees', 'Books and stationery', 'Uniform', 'Boarding and school meals', 'Transport to school', 'Tuition and extra classes', 'College or university', 'Other education']),
  ...X('over', ['Stock for resale', 'M-Pesa float and agency charges', 'Internet bandwidth and data', 'Paper, ink and toner', 'Computer and device repairs', 'Business permit and county licences', 'Cleaning and laundry', 'Kitchen and food supplies', 'Room supplies and linen', 'Rent of premises', 'Statutory deductions (NSSF, SHIF, housing levy)', 'Building repairs', 'Furniture and small equipment', 'Professional fees (legal, audit)', 'Fines and penalties', 'Subscriptions and software', 'Vehicle running costs', 'Salon and shop supplies', 'Cash and float shortages']),
  ...X('house', ['Funeral and welfare', 'Holidays and leisure', 'Personal care', 'Loan and mortgage repayments', 'Pension and investments', 'Donations and tithe', 'Travel and accommodation', 'TV, streaming and subscriptions', 'Domestic help', 'Home repairs and furniture', 'Gifts and celebrations']),
  { id: 'ot_other', name: 'Other expenses', type: 'expense', group: 'other' },
  ...I(['Sale of produce', 'Sale of eggs', 'Sale of milk', 'Sale of meat and animals', 'Sale of manure and by-products', 'Services and hire', 'Rent received', 'Interest received', 'Gifts and support received', 'Salary or wages received', 'M-Pesa and agency commissions', 'Airtime and bundles commission', 'Cyber, printing and photocopy services', 'Sale of goods (grocery and shop)', 'Room and accommodation', 'Food and drinks sales', 'Transport and hire income', 'Salon and personal services', 'Cash and float overages', 'Other income']),
];
const catsOf = async (env) => { const c = (await getDoc(env, 'pj/cfg')) || {}; return [...CATS, ...(c.cats || [])]; };
const KINDS = ['farming', 'poultry', 'livestock', 'rental', 'trading', 'construction', 'household', 'education', 'mpesa', 'cyber', 'grocery', 'hotel', 'transport', 'salon', 'other'];
const WK = ['casual', 'temporary', 'contract', 'permanent', 'family'];
const WCAT = { casual: 'lab_casual', temporary: 'lab_temp', contract: 'lab_temp', permanent: 'lab_perm', family: 'lab_family' };
const VIAS = ['cash', 'mpesa', 'bank', 'credit', 'petty'];
const PHASE = { prep: 'Preparation and set-up', run: 'Operations', expand: 'Expansion' };
// What each entry does to the cash of the project (credit sales and purchases move no cash until settled)
const SIGN = { income: 1, expense: -1, capex: -1, capin: 1, draw: -1, xin: 1, xout: -1, loanin: 1, loanout: -1, collect: 1, pay: -1, disp: 1 };
const cashEff = (t) => (t.status === 'void' || t.via === 'credit' ? 0 : (SIGN[t.kind] || 0) * t.amt);

/* ---------- who may see and record ---------- */
const R = (w) => ({ mgr: hasRight(w, 'biz'), op: hasRight(w, 'bizm'), view: hasRight(w, 'bizv') });
async function scope(env, w) {
  const r = R(w), prs = await all(env, 'pr'); if (r.mgr || r.view) return { r, prs, ids: new Set(prs.map((p) => p.id)), all: true };
  const mb = (await all(env, 'mb')).filter((m) => m.user && m.user === (w.id || (w.staff && w.staff.id))).map((m) => m.id), ids = new Set(prs.filter((p) => mb.includes(p.owner) || mb.includes(p.manager)).map((p) => p.id));
  return { r, prs: prs.filter((p) => ids.has(p.id)), ids, all: false, mine: mb };
}
const canRecord = (sc, p) => sc.r.mgr || (sc.r.op && sc.ids.has(p.id));

/* ---------- depreciation ---------- */
const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
function depr(a, asof) { // straight line, by day, stopping at disposal
  if (!a.life || a.life <= 0 || !a.date || asof < a.date) return 0; const end = a.status === 'disposed' && a.disposeDate && a.disposeDate < asof ? a.disposeDate : asof;
  const d = Math.max(0, days(a.date, end)), base = Math.max(0, a.cost - (a.salvage || 0)); return r2(Math.min(base, base * d / (a.life * 365)));
}
const deprBetween = (a, from, to) => r2(depr(a, to) - depr(a, addDays(from, -1)));

/* ---------- list data ---------- */
const catName = (cats, id) => (cats.find((c) => c.id === id) || { name: id }).name;
const grp = (cats, id) => { const c = cats.find((x) => x.id === id); return c ? (c.group === 'income' ? 'Income' : G[c.group] || 'Other') : 'Other'; };

async function projectsView(env, w) {
  const sc = await scope(env, w), mbs = await all(env, 'mb'), nm = Object.fromEntries(mbs.map((m) => [m.id, m.name]));
  return { projects: sc.prs.map((p) => ({ ...p, ownerName: nm[p.owner] || '', managerName: nm[p.manager] || '' })).sort((a, c) => a.name.localeCompare(c.name)), can: { mgr: sc.r.mgr, op: sc.r.op, mine: sc.mine || [] } };
}
async function projSave(env, b, w) {
  const sc = await scope(env, w); const d = b.data || {}, old = b.id ? await get(env, str(b.id, 40)) : null;
  if (old) need(sc.r.mgr || (sc.r.op && sc.ids.has(old.id) && sc.mine.includes(old.owner)), 'Only the owner changes a project.'); else need(sc.r.mgr, 'Only the owner (finance) starts a new project.');
  const name = str(d.name, 60); if (name.length < 2) bad('Name the project.'); const kind = KINDS.includes(d.kind) ? d.kind : 'other', status = ['planning', 'active', 'paused', 'closed'].includes(d.status) ? d.status : 'active';
  const own = str(d.owner, 40), man = str(d.manager, 40); for (const m of [own, man]) if (m) { const x = await get(env, m); if (!x || x.t !== 'mb') bad('Choose the owner and manager from the household members.'); }
  const start = DAY.test(String(d.start || '')) ? d.start : await today(env), end = DAY.test(String(d.end || '')) ? d.end : '';
  if ((await all(env, 'pr')).some((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== (old && old.id))) bad('A project with this name already exists.');
  if (kind === 'rental' && d.rentLink && (await all(env, 'pr')).some((x) => x.rentLink && x.id !== (old && old.id))) bad('Another project already receives the rental income. Only one project can be linked to the Rental module.');
  const id = old ? old.id : 'pr_' + rnd(5), doc = { ...(old || {}), t: 'pr', name, kind, status, start, end, budget: r2(num(d.budget, 0, 1e9, 0)), rentLink: kind === 'rental' && !!d.rentLink, note: str(d.note, 300), owner: old ? old.owner : own, manager: old ? old.manager : man, at: old ? old.at : Date.now() };
  const st = [old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'pj')];
  if (!old && (own || man)) st.push(mk(env, 'ow_' + rnd(5), { t: 'ow', what: 'project', ref: id, name, from: '', to: own, role: 'owner', day: await today(env), note: 'Project started', by: nameOf(w), at: Date.now() }));
  await env.DB.batch(st); return { ok: true, id };
}
async function transferOwner(env, b, w) { // who owns or manages a project or asset can be changed, with a record of it
  const sc = await scope(env, w), what = b.what === 'asset' ? 'asset' : 'project', role = b.role === 'manager' ? 'manager' : 'owner', obj = await get(env, str(b.id, 40)); if (!obj || obj.t !== (what === 'asset' ? 'as' : 'pr')) fail('not_found', 'Not found.');
  const proj = what === 'asset' ? await get(env, obj.proj) : obj; need(sc.r.mgr || (sc.r.op && proj && sc.ids.has(proj.id) && sc.mine.includes(obj.owner)), 'Only the owner moves ownership.');
  const to = str(b.to, 40); if (to) { const m = await get(env, to); if (!m || m.t !== 'mb' || m.active === false) bad('Choose a household member.'); } else if (role === 'owner') bad('Choose the new owner.');
  const field = what === 'asset' ? 'owner' : role, from = obj[field] || ''; if (from === to) bad('That is already the ' + role + '.');
  const why = str(b.note, 160); if (role === 'owner' && why.length < 3) bad('Say why ownership moves.');
  await env.DB.batch([put(env, obj.id, { ...obj, [field]: to }), mk(env, 'ow_' + rnd(5), { t: 'ow', what, ref: obj.id, name: obj.name, proj: proj ? proj.name : '', from, to, role: what === 'asset' ? 'owner' : role, day: await today(env), note: why, by: nameOf(w), at: Date.now() }), bump(env, 'pj')]); return { ok: true };
}
async function memberSave(env, b, w) {
  need(R(w).mgr, 'Only the owner (finance) manages household members.'); const d = b.data || {}, name = str(d.name, 60); if (name.length < 2) bad('Type the name.');
  const old = b.id ? await get(env, str(b.id, 40)) : null, id = old ? old.id : 'mb_' + rnd(5), rel = ['self', 'spouse', 'child', 'parent', 'sibling', 'beneficiary', 'partner', 'other'].includes(d.rel) ? d.rel : 'other';
  const doc = { ...(old || {}), t: 'mb', name, rel, phone: str(d.phone, 20), user: str(d.user, 40), school: str(d.school, 60), note: str(d.note, 160), active: d.active !== false };
  await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'pj')]); return { ok: true, id };
}
async function workerSave(env, b, w) {
  const sc = await scope(env, w); need(sc.r.mgr || sc.r.op, 'Not allowed.'); const d = b.data || {}, name = str(d.name, 60); if (name.length < 2) bad('Type the name.');
  const old = b.id ? await get(env, str(b.id, 40)) : null, id = old ? old.id : 'wk_' + rnd(5), kind = WK.includes(d.kind) ? d.kind : 'casual';
  const doc = { ...(old || {}), t: 'wk', name, kind, phone: str(d.phone, 20), idNo: str(d.idNo, 20), rate: r2(num(d.rate, 0, 1e7, 0)), unit: str(d.unit, 12) || 'day', proj: str(d.proj, 40), note: str(d.note, 120), active: d.active !== false };
  await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'pj')]); return { ok: true, id };
}
async function needSave(env, b, w) {
  const sc = await scope(env, w); need(sc.r.mgr || sc.r.op, 'Not allowed.'); const d = b.data || {}, item = str(d.item, 80); if (item.length < 2) bad('Name the need.');
  const old = b.id ? await get(env, str(b.id, 40)) : null; if (old && old.status === 'bought') bad('This need was already bought.');
  const id = old ? old.id : 'nd_' + rnd(5), doc = { ...(old || {}), t: 'nd', item, est: r2(num(d.est, 0, 1e9, 0)), member: str(d.member, 40), proj: str(d.proj, 40), due: DAY.test(String(d.due || '')) ? d.due : '', prio: ['high', 'normal', 'low'].includes(d.prio) ? d.prio : 'normal', status: ['needed', 'dropped'].includes(d.status) ? d.status : (old ? old.status : 'needed'), at: old ? old.at : Date.now() };
  await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'pj')]); return { ok: true, id };
}

/* ---------- posting to Accounts (journals); rental income copied by rental-sync is skipped, because Rental posts it itself ---------- */
const GKEY = { labour: 'bzExpLab', inputs: 'bzExpInp', house: 'bzExpHouse', edu: 'bzExpHouse' };
const dbl = (k, a) => ({ k, amt: a });
async function bizLines(env, t, cats) {
  if (!t || String(t.src || '').startsWith('rt:') || ['xin', 'xout'].includes(t.kind)) return [];
  const c = t.via === 'credit', cash = t.via === 'petty' ? 'petty' : t.via, a = t.amt, k = t.kind;
  if (k === 'income') return [dbl(c ? 'bzDebtors' : cash, a), dbl('bzInc', -a)];
  if (k === 'expense') { const g = (cats.find((x) => x.id === t.cat) || {}).group, ek = GKEY[g] || 'bzExp'; return [dbl(ek, a), dbl(c ? 'payable' : cash, -a)]; }
  if (k === 'capex') return [dbl('bzAssets', a), dbl(c ? 'payable' : cash, -a)];
  if (k === 'capin') return [dbl(cash, a), dbl('bzCapital', -a)];
  if (k === 'draw') return [dbl('bzDraw', a), dbl(cash, -a)];
  if (k === 'loanin') return [dbl(cash, a), dbl('bzLoan', -a)];
  if (k === 'loanout') return [dbl('bzDebtors', a), dbl(cash, -a)];
  if (k === 'collect') return [dbl(cash, a), dbl('bzDebtors', -a)];
  if (k === 'pay') return [dbl('payable', a), dbl(cash, -a)];
  if (k === 'disp') { const cost = r2(t.cost != null ? t.cost : t.nbv != null ? t.nbv : a); return [dbl(cash, a), dbl('bzAssets', -cost), dbl('bzGain', -r2(a - cost))]; }
  return [];
}
async function bizJournal(env, t, sign, tag) {
  const acc = await getDoc(env, 'acc/cfg'); if (!acc || !acc.map) return { none: true }; if (acc.post && acc.post.biz === false) return { none: true };
  const lines = (await bizLines(env, t, await catsOf(env))).map((l) => ({ ...l, amt: l.amt * sign })).filter((l) => Math.abs(l.amt) > 0.004); if (!lines.length) return { none: true };
  const M = acc.map, L = lines.map((l) => ({ acc: M[l.k], dr: l.amt > 0 ? r2(l.amt) : 0, cr: l.amt < 0 ? r2(-l.amt) : 0, k: l.k })), miss = L.find((l) => !l.acc);
  if (miss) return { reason: 'The Accounts mapping for “' + miss.k + '” is not set.' };
  const date = sign > 0 ? t.date : await today(env); if (acc.lock && date <= acc.lock) return { reason: 'The books are closed up to ' + acc.lock + '.' };
  const dr = r2(L.reduce((x, l) => x + l.dr, 0)), cr = r2(L.reduce((x, l) => x + l.cr, 0)); if (Math.abs(dr - cr) > 0.005) return { reason: 'The journal does not balance.' };
  return { stm: putStmt(env, 'acc', 'aj_bz' + (tag || '') + t.id.replace('_', ''), { t: 'aj', date, no: t.no, desc: (sign > 0 ? '' : 'Reversal: ') + t.projName + ': ' + (t.desc || t.catName || t.kind) + (t.party ? ' (' + t.party + ')' : ''), lines: L.map((l) => ({ acc: l.acc, dr: l.dr, cr: l.cr })), auto: 'biz', src: t.id, at: Date.now(), by: 'Projects' }) };
}
/* statements that reverse a posted entry (used when an entry is voided) */
async function revStm(env, t) { if (!t.posted) return []; const j = await bizJournal(env, t, -1, 'r'); return j.stm ? [j.stm, bump(env, 'acc')] : []; }

async function postUnposted(env, w) {
  need(R(w).mgr, 'Only the owner (finance) posts to Accounts.'); const st = []; let n = 0, left = 0;
  for (const t of (await all(env, 'tx')).filter((x) => x.status === 'ok' && !x.posted)) { const j = await bizJournal(env, t, 1); if (j.stm) { st.push(j.stm, put(env, t.id, (({ unposted, ...r }) => ({ ...r, posted: true }))(t))); n++; } else if (j.reason) { left++; if (t.unposted !== j.reason) st.push(put(env, t.id, { ...t, unposted: j.reason })); } }
  if (st.length) await env.DB.batch([...st, bump(env, 'acc'), bump(env, 'pj')]); return { ok: true, posted: n, left };
}
/* ---------- entries ---------- */
async function entryStm(env, o) { // o.off = offset for several entries in one batch; o: proj, kind, date, amt, cat, via, desc, party, ref, member, phase, wk, qty, rate, unit, by, extra
  const s = await seq(env, 'tx', o.off || 0), id = 'tx_' + rnd(6), no = 'EN-' + pad(s.n, 6);
  const doc = { t: 'tx', no, proj: o.proj.id, projName: o.proj.name, kind: o.kind, date: o.date, amt: r2(o.amt), cat: o.cat || '', catName: o.catName || '', via: o.via || 'cash', desc: str(o.desc, 120), party: str(o.party, 60), ref: str(o.ref, 40), member: o.member || '', phase: o.phase || 'run', wk: o.wk || '', wkName: o.wkName || '', qty: o.qty || 0, rate: o.rate || 0, unit: o.unit || '', status: 'ok', rec: 0, by: o.by, at: Date.now(), ...(o.extra || {}) };
  const jr = await bizJournal(env, { ...doc, id }, 1); if (jr.stm) doc.posted = true; else if (jr.reason) doc.unposted = jr.reason;
  return { id, doc, stm: [...s.stm, mk(env, id, doc), ...(jr.stm ? [jr.stm, bump(env, 'acc')] : [])] };
}
async function entryAdd(env, b, w) {
  const sc = await scope(env, w), proj = await get(env, str(b.proj, 40)); if (!proj || proj.t !== 'pr') fail('not_found', 'Choose the project.'); need(canRecord(sc, proj), 'You can only record for the projects you own or manage.'); if (proj.status === 'closed') bad('This project is closed.');
  const kind = ['income', 'expense', 'capin', 'draw', 'loanin', 'loanout'].includes(b.kind) ? b.kind : bad('Choose what you are recording.'); if (sc.r.op && !sc.r.mgr && !['income', 'expense'].includes(kind)) fail('permission_denied', 'Only the owner records capital, drawings and loans.');
  const asat = await today(env), date = DAY.test(String(b.date || '')) ? b.date : asat; if (date > asat) bad('The date cannot be in the future.'); if (date < '2000-01-01') bad('Check the date.');
  const amt = money(b.amt), via = VIAS.includes(b.via) ? b.via : 'cash'; if (via === 'credit' && !['income', 'expense'].includes(kind)) bad('Only sales and expenses can be on credit.');
  if (['mpesa', 'bank'].includes(via) && str(b.ref, 40).length && str(b.ref, 40).length < 4) bad('The reference looks too short.');
  let cat = '', catName = ''; if (['income', 'expense'].includes(kind)) { const cats = await catsOf(env), c = cats.find((x) => x.id === str(b.cat, 40) && x.type === kind); if (!c) bad('Choose the ' + (kind === 'income' ? 'income' : 'expense') + ' category.'); cat = c.id; catName = c.name; }
  const member = str(b.member, 40); if (member) { const m = await get(env, member); if (!m || m.t !== 'mb') bad('Choose a household member.'); }
  const shId = str(b.sh, 40); let shDoc = null; if (shId) { shDoc = await get(env, shId); if (!shDoc || shDoc.t !== 'sh') bad('Choose the owner or director from the register.'); if (!['capin', 'draw', 'loanin', 'loanout'].includes(kind)) bad('Only capital, loans and drawings can be linked to an owner or director.'); }
  const e = await entryStm(env, { proj, kind, date, amt, cat, catName, via, desc: b.desc, party: b.party, ref: b.ref, member, phase: ['prep', 'run', 'expand'].includes(b.phase) ? b.phase : 'run', by: nameOf(w), extra: shDoc ? { sh: shDoc.id, shName: shDoc.name, source: str(b.source, 40) } : undefined });
  await env.DB.batch([...e.stm, bump(env, 'pj')]); return { ok: true, id: e.id, no: e.doc.no };
}


/* ---------- M-Pesa agency: float, cash drawer, commission, shifts ---------- */
// The agency keeps two balances: the M-Pesa float (the agent line) and the cash drawer. Customer deposits add cash and use float; withdrawals do the reverse.
// Commission is shown as an estimate from your own tariff on each transaction, and becomes income only when you record the commission actually received.
// At the close of a shift the attendant types the float shown on the agent phone and the cash counted; any difference is kept and posted as an overage or shortage.
const AGKINDS = { deposit: 'Customer deposit', withdraw: 'Customer withdrawal', airtime: 'Airtime and bundles sold', bill: 'Bill payment', topup: 'Float bought', floatback: 'Float returned', banked: 'Cash taken to the bank', frombank: 'Cash brought from the bank', comm: 'Commission received', adj: 'Count adjustment' };
const agFx = (t) => { const a = t.amt; switch (t.kind) { case 'deposit': case 'airtime': case 'bill': return { c: a, f: -a }; case 'withdraw': return { c: -a, f: a }; case 'topup': return { c: t.via === 'cash' ? -a : 0, f: a }; case 'floatback': return { c: t.via === 'cash' ? a : 0, f: -a }; case 'banked': return { c: -a, f: 0 }; case 'frombank': return { c: a, f: 0 }; case 'comm': return { c: 0, f: a }; case 'adj': return { c: t.dc || 0, f: t.df || 0 }; default: return { c: 0, f: 0 }; } };
const acGet = async (env, pid) => (await getDoc(env, 'pj/ac_' + pid)) || {};
function commOf(tar, kind, amt) { const t = (tar || {})[kind]; if (Array.isArray(t)) { const row = t.find((x) => amt <= x[0]); return row ? r2(row[1]) : 0; } return t ? r2(amt * Number(t) / 100) : 0; }
async function pjOf(env, w, id, kinds) { const sc = await scope(env, w), p = await get(env, str(id, 40)); if (!p || p.t !== 'pr') fail('not_found', 'Choose the project.'); need(canRecord(sc, p), 'You can only work on the projects you own or manage.'); if (kinds && !kinds.includes(p.kind)) bad('This is not the right kind of project for that.'); return { sc, p }; }
const catLike = async (env, re) => (await catsOf(env)).find((c) => re.test(c.name)) || {};
function agBal(ac, txs) { let c = r2(ac.openC || 0), f = r2(ac.openF || 0); for (const t of txs) if (t.status === 'ok') { const x = agFx(t); c += x.c; f += x.f; } return { c: r2(c), f: r2(f) }; }
async function agState(env, b, w) {
  const sc = await scope(env, w), p = await get(env, str(b.proj, 40)); if (!p || p.t !== 'pr' || !sc.ids.has(p.id)) fail('not_found', 'Choose the project.');
  const ac = await acGet(env, p.id), asat = await today(env), txs = (await all(env, 'ag')).filter((t) => t.proj === p.id).sort((a, c) => c.at - a.at), shift = (await all(env, 'sf')).find((x) => x.proj === p.id && x.status === 'open') || null;
  const dayTx = txs.filter((t) => t.day === asat), tot = {}; for (const t of dayTx) if (t.status === 'ok') { const k = tot[t.kind] = tot[t.kind] || { n: 0, amt: 0, comm: 0 }; k.n++; k.amt = r2(k.amt + t.amt); k.comm = r2(k.comm + (t.est || 0)); }
  return { project: { id: p.id, name: p.name, kind: p.kind }, tariff: ac.tariff || {}, reqSms: ac.reqSms === true, open: { f: ac.openF || 0, c: ac.openC || 0 }, bal: agBal(ac, txs), shift, today: dayTx.slice(0, 200), totals: tot, shifts: (await all(env, 'sf')).filter((x) => x.proj === p.id).sort((a, c) => c.at - a.at).slice(0, 30), asat, hasTx: txs.length > 0, kinds: AGKINDS };
}
async function agSetup(env, b, w) {
  const { p } = await pjOf(env, w, b.proj, ['mpesa']), ac = await acGet(env, p.id), d = b.data || {}, txs = (await all(env, 'ag')).filter((t) => t.proj === p.id);
  const tiers = (a) => (Array.isArray(a) ? a : []).slice(0, 40).map((x) => [num(x[0], 0, 1e7, NaN), num(x[1], 0, 1e5, NaN)]).filter((x) => Number.isFinite(x[0]) && Number.isFinite(x[1])).sort((a, c) => a[0] - c[0]);
  const tariff = { deposit: tiers(d.deposit), withdraw: tiers(d.withdraw), bill: num(d.bill, 0, 100, 0), airtime: num(d.airtime, 0, 100, 0) }, doc = { ...ac, t: 'ac', proj: p.id, tariff, reqSms: d.reqSms === true };
  if (d.openF != null || d.openC != null) { if (txs.length && (num(d.openF, 0, 1e9, 0) !== (ac.openF || 0) || num(d.openC, 0, 1e9, 0) !== (ac.openC || 0))) bad('Opening balances can only be set before the first transaction.'); doc.openF = r2(num(d.openF, 0, 1e9, 0)); doc.openC = r2(num(d.openC, 0, 1e9, 0)); }
  await env.DB.batch([ac.t ? put(env, 'ac_' + p.id, doc) : mk(env, 'ac_' + p.id, doc), bump(env, 'pj')]); return { ok: true };
}
async function agTx(env, b, w) {
  const { p } = await pjOf(env, w, b.proj, ['mpesa']); if (p.status === 'closed') bad('This project is closed.'); const kind = String(b.kind || ''); if (!AGKINDS[kind] || kind === 'adj') bad('Choose the transaction type.');
  const amt = money(b.amt), ac = await acGet(env, p.id), asat = await today(env), txs = (await all(env, 'ag')).filter((t) => t.proj === p.id), bal = agBal(ac, txs), via = ['cash', 'bank'].includes(b.via) ? b.via : 'cash';
  const fx = agFx({ kind, amt, via }); if (bal.f + fx.f < -0.004) bad('The float is only KES ' + bal.f + '. Buy float first.'); if (bal.c + fx.c < -0.004) bad('The cash drawer holds only KES ' + bal.c + '.');
  const ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, ''), shift = (await all(env, 'sf')).find((x) => x.proj === p.id && x.status === 'open'), id = 'ag_' + rnd(6);
  const doc = { t: 'ag', proj: p.id, kind, amt, via: ['topup', 'floatback'].includes(kind) ? via : '', ref, cust: str(b.cust, 60), phone: str(b.phone, 20), day: asat, at: Date.now(), by: nameOf(w), shift: shift ? shift.id : '', est: ['deposit', 'withdraw', 'bill', 'airtime'].includes(kind) ? commOf(ac.tariff, kind, amt) : 0, status: 'ok' }; let stm = [];
  if (kind === 'comm') { const cat = await catLike(env, /M-Pesa and agency commissions/i), e = await entryStm(env, { proj: p, kind: 'income', date: asat, amt, cat: cat.id, catName: cat.name, via: 'mpesa', desc: 'Agency commission received', ref, by: nameOf(w) }); doc.entry = e.id; stm = e.stm; }
  stm = [...stm, mk(env, id, doc), ...(ref ? [mk(env, 'agr_' + p.id + '_' + ref + '_' + kind, { t: 'mn' })] : []), bump(env, 'pj')];
  try { await env.DB.batch(stm); } catch (e) { bad('That M-Pesa code is already recorded for this transaction type.'); } return { ok: true, id, est: doc.est, bal: agBal(ac, [...txs, { ...doc }]) };
}
async function agVoid(env, b, w) {
  need(R(w).mgr, 'Only the owner (finance) reverses an agency transaction.'); const t = await get(env, str(b.id, 40)), why = str(b.reason, 160); if (!t || t.t !== 'ag') fail('not_found', 'Transaction not found.'); if (t.status === 'void') bad('Already reversed.'); if (why.length < 3) bad('Say why.');
  const st = [put(env, t.id, { ...t, status: 'void', voidWhy: why, voidBy: nameOf(w), voidAt: Date.now() }), bump(env, 'pj')]; if (t.entry) { const e = await get(env, t.entry); if (e && e.status === 'ok') st.push(put(env, e.id, { ...e, status: 'void', voidWhy: why, voidBy: nameOf(w), voidAt: Date.now() }), ...(await revStm(env, e))); }
  await env.DB.batch(st); return { ok: true };
}
async function agShift(env, b, w) {
  const { p } = await pjOf(env, w, b.proj, ['mpesa']), ac = await acGet(env, p.id), txs = (await all(env, 'ag')).filter((t) => t.proj === p.id), bal = agBal(ac, txs), asat = await today(env), open = (await all(env, 'sf')).find((x) => x.proj === p.id && x.status === 'open');
  if (b.what === 'open') { if (open) bad('A shift is already open.'); const id = 'sf_' + rnd(6); await env.DB.batch([mk(env, id, { t: 'sf', proj: p.id, day: asat, by: nameOf(w), user: w.id || '', status: 'open', at: Date.now(), openF: bal.f, openC: bal.c }), bump(env, 'pj')]); return { ok: true, id }; }
  if (b.what !== 'close') bad('Choose open or close.'); if (!open) bad('There is no open shift.');
  const cf = Number(b.float), cc = Number(b.cash); if (!(cf >= 0 && cc >= 0)) bad('Type the float shown on the agent phone and the cash you counted.');
  const sm = smsParse(b.sms).filter((x) => x.bal != null).pop(); if (ac.reqSms && !sm) bad('Paste the last M-Pesa message from the agent phone. It shows the float balance.'); if (sm && Math.abs(sm.bal - cf) > 0.009) bad('The float you typed (' + cf + ') is not the balance in the message (' + sm.bal + ').');
  const smsMark = sm ? [mk(env, 'sfs_' + p.id + '_' + sm.ref, { t: 'mn' })] : [];
  const vf = r2(cf - bal.f), vc = r2(cc - bal.c), net = r2(vf + vc), note = str(b.note, 160); if ((Math.abs(vf) > 0.004 || Math.abs(vc) > 0.004) && note.length < 3) bad('The count differs (float ' + vf + ', cash ' + vc + '). Write the reason.');
  let stm = []; if (Math.abs(net) > 0.004) { const over = net > 0, cat = await catLike(env, over ? /Cash and float overages/i : /Cash and float shortages/i), e = await entryStm(env, { proj: p, kind: over ? 'income' : 'expense', date: asat, amt: Math.abs(net), cat: cat.id, catName: cat.name, via: 'cash', desc: 'Shift ' + (over ? 'overage' : 'shortage') + ' (float ' + vf + ', cash ' + vc + ') ' + note, by: nameOf(w) }); stm = e.stm; }
  const aid = 'ag_' + rnd(6); try { await env.DB.batch([...smsMark, ...stm, ...(Math.abs(vf) > 0.004 || Math.abs(vc) > 0.004 ? [mk(env, aid, { t: 'ag', proj: p.id, kind: 'adj', amt: Math.abs(vf) + Math.abs(vc), df: vf, dc: vc, day: asat, at: Date.now(), by: nameOf(w), shift: open.id, est: 0, status: 'ok', cust: 'Count adjustment', ref: '', phone: '' })] : []), put(env, open.id, { ...open, status: 'closed', closed: Date.now(), closeDay: asat, expF: bal.f, expC: bal.c, cntF: r2(cf), cntC: r2(cc), varF: vf, varC: vc, note, closedBy: nameOf(w), smsRef: sm ? sm.ref : '' }), bump(env, 'pj')]); } catch (e) { bad('That M-Pesa message was already used to close another shift. Use the latest one.'); }
  return { ok: true, varF: vf, varC: vc };
}

/* M-Pesa SMS and statement reading. The messages differ between agents and change over time, so the reader is tolerant and always shows what it found
   for the attendant to confirm; it never records anything by itself. */
const kes = (t) => { const m = /(?:ksh|kes)\.?\s*([\d,]+(?:\.\d+)?)/i.exec(t || ''); return m ? Number(m[1].replace(/,/g, '')) : null; };
function guessKind(t) {
  t = String(t || '').toLowerCase();
  if (/airtime|bundle/.test(t)) return 'airtime'; if (/withdraw|give\s+ksh|give\s+cash|cash\s+out/.test(t)) return 'withdraw'; if (/deposit|cash\s+in/.test(t)) return 'deposit';
  if (/pay\s*bill|paybill|bill\s+payment|paid\s+to|till/.test(t)) return 'bill'; if (/float\s+(purchase|top|buy|bought)|bought\s+float|top\s*up/.test(t)) return 'topup'; if (/commission/.test(t)) return 'comm'; return '';
}
function smsParse(text) {
  const raw = String(text || '').slice(0, 60000), parts = raw.split(/(?=\b[A-Z0-9]{10}\s+(?:Confirmed|confirmed))/).map((x) => x.trim()).filter(Boolean), out = [];
  for (const p of parts) {
    const rm = /\b([A-Z0-9]{10})\s+confirmed/i.exec(p); if (!rm) continue; const body = p.replace(/\s+/g, ' '), bm = /(?:balance|bal)\s*(?:is|:)?\s*(?:ksh|kes)\.?\s*([\d,]+(?:\.\d+)?)/i.exec(body), phone = /\b(0[17]\d{8}|254[17]\d{8})\b/.exec(body), nm = /\b(?:to|from)\s+([A-Z][A-Z .'-]{2,40}?)(?=\s+(?:0\d{9}|254\d{9}|on\s|at\s|new\s|\.|$))/.exec(body), when = /\bon\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s+at\s+(\d{1,2}:\d{2}\s*[AP]M)/i.exec(body);
    out.push({ ref: rm[1].toUpperCase(), amt: kes(body.replace(/(?:balance|bal)[^.]*$/i, '')), bal: bm ? Number(bm[1].replace(/,/g, '')) : null, kind: guessKind(body), phone: phone ? phone[1] : '', cust: nm ? nm[1].trim() : '', when: when ? when[1] + ' ' + when[2] : '', text: body.slice(0, 300) });
  }
  return out;
}
async function agParse(env, b, w) {
  const { p } = await pjOf(env, w, b.proj, ['mpesa']), items = smsParse(b.text); if (!items.length) bad('No M-Pesa messages were found. Paste the SMS text as it is on the phone.');
  const have = new Set((await all(env, 'ag')).filter((t) => t.proj === p.id && t.status === 'ok' && t.ref).map((t) => t.ref)); return { items: items.map((x) => ({ ...x, dup: have.has(x.ref) })), last: items.map((x) => x.bal).filter((x) => x != null).pop() ?? null };
}
async function agStmt(env, b, w) {
  const { p } = await pjOf(env, w, b.proj, ['mpesa']), rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 2000); if (!rows.length) bad('The statement has no rows.');
  const mine = (await all(env, 'ag')).filter((t) => t.proj === p.id && t.status === 'ok' && t.ref), byRef = new Map(mine.map((t) => [t.ref, t])), seen = new Set(), missing = [], diff = []; let matched = 0, endBal = null;
  for (const r of rows) {
    const ref = str(r.ref, 20).toUpperCase().replace(/\s+/g, ''); if (!/^[A-Z0-9]{8,12}$/.test(ref)) continue; seen.add(ref); const inn = Number(String(r.in || '').replace(/,/g, '')) || 0, out = Number(String(r.out || '').replace(/,/g, '')) || 0, amt = inn || out; if (r.bal != null && r.bal !== '') endBal = Number(String(r.bal).replace(/,/g, '')) || endBal;
    const t = byRef.get(ref); if (t) { matched++; if (Math.abs(t.amt - amt) > 0.004 && amt) diff.push({ ref, recorded: t.amt, statement: amt }); } else if (amt) missing.push({ ref, amt, dir: inn ? 'in' : 'out', kind: guessKind(r.details), cust: str(r.details, 80), when: str(r.time, 30) });
  }
  const extra = mine.filter((t) => !seen.has(t.ref) && t.kind !== 'comm').map((t) => ({ ref: t.ref, kind: t.kind, amt: t.amt, day: t.day })).slice(0, 200);
  return { matched, missing, diff, extra, endBal };
}
/* ---------- cyber cafe: stations, timed sessions, printing and prepaid vouchers ---------- */
function cyCharge(cy, ms) {
  let min = Math.max(1, Math.ceil(ms / 60000)); const rd = Math.max(1, cy.round || 1); min = Math.ceil(min / rd) * rd;
  let amt = cy.perMin > 0 ? cy.perMin * min : (cy.perHour || 0) * min / 60; if (cy.perHour > 0 && cy.perMin > 0) amt = Math.min(amt, cy.perHour * Math.ceil(min / 60)); return { min, amt: r2(Math.max(amt, cy.minCharge || 0)) };
}
async function cySetup(env, b, w) {
  const { p } = await pjOf(env, w, b.proj, ['cyber']), ac = await acGet(env, p.id), d = b.data || {};
  const old = new Map((((ac.cy || {}).stations) || []).map((x) => [x.id, x])), stations = (Array.isArray(d.stations) ? d.stations : []).slice(0, 60).map((x, i) => { const id = str(x.id, 20) || 'st' + (i + 1) + rnd(2), o = old.get(id); return { id, name: str(x.name, 30), ...(o && o.th ? { th: o.th } : {}) }; }).filter((x) => x.name);
  const items = (Array.isArray(d.items) ? d.items : []).slice(0, 40).map((x) => ({ name: str(x.name, 40), price: r2(num(x.price, 0, 1e6, 0)) })).filter((x) => x.name && x.price > 0);
  const cy = { perMin: r2(num(d.perMin, 0, 1e5, 0)), perHour: r2(num(d.perHour, 0, 1e6, 0)), minCharge: r2(num(d.minCharge, 0, 1e6, 0)), round: Math.round(num(d.round, 1, 60, 1)), stations, items }; if (!(cy.perMin > 0 || cy.perHour > 0)) bad('Set the price per minute or per hour.'); if (!stations.length) bad('Add at least one computer or station.');
  const doc = { ...ac, t: 'ac', proj: p.id, cy }; await env.DB.batch([ac.t ? put(env, 'ac_' + p.id, doc) : mk(env, 'ac_' + p.id, doc), bump(env, 'pj')]); return { ok: true };
}
async function cyState(env, b, w) {
  const sc = await scope(env, w), p = await get(env, str(b.proj, 40)); if (!p || p.t !== 'pr' || !sc.ids.has(p.id)) fail('not_found', 'Choose the project.');
  const ac = await acGet(env, p.id), cy = ac.cy || null, asat = await today(env), now = Date.now(), ss = (await all(env, 'cn')).filter((x) => x.proj === p.id), sales = (await all(env, 'cx')).filter((x) => x.proj === p.id && x.day === asat), vs = (await all(env, 'cv')).filter((x) => x.proj === p.id && x.bal > 0.004);
  const seen = new Map((await all(env, 'cs')).filter((x) => x.proj === p.id).map((x) => [x.station, x.seen])), stations = cy ? cy.stations.map((st0) => { const { th, ...st } = st0, o = ss.find((x) => x.station === st.id && x.status === 'open'); return { ...st, linked: !!th, online: !!(seen.get(st.id) && now - seen.get(st.id) < 45000), open: o ? { id: o.id, cust: o.cust, start: o.start, now: cyCharge(cy, now - o.start) } : null }; }) : [];
  const done = ss.filter((x) => x.status === 'closed' && x.day === asat).sort((a, c) => c.end - a.end);
  if (cy) cy.stations = cy.stations.map(({ th, ...x }) => x);
  return { project: { id: p.id, name: p.name }, cy, stations, now, today: done, sales, vouchers: vs, totals: { sessions: done.length, minutes: done.reduce((a, x) => a + x.min, 0), sessionIncome: r2(done.reduce((a, x) => a + (x.via === 'voucher' ? 0 : x.amt), 0)), salesIncome: r2(sales.reduce((a, x) => a + (x.via === 'voucher' ? 0 : x.amt), 0)), onVouchers: r2(done.filter((x) => x.via === 'voucher').reduce((a, x) => a + x.amt, 0) + sales.filter((x) => x.via === 'voucher').reduce((a, x) => a + x.amt, 0)) }, asat };
}
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('');
async function cyToken(env, b, w) { // the owner makes (or replaces) the key for one computer; it is shown once and only its hash is kept
  need(R(w).mgr, 'Only the owner links a computer.'); const { p } = await pjOf(env, w, b.proj, ['cyber']), ac = await acGet(env, p.id), st = ((ac.cy || {}).stations || []).find((x) => x.id === str(b.station, 20)); if (!st) bad('Choose the computer.');
  const sec = [...crypto.getRandomValues(new Uint8Array(18))].map((x) => x.toString(36).padStart(2, '0')).join('').slice(0, 28), tk = [env.T, p.id, st.id, sec].join('.');
  const cy = { ...ac.cy, stations: ac.cy.stations.map((x) => (x.id === st.id ? { ...x, th: '' } : x)) }; cy.stations.find((x) => x.id === st.id).th = await sha(sec);
  await env.DB.batch([put(env, 'ac_' + p.id, { ...ac, cy }), bump(env, 'pj')]); return { ok: true, token: tk, station: st.name };
}
async function cyStation(env, b) { // called by the computer itself, with its own key; it can only read whether it should be locked
  const tk = String(b.tk || '').split('.'); if (tk.length !== 4 || tk[0] !== env.T) fail('unauthenticated', 'This computer is not linked.');
  const [, pid, sid, sec] = tk, key = 'cys|' + pid + '|' + sid; await throttle(env, key, false);
  const p = await get(env, pid), ac = p && p.t === 'pr' ? await acGet(env, pid) : null, st = ac && ac.cy ? ac.cy.stations.find((x) => x.id === sid) : null;
  if (!st || !st.th || (await sha(sec)) !== st.th) { await throttle(env, key, true); fail('unauthenticated', 'This computer is not linked. Ask the owner for a new key.'); }
  const now = Date.now(), o = (await all(env, 'cn')).find((x) => x.proj === pid && x.station === sid && x.status === 'open'), sd = await getDoc(env, 'pj/cs_' + pid + '_' + sid);
  if (!sd || now - (sd.seen || 0) > 20000) await env.DB.batch([putStmt(env, 'pj', 'cs_' + pid + '_' + sid, { t: 'cs', proj: pid, station: sid, seen: now })]);
  const cfg = (await getDoc(env, 'pj/cfg')) || {};
  return { name: st.name, shop: p.name, org: cfg.name || '', locked: !o, now, start: o ? o.start : 0, cust: o ? o.cust : '', charge: o ? cyCharge(ac.cy, now - o.start) : null };
}
async function cyStart(env, b, w) {
  const { p } = await pjOf(env, w, b.proj, ['cyber']); if (p.status === 'closed') bad('This project is closed.'); const ac = await acGet(env, p.id), st = ((ac.cy || {}).stations || []).find((x) => x.id === str(b.station, 20)); if (!st) bad('Choose the computer.');
  if ((await all(env, 'cn')).some((x) => x.proj === p.id && x.station === st.id && x.status === 'open')) bad(st.name + ' is already in use.');
  const id = 'cn_' + rnd(6); await env.DB.batch([mk(env, id, { t: 'cn', proj: p.id, station: st.id, stationName: st.name, cust: str(b.cust, 60), start: Date.now(), status: 'open', day: await today(env), by: nameOf(w) }), bump(env, 'pj')]); return { ok: true, id };
}
async function cyPay(env, p, via, amt, ref, code, desc, w, asat) { // returns { stm, entry, voucher } for one paid sale
  if (via === 'voucher') { const v = (await all(env, 'cv')).find((x) => x.proj === p.id && x.code === str(code, 12).toUpperCase()); if (!v) bad('That voucher code was not found.'); if (v.bal < amt - 0.004) bad('The voucher holds only KES ' + v.bal + '.'); return { stm: [put(env, v.id, { ...v, bal: r2(v.bal - amt) })], voucher: v.id }; }
  if (!['cash', 'mpesa'].includes(via)) bad('Choose cash, M-Pesa or a voucher.'); const cat = await catLike(env, /Cyber, printing and photocopy services/i), e = await entryStm(env, { proj: p, kind: 'income', date: asat, amt, cat: cat.id, catName: cat.name, via, desc, ref, by: nameOf(w) }); return { stm: e.stm, entry: e.id };
}
async function cyStop(env, b, w) {
  const o = await get(env, str(b.id, 40)); if (!o || o.t !== 'cn' || o.status !== 'open') bad('That session is not open.'); const { p } = await pjOf(env, w, o.proj, ['cyber']), ac = await acGet(env, p.id), cy = ac.cy, end = Date.now(), c = cyCharge(cy, end - o.start), asat = await today(env);
  const pay = await cyPay(env, p, String(b.via || 'cash'), c.amt, str(b.ref, 40), b.code, o.stationName + ' · ' + c.min + ' min' + (o.cust ? ' · ' + o.cust : ''), w, asat);
  await env.DB.batch([...pay.stm, put(env, o.id, { ...o, status: 'closed', end, min: c.min, amt: c.amt, via: String(b.via || 'cash'), entry: pay.entry || '', voucher: pay.voucher || '', day: asat }), bump(env, 'pj')]); return { ok: true, min: c.min, amt: c.amt };
}
async function cySale(env, b, w) {
  const { p } = await pjOf(env, w, b.proj, ['cyber']); if (p.status === 'closed') bad('This project is closed.'); const ac = await acGet(env, p.id), it = ((ac.cy || {}).items || []).find((x) => x.name === str(b.item, 40)), qty = Math.round(num(b.qty, 1, 100000, 1)), asat = await today(env);
  const price = it ? it.price : money(b.price), name = it ? it.name : str(b.item, 40) || 'Other', amt = r2(price * qty), via = String(b.via || 'cash');
  const pay = await cyPay(env, p, via, amt, str(b.ref, 40), b.code, name + ' x ' + qty, w, asat); await env.DB.batch([...pay.stm, mk(env, 'cx_' + rnd(6), { t: 'cx', proj: p.id, day: asat, item: name, qty, amt, via, entry: pay.entry || '', voucher: pay.voucher || '', at: Date.now(), by: nameOf(w), status: 'ok' }), bump(env, 'pj')]); return { ok: true, amt };
}
async function cyVoucher(env, b, w) {
  const { p } = await pjOf(env, w, b.proj, ['cyber']), amt = money(b.amt), via = String(b.via || 'cash'), asat = await today(env); if (!['cash', 'mpesa'].includes(via)) bad('Pay for a voucher with cash or M-Pesa.');
  const cat = await catLike(env, /Cyber, printing and photocopy services/i), e = await entryStm(env, { proj: p, kind: 'income', date: asat, amt, cat: cat.id, catName: cat.name, via, desc: 'Prepaid voucher sold', ref: str(b.ref, 40), by: nameOf(w) }), code = String(rnd(6)).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'V' + Date.now() % 99999;
  await env.DB.batch([...e.stm, mk(env, 'cv_' + rnd(6), { t: 'cv', proj: p.id, code, cust: str(b.cust, 60), sold: amt, bal: amt, day: asat, entry: e.id, at: Date.now() }), bump(env, 'pj')]); return { ok: true, code };
}
async function cyVoid(env, b, w) {
  need(R(w).mgr, 'Only the owner (finance) reverses a cafe sale.'); const t = await get(env, str(b.id, 40)), why = str(b.reason, 160); if (!t || !['cn', 'cx'].includes(t.t) || t.status === 'void' || t.status === 'open') bad('Choose a finished session or sale.'); if (why.length < 3) bad('Say why.');
  const st = [put(env, t.id, { ...t, status: 'void', voidWhy: why, voidBy: nameOf(w), voidAt: Date.now() }), bump(env, 'pj')]; if (t.entry) { const e = await get(env, t.entry); if (e && e.status === 'ok') st.push(put(env, e.id, { ...e, status: 'void', voidWhy: why, voidBy: nameOf(w), voidAt: Date.now() }), ...(await revStm(env, e))); }
  if (t.voucher) { const v = await get(env, t.voucher); if (v) st.push(put(env, v.id, { ...v, bal: r2(v.bal + t.amt) })); } await env.DB.batch(st); return { ok: true };
}

/* ---------- owners, directors and beneficiaries ---------- */
// People with a stake who do not clock in: owners, directors, shareholders, partners, investors, landlords and beneficiaries. Each has a share, may be tied
// to one project, to all projects or to the rental property, and every shilling of their private income put into the business (capital or loan) or
// taken out (drawings, dividends, loan repayments) is tracked against them.
const SHR = ['owner', 'director', 'shareholder', 'partner', 'investor', 'landlord', 'trustee', 'beneficiary', 'other'];
async function shSave(env, b, w) {
  need(R(w).mgr || hasRight(w, 'rental'), 'Only the owner or the property manager keeps this register.'); const d = b.data || {}, name = str(d.name, 80); if (name.length < 2) bad('Type the full name.');
  const old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'sh')) fail('not_found', 'Person not found.');
  if ((d.share !== '' && d.share != null && !(Number(d.share) >= 0 && Number(d.share) <= 100)) || (d.fee !== '' && d.fee != null && !(Number(d.fee) >= 0 && Number(d.fee) <= 100))) bad('The share and the fee must be between 0 and 100 percent.');
  const role = SHR.includes(d.role) ? d.role : 'owner', share = num(d.share, 0, 100, 0), fee = num(d.fee, 0, 100, 0); let scope = str(d.scope, 40);
  if (scope && scope !== 'rental') { const p = await get(env, scope); if (!p || p.t !== 'pr') bad('Choose a project, the rental property, or leave it for all projects.'); }
  const id = old ? old.id : 'sh_' + rnd(5), active = d.active !== false, others = (await all(env, 'sh')).filter((x) => x.id !== id && x.active !== false && (x.scope || '') === scope).reduce((a, x) => a + (x.share || 0), 0);
  if (active && others + share > 100.001) bad('The shares for this scope would add up to ' + r2(others + share) + '%. They cannot pass 100%.');
  const doc = { ...(old || {}), t: 'sh', name, role, share, fee, scope, phone: str(d.phone, 20), email: str(d.email, 60), idNo: str(d.idNo, 20), bank: str(d.bank, 60), acc: str(d.acc, 40), user: str(d.user, 40), note: str(d.note, 160), active };
  await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'pj')]); return { ok: true, id };
}
async function rentalNet(env, from, to) {
  const r = (await env.DB.prepare("SELECT data FROM docs WHERE tn=? AND col='rt' AND json_extract(data,'$.t')='py' LIMIT 60000").bind(env.T).all()).results.map((x) => JSON.parse(x.data));
  return r2(r.filter((p) => p.status !== 'void' && p.via !== 'credit' && p.via !== 'deposit' && p.day >= from && p.day <= to).reduce((a, p) => a + p.amt, 0));
}
export async function stakeCalc(env, from, to) {
  const [sh, tx, prs] = await Promise.all([all(env, 'sh'), all(env, 'tx'), all(env, 'pr')]), live = tx.filter((t) => t.status === 'ok'), inP = (t) => t.date >= from && t.date <= to, rent = await rentalNet(env, from, to);
  const profit = (ids) => r2(live.filter((t) => inP(t) && ids.has(t.proj)).reduce((a, t) => a + (t.kind === 'income' ? t.amt : t.kind === 'expense' ? -t.amt : 0), 0)), allIds = new Set(prs.map((p) => p.id));
  return sh.sort((a, c) => a.name.localeCompare(c.name)).map((x) => {
    const m = live.filter((t) => t.sh === x.id && inP(t)), S = (k) => r2(m.filter((t) => t.kind === k).reduce((a, t) => a + t.amt, 0));
    const base = x.scope === 'rental' ? r2(rent * (1 - (x.fee || 0) / 100)) : profit(x.scope ? new Set([x.scope]) : allIds), pshare = r2(base * (x.share || 0) / 100);
    const capin = S('capin'), loanin = S('loanin'), loanout = S('loanout'), draw = S('draw');
    return { id: x.id, name: x.name, role: x.role, share: x.share || 0, scope: x.scope || '', scopeName: x.scope === 'rental' ? 'Rental property' : x.scope ? (prs.find((p) => p.id === x.scope) || {}).name || '' : 'All projects', fee: x.fee || 0, phone: x.phone, email: x.email, idNo: x.idNo, bank: x.bank, acc: x.acc, active: x.active !== false, note: x.note || '', capin, loanin, loanout, draw, base, pshare, owedToThem: r2(loanin - loanout), net: r2(pshare - draw) };
  });
}
async function shStatement(env, b) {
  const x = await get(env, str(b.id, 40)); if (!x || x.t !== 'sh') fail('not_found', 'Person not found.'); const asat = await today(env), from = DAY.test(String(b.from || '')) ? b.from : '2000-01-01', to = DAY.test(String(b.to || '')) ? b.to : asat;
  const calc = (await stakeCalc(env, from, to)).find((r) => r.id === x.id), ent = (await all(env, 'tx')).filter((t) => t.sh === x.id && t.status === 'ok' && t.date >= from && t.date <= to).sort((a, c) => a.date.localeCompare(c.date)).map((t) => ({ date: t.date, no: t.no, kind: t.kind, amt: t.amt, projName: t.projName, via: t.via, source: t.source || '', desc: t.desc }));
  return { person: calc, entries: ent, from, to, asat };
}
async function labourAdd(env, b, w) {
  const sc = await scope(env, w), proj = await get(env, str(b.proj, 40)); if (!proj || proj.t !== 'pr') fail('not_found', 'Choose the project.'); need(canRecord(sc, proj), 'You can only record for the projects you own or manage.'); if (proj.status === 'closed') bad('This project is closed.');
  const wk = await get(env, str(b.wk, 40)); if (!wk || wk.t !== 'wk') fail('not_found', 'Choose the worker.'); const asat = await today(env), date = DAY.test(String(b.date || '')) ? b.date : asat; if (date > asat) bad('The date cannot be in the future.');
  const qty = num(b.qty, 0.25, 366, 0); if (!(qty > 0)) bad('How many ' + wk.unit + 's were worked?'); const rate = num(b.rate, 0, 1e7, wk.rate); if (!(rate > 0)) bad('Type the pay rate.'); const via = VIAS.includes(b.via) ? b.via : 'cash';
  const cats = await catsOf(env), cid = WCAT[wk.kind], e = await entryStm(env, { proj, kind: 'expense', date, amt: r2(qty * rate), cat: cid, catName: catName(cats, cid), via, desc: (qty + ' ' + wk.unit + '(s) at ' + rate + ' ' + (b.note ? '· ' + str(b.note, 60) : '')).trim(), party: wk.name, ref: b.ref, phase: ['prep', 'run', 'expand'].includes(b.phase) ? b.phase : 'run', wk: wk.id, wkName: wk.name, qty, rate, unit: wk.unit, by: nameOf(w) });
  await env.DB.batch([...e.stm, bump(env, 'pj')]); return { ok: true, id: e.id, no: e.doc.no, amt: e.doc.amt };
}
async function xfer(env, b, w) {
  const sc = await scope(env, w); need(sc.r.mgr, 'Only the owner (finance) moves money between projects.'); const from = await get(env, str(b.from, 40)), to = await get(env, str(b.to, 40));
  if (!from || !to || from.t !== 'pr' || to.t !== 'pr') bad('Choose both projects.'); if (from.id === to.id) bad('Choose two different projects.'); if (from.status === 'closed' || to.status === 'closed') bad('A closed project cannot take part.');
  const asat = await today(env), date = DAY.test(String(b.date || '')) ? b.date : asat; if (date > asat) bad('The date cannot be in the future.'); const amt = money(b.amt), why = str(b.note, 120) || 'Transfer';
  const pair = 'pair_' + rnd(5), o = await entryStm(env, { proj: from, kind: 'xout', date, amt, via: 'bank', desc: 'To ' + to.name + ': ' + why, by: nameOf(w), extra: { pair, other: to.id, otherName: to.name } }), i = await entryStm(env, { proj: to, kind: 'xin', date, amt, via: 'bank', desc: 'From ' + from.name + ': ' + why, by: nameOf(w), extra: { pair, other: from.id, otherName: from.name } });
  const s2 = await seq(env, 'tx', 1); i.doc.no = 'EN-' + pad(s2.n, 6);
  await env.DB.batch([...o.stm.slice(0, 1), mk(env, o.id, o.doc), s2.stm[0], mk(env, i.id, i.doc), putStmt(env, 'pj', 'sq_tx', { t: 'sq', n: s2.n }), bump(env, 'pj')]); return { ok: true, pair };
}
async function settle(env, b, w) {
  const sc = await scope(env, w), t = await get(env, str(b.id, 40)); if (!t || t.t !== 'tx' || t.status !== 'ok' || t.via !== 'credit') bad('Choose an entry on credit.'); const proj = await get(env, t.proj); need(canRecord(sc, proj), 'Not allowed.');
  const owed = r2(t.amt - (t.rec || 0)), amt = money(b.amt); if (amt > owed + 0.004) bad('That is more than the KES ' + owed + ' still owed.'); const via = ['cash', 'mpesa', 'bank', 'petty'].includes(b.via) ? b.via : 'cash', asat = await today(env), date = DAY.test(String(b.date || '')) ? b.date : asat; if (date > asat) bad('The date cannot be in the future.');
  const e = await entryStm(env, { proj, kind: t.kind === 'income' ? 'collect' : 'pay', date, amt, via, desc: (t.kind === 'income' ? 'Received for ' : 'Paid for ') + t.no + ' ' + (t.desc || ''), party: t.party, ref: b.ref, by: nameOf(w), extra: { of: t.id, ofNo: t.no } });
  await env.DB.batch([...e.stm, inc(env, t.id, 'rec', amt), bump(env, 'pj')]); return { ok: true, no: e.doc.no };
}
async function entryVoid(env, b, w) {
  need(R(w).mgr, 'Only the owner (finance) reverses an entry.'); const t = await get(env, str(b.id, 40)), why = str(b.reason, 160); if (!t || t.t !== 'tx') fail('not_found', 'Entry not found.'); if (t.status === 'void') bad('Already reversed.'); if (why.length < 3) bad('Say why.');
  if (t.kind === 'disp') bad('A disposal cannot be reversed. Record a correcting entry.'); if (t.via === 'credit' && (t.rec || 0) > 0.004) bad('Reverse the payments against this entry first.');
  const st = [put(env, t.id, { ...t, status: 'void', voidWhy: why, voidBy: nameOf(w), voidAt: Date.now() }), bump(env, 'pj'), ...(await revStm(env, t))];
  if (t.pair) for (const o of (await all(env, 'tx')).filter((x) => x.pair === t.pair && x.id !== t.id && x.status === 'ok')) st.push(put(env, o.id, { ...o, status: 'void', voidWhy: why, voidBy: nameOf(w), voidAt: Date.now() }));
  if (t.of) st.push(inc(env, t.of, 'rec', -t.amt)); if (t.asset) { const a = await get(env, t.asset); if (a) st.push(put(env, a.id, { ...a, status: 'void' })); }
  await env.DB.batch(st); return { ok: true };
}
async function entriesList(env, b, w) {
  const sc = await scope(env, w), from = DAY.test(String(b.from || '')) ? b.from : '0000-01-01', to = DAY.test(String(b.to || '')) ? b.to : '9999-12-31', p = str(b.proj, 40), k = str(b.kind, 12), q = str(b.q, 40).toLowerCase();
  let r = (await all(env, 'tx')).filter((t) => sc.ids.has(t.proj) && t.date >= from && t.date <= to && (!p || t.proj === p) && (!k || t.kind === k) && (!q || (t.desc + ' ' + t.party + ' ' + t.catName + ' ' + t.no).toLowerCase().includes(q)));
  r.sort((a, c) => c.date.localeCompare(a.date) || c.at - a.at); return { entries: r.slice(0, 400), count: r.length };
}

/* ---------- assets ---------- */
async function assetAdd(env, b, w) {
  const sc = await scope(env, w), proj = await get(env, str(b.proj, 40)); if (!proj || proj.t !== 'pr') fail('not_found', 'Choose the project.'); need(canRecord(sc, proj), 'Not allowed.'); if (proj.status === 'closed') bad('This project is closed.');
  const name = str(b.name, 60); if (name.length < 2) bad('Name the asset.'); const kind = ['land', 'structure', 'machinery', 'equipment', 'vehicle', 'livestock', 'other'].includes(b.kind) ? b.kind : 'other', cost = money(b.cost), asat = await today(env), date = DAY.test(String(b.date || '')) ? b.date : asat; if (date > asat) bad('The date cannot be in the future.');
  const life = kind === 'land' ? 0 : num(b.life, 0, 100, 5), salvage = r2(num(b.salvage, 0, cost, 0)), via = VIAS.includes(b.via) ? b.via : 'cash', owner = str(b.owner, 40) || proj.owner || ''; if (owner) { const m = await get(env, owner); if (!m || m.t !== 'mb') bad('Choose a household member.'); }
  const aid = 'as_' + rnd(5), e = await entryStm(env, { proj, kind: 'capex', date, amt: cost, via, desc: 'Bought ' + name, party: b.party, ref: b.ref, phase: ['prep', 'run', 'expand'].includes(b.phase) ? b.phase : 'prep', by: nameOf(w), extra: { asset: aid, assetKind: kind } });
  await env.DB.batch([...e.stm, mk(env, aid, { t: 'as', proj: proj.id, projName: proj.name, name, kind, cost, date, life, salvage, owner, status: 'active', tx: e.id, note: str(b.note, 120), at: Date.now() }), mk(env, 'ow_' + rnd(5), { t: 'ow', what: 'asset', ref: aid, name, proj: proj.name, from: '', to: owner, role: 'owner', day: date, note: 'Acquired', by: nameOf(w), at: Date.now() }), bump(env, 'pj')]); return { ok: true, id: aid };
}
async function assetDispose(env, b, w) {
  const sc = await scope(env, w), a = await get(env, str(b.id, 40)); if (!a || a.t !== 'as' || a.status !== 'active') bad('Choose an asset in use.'); const proj = await get(env, a.proj); need(canRecord(sc, proj), 'Not allowed.');
  const asat = await today(env), date = DAY.test(String(b.date || '')) ? b.date : asat; if (date > asat || date < a.date) bad('Check the date.'); const proceeds = r2(num(b.proceeds, 0, 1e9, 0)), via = ['cash', 'mpesa', 'bank'].includes(b.via) ? b.via : 'cash', nbv = r2(a.cost - depr(a, date));
  const e = await entryStm(env, { proj, kind: 'disp', date, amt: proceeds, via, desc: 'Disposal of ' + a.name + (b.note ? ': ' + str(b.note, 80) : ''), party: b.party, by: nameOf(w), extra: { asset: a.id, nbv, cost: a.cost } });
  await env.DB.batch([...e.stm, put(env, a.id, { ...a, status: 'disposed', disposeDate: date, proceeds, nbvAtDisposal: nbv }), bump(env, 'pj')]); return { ok: true, gain: r2(proceeds - nbv) };
}

/* ---------- statements and reports ---------- */
const sumBy = (a, f) => r2(a.reduce((x, y) => x + f(y), 0));
async function data(env, w, b) {
  const sc = await scope(env, w), asat = await today(env), p = str(b.proj, 40);
  if (p && p !== 'all' && !sc.ids.has(p)) fail('permission_denied', 'You cannot see this project.');
  const ids = p && p !== 'all' ? new Set([p]) : sc.ids, from = DAY.test(String(b.from || '')) ? b.from : asat.slice(0, 4) + '-01-01', to = DAY.test(String(b.to || '')) ? b.to : asat;
  const [txAll, as, cats] = await Promise.all([all(env, 'tx'), all(env, 'as'), catsOf(env)]);
  const tx = txAll.filter((t) => ids.has(t.proj) && t.status === 'ok'), assets = as.filter((a) => ids.has(a.proj) && a.status !== 'void');
  return { sc, asat, from, to, tx, assets, cats, ids, prs: sc.prs.filter((x) => ids.has(x.id)), title: p && p !== 'all' ? (sc.prs.find((x) => x.id === p) || {}).name : 'All projects' };
}
function pl(D) {
  const { tx, assets, cats, from, to } = D, inP = (t) => t.date >= from && t.date <= to, rows = [], inc = tx.filter((t) => t.kind === 'income' && inP(t)), ex = tx.filter((t) => t.kind === 'expense' && inP(t));
  rows.push(['INCOME', '']); const ic = {}; inc.forEach((t) => { ic[t.catName] = r2((ic[t.catName] || 0) + t.amt); }); Object.keys(ic).sort().forEach((k) => rows.push(['  ' + k, ic[k]])); const ti = sumBy(inc, (t) => t.amt); rows.push(['Total income', ti]);
  rows.push(['', ''], ['EXPENSES', '']); let te = 0; const gs = {};
  ex.forEach((t) => { const g = grp(cats, t.cat); (gs[g] = gs[g] || {}); gs[g][t.catName] = r2((gs[g][t.catName] || 0) + t.amt); });
  for (const g of Object.keys(gs).sort()) { const sub = sumBy(Object.keys(gs[g]), (k) => gs[g][k]); te += sub; rows.push(['  ' + g, sub]); Object.keys(gs[g]).sort().forEach((k) => rows.push(['      ' + k, gs[g][k]])); }
  const dep = sumBy(assets, (a) => deprBetween(a, from, to)); if (dep) { rows.push(['  Depreciation of assets', dep]); te += dep; } te = r2(te); rows.push(['Total expenses', te]);
  const gain = sumBy(tx.filter((t) => t.kind === 'disp' && inP(t)), (t) => r2(t.amt - (t.nbv || 0))); if (Math.abs(gain) > 0.004) rows.push(['', ''], [gain >= 0 ? 'Gain on disposal of assets' : 'Loss on disposal of assets', gain]);
  const net = r2(ti - te + gain); rows.push(['', ''], [net >= 0 ? 'NET PROFIT' : 'NET LOSS', net]); return { rows, ti, te, net, dep };
}
function cash(D, upto) {
  const c = { cash: 0, mpesa: 0, bank: 0 }; D.tx.filter((t) => t.date <= upto).forEach((t) => { const e = cashEff(t); if (e) c[t.via] = r2((c[t.via] || 0) + e); }); return c;
}
function bs(D) {
  const { tx, assets, to } = D, u = tx.filter((t) => t.date <= to), c = cash(D, to), cashT = r2(c.cash + c.mpesa + c.bank), byId = Object.fromEntries(u.map((t) => [t.id, t]));
  const ar = sumBy(u.filter((t) => t.kind === 'income' && t.via === 'credit'), (t) => t.amt) - sumBy(u.filter((t) => t.kind === 'collect'), (t) => t.amt);
  const apAll = sumBy(u.filter((t) => (t.kind === 'expense' || t.kind === 'capex') && t.via === 'credit'), (t) => t.amt) - sumBy(u.filter((t) => t.kind === 'pay'), (t) => t.amt);
  const act = assets.filter((a) => a.date <= to && !(a.status === 'disposed' && a.disposeDate && a.disposeDate <= to)), cost = sumBy(act, (a) => a.cost), ad = sumBy(act, (a) => depr(a, to)), nbv = r2(cost - ad);
  const loans = r2(sumBy(u.filter((t) => t.kind === 'loanin'), (t) => t.amt) - sumBy(u.filter((t) => t.kind === 'loanout'), (t) => t.amt));
  const cap = r2(sumBy(u.filter((t) => ['capin', 'xin'].includes(t.kind)), (t) => t.amt) - sumBy(u.filter((t) => ['draw', 'xout'].includes(t.kind)), (t) => t.amt));
  const incAll = sumBy(u.filter((t) => t.kind === 'income'), (t) => t.amt), expAll = sumBy(u.filter((t) => t.kind === 'expense'), (t) => t.amt), depAll = sumBy(assets.filter((a) => a.date <= to), (a) => depr(a, to)), gains = sumBy(u.filter((t) => t.kind === 'disp'), (t) => r2(t.amt - (t.nbv || 0)));
  const ret = r2(incAll - expAll - depAll + gains), assetsT = r2(cashT + ar + nbv), liab = r2(apAll + loans), eq = r2(cap + ret);
  const rows = [['ASSETS', ''], ['  Cash in hand', c.cash], ['  M-Pesa', c.mpesa], ['  Bank', c.bank], ['  Owed to the business (customers)', r2(ar)], ['  Land, structures and equipment at cost', cost], ['  Less depreciation so far', -ad], ['  Land, structures and equipment (net)', nbv], ['Total assets', assetsT], ['', ''], ['LIABILITIES', ''], ['  Owed to suppliers and workers', r2(apAll)], ['  Loans', loans], ['Total liabilities', liab], ['', ''], ['OWNER’S FUNDS', ''], ['  Capital put in, less drawings and transfers out', cap], ['  Profits kept (all years)', ret], ['Total owner’s funds', eq], ['', ''], ['Liabilities and owner’s funds', r2(liab + eq)]];
  return { rows, balanced: Math.abs(assetsT - r2(liab + eq)) < 0.02, assetsT, liab, eq, cashT };
}
function cf(D) {
  const { tx, from, to } = D, inP = (t) => t.date >= from && t.date <= to, byId = Object.fromEntries(D.tx.map((t) => [t.id, t])), E = (f) => sumBy(tx.filter((t) => inP(t) && t.via !== 'credit' && f(t)), (t) => t.amt);
  const opIn = E((t) => t.kind === 'income' || (t.kind === 'collect')), paidFor = (t) => (t.of && byId[t.of] ? byId[t.of].kind : t.kind);
  const opOut = E((t) => t.kind === 'expense' || (t.kind === 'pay' && paidFor(t) === 'expense')), capOut = E((t) => t.kind === 'capex' || (t.kind === 'pay' && paidFor(t) === 'capex')), dispIn = E((t) => t.kind === 'disp');
  const fin = { capin: E((t) => t.kind === 'capin'), xin: E((t) => t.kind === 'xin'), loanin: E((t) => t.kind === 'loanin'), draw: E((t) => t.kind === 'draw'), xout: E((t) => t.kind === 'xout'), loanout: E((t) => t.kind === 'loanout') };
  const o = cash(D, addDays(from, -1)), openT = r2(o.cash + o.mpesa + o.bank), opNet = r2(opIn - opOut), inv = r2(dispIn - capOut), finNet = r2(fin.capin + fin.xin + fin.loanin - fin.draw - fin.xout - fin.loanout), net = r2(opNet + inv + finNet), c = cash(D, to), closeT = r2(c.cash + c.mpesa + c.bank);
  const rows = [['OPERATIONS', ''], ['  Cash received from sales and other income', opIn], ['  Cash paid for expenses', -opOut], ['Net cash from operations', opNet], ['', ''], ['ASSETS (investing)', ''], ['  Bought land, structures, machinery', -capOut], ['  Sold assets', dispIn], ['Net cash from assets', inv], ['', ''], ['FUNDING AND OWNER', ''], ['  Capital put in', fin.capin], ['  Received from other projects (ploughed in)', fin.xin], ['  Loans received', fin.loanin], ['  Drawn out by the owner or household', -fin.draw], ['  Sent to other projects', -fin.xout], ['  Loans repaid', -fin.loanout], ['Net cash from funding', finNet], ['', ''], ['Cash at the start', openT], ['Change in cash', net], ['Cash at the end', closeT]];
  return { rows, ok: Math.abs(openT + net - closeT) < 0.02 };
}
const per = (d, by) => (by === 'year' ? d.slice(0, 4) : by === 'month' ? d.slice(0, 7) : d);
async function report(env, b, w) {
  if (['bz_plan', 'bz_budget', 'bz_profit'].includes(String(b.id || ''))) return planReport(env, b, w, String(b.id));
  const id = String(b.id || ''), D = await data(env, w, b), { tx, assets, cats, from, to, prs } = D, by = ['day', 'month', 'year'].includes(b.by) ? b.by : 'month', inP = (t) => t.date >= from && t.date <= to, S = (rows, cols) => ({ cols, rows, title: D.title, from, to });
  const mbs = await all(env, 'mb'), nm = Object.fromEntries(mbs.map((m) => [m.id, m.name]));
  if (id === 'bz_agency') { const ps = new Set(prs.map((x) => x.id)), ag = (await all(env, 'ag')).filter((t) => ps.has(t.proj) && t.status === 'ok' && t.day >= from && t.day <= to && t.kind !== 'adj'), days = [...new Set(ag.map((t) => t.day))].sort(); const S = (d, k, f) => r2(ag.filter((t) => t.day === d && t.kind === k).reduce((a, t) => a + (f ? t[f] : t.amt), 0)); const rows = days.map((d) => [d, S(d, 'deposit'), S(d, 'withdraw'), S(d, 'airtime'), S(d, 'bill'), r2(ag.filter((t) => t.day === d).reduce((a, t) => a + (t.est || 0), 0)), S(d, 'comm')]); return { cols: ['Day', '#Deposits', '#Withdrawals', '#Airtime', '#Bills', '#Commission earned (estimate)', '#Commission received'], rows, total: ['Total', ...[1, 2, 3, 4, 5, 6].map((i) => r2(rows.reduce((a, r) => a + r[i], 0)))] }; }
  if (id === 'bz_shifts') { const ps = new Set(prs.map((x) => x.id)), sf = (await all(env, 'sf')).filter((x) => ps.has(x.proj) && x.day >= from && x.day <= to).sort((a, c) => c.at - a.at); return { cols: ['Day', 'Attendant', 'Status', '#Float expected', '#Float counted', '#Cash expected', '#Cash counted', '#Float variance', '#Cash variance', 'Reason'], rows: sf.map((x) => [x.day, x.by, x.status, x.expF ?? '', x.cntF ?? '', x.expC ?? '', x.cntC ?? '', x.varF ?? '', x.varC ?? '', x.note || '']) }; }
  if (id === 'bz_cyber') { const ps = new Set(prs.map((x) => x.id)), cn = (await all(env, 'cn')).filter((x) => ps.has(x.proj) && x.status === 'closed' && x.day >= from && x.day <= to), cx = (await all(env, 'cx')).filter((x) => ps.has(x.proj) && x.status === 'ok' && x.day >= from && x.day <= to), days = [...new Set([...cn.map((x) => x.day), ...cx.map((x) => x.day)])].sort(); const rows = days.map((d) => { const a = cn.filter((x) => x.day === d), c = cx.filter((x) => x.day === d); return [d, a.length, a.reduce((s, x) => s + x.min, 0), r2(a.reduce((s, x) => s + x.amt, 0)), r2(c.reduce((s, x) => s + x.amt, 0))]; }); return { cols: ['Day', '#Sessions', '#Minutes', '#Session charges', '#Printing and other sales'], rows, total: ['Total', ...[1, 2, 3, 4].map((i) => r2(rows.reduce((a, r) => a + r[i], 0)))] }; }
  if (id === 'bz_stake') { const rs = await stakeCalc(env, D.from, D.to); return { cols: ['Name', 'Role', 'Scope', '#Share %', '#Capital put in', '#Loans in', '#Loans repaid', '#Drawn / paid out', '#Profit base', '#Share of profit', '#Share less drawn'], rows: rs.map((x) => [x.name, x.role, x.scopeName, x.share, x.capin, x.loanin, x.loanout, x.draw, x.base, x.pshare, x.net]) }; }
  if (id === 'bz_pl') { const x = pl(D); return S(x.rows, ['Item', '#Amount (KES)']); }
  if (id === 'bz_bs') { const x = bs(D); return { ...S(x.rows, ['Item', '#Amount (KES)']), note: x.balanced ? 'As at ' + to + '. The balance sheet balances.' : 'As at ' + to + '. Does not balance, please check entries.' }; }
  if (id === 'bz_cash') { const x = cf(D); return S(x.rows, ['Item', '#Amount (KES)']); }
  if (id === 'bz_period') {
    const m = {}; tx.filter(inP).forEach((t) => { const k = per(t.date, by), r = m[k] = m[k] || { i: 0, e: 0, c: 0 }; if (t.kind === 'income') r.i += t.amt; else if (t.kind === 'expense') r.e += t.amt; else if (t.kind === 'capex') r.c += t.amt; });
    let run = 0; const rows = Object.keys(m).sort().map((k) => { const n = r2(m[k].i - m[k].e); run = r2(run + n); return [k, r2(m[k].i), r2(m[k].e), n, run, r2(m[k].c)]; }); rows.push(['Total', sumBy(rows, (x) => x[1]), sumBy(rows, (x) => x[2]), sumBy(rows, (x) => x[3]), '', sumBy(rows, (x) => x[5])]);
    return S(rows, [by === 'day' ? 'Day' : by === 'year' ? 'Year' : 'Month', '#Income', '#Expenses', '#Income less expenses', '#Running total', '#Spent on assets']);
  }
  if (id === 'bz_proj') {
    const spent = {}; D.sc.prs.forEach((p) => { spent[p.id] = 0; }); tx.filter((t) => ['expense', 'capex'].includes(t.kind)).forEach((t) => { spent[t.proj] = r2((spent[t.proj] || 0) + t.amt); });
    const rows = prs.map((p) => { const d = { ...D, tx: tx.filter((t) => t.proj === p.id), assets: assets.filter((a) => a.proj === p.id) }, x = pl(d), pin = sumBy(d.tx.filter((t) => t.kind === 'xin' && inP(t)), (t) => t.amt), pout = sumBy(d.tx.filter((t) => t.kind === 'xout' && inP(t)), (t) => t.amt); return [p.name, p.kind, p.status, p.ownerName || nm[p.owner] || '', x.ti, x.te, x.net, pin, pout, p.budget || 0, p.budget ? r2(100 * (spent[p.id] || 0) / p.budget) : '']; });
    rows.push(['Total', '', '', '', sumBy(rows, (x) => x[4]), sumBy(rows, (x) => x[5]), sumBy(rows, (x) => x[6]), sumBy(rows, (x) => x[7]), sumBy(rows, (x) => x[8]), sumBy(rows, (x) => x[9]), '']);
    return S(rows, ['Project', 'Kind', 'Status', 'Owner', '#Income', '#Expenses (with depreciation)', '#Profit or loss', '#Money received from other projects', '#Money sent to other projects', '#Budget', '#% of budget spent']);
  }
  if (id === 'bz_cat') {
    const m = {}; tx.filter((t) => t.kind === 'expense' && inP(t)).forEach((t) => { const k = m[t.catName] = m[t.catName] || { g: grp(cats, t.cat), prep: 0, run: 0, expand: 0 }; k[t.phase || 'run'] = r2(k[t.phase || 'run'] + t.amt); });
    const rows = Object.keys(m).sort((a, c) => m[a].g.localeCompare(m[c].g) || a.localeCompare(c)).map((k) => [m[k].g, k, m[k].prep, m[k].run, m[k].expand, r2(m[k].prep + m[k].run + m[k].expand)]); rows.push(['Total', '', ...[2, 3, 4, 5].map((i) => sumBy(rows, (x) => x[i]))]);
    return S(rows, ['Group', 'Expense', '#Preparation and set-up', '#Operations', '#Expansion', '#Total']);
  }
  if (id === 'bz_assets') { const rows = assets.filter((a) => a.date <= to).map((a) => { const dp = depr(a, to); return [a.projName, a.name, a.kind, nm[a.owner] || '', a.date, a.cost, dp, a.status === 'disposed' && a.disposeDate <= to ? 0 : r2(a.cost - dp), a.status === 'disposed' ? 'Disposed ' + a.disposeDate : 'In use']; }); rows.push(['Total', '', '', '', '', sumBy(rows, (x) => x[5]), sumBy(rows, (x) => x[6]), sumBy(rows, (x) => x[7]), '']); return S(rows, ['Project', 'Asset', 'Kind', 'Owner', 'Bought', '#Cost', '#Depreciation', '#Net value', 'Status']); }
  if (id === 'bz_credit') { const rows = tx.filter((t) => ['income', 'expense', 'capex'].includes(t.kind) && t.via === 'credit' && t.date <= to && r2(t.amt - (t.rec || 0)) > 0.004).sort((a, c) => a.date.localeCompare(c.date)).map((t) => [t.kind === 'income' ? 'Owed to us' : 'We owe', t.party || '', t.projName, t.no, t.date, t.desc, r2(t.amt), r2(t.amt - (t.rec || 0)), days(t.date, to)]); rows.push(['Total owed to us', '', '', '', '', '', '', sumBy(rows.filter((x) => x[0] === 'Owed to us'), (x) => x[7]), ''], ['Total we owe', '', '', '', '', '', '', sumBy(rows.filter((x) => x[0] === 'We owe'), (x) => x[7]), '']); return S(rows, ['Type', 'Who', 'Project', 'Entry', 'Date', 'Details', '#Amount', '#Balance', '#Days']); }
  if (id === 'bz_member') {
    const m = {}; tx.filter((t) => t.member && inP(t) && ['income', 'expense'].includes(t.kind)).forEach((t) => { const r = m[t.member] = m[t.member] || { e: {}, i: 0 }; if (t.kind === 'income') r.i = r2(r.i + t.amt); else { const g = grp(cats, t.cat); r.e[g] = r2((r.e[g] || 0) + t.amt); } });
    const rows = Object.keys(m).map((k) => [nm[k] || '', m[k].e.Education || 0, m[k].e.Household || 0, sumBy(Object.keys(m[k].e).filter((g) => !['Education', 'Household'].includes(g)), (g) => m[k].e[g]), sumBy(Object.keys(m[k].e), (g) => m[k].e[g]), m[k].i]); rows.push(['Total', ...[1, 2, 3, 4, 5].map((i) => sumBy(rows, (x) => x[i]))]); return S(rows, ['Member', '#Education', '#Household', '#Other', '#Total spent on or by', '#Income received']);
  }
  if (id === 'bz_attend') { const m = {}; tx.filter((t) => t.sheet && t.kind === 'expense' && inP(t)).forEach((t) => { const k = t.wk + '|' + t.proj, r = m[k] = m[k] || { n: t.wkName, p: t.projName, d: new Set(), q: 0, a: 0 }; r.d.add(t.date); r.q += t.qty || 0; r.a = r2(r.a + t.amt); }); const rows = Object.keys(m).map((k) => [m[k].n, m[k].p, m[k].d.size, m[k].q, m[k].a]).sort((a, c) => a[0].localeCompare(c[0])); rows.push(['Total', '', '', sumBy(rows, (x) => x[3]), sumBy(rows, (x) => x[4])]); return S(rows, ['Worker', 'Project', '#Days on site', '#Units worked', '#Paid']); }
  if (id === 'bz_labour') { const m = {}; tx.filter((t) => t.wk && t.kind === 'expense' && inP(t)).forEach((t) => { const r = m[t.wk] = m[t.wk] || { n: t.wkName, q: 0, a: 0, o: 0, u: t.unit }; r.q += t.qty || 0; r.a = r2(r.a + t.amt); r.o = r2(r.o + (t.via === 'credit' ? t.amt - (t.rec || 0) : 0)); }); const rows = Object.keys(m).map((k) => [m[k].n, m[k].u, m[k].q, m[k].a, m[k].o]); rows.push(['Total', '', '', sumBy(rows, (x) => x[3]), sumBy(rows, (x) => x[4])]); return S(rows, ['Worker', 'Paid per', '#Quantity', '#Paid or due', '#Still owed']); }
  if (id === 'bz_xfer') { const rows = tx.filter((t) => t.kind === 'xout' && inP(t)).sort((a, c) => a.date.localeCompare(c.date)).map((t) => [t.date, t.no, t.projName, t.otherName, t.amt, t.desc]); rows.push(['Total', '', '', '', sumBy(rows, (x) => x[4]), '']); return S(rows, ['Date', 'Entry', 'From', 'To', '#Amount', 'Details']); }
  if (id === 'bz_own') { const lg = (await all(env, 'ow')).filter((o) => !o.proj || prs.some((p) => p.name === o.proj || p.id === o.ref)).sort((a, c) => c.at - a.at); return S(lg.map((o) => [o.day, o.what === 'asset' ? 'Asset' : 'Project', o.name, o.role, nm[o.from] || '', nm[o.to] || '', o.note, o.by]), ['Date', 'What', 'Name', 'Role', 'From', 'To', 'Why', 'Done by']); }
  if (id === 'bz_ledger') { const rows = tx.filter(inP).sort((a, c) => a.date.localeCompare(c.date) || a.at - c.at).map((t) => [t.date, t.no, t.projName, t.kind, t.catName || '', t.desc, t.party, t.via, SIGN[t.kind] > 0 ? t.amt : '', SIGN[t.kind] < 0 ? t.amt : '', t.by]); return S(rows, ['Date', 'Entry', 'Project', 'Kind', 'Category', 'Details', 'Who', 'How', '#Money in', '#Money out', 'Recorded by']); }
  if (id === 'bz_needs') { const rows = (await all(env, 'nd')).filter((n) => !n.proj || D.ids.has(n.proj)).sort((a, c) => ({ high: 0, normal: 1, low: 2 }[a.prio] - { high: 0, normal: 1, low: 2 }[c.prio])).map((n) => [n.item, nm[n.member] || '', n.prio, n.due || '', n.status, n.est]); rows.push(['Total needed', '', '', '', '', sumBy(rows.filter((x) => x[4] === 'needed'), (x) => x[5])]); return S(rows, ['Need', 'For', 'Priority', 'By', 'Status', '#Estimate']); }
  bad('Unknown report.');
}
async function dash(env, w) {
  const D = await data(env, w, {}), asat = D.asat, mo = asat.slice(0, 7), yr = asat.slice(0, 4), f = (t, from) => t.date >= from && t.date <= asat;
  const fig = (list, from) => { const i = sumBy(list.filter((t) => t.kind === 'income' && f(t, from)), (t) => t.amt), e = sumBy(list.filter((t) => t.kind === 'expense' && f(t, from)), (t) => t.amt); return { i, e, n: r2(i - e) }; };
  const rows = D.prs.map((p) => { const l = D.tx.filter((t) => t.proj === p.id); return { id: p.id, name: p.name, kind: p.kind, status: p.status, owner: p.owner, day: fig(l, asat), month: fig(l, mo + '-01'), year: fig(l, yr + '-01-01'), budget: p.budget || 0, spent: sumBy(l.filter((t) => ['expense', 'capex'].includes(t.kind)), (t) => t.amt), bal: sumBy(l, cashEff), rentLink: !!p.rentLink }; });
  const c = cash(D, asat), owed = sumBy(D.tx.filter((t) => t.kind === 'income' && t.via === 'credit'), (t) => t.amt - (t.rec || 0)), owe = sumBy(D.tx.filter((t) => ['expense', 'capex'].includes(t.kind) && t.via === 'credit'), (t) => t.amt - (t.rec || 0));
  return { asat, rows, total: { day: fig(D.tx, asat), month: fig(D.tx, mo + '-01'), year: fig(D.tx, yr + '-01-01') }, cash: c, owed, owe, recent: D.tx.sort((a, b) => b.at - a.at).slice(0, 8) };
}


/* ---------- budget planner, projections and profit analysis ---------- */
const del = (env, id) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'pj/' + id);
async function projOf(env, sc, id, forWrite, w) {
  const p = await get(env, str(id, 40)); if (!p || p.t !== 'pr') fail('not_found', 'Choose the project.'); if (!sc.ids.has(p.id)) fail('permission_denied', 'You cannot see this project.');
  if (forWrite) { need(canRecord(sc, p), 'Only the owner, or the project operator of this project, changes its plan.'); if (p.status === 'closed') bad('This project is closed.'); } return p;
}
const defPlan = (p, asat) => ({ t: 'bp', proj: p.id, projName: p.name, start: asat.slice(0, 7), months: 12, open: 0, lines: [], note: '' });
async function planSave(env, b, w) {
  const sc = await scope(env, w), p = await projOf(env, sc, b.proj, true), asat = await today(env), d = b.data || {}, cats = await catsOf(env), old = await get(env, 'bp_' + p.id);
  const start = YM.test(String(d.start || '')) ? d.start : asat.slice(0, 7), months = Math.floor(num(d.months, 1, 60, 12)), open = r2(num(d.open, 0, 1e9, 0)), src = Array.isArray(d.lines) ? d.lines.slice(0, 300) : [], lines = [], seen = new Set();
  for (const x of src) {
    const type = ['income', 'expense', 'capex'].includes(x.type) ? x.type : bad('Choose income, expense or asset for every line.'), how = ['once', 'monthly', 'total'].includes(x.how) ? x.how : 'once', month = YM.test(String(x.month || '')) ? x.month : start;
    const qty = num(x.qty, 0, 1e7, 0), rate = r2(num(x.rate, 0, 1e9, 0)), amount = r2(num(x.amount, 0, 1e9, 0)), l = { id: /^[\w-]{3,24}$/.test(String(x.id || '')) && !seen.has(x.id) ? x.id : 'l' + rnd(4), type, how: type === 'capex' ? 'once' : how, month, months: type === 'capex' ? 1 : Math.floor(num(x.months, 1, 60, 1)), qty, rate, amount, unit: str(x.unit, 16), phase: ['prep', 'run', 'expand'].includes(x.phase) ? x.phase : 'run', name: str(x.name, 60), note: str(x.note, 100) };
    if (!(lineAmt(l) > 0)) bad('Every line needs an amount (or a quantity and a rate).'); seen.add(l.id);
    if (type === 'capex') { if (l.name.length < 2) bad('Name each asset or structure.'); l.life = num(x.life, 0, 100, 5); l.salvage = r2(num(x.salvage, 0, lineAmt(l), 0)); if (x.layout) l.layout = str(x.layout, 40); }
    else { const c = cats.find((k) => k.id === str(x.cat, 40) && k.type === type); if (!c) bad('Choose the category for ' + (l.name || 'every line') + '.'); l.cat = c.id; l.catName = c.name; l.group = c.group; if (!l.name) l.name = c.name; }
    lines.push(l);
  }
  const tot = planCalc(lines, start, months, open).total, doc = { ...(old || {}), t: 'bp', proj: p.id, projName: p.name, start, months, open, lines, note: str(d.note, 300), by: nameOf(w), upd: Date.now(), at: old ? old.at : Date.now() };
  await env.DB.batch([old ? put(env, 'bp_' + p.id, doc) : mk(env, 'bp_' + p.id, doc), put(env, p.id, { ...p, budget: r2(tot.exp + tot.cap) }), bump(env, 'pj')]); return { ok: true, budget: r2(tot.exp + tot.cap) };
}
/** Start a plan from what was really spent over the last months (average per month by category). */
async function planSeed(env, b, w) {
  const sc = await scope(env, w), p = await projOf(env, sc, b.proj, true), asat = await today(env), back = Math.floor(num(b.back, 1, 24, 3)), from = ymAdd(asat.slice(0, 7), -back) + '-01', to = asat.slice(0, 7) + '-00';
  const tx = (await all(env, 'tx')).filter((t) => t.proj === p.id && t.status === 'ok' && ['income', 'expense'].includes(t.kind) && t.date >= from && t.date < asat.slice(0, 7) + '-01'), m = {};
  tx.forEach((t) => { const k = t.kind + '|' + t.cat, r = m[k] = m[k] || { type: t.kind, cat: t.cat, name: t.catName, a: 0 }; r.a = r2(r.a + t.amt); });
  const cats = await catsOf(env), next = ymAdd(asat.slice(0, 7), 1), lines = Object.values(m).map((r) => ({ id: 'l' + rnd(4), type: r.type, cat: r.cat, name: r.name, how: 'monthly', month: next, months: 12, qty: 0, rate: 0, amount: r2(r.a / back), unit: '', phase: 'run', note: 'Average of the last ' + back + ' months' })).filter((l) => l.amount > 0 && cats.some((c) => c.id === l.cat));
  return { lines, back };
}
async function planLoad(env) { const [plans, tx, cats, lys] = await Promise.all([all(env, 'bp'), all(env, 'tx'), catsOf(env), all(env, 'ly')]); return { plans, tx, cats, lys }; }
/** Plan, actual and forecast for one project, or all visible projects together. */
function planBundle(L, ids, asat) {
  const plans = L.plans.filter((x) => ids.has(x.proj)); if (!plans.length) return null;
  const thisYm = asat.slice(0, 7), start = plans.map((x) => x.start).sort()[0], end = plans.map((x) => ymAdd(x.start, x.months - 1)).sort().pop(), n = Math.min(60, ymDiff(start, end) + 1);
  const lines = plans.flatMap((x) => x.lines.map((l) => ({ ...l, proj: x.proj }))), open = r2(plans.reduce((a, x) => a + (x.open || 0), 0)), P = planCalc(lines, start, n, open);
  const ix = Object.fromEntries(P.months.map((m, i) => [m, i])), A = { inc: Array(n).fill(0), exp: Array(n).fill(0), cap: Array(n).fill(0) }, ab = {};
  L.tx.filter((t) => ids.has(t.proj) && t.status === 'ok' && ['income', 'expense', 'capex'].includes(t.kind) && ix[t.date.slice(0, 7)] != null).forEach((t) => {
    const i = ix[t.date.slice(0, 7)], f = t.kind === 'income' ? 'inc' : t.kind === 'expense' ? 'exp' : 'cap'; A[f][i] = r2(A[f][i] + t.amt);
    const k = t.kind === 'capex' ? 'capex' : t.kind + '|' + t.cat; ab[k] = r2((ab[k] || 0) + t.amt);
  });
  const F = { inc: [], exp: [], cap: [], cum: [] }; let c = open, aInc = 0, aExp = 0;
  P.months.forEach((m, i) => {
    const past = m < thisYm, cur = m === thisYm, pick = (a, p2) => (past ? a : cur ? Math.max(a, p2) : p2);
    const fi = pick(A.inc[i], P.inc[i]), fe = pick(A.exp[i], P.exp[i]), fc = pick(A.cap[i], P.cap[i]); F.inc.push(r2(fi)); F.exp.push(r2(fe)); F.cap.push(r2(fc)); c = r2(c + fi - fe - fc); F.cum.push(c);
    if (m <= thisYm) { aInc += A.inc[i]; aExp += A.exp[i]; }
  });
  const sumA = (a) => r2(a.reduce((x, y) => x + y, 0)), fInc = sumA(F.inc), fExp = sumA(F.exp), fCap = sumA(F.cap), fDep = P.total.dep;
  const rows = [];
  for (const g of ['income', 'expense']) P.by.filter((r) => r.type === g).sort((a, b2) => (a.group || '').localeCompare(b2.group || '') || a.name.localeCompare(b2.name)).forEach((r) => { const act = ab[g + '|' + r.cat] || 0; rows.push({ type: g, group: r.group, name: r.name, plan: r.plan, actual: act }); });
  P.by.filter((r) => r.type === 'capex').forEach((r) => rows.push({ type: 'capex', group: 'Assets and structures', name: r.name, plan: r.plan, actual: null }));
  const planned = new Set(P.by.filter((r) => r.type !== 'capex').map((r) => r.type + '|' + r.cat)); Object.keys(ab).filter((k) => k !== 'capex' && !planned.has(k)).forEach((k) => { const cat = L.cats.find((x) => x.id === k.split('|')[1]) || {}; rows.push({ type: k.split('|')[0], group: cat.group || '', name: (cat.name || k) + ' (not planned)', plan: 0, actual: ab[k] }); });
  rows.push({ type: 'capex', group: 'Assets and structures', name: 'Assets bought (actual, all)', plan: 0, actual: ab.capex || 0 });
  const summary = { ...P.total, margin: P.margin, roi: P.roi, payback: P.payback, breakEven: P.breakEven, lowCash: P.lowCash, lowMonth: P.lowMonth, open, actInc: r2(aInc), actExp: r2(aExp), actProfit: r2(aInc - aExp), fcInc: fInc, fcExp: fExp, fcCap: fCap, fcProfit: r2(fInc - fExp - fDep), fcMargin: fInc > 0 ? r2(100 * (fInc - fExp - fDep) / fInc) : 0, endCash: F.cum[n - 1] };
  return { start, end, months: P.months, planned: { inc: P.inc, exp: P.exp, cap: P.cap, dep: P.dep, profit: P.profit, flow: P.flow, cum: P.cum, cumProfit: P.cumProfit }, actual: A, forecast: F, rows, summary, thisYm };
}
async function planView(env, b, w) {
  const sc = await scope(env, w), asat = await today(env), p = str(b.proj, 40), cats = await catsOf(env);
  if (p && p !== 'all') { const pr = await projOf(env, sc, p, false, w), plan = (await get(env, 'bp_' + pr.id)) || defPlan(pr, asat), L = await planLoad(env); return { proj: { id: pr.id, name: pr.name, kind: pr.kind, status: pr.status, canEdit: canRecord(sc, pr) && pr.status !== 'closed' }, plan, view: planBundle(L, new Set([pr.id]), asat), asat }; }
  const L = await planLoad(env); return { plan: null, view: planBundle(L, sc.ids, asat), asat, cats: undefined };
}
async function planReport(env, b, w, id) {
  const sc = await scope(env, w), asat = await today(env), p = str(b.proj, 40), L = await planLoad(env); if (p && p !== 'all' && !sc.ids.has(p)) fail('permission_denied', 'You cannot see this project.');
  const ids = p && p !== 'all' ? new Set([p]) : sc.ids, title = p && p !== 'all' ? (sc.prs.find((x) => x.id === p) || {}).name : 'All projects', S = (rows, cols, note) => ({ cols, rows, title, from: '', to: asat, note });
  if (id === 'bz_profit') {
    const rows = []; for (const pr of sc.prs.filter((x) => ids.has(x.id))) { const v = planBundle(L, new Set([pr.id]), asat); if (!v) continue; const s = v.summary; rows.push([pr.name, pr.kind, s.inc, r2(s.exp + s.dep), s.profit, s.margin, s.cap, s.roi, s.payback || '', s.breakEven || '', s.actInc, s.actExp, s.actProfit, s.fcProfit, s.fcMargin]); }
    if (rows.length > 1) { const t = (i) => r2(rows.reduce((a, x) => a + (x[i] || 0), 0)); rows.push(['Total', '', t(2), t(3), t(4), t(2) > 0 ? r2(100 * t(4) / t(2)) : 0, t(6), '', '', '', t(10), t(11), t(12), t(13), '']); }
    return S(rows, ['Project', 'Kind', '#Planned income', '#Planned costs (with depreciation)', '#Planned profit', '#Margin %', '#Spent on assets', '#Return on cost %', 'Pays back in', 'Profit passes zero in', '#Actual income so far', '#Actual expenses so far', '#Actual profit so far', '#Forecast profit (whole plan)', '#Forecast margin %'], 'Planned figures come from each project\'s budget plan. Actual figures are the entries recorded so far. The forecast is actual to the last full month plus the plan for the rest.');
  }
  const v = planBundle(L, ids, asat); if (!v) return S([], ['Month'], 'No budget plan yet for this project. Open Budget planner and add lines.');
  if (id === 'bz_plan') {
    const rows = v.months.map((m, i) => [m, v.planned.inc[i], v.planned.exp[i], r2(v.planned.inc[i] - v.planned.exp[i]), v.planned.cap[i], v.planned.cum[i], v.actual.inc[i], v.actual.exp[i], r2(v.actual.inc[i] - v.actual.exp[i]), v.forecast.inc[i], v.forecast.exp[i], r2(v.forecast.inc[i] - v.forecast.exp[i]), v.forecast.cum[i]]);
    const t = (i) => r2(rows.reduce((a, x) => a + x[i], 0)); rows.push(['Total', t(1), t(2), t(3), t(4), '', t(6), t(7), t(8), t(9), t(10), t(11), '']);
    return S(rows, ['Month', '#Planned income', '#Planned expenses', '#Planned profit before depreciation', '#Planned assets', '#Planned cash balance', '#Actual income', '#Actual expenses', '#Actual profit before depreciation', '#Forecast income', '#Forecast expenses', '#Forecast profit before depreciation', '#Forecast cash balance'], 'Forecast = what was actually recorded for past months and the plan (or what is already recorded, if more) for this month and later.');
  }
  if (id === 'bz_budget') {
    const lab = { income: 'Income', expense: 'Expense', capex: 'Assets and structures' }, rows = v.rows.map((r) => [lab[r.type], r.group || '', r.name, r.plan, r.actual == null ? '' : r.actual, r.actual == null ? '' : r2(r.type === 'income' ? r.actual - r.plan : r.plan - r.actual), r.actual == null || !r.plan ? '' : r2(100 * r.actual / r.plan)]);
    return S(rows, ['Type', 'Group', 'Item', '#Planned', '#Actual so far', '#Difference (positive is good)', '#% of plan'], 'Difference: for income, actual minus plan; for expenses, plan minus actual.');
  }
  bad('Unknown report.');
}
const LKINDS = ['plot', 'house', 'store', 'water', 'road', 'fence', 'tree', 'office', 'other'];
async function layoutSave(env, b, w) {
  const sc = await scope(env, w), p = await projOf(env, sc, b.proj, true), d = b.data || {}, old = b.id ? await get(env, str(b.id, 40)) : null; if (old && (old.t !== 'ly' || old.proj !== p.id)) fail('not_found', 'Design not found.');
  const name = str(d.name, 60); if (name.length < 2) bad('Name the design.'); const W = num(d.w, 5, 5000, 100), H = num(d.h, 5, 5000, 60), items = (Array.isArray(d.items) ? d.items : []).slice(0, 200).map((x) => ({ id: /^[\w-]{3,24}$/.test(String(x.id || '')) ? x.id : 'i' + rnd(4), name: str(x.name, 40), kind: LKINDS.includes(x.kind) ? x.kind : 'other', x: r2(num(x.x, 0, W, 0)), y: r2(num(x.y, 0, H, 0)), w: r2(num(x.w, 0.5, W, 5)), h: r2(num(x.h, 0.5, H, 5)), cost: r2(num(x.cost, 0, 1e9, 0)), life: num(x.life, 0, 100, 10), note: str(x.note, 100) }));
  const id = old ? old.id : 'ly_' + rnd(5), doc = { ...(old || {}), t: 'ly', proj: p.id, projName: p.name, name, w: W, h: H, items, by: nameOf(w), upd: Date.now(), at: old ? old.at : Date.now() };
  await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'pj')]); return { ok: true, id };
}
async function layoutToPlan(env, b, w) {
  const sc = await scope(env, w), ly = await get(env, str(b.id, 40)); if (!ly || ly.t !== 'ly') fail('not_found', 'Design not found.'); const p = await projOf(env, sc, ly.proj, true), asat = await today(env), plan = (await get(env, 'bp_' + p.id)) || defPlan(p, asat);
  const month = YM.test(String(b.month || '')) ? b.month : plan.start, items = ly.items.filter((i) => i.cost > 0), keep = plan.lines.filter((l) => !(l.layout && l.layout.startsWith(ly.id + ':')));
  const add = items.map((i) => ({ id: 'l' + rnd(4), type: 'capex', how: 'once', month, months: 1, qty: 0, rate: 0, amount: i.cost, unit: '', phase: 'prep', name: i.name || i.kind, note: 'From design: ' + ly.name, life: i.kind === 'plot' || i.kind === 'tree' ? 0 : i.life, salvage: 0, layout: ly.id + ':' + i.id }));
  const lines = [...keep, ...add], doc = { ...plan, lines, upd: Date.now(), by: nameOf(w), at: plan.at || Date.now() }, tot = planCalc(lines, plan.start, plan.months, plan.open).total, old = await get(env, 'bp_' + p.id);
  await env.DB.batch([old ? put(env, 'bp_' + p.id, doc) : mk(env, 'bp_' + p.id, doc), put(env, p.id, { ...p, budget: r2(tot.exp + tot.cap) }), bump(env, 'pj')]); return { ok: true, added: add.length };
}


/* ---------- rental income into a project (the Rental module stays the record of rents; this only copies the income) ---------- */
const RVIA = { cash: 'cash', mpesa: 'mpesa', paybill: 'mpesa', till: 'mpesa', pochi: 'mpesa', coop: 'bank', bank: 'bank', cheque: 'bank', deposit: 'bank' };
async function rentalSync(env, w) {
  need(R(w).mgr, 'Only the owner (finance) brings in the rental income.'); needMod(env, 'rental');
  const pj = (await all(env, 'pr')).find((x) => x.rentLink && x.status !== 'closed'); if (!pj) bad('Open the rental project and tick "Bring in the income from the Rental module" first.');
  const rt = async (t) => (await env.DB.prepare("SELECT id,data FROM docs WHERE tn=? AND col='rt' AND json_extract(data,'$.t')=? LIMIT 50000").bind(env.T, t).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
  const [pys, ivs, txs] = await Promise.all([rt('py'), rt('iv'), all(env, 'tx')]), kind = Object.fromEntries(ivs.map((i) => [i.id, i.kind])), have = new Map(txs.filter((t) => t.src && t.src.startsWith('rt:')).map((t) => [t.src, t]));
  const asat = await today(env); let added = 0, voided = 0, skipped = 0, amount = 0;
  for (const p of pys.sort((a, c) => (a.at || 0) - (c.at || 0))) {
    const src = 'rt:' + p.id, ex = have.get(src);
    if (p.status === 'void') { if (ex && ex.status === 'ok' && !(ex.rec > 0.004)) { await env.DB.batch([put(env, ex.id, { ...ex, status: 'void', voidWhy: 'Payment reversed in Rental', voidBy: 'Rental link', voidAt: Date.now() }), bump(env, 'pj')]); voided++; } continue; }
    if (ex) continue;
    const amt = r2((p.alloc || []).filter((a) => kind[a.inv] !== 'deposit').reduce((x, a) => x + a.amt, 0)); if (!(amt > 0)) { skipped++; continue; }
    const date = p.day && p.day <= asat && p.day >= (pj.start || '0000-00-00') ? p.day : (p.day && p.day < (pj.start || '') ? pj.start : asat);
    const e = await entryStm(env, { proj: pj, kind: 'income', date, amt, cat: 'in_rentreceived', catName: 'Rent received', via: RVIA[p.via] || 'cash', desc: 'Rent receipt ' + p.no, party: p.tenantName, ref: p.ref, phase: 'run', by: 'Rental link', extra: { src } });
    await env.DB.batch([...e.stm, mk(env, 'n_rt_' + p.id, { t: 'mn' }), bump(env, 'pj')]); added++; amount = r2(amount + amt);
  }
  return { ok: true, project: pj.name, added, voided, skipped, amount };
}

/* ---------- casual-worker day sheets: attendance register that pays into Labour entries ---------- */
async function sheetBody(env, b, sc, proj) {
  const asat = await today(env), date = DAY.test(String(b.date || '')) ? b.date : asat; if (date > asat) bad('The date cannot be in the future.');
  const raw = (Array.isArray(b.lines) ? b.lines : []).slice(0, 200); if (!raw.length) bad('Add at least one worker.'); const seen = new Set(), lines = [];
  for (const l of raw) {
    const wk = await get(env, str(l.wk, 40)); if (!wk || wk.t !== 'wk') bad('One of the workers was not found.'); if (seen.has(wk.id)) bad(wk.name + ' is on the sheet twice.'); seen.add(wk.id);
    const qty = num(l.qty, 0.25, 31, 0); if (!(qty > 0)) bad('How much did ' + wk.name + ' work?'); const rate = num(l.rate, 0, 1e7, wk.rate); if (!(rate > 0)) bad('Type the pay rate for ' + wk.name + '.');
    lines.push({ wk: wk.id, name: wk.name, kind: wk.kind, unit: wk.unit, qty, rate, amt: r2(qty * rate), note: str(l.note, 60), tin: str(l.tin, 8), tout: str(l.tout, 8) });
  }
  return { date, task: str(b.task, 100), phase: ['prep', 'run', 'expand'].includes(b.phase) ? b.phase : 'run', lines, total: r2(lines.reduce((a, l) => a + l.amt, 0)) };
}
async function sheetSave(env, b, w) {
  const sc = await scope(env, w), old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'ds')) fail('not_found', 'Sheet not found.'); if (old && old.status !== 'open') bad('A paid sheet cannot be changed.');
  const proj = await get(env, str(old ? old.proj : b.proj, 40)); if (!proj || proj.t !== 'pr') fail('not_found', 'Choose the project.'); need(canRecord(sc, proj), 'You can only record for the projects you own or manage.'); if (proj.status === 'closed') bad('This project is closed.');
  const body = await sheetBody(env, b, sc, proj), id = old ? old.id : 'ds_' + rnd(6), doc = { ...(old || { at: Date.now(), by: nameOf(w) }), t: 'ds', proj: proj.id, projName: proj.name, status: 'open', ...body };
  await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'pj')]); return { ok: true, id, total: body.total };
}
async function sheetPay(env, b, w) {
  const sc = await scope(env, w), sh = await get(env, str(b.id, 40)); if (!sh || sh.t !== 'ds') fail('not_found', 'Sheet not found.'); if (sh.status !== 'open') bad('This sheet is already paid.');
  const proj = await get(env, sh.proj); need(canRecord(sc, proj), 'You can only record for the projects you own or manage.'); if (proj.status === 'closed') bad('This project is closed.');
  const via = ['cash', 'mpesa', 'bank', 'credit', 'petty'].includes(b.via) ? b.via : 'cash', cats = await catsOf(env), stm = [], ids = []; let last = 0;
  for (let i = 0; i < sh.lines.length; i++) {
    const l = sh.lines[i], cid = WCAT[l.kind] || 'lab_casual';
    const e = await entryStm(env, { proj, kind: 'expense', date: sh.date, amt: l.amt, cat: cid, catName: catName(cats, cid), via, desc: (l.qty + ' ' + l.unit + '(s) at ' + l.rate + (sh.task ? ' · ' + sh.task : '')).slice(0, 120), party: l.name, ref: b.ref, phase: sh.phase, wk: l.wk, wkName: l.name, qty: l.qty, rate: l.rate, unit: l.unit, by: nameOf(w), off: i, extra: { sheet: sh.id } });
    stm.push(e.stm[0], ...e.stm.slice(2)); ids.push(e.id); last = Number(e.doc.no.slice(3));
  }
  await env.DB.batch([mk(env, 'n_dsp_' + sh.id, { t: 'mn' }), ...stm, putStmt(env, 'pj', 'sq_tx', { t: 'sq', n: last }), put(env, sh.id, { ...sh, status: 'paid', via, ref: str(b.ref, 40), paidAt: Date.now(), paidBy: nameOf(w), entries: ids }), bump(env, 'pj')]).catch(() => bad('This sheet was already paid.'));
  return { ok: true, paid: sh.total, workers: sh.lines.length };
}
async function sheetDel(env, b, w) {
  const sc = await scope(env, w), sh = await get(env, str(b.id, 40)); if (!sh || sh.t !== 'ds') fail('not_found', 'Sheet not found.'); if (sh.status !== 'open') bad('Reverse a paid sheet instead.'); need(canRecord(sc, await get(env, sh.proj)), 'Not allowed.');
  await env.DB.batch([del(env, sh.id), bump(env, 'pj')]); return { ok: true };
}
async function sheetVoid(env, b, w) {
  need(R(w).mgr, 'Only the owner (finance) reverses a paid sheet.'); const sh = await get(env, str(b.id, 40)), why = str(b.reason, 160); if (!sh || sh.t !== 'ds' || sh.status !== 'paid') bad('Choose a paid sheet.'); if (why.length < 3) bad('Say why.');
  const st = [put(env, sh.id, { ...sh, status: 'void', voidWhy: why, voidBy: nameOf(w), voidAt: Date.now() }), bump(env, 'pj')];
  for (const id of sh.entries || []) { const t = await get(env, id); if (t && t.status === 'ok') { if (t.via === 'credit' && (t.rec || 0) > 0.004) bad('Reverse the payments against ' + t.no + ' first.'); st.push(put(env, t.id, { ...t, status: 'void', voidWhy: 'Sheet reversed: ' + why, voidBy: nameOf(w), voidAt: Date.now() }), ...(await revStm(env, t))); } }
  await env.DB.batch(st); return { ok: true };
}
async function sheetList(env, b, w) {
  const sc = await scope(env, w), p = str(b.proj, 40), f = DAY.test(String(b.from || '')) ? b.from : '0000-00-00', t = DAY.test(String(b.to || '')) ? b.to : '9999-12-31';
  return { sheets: (await all(env, 'ds')).filter((x) => sc.ids.has(x.proj) && (!p || x.proj === p) && x.date >= f && x.date <= t).sort((a, c) => c.date.localeCompare(a.date) || (c.at || 0) - (a.at || 0)).slice(0, 300) };
}

/* ---------- the route ---------- */
export async function bizRoute(req, env, path, b, who) {
  needMod(env, 'biz'); const act = path.replace(/^\/api\/biz\//, ''); if (act === 'cy-station') return J(await cyStation(env, b));
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.'); const r = R(who); need(r.mgr || r.op || r.view || (act.startsWith('sh-') && hasRight(who, 'rental')), 'You have no rights in Projects and household.');
  switch (act) {
    case 'cfg': { const cats = await catsOf(env), cfg = (await getDoc(env, 'pj/cfg')) || {}; return J({ cats, groups: G, phases: PHASE, me: { ...r, id: who.id || '' }, org: cfg.name || '', asat: await today(env) }); }
    case 'cfg-save': { need(r.mgr, 'Only the owner changes setup.'); const old = (await getDoc(env, 'pj/cfg')) || {}, d = b.data || {}, cs = (Array.isArray(d.cats) ? d.cats : []).slice(0, 80).map((c) => ({ id: /^cx_\w{2,12}$/.test(String(c.id || '')) ? c.id : 'cx_' + rnd(4), name: str(c.name, 50), type: c.type === 'income' ? 'income' : 'expense', group: c.type === 'income' ? 'income' : (G[c.group] ? c.group : 'other') })).filter((c) => c.name.length > 1); await env.DB.batch([putStmt(env, 'pj', 'cfg', { ...old, t: 'cfg', name: str(d.name, 80), cats: cs }), bump(env, 'pj')]); return J({ ok: true }); }
    case 'dash': return J(await dash(env, who));
    case 'projects': return J(await projectsView(env, who));
    case 'project-save': return J(await projSave(env, b, who));
    case 'owner-move': return J(await transferOwner(env, b, who));
    case 'ag-state': return J(await agState(env, b, who));
    case 'ag-setup': return J(await agSetup(env, b, who));
    case 'ag-tx': return J(await agTx(env, b, who));
    case 'ag-void': return J(await agVoid(env, b, who));
    case 'ag-parse': return J(await agParse(env, b, who));
    case 'ag-stmt': return J(await agStmt(env, b, who));
    case 'ag-shift': return J(await agShift(env, b, who));
    case 'cy-token': return J(await cyToken(env, b, who));
    case 'cy-state': return J(await cyState(env, b, who));
    case 'cy-setup': return J(await cySetup(env, b, who));
    case 'cy-start': return J(await cyStart(env, b, who));
    case 'cy-stop': return J(await cyStop(env, b, who));
    case 'cy-sale': return J(await cySale(env, b, who));
    case 'cy-voucher': return J(await cyVoucher(env, b, who));
    case 'cy-void': return J(await cyVoid(env, b, who));
    case 'worker-import': return J(await importRows(b.rows, (r) => workerSave(env, { data: r }, who)));
    case 'sh-import': return J(await importRows(b.rows, (r) => shSave(env, { data: r }, who)));
    case 'member-import': return J(await importRows(b.rows, (r) => memberSave(env, { data: r }, who)));
    case 'sh-list': return J({ people: await stakeCalc(env, '2000-01-01', await today(env)), roles: SHR });
    case 'sh-save': return J(await shSave(env, b, who));
    case 'sh-statement': return J(await shStatement(env, b));
    case 'members': { const sc = await scope(env, who); return J({ members: (await all(env, 'mb')).sort((a, c) => a.name.localeCompare(c.name)), mgr: sc.r.mgr }); }
    case 'member-save': return J(await memberSave(env, b, who));
    case 'workers': return J({ workers: (await all(env, 'wk')).sort((a, c) => a.name.localeCompare(c.name)) });
    case 'worker-save': return J(await workerSave(env, b, who));
    case 'needs': { const sc = await scope(env, who); return J({ needs: (await all(env, 'nd')).filter((n) => !n.proj || sc.ids.has(n.proj)).sort((a, c) => a.at - c.at) }); }
    case 'need-save': return J(await needSave(env, b, who));
    case 'need-buy': { const n = await get(env, str(b.id, 40)); if (!n || n.t !== 'nd' || n.status !== 'needed') bad('This need is not open.'); const e = await entryAdd(env, { ...b, proj: b.proj || n.proj, kind: 'expense', desc: b.desc || n.item, member: n.member }, who); await env.DB.batch([put(env, n.id, { ...n, status: 'bought', tx: e.id, boughtOn: await today(env) }), bump(env, 'pj')]); return J(e); }
    case 'entries': return J(await entriesList(env, b, who));
    case 'entry-add': return J(await entryAdd(env, b, who));
    case 'labour-add': return J(await labourAdd(env, b, who));
    case 'post-unposted': return J(await postUnposted(env, who));
    case 'sheets': return J(await sheetList(env, b, who));
    case 'sheet-save': return J(await sheetSave(env, b, who));
    case 'sheet-pay': return J(await sheetPay(env, b, who));
    case 'sheet-del': return J(await sheetDel(env, b, who));
    case 'sheet-void': return J(await sheetVoid(env, b, who));
    case 'xfer': return J(await xfer(env, b, who));
    case 'settle': return J(await settle(env, b, who));
    case 'entry-void': return J(await entryVoid(env, b, who));
    case 'assets': { const sc = await scope(env, who), mb = Object.fromEntries((await all(env, 'mb')).map((m) => [m.id, m.name])), to = await today(env); return J({ assets: (await all(env, 'as')).filter((a) => sc.ids.has(a.proj) && a.status !== 'void').map((a) => ({ ...a, ownerName: mb[a.owner] || '', depr: depr(a, to), nbv: a.status === 'disposed' ? 0 : r2(a.cost - depr(a, to)) })).sort((a, c) => a.projName.localeCompare(c.projName) || a.name.localeCompare(c.name)) }); }
    case 'asset-add': return J(await assetAdd(env, b, who));
    case 'asset-dispose': return J(await assetDispose(env, b, who));
    case 'report': return J(await report(env, b, who));
    case 'rental-sync': return J(await rentalSync(env, who));
    case 'plan': return J(await planView(env, b, who));
    case 'plan-save': return J(await planSave(env, b, who));
    case 'plan-seed': return J(await planSeed(env, b, who));
    case 'layouts': { const sc = await scope(env, who), p = str(b.proj, 40); if (p && !sc.ids.has(p)) fail('permission_denied', 'You cannot see this project.'); return J({ layouts: (await all(env, 'ly')).filter((x) => sc.ids.has(x.proj) && (!p || x.proj === p)).sort((a, c) => (c.upd || 0) - (a.upd || 0)), kinds: LKINDS }); }
    case 'layout-save': return J(await layoutSave(env, b, who));
    case 'layout-delete': { const sc = await scope(env, who), ly = await get(env, str(b.id, 40)); if (!ly || ly.t !== 'ly') fail('not_found', 'Design not found.'); await projOf(env, sc, ly.proj, true); await env.DB.batch([del(env, ly.id), bump(env, 'pj')]); return J({ ok: true }); }
    case 'layout-to-plan': return J(await layoutToPlan(env, b, who));
    case 'statements': { const D = await data(env, who, b), x = pl(D), y = bs(D), z = cf(D); return J({ title: D.title, from: D.from, to: D.to, pl: x.rows, bs: y.rows, cf: z.rows, balanced: y.balanced, cashOk: z.ok, net: x.net, org: ((await getDoc(env, 'pj/cfg')) || {}).name || '' }); }
    case 'seed': { need(r.mgr, 'Only the owner.'); const pr = await all(env, 'pr'), mb = await all(env, 'mb'), st = [], d = await today(env); let mid = (mb[0] || {}).id; if (!mb.length) { mid = 'mb_' + rnd(5); st.push(mk(env, mid, { t: 'mb', name: nameOf(who), rel: 'self', phone: '', user: who.id || '', school: '', note: '', active: true })); } if (!pr.some((p) => p.kind === 'household')) st.push(mk(env, 'pr_' + rnd(5), { t: 'pr', name: 'Household account', kind: 'household', status: 'active', start: d, end: '', budget: 0, note: 'Household expenses, education and other family needs', owner: mid, manager: mid, at: Date.now() })); if (st.length) await env.DB.batch([...st, bump(env, 'pj')]); return J({ ok: true }); }
    default: fail('not_found', 'Unknown action.');
  }
}
