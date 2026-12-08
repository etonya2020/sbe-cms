// Rental management: blocks, floors and units, tenant applications (online or walk-in), tenants, tenancy agreements with terms, monthly rent,
// water and electricity bills, penalties and damages, payments (to the Co-op till), exits with deposit settlement, notices and group chat, reports.
// Rules the server enforces:
//  - a unit has one active agreement at a time, and a unit number is unique
//  - invoices are numbered in sequence; a month's rent is billed once per agreement; late fees once per invoice; a utility bill once per unit per month
//  - a payment is shared out oldest invoice first (or aimed at one), any extra stays as the tenant's credit; M-Pesa and bank references are used once
//  - a paid invoice cannot be voided until its payment is reversed; voids and reversals write reversing journals
//  - the tenant portal opens only with phone number and the tenant's own code, with limits on wrong tries
//  - every invoice, payment, refund and deposit movement posts to Accounts when the rental accounts are mapped
import { stakeCalc } from './biz.js';
import { importRows, J, fail, hasRight, hasMod, needMod, getDoc, putStmt, bump, rnd, throttle, clearThrottle, same } from './lib.js';
import { localDate } from './kiosk-logic.js';
import { r2, addMonths, daysBetween } from './chcalc.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const need = (ok, m) => { if (!ok) fail('permission_denied', m || 'Your role does not allow this.'); };
const DAY = /^\d{4}-\d{2}-\d{2}$/, MON = /^\d{4}-\d{2}$/;
const isMgr = (w) => hasRight(w, 'rental');
const isClerk = (w) => hasRight(w, 'rental') || hasRight(w, 'rentalcl');
const nameOf = (w) => (w && w.staff && w.staff.name) || (w && w.dev ? 'Developer' : (w && w.sys) || 'User');
const colOf = (id) => (id.startsWith('gm_') ? 'rtc' : 'rt');
const get = async (env, id) => { const d = await getDoc(env, colOf(id) + '/' + id); return d ? { ...d, id } : d; };
const mk = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, colOf(id) + '/' + id, colOf(id), id, JSON.stringify(data), Date.now());
const put = (env, id, d) => { const { id: _x, ...rest } = d; return putStmt(env, colOf(id), id, rest); };
const del = (env, id) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, colOf(id) + '/' + id);
const inc = (env, id, field, delta) => env.DB.prepare("UPDATE docs SET data=json_set(data,'$." + field + "',round(COALESCE(json_extract(data,'$." + field + "'),0)+?,2)),ver=ver+1,upd=? WHERE tn=? AND path=?").bind(delta, Date.now(), env.T, 'rt/' + id);
const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const all = (env, t) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='rt' AND json_extract(data,'$.t')=? LIMIT 50000", t);
const today = async (env) => { const off = ((await getDoc(env, 'settings/main')) || {}).tzOffset; return localDate(Date.now(), off == null ? 180 : +off); };
const money = (v, max) => { const n = r2(Number(v)); return Number.isFinite(n) && n > 0 && n <= (max || 100000000) ? n : bad('Enter a valid amount.'); };
const num = (v, lo, hi, d) => { if (v === '' || v == null) return d; const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : d; };
const phone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1); else if (/^[17]\d{8}$/.test(d)) d = '254' + d; return /^254[17]\d{8}$/.test(d) ? d : ''; };
const pad = (n, w) => String(n).padStart(w, '0');
const dim = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const dueOf = (m, d) => m + '-' + pad(Math.min(d, dim(m)), 2);
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20);
const codeGen = () => { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let o = ''; const b = crypto.getRandomValues(new Uint8Array(6)); for (const x of b) o += A[x % A.length]; return o; };
const dayBefore = (d) => new Date(Date.parse(d + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);

/* ---------- setup ---------- */
export const DEFTERMS = `TENANCY AGREEMENT
This agreement is made on {start} between {landlord} (the Landlord) and {tenant}, ID/Passport No. {id} (the Tenant), for the premises known as {unit}.

1. TERM. The tenancy begins on {start} and runs for the period shown above. It continues month to month afterwards until ended by notice.
2. RENT. The Tenant shall pay rent of KES {rent} per month, in advance, on or before day {dueDay} of each month, by {till}, quoting the unit number as the reference. A payment is received only when the Landlord's receipt is issued.
3. DEPOSIT. The Tenant has paid or shall pay a refundable deposit of KES {deposit}. The deposit is not rent and cannot be used by the Tenant as rent. It is returned after the Tenant leaves, less any rent, utility bills, damages or other lawful charges.
4. UTILITIES. Water and electricity are charged by the meter reading at the rates set by the Landlord, and are due with the next invoice.
5. LATE PAYMENT. Rent not paid within {grace} days after its due date attracts the late payment charge of {late}.
6. USE AND CONDUCT. The premises shall be used only as a residence (or the agreed use), kept clean and in good order, and without nuisance to neighbours. The Tenant shall not sublet, assign or let any person live there who is not named to the Landlord.
7. DAMAGE AND REPAIRS. The Tenant shall pay for damage beyond fair wear and tear caused by the Tenant, household members or visitors. Defects must be reported to the Landlord without delay.
8. ENTRY AND INSPECTION. The Landlord may enter at reasonable times, after notice, to inspect or repair.
9. NOTICE. Either party may end the tenancy by giving {notice} days' written notice. The Tenant shall leave the premises clean, hand back all keys, and allow an exit inspection.
10. DEFAULT. If rent stays unpaid, the Landlord may take the steps the law of Kenya allows.
11. GENERAL. This agreement is governed by the laws of Kenya. The Tenant has read and accepted the house rules given by the Landlord.

Landlord: ______________________   Tenant: ______________________   Witness: ______________________`;
export const DEF = { name: '', address: '', phone: '', email: '', till: '1227536', tillName: 'Co-op Bank till', dueDay: 5, grace: 3, lateType: 'fixed', lateValue: 500, waterRate: 0, elecRate: 0, fixed: [], prorate: true, noticeDays: 30, terms: DEFTERMS, portal: true, applyOpen: true, footer: 'Thank you for paying on time', hook: '' };
const cfgOf = async (env) => ({ ...DEF, ...((await getDoc(env, 'rt/cfg')) || {}) });
function cfgClean(d, old) {
  const fixed = (Array.isArray(d.fixed) ? d.fixed : []).slice(0, 10).map((x) => ({ name: str(x.name, 40), amt: r2(num(x.amt, 0, 1e7, 0)) })).filter((x) => x.name && x.amt > 0);
  const till = String(d.till || '').replace(/\D/g, '').slice(0, 12);
  const methods = (Array.isArray(d.methods) ? d.methods : (old && old.methods) || []).slice(0, 10).map((m) => ({ id: /^m_\w{2,10}$/.test(String(m.id || '')) ? m.id : 'm_' + rnd(3), kind: KINDS.includes(m.kind) ? m.kind : 'paybill', name: str(m.name, 40), no: str(m.no, 40), acct: str(m.acct, 40), holder: str(m.holder, 40), bank: str(m.bank, 40) })).filter((m) => m.kind === 'cash' || m.no);
  return { ...old, methods, t: 'cfg', name: str(d.name, 80), address: str(d.address, 120), phone: str(d.phone, 30), email: str(d.email, 80), till, tillName: str(d.tillName, 40) || 'Co-op Bank till', dueDay: Math.round(num(d.dueDay, 1, 28, 5)), grace: Math.round(num(d.grace, 0, 60, 3)), lateType: d.lateType === 'percent' ? 'percent' : 'fixed', lateValue: num(d.lateValue, 0, d.lateType === 'percent' ? 100 : 1e7, 0), waterRate: num(d.waterRate, 0, 1e5, 0), elecRate: num(d.elecRate, 0, 1e5, 0), fixed, prorate: d.prorate !== false, noticeDays: Math.round(num(d.noticeDays, 0, 365, 30)), terms: str(d.terms, 12000) || DEFTERMS, portal: d.portal !== false, applyOpen: d.applyOpen !== false, smsRemind: str(d.smsRemind, 400), footer: str(d.footer, 120) };
}
async function seq(env, key, off) { const q = (await getDoc(env, 'rt/sq_' + key)) || { n: 0 }, n = (q.n || 0) + 1 + (off || 0); return { n, stm: [mk(env, 'n_' + key + '_' + n, { t: 'mn' }), putStmt(env, 'rt', 'sq_' + key, { t: 'sq', n })] }; }

/* ---------- Accounts ---------- */
async function journal(env, jid, date, no, desc, lines, src) {
  const acc = (await getDoc(env, 'acc/cfg')) || {}, M = acc.map || {};
  if (acc.post && acc.post.rental === false) return { reason: 'Posting to Accounts is switched off.' };
  const L = lines.filter((l) => Math.abs(l.amt) > 0.004).map((l) => ({ acc: M[l.k], dr: l.amt > 0 ? r2(l.amt) : 0, cr: l.amt < 0 ? r2(-l.amt) : 0, k: l.k }));
  if (!L.length) return { none: true };
  const miss = L.find((l) => !l.acc); if (miss) return { reason: 'The Accounts mapping for “' + miss.k + '” is not set.' };
  if (acc.lock && date <= acc.lock) return { reason: 'The books are closed up to ' + acc.lock + '.' };
  const dr = r2(L.reduce((a, l) => a + l.dr, 0)), cr = r2(L.reduce((a, l) => a + l.cr, 0)); if (Math.abs(dr - cr) > 0.005) return { reason: 'The journal does not balance (' + dr + ' against ' + cr + ').' };
  return { stm: putStmt(env, 'acc', jid, { t: 'aj', date, no, desc, lines: L.map((l) => ({ acc: l.acc, dr: l.dr, cr: l.cr })), auto: 'rental', src, at: Date.now(), by: 'Rental' }) };
}
const dbl = (k, a) => ({ k, amt: a });
const ITEMKEY = { rent: 'rtRent', water: 'rtWater', elec: 'rtElec', deposit: 'rtDep', fixed: 'rtOther', late: 'rtPen', damage: 'rtPen', other: 'rtOther' };
const VIA = { cash: 'cash', mpesa: 'mpesa', paybill: 'mpesa', till: 'mpesa', pochi: 'mpesa', coop: 'bank', bank: 'bank', cheque: 'bank' };
const KINDS = ['paybill', 'till', 'pochi', 'mpesa', 'bank', 'cash'];
export const methodsOf = (cfg) => (Array.isArray(cfg.methods) && cfg.methods.length ? cfg.methods : (cfg.till ? [{ id: 'm_def', kind: 'paybill', name: cfg.tillName || 'Paybill', no: cfg.till, acct: 'Unit number' }] : []));
export const howText = (m) => ({ paybill: () => 'M-Pesa Paybill ' + m.no + (m.name ? ', (' + m.name + ')' : '') + (m.acct ? ', Account number: ' + m.acct + (m.holder ? ' (' + m.holder + ')' : '') : ''), till: () => 'M-Pesa Buy Goods till ' + m.no + (m.name ? ' (' + m.name + ')' : ''), pochi: () => 'Pochi la Biashara ' + m.no + (m.name ? ' (' + m.name + ')' : ''), mpesa: () => 'M-Pesa send money to ' + m.no + (m.name ? ' (' + m.name + ')' : ''), bank: () => (m.bank || 'Bank') + ' account ' + m.no + (m.name ? ' (' + m.name + ')' : '') + (m.acct ? ', reference: ' + m.acct : '') + ' (bank deposit or M-Pesa to the account)', cash: () => 'Cash at the office' }[m.kind] || (() => ''))();
export const payFor = (cfg, t) => { const all = methodsOf(cfg), mine = t && t.pay ? all.filter((m) => m.id === t.pay) : []; return mine.length ? mine : all; };
const payText = (cfg, t) => payFor(cfg, t).map(howText).join(' or ');
const invLines = (iv, sign) => [dbl('rtRec', sign * iv.total), ...iv.items.map((x) => dbl(ITEMKEY[x.k] || 'rtOther', -sign * x.amt))];
const payLines = (py, sign) => [dbl(VIA[py.via] || 'bank', sign * py.amt), dbl('rtRec', -sign * py.amt)];
const jid = (id, tag) => 'aj_rt' + (tag || '') + id.slice(-9);

/* ---------- invoices ---------- */
async function invoiceStm(env, base, off) {
  const s = await seq(env, 'iv', off), id = 'iv_' + rnd(5), no = 'INV-' + pad(s.n, 5), doc = { t: 'iv', no, ...base, total: r2(base.items.reduce((a, x) => a + x.amt, 0)), paid: 0, status: 'open', at: Date.now() };
  const j = await journal(env, jid(id), doc.day, no, 'Invoice ' + no + ' ' + (base.unitNo || '') + ' ' + (base.tenantName || ''), invLines(doc, 1), id); doc.posted = !!j.stm || !!j.none; if (j.reason) doc.unposted = j.reason;
  return { id, doc, stm: [...s.stm, mk(env, id, doc), ...(j.stm ? [j.stm] : [])] };
}
const bal = (iv) => r2(iv.total - (iv.paid || 0));
const RANK = { deposit: 0, rent: 1, util: 2, charge: 3, late: 4 };
const ordInv = (a, b) => (a.due || '').localeCompare(b.due || '') || (RANK[a.kind] ?? 9) - (RANK[b.kind] ?? 9) || a.no.localeCompare(b.no);
const openInv = async (env, tid) => (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='rt' AND json_extract(data,'$.t')='iv' AND json_extract(data,'$.tenant')=? AND json_extract(data,'$.status')='open' LIMIT 5000", tid)).filter((i) => bal(i) > 0.004).sort(ordInv);
function share(invs, amt, aim) {
  const order = aim ? [...invs.filter((i) => i.id === aim), ...invs.filter((i) => i.id !== aim)] : invs, out = []; let left = amt;
  for (const i of order) { if (left <= 0.004) break; const a = Math.min(left, bal(i)); if (a > 0.004) { out.push({ inv: i.id, no: i.no, amt: r2(a) }); left = r2(left - a); } }
  return { alloc: out, left: r2(left) };
}
async function receive(env, cfg, b, who) {
  const t = await get(env, str(b.tenant, 40)); if (!t || t.t !== 't') fail('not_found', 'Tenant not found.');
  const amt = money(b.amt), via = Object.keys(VIA).includes(b.via) ? b.via : 'cash', ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, '');
  if (via !== 'cash' && ref.length < (via === 'cheque' ? 3 : 6)) bad('Type the transaction code or reference.');
  const asat = await today(env), day = DAY.test(String(b.day || '')) && b.day <= asat ? b.day : asat, { alloc, left } = share(await openInv(env, t.id), amt, b.inv ? str(b.inv, 40) : '');
  const s = await seq(env, 'py'), id = 'py_' + rnd(5), no = 'RC-' + pad(s.n, 5);
  const doc = { t: 'py', no, tenant: t.id, tenantName: t.name, amt, via, ref, day, alloc, credit: left, note: str(b.note, 120), at: Date.now(), by: nameOf(who), status: 'ok', src: str(b.src, 20) };
  const j = await journal(env, jid(id), day, no, 'Rent receipt ' + no + ' ' + t.name, payLines(doc, 1), id); doc.posted = !!j.stm; if (j.reason) doc.unposted = j.reason;
  const st = []; if (via !== 'cash') st.push(mk(env, 'rf_' + ref, { t: 'rf', py: id })); st.push(...s.stm, mk(env, id, doc)); alloc.forEach((a) => st.push(inc(env, a.inv, 'paid', a.amt))); if (left > 0) st.push(inc(env, t.id, 'credit', left));
  if (j.stm) st.push(j.stm); st.push(bump(env, 'rt'), bump(env, 'acc'));
  try { await env.DB.batch(st); } catch (e) { bad('This code or reference has already been used, or another receipt was saved at the same moment. Try again.'); }
  return { id, ...doc };
}
async function payVoid(env, b, w) {
  need(isMgr(w), 'Only the manager reverses a payment.'); const p = await get(env, str(b.id, 40)); if (!p || p.t !== 'py' || p.status === 'void') bad('Payment not found.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.');
  const t = await get(env, p.tenant); if (p.credit > 0 && (t.credit || 0) < p.credit - 0.004) bad('Part of this payment was kept as credit and has been used on later bills. Reverse the later bills first.');
  const st = [put(env, p.id, { ...p, status: 'void', voidWhy: why, voidBy: nameOf(w) })]; (p.alloc || []).forEach((a) => st.push(inc(env, a.inv, 'paid', -a.amt))); if (p.credit > 0) st.push(inc(env, p.tenant, 'credit', -p.credit)); if (p.via !== 'cash' && p.ref) st.push(del(env, 'rf_' + p.ref));
  if (p.posted) { const j = await journal(env, jid(p.id, 'r'), await today(env), p.no, 'Reversal of ' + p.no, payLines(p, -1), p.id); if (j.stm) st.push(j.stm); }
  st.push(bump(env, 'rt'), bump(env, 'acc')); await env.DB.batch(st); return { ok: true };
}
async function applyCredit(env, tid) {
  const t = await get(env, tid); if (!t || (t.credit || 0) <= 0.004) return 0; const { alloc, left } = share(await openInv(env, tid), t.credit, ''); const used = r2(t.credit - left); if (!alloc.length) return 0;
  const s = await seq(env, 'py'), id = 'py_' + rnd(5), no = 'CR-' + pad(s.n, 5), day = await today(env);
  await env.DB.batch([...s.stm, mk(env, id, { t: 'py', no, tenant: tid, tenantName: t.name, amt: used, via: 'credit', ref: '', day, alloc, credit: 0, note: 'Credit applied', at: Date.now(), by: 'System', status: 'ok', posted: true }), ...alloc.map((a) => inc(env, a.inv, 'paid', a.amt)), inc(env, tid, 'credit', -used), bump(env, 'rt')]); return used;
}
async function invVoid(env, b, w) {
  need(isMgr(w), 'Only the manager voids an invoice.'); const i = await get(env, str(b.id, 40)); if (!i || i.t !== 'iv' || i.status === 'void') bad('Invoice not found.'); if ((i.paid || 0) > 0.004) bad('This invoice has payments. Reverse the payment first.');
  const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.'); const st = [put(env, i.id, { ...i, status: 'void', voidWhy: why, voidBy: nameOf(w) })];
  if (i.posted) { const j = await journal(env, jid(i.id, 'r'), await today(env), i.no, 'Void of ' + i.no, invLines(i, -1), i.id); if (j.stm) st.push(j.stm); }
  st.push(bump(env, 'rt'), bump(env, 'acc')); await env.DB.batch(st); return { ok: true };
}
async function repost(env, w) {
  need(isMgr(w), 'Only the manager posts to Accounts.'); const st = []; let n = 0, left = 0;
  for (const i of (await all(env, 'iv')).filter((x) => x.status === 'open' && !x.posted)) { const j = await journal(env, jid(i.id), i.day, i.no, 'Invoice ' + i.no, invLines(i, 1), i.id); if (j.stm) { st.push(j.stm, put(env, i.id, (({ unposted, ...r }) => ({ ...r, posted: true }))(i))); n++; } else if (j.none) st.push(put(env, i.id, { ...i, posted: true })); else left++; }
  for (const p of (await all(env, 'py')).filter((x) => x.status === 'ok' && !x.posted && x.via !== 'credit')) { const j = await journal(env, jid(p.id), p.day, p.no, 'Rent receipt ' + p.no, payLines(p, 1), p.id); if (j.stm) { st.push(j.stm, put(env, p.id, (({ unposted, ...r }) => ({ ...r, posted: true }))(p))); n++; } else left++; }
  if (st.length) await env.DB.batch([...st, bump(env, 'rt'), bump(env, 'acc')]); return { ok: true, posted: n, left };
}

/* ---------- blocks and units ---------- */
const blockId = async (env, name, stm) => { const n = str(name, 40) || 'Main'; const id = 'b_' + (slug(n) || 'main'); if (!(await getDoc(env, 'rt/' + id)) && !stm.some((s) => s._b === id)) { const q = mk(env, id, { t: 'b', name: n }); q._b = id; stm.push(q); } return id; };
async function unitSave(env, b, w) {
  need(isMgr(w), 'Only the manager changes units.'); const d = b.data || {}, no = str(d.no, 20).toUpperCase().replace(/\s+/g, ''); if (!/^[A-Z0-9\-\/]{1,20}$/.test(no)) bad('Give the unit a number like A101 (letters, numbers, - or /).');
  const old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'u')) fail('not_found', 'Unit not found.'); const stm = [], bid = await blockId(env, d.block, stm);
  const rent = r2(num(d.rent, 0, 1e7, 0)); if (!(rent > 0)) bad('Type the monthly rent.');
  const status = old && old.status === 'occupied' ? 'occupied' : ['vacant', 'maintenance', 'reserved'].includes(d.status) ? d.status : 'vacant';
  const doc = { ...(old || { wLast: null, eLast: null }), t: 'u', no, block: bid, blockName: str(d.block, 40) || 'Main', floor: str(d.floor, 20) || 'Ground', type: str(d.type, 30) || 'Room', rent, deposit: r2(num(d.deposit, 0, 1e7, rent)), features: str(d.features, 160), status, listed: d.listed !== false, waterRate: num(d.waterRate, 0, 1e5, 0), elecRate: num(d.elecRate, 0, 1e5, 0), note: str(d.note, 120) };
  const id = old ? old.id : 'u_' + rnd(5);
  if (old && old.no !== no) stm.push(del(env, 'un_' + old.no)); if (!old || old.no !== no) stm.push(mk(env, 'un_' + no, { t: 'm', u: id }));
  if (d.wLast !== undefined && d.wLast !== '' && !old) doc.wLast = num(d.wLast, 0, 1e9, null); if (d.eLast !== undefined && d.eLast !== '' && !old) doc.eLast = num(d.eLast, 0, 1e9, null);
  stm.push(old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'rt')); try { await env.DB.batch(stm); } catch (e) { bad('Unit number ' + no + ' already exists.'); } return { ok: true, id };
}
async function unitImport(env, b, w) {
  need(isMgr(w), 'Only the manager adds units.'); const list = (Array.isArray(b.list) ? b.list : []).slice(0, 400); if (!list.length) bad('Nothing to import.'); const stm = [], seen = new Set(); let n = 0;
  for (const d of list) {
    const no = str(d.no, 20).toUpperCase().replace(/\s+/g, ''); if (!/^[A-Z0-9\-\/]{1,20}$/.test(no)) bad('Unit number “' + str(d.no, 20) + '” is not valid.'); if (seen.has(no)) bad('Unit ' + no + ' appears twice.'); seen.add(no);
    const rent = r2(num(d.rent, 0, 1e7, 0)); if (!(rent > 0)) bad('Unit ' + no + ': type the rent.'); const bid = await blockId(env, d.block, stm), id = 'u_' + rnd(5);
    stm.push(mk(env, 'un_' + no, { t: 'm', u: id }), mk(env, id, { t: 'u', no, block: bid, blockName: str(d.block, 40) || 'Main', floor: str(d.floor, 20) || 'Ground', type: str(d.type, 30) || 'Room', rent, deposit: r2(num(d.deposit, 0, 1e7, rent)), features: '', status: 'vacant', listed: true, waterRate: 0, elecRate: 0, wLast: null, eLast: null })); n++;
  }
  stm.push(bump(env, 'rt')); try { await env.DB.batch(stm); } catch (e) { bad('One of the unit numbers already exists.'); } return { ok: true, n };
}

/* ---------- tenants and applications ---------- */
function tenClean(d, old) {
  const name = str(d.name, 80); if (name.length < 2) bad('Type the tenant’s full name.'); const ph = phone(d.phone); if (!ph) bad('Type a valid mobile number, like 0712345678.');
  const id = str(d.idNo, 20).toUpperCase(); if (id.length < 5) bad('Type the national ID or passport number.'); const kp = phone(d.kinPhone); if (d.kinPhone && !kp) bad('The next of kin phone number is not valid.');
  return { ...(old || {}), t: 't', name, phone: ph, idNo: id, email: str(d.email, 80), kin: str(d.kin, 80), kinPhone: kp, employer: str(d.employer, 80), address: str(d.address, 120), note: str(d.note, 200), pay: str(d.pay, 12) };
}
async function tenantSave(env, b, w) {
  need(isClerk(w), 'Not allowed.'); const old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 't')) fail('not_found', 'Tenant not found.'); const o = tenClean(b.data || {}, old);
  const dup = (await all(env, 't')).find((x) => x.id !== (old && old.id) && (x.phone === o.phone || x.idNo === o.idNo)); if (dup) bad(dup.name + ' is already registered with this phone number or ID number.');
  if (old) { await env.DB.batch([put(env, old.id, o), bump(env, 'rt')]); return { ok: true, id: old.id }; }
  const s = await seq(env, 't'), id = 't_' + rnd(5); await env.DB.batch([...s.stm, mk(env, id, { ...o, no: 'T' + pad(s.n, 4), status: 'prospect', credit: 0, code: codeGen(), since: await today(env), src: str(b.src, 12) || 'walk-in' }), bump(env, 'rt')]); return { ok: true, id };
}
async function apply(env, req, b) {
  const cfg = await cfgOf(env); if (!cfg.portal || !cfg.applyOpen) fail('permission_denied', 'Online applications are closed at the moment.');
  const ip = req.headers.get('cf-connecting-ip') || 'local'; await throttle(env, 'ra|' + ip, false);
  const name = str(b.name, 80); if (name.length < 2) bad('Type your full name.'); const ph = phone(b.phone); if (!ph) bad('Type a valid mobile number, like 0712345678.');
  if (!b.consent) bad('Please tick the box to allow us to keep your details for this application.');
  const dup = (await all(env, 'ap')).find((a) => a.phone === ph && ['new', 'review'].includes(a.status) && Date.now() - a.at < 86400000); if (dup) bad('We already have your application (reference ' + dup.ref + '). We will contact you.');
  let unit = ''; if (b.unit) { const u = await get(env, str(b.unit, 40)); if (u && u.t === 'u' && u.status === 'vacant') unit = u.id; }
  const s = await seq(env, 'ap'), id = 'ap_' + rnd(5), ref = 'APP-' + pad(s.n, 4);
  await throttle(env, 'ra|' + ip, true);
  await env.DB.batch([...s.stm, mk(env, id, { t: 'ap', ref, name, phone: ph, idNo: str(b.idNo, 20).toUpperCase(), email: str(b.email, 80), unit, unitType: str(b.unitType, 40), occupants: Math.round(num(b.occupants, 1, 30, 1)), moveIn: DAY.test(String(b.moveIn || '')) ? b.moveIn : '', budget: num(b.budget, 0, 1e7, 0), employer: str(b.employer, 80), note: str(b.note, 300), status: 'new', src: 'online', at: Date.now() }), bump(env, 'rt')]);
  return { ok: true, ref };
}
async function appAct(env, b, w) {
  need(isClerk(w), 'Not allowed.'); const a = await get(env, str(b.id, 40)); if (!a || a.t !== 'ap') fail('not_found', 'Application not found.'); const act = str(b.what, 12), note = str(b.note, 200);
  if (act === 'review') { await env.DB.batch([put(env, a.id, { ...a, status: 'review', note: note || a.note }), bump(env, 'rt')]); return { ok: true }; }
  if (act === 'reject') { if (note.length < 3) bad('Write the reason.'); await env.DB.batch([put(env, a.id, { ...a, status: 'rejected', decision: note, decidedBy: nameOf(w), decidedAt: Date.now() }), bump(env, 'rt')]); return { ok: true }; }
  if (act === 'approve') {
    need(isMgr(w), 'Only the manager approves an application.'); let t = (await all(env, 't')).find((x) => x.phone === a.phone || (a.idNo && x.idNo === a.idNo)), tid = t && t.id; const st = [];
    if (!t) { if (!a.idNo) bad('This application has no ID number. Edit the tenant details after approving, or ask the applicant.'); const s = await seq(env, 't'); tid = 't_' + rnd(5); st.push(...s.stm, mk(env, tid, { t: 't', no: 'T' + pad(s.n, 4), name: a.name, phone: a.phone, idNo: a.idNo, email: a.email || '', kin: '', kinPhone: '', employer: a.employer || '', address: '', note: '', status: 'prospect', credit: 0, code: codeGen(), since: await today(env), src: 'online' })); }
    st.push(put(env, a.id, { ...a, status: 'approved', tenant: tid, decision: note, decidedBy: nameOf(w), decidedAt: Date.now() }), bump(env, 'rt')); await env.DB.batch(st); return { ok: true, tenant: tid };
  }
  bad('Unknown action.');
}

/* ---------- agreements ---------- */
const fill = (txt, v) => String(txt || '').replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m));
const tmoney = (n) => Number(n).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function termsFor(cfg, t, u, ag) {
  return fill(cfg.terms, { landlord: cfg.name || 'the Landlord', tenant: t.name, id: t.idNo, unit: u.no + ' (' + u.blockName + ', ' + u.floor + ')', rent: tmoney(ag.rent), deposit: tmoney(ag.deposit), start: ag.start, end: ag.end || 'open', dueDay: ag.dueDay, till: payText(cfg, t), grace: cfg.grace, late: cfg.lateType === 'percent' ? cfg.lateValue + '% of the unpaid rent' : 'KES ' + tmoney(cfg.lateValue), notice: cfg.noticeDays });
}
async function agreementSave(env, b, w) {
  need(isMgr(w), 'Only the manager creates agreements.'); const cfg = await cfgOf(env), d = b.data || {};
  const t = await get(env, str(d.tenant, 40)); if (!t || t.t !== 't') bad('Choose the tenant.'); if (t.status === 'exited' && false) bad('Tenant has exited.');
  const u = await get(env, str(d.unit, 40)); if (!u || u.t !== 'u') bad('Choose the unit.'); if (u.status === 'occupied') bad('Unit ' + u.no + ' is occupied.'); if (u.status === 'maintenance') bad('Unit ' + u.no + ' is under maintenance.');
  const asat = await today(env), start = DAY.test(String(d.start || '')) ? d.start : asat, months = Math.round(num(d.months, 0, 120, 12)), rent = r2(num(d.rent, 0, 1e7, u.rent)), deposit = r2(num(d.deposit, 0, 1e7, u.deposit)), dueDay = Math.round(num(d.dueDay, 1, 28, cfg.dueDay));
  if (!(rent > 0)) bad('Type the monthly rent.'); const end = months ? dayBefore(addMonths(start, months)) : '';
  const s = await seq(env, 'ag'), id = 'ag_' + rnd(5), no = 'TA-' + pad(s.n, 4), ag = { t: 'ag', no, tenant: t.id, tenantName: t.name, unit: u.id, unitNo: u.no, start, end, months, rent, deposit, dueDay, status: 'active', signed: false, entry: str(d.entry, 600), prorate: d.prorate !== false && cfg.prorate, at: Date.now(), by: nameOf(w), depPaid: 0, depApplied: 0, depRefunded: 0 };
  ag.terms = str(d.terms, 12000) || termsFor(cfg, t, u, ag);
  const stm = [mk(env, 'occ_' + u.id, { t: 'm', ag: id }), ...s.stm, mk(env, id, ag), put(env, u.id, { ...u, status: 'occupied', agr: id }), put(env, t.id, { ...t, status: 'active' })];
  const base = { tenant: t.id, tenantName: t.name, unit: u.id, unitNo: u.no, ag: id, day: asat };
  if (deposit > 0) { const dv = await invoiceStm(env, { ...base, kind: 'deposit', month: start.slice(0, 7), due: start, items: [{ k: 'deposit', desc: 'Refundable deposit', amt: deposit }] }); stm.push(...dv.stm); }
  const m = start.slice(0, 7), sd = +start.slice(8), full = dim(m);
  const ratio = ag.prorate && sd > 1 ? (full - sd + 1) / full : 1, rAmt = r2(rent * ratio);
  const items = [{ k: 'rent', desc: 'Rent ' + m + (ratio < 1 ? ' (from day ' + sd + ')' : ''), amt: rAmt }, ...cfg.fixed.map((x) => ({ k: 'fixed', desc: x.name + ' ' + m, amt: r2(x.amt * ratio) }))];
  const rv = await invoiceStm(env, { ...base, kind: 'rent', month: m, due: start > dueOf(m, dueDay) ? start : dueOf(m, dueDay), items }, deposit > 0 ? 1 : 0); stm.push(mk(env, 'ri_' + id + '_' + m, { t: 'm' }), ...rv.stm, bump(env, 'rt'), bump(env, 'acc'));
  try { await env.DB.batch(stm); } catch (e) { bad('This unit was allocated at the same moment, or the numbers are busy. Try again.'); } return { ok: true, id, no };
}
async function agAct(env, b, w) {
  const a = await get(env, str(b.id, 40)); if (!a || a.t !== 'ag') fail('not_found', 'Agreement not found.'); const what = str(b.what, 12);
  if (what === 'sign') { need(isClerk(w), 'Not allowed.'); await env.DB.batch([put(env, a.id, { ...a, signed: true, signedDay: DAY.test(String(b.day || '')) ? b.day : await today(env), witness: str(b.witness, 60) }), bump(env, 'rt')]); return { ok: true }; }
  need(isMgr(w), 'Only the manager does this.'); if (a.status !== 'active') bad('This agreement has ended.');
  if (what === 'renew') { const mo = Math.round(num(b.months, 1, 120, 12)), from = a.end ? addDays(a.end, 1) : a.start; await env.DB.batch([put(env, a.id, { ...a, end: dayBefore(addMonths(from, mo)), months: (a.months || 0) + mo, renewals: [...(a.renewals || []), { at: Date.now(), months: mo, by: nameOf(w) }] }), bump(env, 'rt')]); return { ok: true }; }
  if (what === 'amend') { const rent = r2(num(b.rent, 0, 1e7, 0)); if (!(rent > 0)) bad('Type the new rent.'); await env.DB.batch([put(env, a.id, { ...a, rent, rentHist: [...(a.rentHist || []), { from: a.rent, to: rent, at: Date.now(), by: nameOf(w), note: str(b.note, 100) }] }), bump(env, 'rt')]); return { ok: true }; }
  if (what === 'notice') { const d = DAY.test(String(b.day || '')) ? b.day : await today(env); await env.DB.batch([put(env, a.id, { ...a, notice: { given: d, leave: DAY.test(String(b.leave || '')) ? b.leave : addDays(d, (await cfgOf(env)).noticeDays), by: nameOf(w), note: str(b.note, 120) } }), bump(env, 'rt')]); return { ok: true }; }
  bad('Unknown action.');
}
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/* ---------- monthly billing ---------- */
async function runMonth(env, b, w) {
  need(isClerk(w), 'Not allowed.'); const cfg = await cfgOf(env), asat = await today(env), m = MON.test(String(b.month || '')) ? b.month : asat.slice(0, 7); if (m > asat.slice(0, 7)) bad('You cannot bill a month that has not started.');
  const ags = (await all(env, 'ag')).filter((a) => a.status === 'active' && a.start.slice(0, 7) <= m).slice(0, 400); let n = 0, skipped = 0, total = 0;
  for (const a of ags) {
    if (await getDoc(env, 'rt/ri_' + a.id + '_' + m)) { skipped++; continue; }
    const items = [{ k: 'rent', desc: 'Rent ' + m, amt: a.rent }, ...cfg.fixed.map((x) => ({ k: 'fixed', desc: x.name + ' ' + m, amt: x.amt }))], iv = await invoiceStm(env, { tenant: a.tenant, tenantName: a.tenantName, unit: a.unit, unitNo: a.unitNo, ag: a.id, day: asat, kind: 'rent', month: m, due: dueOf(m, a.dueDay), items });
    try { await env.DB.batch([mk(env, 'ri_' + a.id + '_' + m, { t: 'm' }), ...iv.stm, bump(env, 'rt'), bump(env, 'acc')]); n++; total += iv.doc.total; await applyCredit(env, a.tenant); } catch (e) { skipped++; }
  }
  return { ok: true, month: m, billed: n, skipped, total: r2(total) };
}
async function readingsList(env, b, w) {
  need(isClerk(w), 'Not allowed.'); const asat = await today(env), m = MON.test(String(b.month || '')) ? b.month : asat.slice(0, 7), us = (await all(env, 'u')).filter((u) => u.status === 'occupied').sort((a, c) => a.no.localeCompare(c.no)), out = [];
  for (const u of us) out.push({ id: u.id, no: u.no, block: u.blockName, wLast: u.wLast, eLast: u.eLast, billed: !!(await getDoc(env, 'rt/ut_' + u.id + '_' + m)) });
  return { month: m, units: out };
}
async function readingsSave(env, b, w) {
  need(isClerk(w), 'Not allowed.'); const cfg = await cfgOf(env), asat = await today(env), m = MON.test(String(b.month || '')) ? b.month : asat.slice(0, 7); if (m > asat.slice(0, 7)) bad('You cannot bill a month that has not started.');
  const list = (Array.isArray(b.items) ? b.items : []).slice(0, 400); let n = 0, total = 0; const errs = [];
  for (const it of list) {
    const u = await get(env, str(it.unit, 40)); if (!u || u.t !== 'u') continue; const hasW = it.water !== '' && it.water != null, hasE = it.elec !== '' && it.elec != null; if (!hasW && !hasE) continue;
    try {
      if (u.status !== 'occupied') throw new Error('Unit ' + u.no + ' is not occupied.'); const ag = await get(env, u.agr); if (!ag || ag.status !== 'active') throw new Error('Unit ' + u.no + ' has no active agreement.');
      if (await getDoc(env, 'rt/ut_' + u.id + '_' + m)) throw new Error('Unit ' + u.no + ' was already billed for ' + m + '.');
      const items = [], upd = { ...u }, rd = [];
      for (const [k, has, cur, prevKey, rate, label] of [['water', hasW, it.water, 'wLast', u.waterRate || cfg.waterRate, 'Water'], ['elec', hasE, it.elec, 'eLast', u.elecRate || cfg.elecRate, 'Electricity']]) {
        if (!has) continue; const c = Number(cur); if (!Number.isFinite(c) || c < 0) throw new Error('Unit ' + u.no + ': check the ' + label.toLowerCase() + ' reading.');
        const prev = u[prevKey] != null ? u[prevKey] : (it[k + 'Prev'] !== '' && it[k + 'Prev'] != null ? Number(it[k + 'Prev']) : null); if (prev == null || !Number.isFinite(prev)) throw new Error('Unit ' + u.no + ': type the starting ' + label.toLowerCase() + ' reading.');
        if (c < prev) throw new Error('Unit ' + u.no + ': the ' + label.toLowerCase() + ' reading is below the last one (' + prev + ').'); if (!(rate > 0)) throw new Error('Set the ' + label.toLowerCase() + ' rate in Setup first.');
        const units = Math.round((c - prev) * 1000) / 1000, amt = r2(units * rate); items.push({ k, desc: label + ' ' + prev + ' to ' + c + ' = ' + units + ' units at ' + rate, amt }); upd[prevKey] = c; rd.push({ k, prev, curr: c, units, rate, amt });
      }
      const iv = await invoiceStm(env, { tenant: ag.tenant, tenantName: ag.tenantName, unit: u.id, unitNo: u.no, ag: ag.id, day: asat, kind: 'util', month: m, due: addDays(asat, 7), items, readings: rd });
      await env.DB.batch([mk(env, 'ut_' + u.id + '_' + m, { t: 'm' }), ...iv.stm, put(env, u.id, upd), bump(env, 'rt'), bump(env, 'acc')]); n++; total += iv.doc.total; await applyCredit(env, ag.tenant);
    } catch (e) { errs.push(e.message); }
  }
  return { ok: true, billed: n, total: r2(total), errors: errs };
}
async function runLate(env, b, w) {
  need(isMgr(w), 'Only the manager adds late charges.'); const cfg = await cfgOf(env), asat = await today(env); if (!(cfg.lateValue > 0)) bad('Set the late payment charge in Setup first.');
  let n = 0, total = 0;
  for (const i of (await all(env, 'iv')).filter((x) => x.status === 'open' && x.kind === 'rent' && bal(x) > 0.004 && addDays(x.due, cfg.grace) < asat).slice(0, 400)) {
    if (await getDoc(env, 'rt/lf_' + i.id)) continue; const amt = cfg.lateType === 'percent' ? r2(bal(i) * cfg.lateValue / 100) : cfg.lateValue; if (!(amt > 0)) continue;
    const iv = await invoiceStm(env, { tenant: i.tenant, tenantName: i.tenantName, unit: i.unit, unitNo: i.unitNo, ag: i.ag, day: asat, kind: 'late', month: i.month, due: asat, ofInv: i.id, items: [{ k: 'late', desc: 'Late payment charge on ' + i.no + ' (due ' + i.due + ')', amt }] });
    try { await env.DB.batch([mk(env, 'lf_' + i.id, { t: 'm' }), ...iv.stm, bump(env, 'rt'), bump(env, 'acc')]); n++; total += amt; } catch (e) { /* done by another run */ }
  }
  return { ok: true, charged: n, total: r2(total) };
}
async function chargeAdd(env, b, w) {
  need(isMgr(w), 'Only the manager adds charges.'); const t = await get(env, str(b.tenant, 40)); if (!t || t.t !== 't') bad('Choose the tenant.'); const kind = b.kind === 'other' ? 'other' : 'damage', desc = str(b.desc, 120); if (desc.length < 3) bad('Describe the charge.'); const amt = money(b.amt);
  const ag = b.ag ? await get(env, str(b.ag, 40)) : (await all(env, 'ag')).find((a) => a.tenant === t.id && a.status === 'active'); const asat = await today(env);
  const iv = await invoiceStm(env, { tenant: t.id, tenantName: t.name, unit: ag ? ag.unit : '', unitNo: ag ? ag.unitNo : '', ag: ag ? ag.id : '', day: asat, kind: 'charge', month: asat.slice(0, 7), due: DAY.test(String(b.due || '')) ? b.due : addDays(asat, 7), items: [{ k: kind, desc, amt }] });
  await env.DB.batch([...iv.stm, bump(env, 'rt'), bump(env, 'acc')]); return { ok: true, no: iv.doc.no };
}

/* ---------- exit ---------- */
async function depHeld(env, ag) { const ivs = (await all(env, 'iv')).filter((i) => i.ag === ag.id && i.kind === 'deposit' && i.status === 'open'); return r2(ivs.reduce((a, i) => a + (i.paid || 0), 0) - (ag.depApplied || 0) - (ag.depRefunded || 0)); }
async function exitSettle(env, b, w) {
  need(isMgr(w), 'Only the manager settles an exit.'); const ag = await get(env, str(b.ag, 40)); if (!ag || ag.t !== 'ag' || ag.status !== 'active') bad('Agreement not found or already ended.');
  const asat = await today(env), day = DAY.test(String(b.day || '')) && b.day <= asat ? b.day : asat, u = await get(env, ag.unit), t = await get(env, ag.tenant), cfg = await cfgOf(env);
  const dmg = (Array.isArray(b.damages) ? b.damages : []).slice(0, 20).map((x) => ({ desc: str(x.desc, 120), amt: r2(Number(x.amt)) })).filter((x) => x.desc && x.amt > 0), st = [], newInv = [];
  for (const d of dmg) { const iv = await invoiceStm(env, { tenant: t.id, tenantName: t.name, unit: u.id, unitNo: u.no, ag: ag.id, day, kind: 'charge', month: day.slice(0, 7), due: day, items: [{ k: 'damage', desc: d.desc, amt: d.amt }] }, newInv.length); st.push(...iv.stm); newInv.push(iv.doc && { ...iv.doc, id: iv.id }); }
  const held = await depHeld(env, ag), open = (await openInv(env, t.id)).filter((i) => i.kind !== 'deposit' && (i.ag === ag.id || !i.ag)).concat(newInv).sort(ordInv), out = r2(open.reduce((a, i) => a + bal(i), 0)), apply = r2(Math.min(held, out)), refund = r2(held - apply);
  const via = ['cash', 'mpesa', 'bank'].includes(b.via) ? b.via : 'bank', ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, ''); if (refund > 0.004 && via !== 'cash' && ref.length < 4) bad('Type the reference of the deposit refund.');
  const { alloc } = share(open, apply, ''), s = await seq(env, 'rd'), no = 'EX-' + pad(s.n, 4), rid = 'rd_' + rnd(5);
  for (const a of alloc) { const ni = newInv.find((x) => x.id === a.inv); if (ni) { const idx = st.findIndex((x) => x && x._id === a.inv); } }
  const doc = { t: 'rd', no, ag: ag.id, tenant: t.id, tenantName: t.name, unit: u.id, unitNo: u.no, day, held, damages: dmg, applied: apply, refund, via: refund > 0 ? via : '', ref: refund > 0 ? ref : '', owing: r2(out - apply), exitNotes: str(b.notes, 600), keys: !!b.keys, at: Date.now(), by: nameOf(w) };
  const lines = []; if (apply > 0) lines.push(dbl('rtDep', apply), dbl('rtRec', -apply)); if (refund > 0.004) lines.push(dbl('rtDep', refund), dbl(VIA[via], -refund));
  const j = await journal(env, jid(rid), day, no, 'Exit settlement ' + ag.unitNo + ' ' + t.name, lines, rid); doc.posted = !!j.stm || !!j.none; if (j.reason) doc.unposted = j.reason;
  // new damage invoices are written as created; the deposit share against them is added after them
  const fin = [...st, mk(env, rid, doc), put(env, ag.id, { ...ag, status: 'ended', exitDay: day, exit: rid, depApplied: r2((ag.depApplied || 0) + apply), depRefunded: r2((ag.depRefunded || 0) + refund) }), put(env, u.id, { ...u, status: 'vacant', agr: '' }), del(env, 'occ_' + u.id), ...s.stm];
  if (refund > 0 && via !== 'cash' && ref) fin.push(mk(env, 'rf_' + ref, { t: 'rf', rd: rid })); if (j.stm) fin.push(j.stm);
  const others = (await all(env, 'ag')).filter((a) => a.tenant === t.id && a.status === 'active' && a.id !== ag.id); if (!others.length) fin.push(put(env, t.id, { ...t, status: 'exited', exitDay: day }));
  fin.push(bump(env, 'rt'), bump(env, 'acc'));
  try { await env.DB.batch(fin); } catch (e) { bad('This refund reference was already used, or the numbers are busy. Try again.'); }
  // share the deposit across the invoices (existing and the new damage invoices) now that all exist
  if (alloc.length) { const sp = await seq(env, 'py'), pid = 'py_' + rnd(5); await env.DB.batch([...sp.stm, mk(env, pid, { t: 'py', no: 'DP-' + pad(sp.n, 5), tenant: t.id, tenantName: t.name, amt: apply, via: 'deposit', ref: '', day, alloc, credit: 0, note: 'Deposit applied at exit ' + no, at: Date.now(), by: nameOf(w), status: 'ok', posted: true }), ...alloc.map((a) => inc(env, a.inv, 'paid', a.amt)), bump(env, 'rt')]); }
  return { ok: true, no, held, applied: apply, refund, owing: doc.owing };
}

/* ---------- payments from outside: pasted SMS and the notification link ---------- */
function parseSms(text) {
  const t = String(text || '').replace(/\s+/g, ' '), out = {};
  const ref = t.match(/\b([A-Z]{2,3}[A-Z0-9]{7,9})\b/); if (ref && /\d/.test(ref[1])) out.ref = ref[1];
  const amt = t.match(/(?:Ksh\.?|KES|KSH)\s*([\d,]+(?:\.\d{1,2})?)/i); if (amt) out.amt = r2(parseFloat(amt[1].replace(/,/g, '')));
  const ph = t.match(/(?:\+?254|0)[17]\d{8}/); if (ph) out.phone = phone(ph[0]);
  const nm = t.match(/(?:from|by)\s+([A-Za-z][A-Za-z .'-]{2,40}?)(?:\s+(?:\+?254|0)[17]\d{8}|\s+on\s|\s+at\s|\.|$)/i); if (nm) out.name = nm[1].trim();
  const unit = t.match(/\b([A-Z]{1,2}\d{1,4}[A-Z]?)\b/g); if (unit) out.units = unit.filter((x) => x !== out.ref);
  return out;
}
async function matchTenant(env, p) {
  const ts = await all(env, 't'); let t = p.phone && ts.find((x) => x.phone === p.phone); if (t) return t;
  const us = await all(env, 'u'); for (const raw of [p.acct, ...(p.units || [])]) { const no = String(raw || '').toUpperCase().replace(/\s+/g, ''); const u = no && us.find((x) => x.no === no && x.status === 'occupied'); if (u) { const ag = await get(env, u.agr); if (ag) return ts.find((x) => x.id === ag.tenant); } } return null;
}
export async function rentHook(env, token, body) {
  if (!hasMod(env, 'rental')) return J({ ok: false }, 403); const cfg = await cfgOf(env), a = String(cfg.hook || ''), b = String(token || ''); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); if (!a || d) return J({ ok: false }, 403);
  const ref = str(body.ref || body.TransID || body.transactionId, 30).toUpperCase().replace(/\s+/g, ''), amt = r2(Number(body.amount || body.TransAmount || body.amt)), acct = str(body.account || body.BillRefNumber || body.bill || body.reference, 30), ph = phone(body.phone || body.MSISDN || body.msisdn);
  if (ref.length < 6 || !(amt > 0)) return J({ ok: false, error: 'ref and amount are required' }, 400);
  if (await getDoc(env, 'rt/rf_' + ref)) return J({ ok: true, duplicate: true });
  const t = await matchTenant(env, { phone: ph, acct, units: [] });
  if (t) { try { await receive(env, cfg, { tenant: t.id, amt, via: 'coop', ref, src: 'link', note: 'Payment notification' }, { sys: 'Co-op notification' }); return J({ ok: true, matched: true }); } catch (e) { /* falls to the unmatched list */ } }
  const id = 'um_' + rnd(5); try { await env.DB.batch([mk(env, 'rf_' + ref, { t: 'rf', um: id }), mk(env, id, { t: 'um', ref, amt, acct, phone: ph, name: str(body.name || body.FirstName, 60), at: Date.now(), status: 'open' }), bump(env, 'rt')]); } catch (e) { return J({ ok: true, duplicate: true }); } return J({ ok: true, matched: false });
}

/* ---------- notices and chat ---------- */
async function groupsFor(env, tenant) {
  const gs = await all(env, 'gc'); if (!tenant) return gs; const ags = (await all(env, 'ag')).filter((a) => a.tenant === tenant.id && a.status === 'active'); if (!ags.length) return [];
  const us = await Promise.all(ags.map((a) => get(env, a.unit)));
  return gs.filter((g) => g.kind === 'all' || (g.kind === 'block' && us.some((u) => u && u.block === g.block)) || (g.kind === 'floor' && us.some((u) => u && u.block === g.block && u.floor === g.floor)) || (g.kind === 'custom' && (g.members || []).includes(tenant.id)));
}
async function ensureGeneral(env) { if (!(await getDoc(env, 'rt/gc_general'))) { try { await env.DB.batch([mk(env, 'gc_general', { t: 'gc', name: 'All tenants', kind: 'all' })]); } catch (e) { /* exists */ } } }
async function chatList(env, gid, since) {
  const g = await get(env, gid); if (!g || g.t !== 'gc') fail('not_found', 'Group not found.');
  const r = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='rtc' AND json_extract(data,'$.g')=? AND path>? ORDER BY path DESC LIMIT 80", gid, 'rtc/' + (since || 'gm_')); return { group: g, messages: r.reverse().map(({ by, ...m }) => m) };
}
async function chatSend(env, gid, from, text) {
  const g = await get(env, gid); if (!g || g.t !== 'gc') fail('not_found', 'Group not found.'); const msg = str(text, 500); if (!msg) bad('Type a message.');
  const last = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='rtc' AND json_extract(data,'$.by')=? AND path>? ORDER BY path DESC LIMIT 1", from.by, 'rtc/gm_' + (Date.now() - 2000).toString(36).padStart(9, '0')))[0]; if (last) bad('Slow down: wait a moment before the next message.');
  const id = 'gm_' + Date.now().toString(36).padStart(9, '0') + rnd(4), cut = 'rtc/gm_' + (Date.now() - 90 * 86400000).toString(36).padStart(9, '0');
  await env.DB.batch([mk(env, id, { t: 'gm', g: gid, by: from.by, name: from.name, staff: !!from.staff, text: msg, at: Date.now() }), env.DB.prepare("DELETE FROM docs WHERE tn=? AND col='rtc' AND path<?").bind(env.T, cut)]); return { ok: true, id };
}
async function noticeSave(env, b, w) {
  need(isClerk(w), 'Not allowed.'); const d = b.data || {}, title = str(d.title, 80), body = str(d.body, 1000); if (title.length < 3 || body.length < 3) bad('Write the title and the notice.'); const id = 'nt_' + rnd(5);
  await env.DB.batch([mk(env, id, { t: 'nt', title, body, aud: str(d.aud, 40) || 'all', at: Date.now(), day: await today(env), by: nameOf(w) }), bump(env, 'rt')]); return { ok: true, id };
}

/* ---------- financial view ---------- */
async function tenantFin(env, tid) {
  const ivs = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='rt' AND json_extract(data,'$.t')='iv' AND json_extract(data,'$.tenant')=? AND json_extract(data,'$.status')='open' LIMIT 5000", tid)).sort((a, b) => (b.due || '').localeCompare(a.due || ''));
  const t = await get(env, tid), owed = r2(ivs.reduce((a, i) => a + bal(i), 0)); return { invoices: ivs, owed, credit: r2(t.credit || 0), balance: r2(owed - (t.credit || 0)) };
}
async function tenantView(env, b, w) {
  need(isClerk(w), 'Not allowed.'); const t = await get(env, str(b.id, 40)); if (!t || t.t !== 't') fail('not_found', 'Tenant not found.'); const f = await tenantFin(env, t.id);
  const ags = (await all(env, 'ag')).filter((a) => a.tenant === t.id), pays = (await all(env, 'py')).filter((p) => p.tenant === t.id).sort((a, c) => c.at - a.at).slice(0, 100), out = [], invAll = (await all(env, 'iv')).filter((i) => i.tenant === t.id).sort((a, c) => (c.due || '').localeCompare(a.due || '')).slice(0, 200);
  for (const a of ags) out.push({ ...a, held: a.status === 'active' ? await depHeld(env, a) : 0 });
  return { tenant: { ...t, code: isMgr(w) ? t.code : '' }, ...f, agreements: out, payments: pays, invAll };
}
async function dash(env) {
  const asat = await today(env), m = asat.slice(0, 7), [us, ivs, pys, aps, ags, ums] = await Promise.all([all(env, 'u'), all(env, 'iv'), all(env, 'py'), all(env, 'ap'), all(env, 'ag'), all(env, 'um')]);
  const open = ivs.filter((i) => i.status === 'open'), arrears = r2(open.reduce((a, i) => a + bal(i), 0)), overdue = open.filter((i) => bal(i) > 0.004 && i.due < asat && i.kind !== 'deposit');
  return { units: us.length, occupied: us.filter((u) => u.status === 'occupied').length, vacant: us.filter((u) => u.status === 'vacant').length, billed: r2(open.filter((i) => i.month === m).reduce((a, i) => a + i.total, 0)), collected: r2(pys.filter((p) => p.status === 'ok' && p.via !== 'credit' && p.via !== 'deposit' && p.day.slice(0, 7) === m).reduce((a, p) => a + p.amt, 0)), arrears, overdueTenants: new Set(overdue.map((i) => i.tenant)).size, apps: aps.filter((a) => a.status === 'new').length, unmatched: ums.filter((u) => u.status === 'open').length, expiring: ags.filter((a) => a.status === 'active' && a.end && a.end >= asat && a.end <= addDays(asat, 60)).length, asat };
}

/* ---------- reports ---------- */
const sum = (a, f) => r2(a.reduce((x, y) => x + f(y), 0));
async function report(env, b) {
  const id = String(b.id || ''), cfg = await cfgOf(env), asat = await today(env), from = DAY.test(String(b.from || '')) ? b.from : asat.slice(0, 8) + '01', to = DAY.test(String(b.to || '')) ? b.to : asat;
  const ivs = (await all(env, 'iv')).filter((i) => i.status === 'open'), pys = (await all(env, 'py')).filter((p) => p.status === 'ok');
  if (id === 'rt_occupancy') { const us = await all(env, 'u'), m = {}; us.forEach((u) => { const k = m[u.blockName] = m[u.blockName] || { n: 0, o: 0, v: 0, x: 0, rent: 0 }; k.n++; if (u.status === 'occupied') { k.o++; k.rent += u.rent; } else if (u.status === 'vacant') k.v++; else k.x++; }); return { cols: ['Block', '#Units', '#Occupied', '#Vacant', '#Other', '#Occupancy %', '#Monthly rent roll'], rows: Object.keys(m).sort().map((k) => [k, m[k].n, m[k].o, m[k].v, m[k].x, r2(m[k].o * 100 / m[k].n), r2(m[k].rent)]) }; }
  if (id === 'rt_vacant') return { cols: ['Unit', 'Block', 'Floor', 'Type', '#Rent', '#Deposit', 'Status'], rows: (await all(env, 'u')).filter((u) => u.status !== 'occupied').sort((a, c) => a.no.localeCompare(c.no)).map((u) => [u.no, u.blockName, u.floor, u.type, u.rent, u.deposit, u.status]) };
  if (id === 'rt_rentroll') { const ags = (await all(env, 'ag')).filter((a) => a.status === 'active'), R = []; for (const a of ags.sort((x, y) => x.unitNo.localeCompare(y.unitNo))) { const mine = ivs.filter((i) => i.tenant === a.tenant); R.push([a.unitNo, a.tenantName, a.rent, a.start, a.end || 'open', a.signed ? 'Signed' : 'Unsigned', r2(mine.reduce((x, i) => x + bal(i), 0))]); } return { cols: ['Unit', 'Tenant', '#Rent', 'Start', 'End', 'Agreement', '#Balance'], rows: R }; }
  if (id === 'rt_arrears') { const m = {}; ivs.filter((i) => bal(i) > 0.004 && i.kind !== 'deposit' && i.due <= asat).forEach((i) => { const d = daysBetween(i.due, asat), k = d <= 0 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : d <= 90 ? 3 : 4, r = m[i.tenant] = m[i.tenant] || { n: i.tenantName, u: i.unitNo, a: [0, 0, 0, 0, 0] }; r.a[k] += bal(i); }); const R = Object.values(m).map((r) => [r.u, r.n, ...r.a.map(r2), r2(r.a.reduce((x, y) => x + y, 0))]).sort((a, c) => c[7] - a[7]); R.push(['Total', '', ...[2, 3, 4, 5, 6, 7].map((k) => sum(R, (x) => x[k]))]); return { cols: ['Unit', 'Tenant', '#Current', '#1-30 days', '#31-60 days', '#61-90 days', '#Over 90 days', '#Total'], rows: R }; }
  if (id === 'rt_collections') { const m = {}; pys.filter((p) => p.via !== 'credit' && p.via !== 'deposit' && p.day >= from && p.day <= to).forEach((p) => { const k = m[p.day] = m[p.day] || {}; k[p.via] = (k[p.via] || 0) + p.amt; }); const keys = ['cash', 'mpesa', 'coop', 'bank', 'cheque'], R = Object.keys(m).sort().map((d) => [d, ...keys.map((k) => r2(m[d][k] || 0)), r2(keys.reduce((a, k) => a + (m[d][k] || 0), 0))]); R.push(['Total', ...[1, 2, 3, 4, 5, 6].map((k) => sum(R, (x) => x[k]))]); return { cols: ['Date', '#Cash', '#M-Pesa', '#Co-op till', '#Bank', '#Cheque', '#Total'], rows: R }; }
  if (id === 'rt_payments') return { cols: ['Date', 'Receipt', 'Tenant', 'How', 'Reference', '#Amount', '#Kept as credit', 'By'], rows: pys.filter((p) => p.day >= from && p.day <= to && p.via !== 'credit' && p.via !== 'deposit').sort((a, c) => c.at - a.at).map((p) => [p.day, p.no, p.tenantName, p.via, p.ref, p.amt, p.credit, p.by]) };
  if (id === 'rt_invoices') return { cols: ['Date', 'Invoice', 'Unit', 'Tenant', 'Kind', '#Total', '#Paid', '#Balance', 'Due'], rows: ivs.filter((i) => i.day >= from && i.day <= to).sort((a, c) => c.at - a.at).map((i) => [i.day, i.no, i.unitNo, i.tenantName, i.kind, i.total, i.paid, bal(i), i.due]) };
  if (id === 'rt_income') { const m = {}; ivs.filter((i) => i.day >= from && i.day <= to).forEach((i) => i.items.forEach((x) => { const k = m[x.k] = m[x.k] || 0; m[x.k] = k + x.amt; })); const N = { rent: 'Rent', water: 'Water', elec: 'Electricity', fixed: 'Fixed monthly charges', late: 'Late payment penalties', damage: 'Damages', other: 'Other charges', deposit: 'Deposits billed (not income)' }; return { cols: ['Charge', '#Billed'], rows: Object.keys(m).map((k) => [N[k] || k, r2(m[k])]) }; }
  if (id === 'rt_utilities') { const R = []; ivs.filter((i) => i.kind === 'util' && i.month >= from.slice(0, 7) && i.month <= to.slice(0, 7)).forEach((i) => (i.readings || []).forEach((r) => R.push([i.month, i.unitNo, i.tenantName, r.k === 'water' ? 'Water' : 'Electricity', r.prev, r.curr, r.units, r.rate, r.amt, i.no]))); return { cols: ['Month', 'Unit', 'Tenant', 'Meter', '#Previous', '#Current', '#Units', '#Rate', '#Amount', 'Invoice'], rows: R.sort((a, c) => a[0].localeCompare(c[0]) || a[1].localeCompare(c[1])) }; }
  if (id === 'rt_penalties') return { cols: ['Date', 'Invoice', 'Unit', 'Tenant', 'Kind', 'Details', '#Amount', '#Paid'], rows: ivs.filter((i) => (i.kind === 'late' || i.kind === 'charge') && i.day >= from && i.day <= to).map((i) => [i.day, i.no, i.unitNo, i.tenantName, i.kind === 'late' ? 'Late payment' : i.items[0].k === 'damage' ? 'Damage' : 'Other', i.items.map((x) => x.desc).join('; '), i.total, i.paid]) };
  if (id === 'rt_deposits') { const ags = await all(env, 'ag'), R = []; for (const a of ags.filter((x) => x.status === 'active')) R.push([a.unitNo, a.tenantName, a.deposit, await depHeld(env, a)]); R.push(['Total', '', sum(R, (x) => x[2]), sum(R, (x) => x[3])]); return { cols: ['Unit', 'Tenant', '#Deposit due', '#Held'], rows: R }; }
  if (id === 'rt_owners') { const rs = (await stakeCalc(env, from, to)).filter((x) => x.scope === 'rental' && x.active); return { cols: ['Name', 'Role', '#Share %', '#Management fee %', '#Rent collected (all owners)', '#Share after fee'], rows: rs.map((x) => [x.name, x.role, x.share, x.fee, x.base === 0 ? 0 : r2(x.base / (1 - x.fee / 100)), x.pshare]), note: 'Cash collected from tenants in the period, before property expenses, shared by ownership percentage.' }; }
  if (id === 'rt_agreements') return { cols: ['Agreement', 'Unit', 'Tenant', 'Start', 'End', 'Status', 'Signed', 'Notice'], rows: (await all(env, 'ag')).sort((a, c) => (a.end || '9').localeCompare(c.end || '9')).map((a) => [a.no, a.unitNo, a.tenantName, a.start, a.end || 'open', a.status, a.signed ? 'Yes' : 'No', a.notice ? 'Leaving ' + a.notice.leave : '']) };
  if (id === 'rt_exits') return { cols: ['Date', 'No', 'Unit', 'Tenant', '#Deposit held', '#Applied to bills', '#Refunded', '#Still owing'], rows: (await all(env, 'rd')).filter((r) => r.day >= from && r.day <= to).sort((a, c) => c.day.localeCompare(a.day)).map((r) => [r.day, r.no, r.unitNo, r.tenantName, r.held, r.applied, r.refund, r.owing]) };
  if (id === 'rt_apps') return { cols: ['Ref', 'Received', 'Name', 'Phone', 'Unit or type', 'Move in', 'Source', 'Status'], rows: (await all(env, 'ap')).sort((a, c) => c.at - a.at).map((a) => [a.ref, new Date(a.at).toISOString().slice(0, 10), a.name, a.phone, a.unitType || '', a.moveIn, a.src, a.status]) };
  bad('Unknown report.');
}

/* ---------- tenant portal (public) ---------- */
async function portalOpen(env, req, b) {
  const cfg = await cfgOf(env); if (!cfg.portal) fail('permission_denied', 'The tenant portal is switched off.');
  const ip = req.headers.get('cf-connecting-ip') || 'local', ph = phone(b.phone), code = str(b.code, 10).toUpperCase(); if (!ph || !code) bad('Type your phone number and your tenant code.');
  const k1 = 'rp|' + ip, k2 = 'rp|' + ph; await throttle(env, k1, false); await throttle(env, k2, false);
  const t = (await all(env, 't')).find((x) => x.phone === ph); if (!t || !t.code || !same(t.code, code)) { await throttle(env, k1, true); await throttle(env, k2, true); fail('permission_denied', 'The phone number and code do not match. Check them and try again.'); }
  await clearThrottle(env, k1); await clearThrottle(env, k2); return { cfg, t };
}
async function portal(env, req, b) {
  const { cfg, t } = await portalOpen(env, req, b), op = str(b.op, 12) || 'home';
  if (op === 'chat') { const gs = await groupsFor(env, t); if (!gs.some((g) => g.id === b.group)) fail('permission_denied', 'You are not in this group.'); return await chatList(env, b.group, str(b.since, 60)); }
  if (op === 'send') { const gs = await groupsFor(env, t); if (!gs.some((g) => g.id === b.group)) fail('permission_denied', 'You are not in this group.'); return await chatSend(env, b.group, { by: t.id, name: t.name, staff: false }, b.text); }
  if (op === 'invoices' || op === 'stmt') {
    const ivs = (await all(env, 'iv')).filter((i) => i.tenant === t.id && i.status !== 'void'), pys = (await all(env, 'py')).filter((p) => p.tenant === t.id && p.status === 'ok' && p.via !== 'credit');
    const org = { name: cfg.name, address: cfg.address, phone: cfg.phone, email: cfg.email, footer: cfg.footer, how: payFor(cfg, t).map(howText) }, me = { name: t.name, no: t.no };
    if (op === 'invoices') return { org, tenant: me, invoices: ivs.sort((a, c) => (c.day || '').localeCompare(a.day || '') || (c.no || '').localeCompare(a.no || '')).slice(0, 200).map((i) => ({ no: i.no, day: i.day, due: i.due, kind: i.kind, unit: i.unitNo, items: i.items, total: i.total, paid: r2(i.paid || 0), balance: r2(i.total - (i.paid || 0)), status: i.status })) };
    const DAYR = /^\d{4}-\d\d-\d\d$/, from = DAYR.test(String(b.from || '')) ? b.from : '0000-00-00', to = DAYR.test(String(b.to || '')) ? b.to : '9999-12-31';
    const ev = [...ivs.map((i) => ({ day: i.day || '', no: i.no, what: 'Bill: ' + (i.items || []).map((x) => x.desc).join('; ').slice(0, 90), dr: i.total, cr: 0, at: i.at || 0 })), ...pys.map((p) => ({ day: p.day || '', no: p.no, what: 'Payment (' + p.via + (p.ref ? ' ' + p.ref : '') + ')', dr: 0, cr: p.amt, at: p.at || 0 }))].sort((a, c) => a.day.localeCompare(c.day) || a.at - c.at);
    let open = 0, bal = 0; const lines = []; for (const e of ev) { if (e.day < from) { open = r2(open + e.dr - e.cr); bal = open; } else if (e.day <= to) { bal = r2(bal + e.dr - e.cr); lines.push({ day: e.day, no: e.no, what: e.what, dr: e.dr, cr: e.cr, bal }); } }
    const f = await tenantFin(env, t.id); return { org, tenant: me, from: from === '0000-00-00' ? '' : from, to: to === '9999-12-31' ? '' : to, opening: open, lines, closing: bal, owed: f.owed, credit: f.credit, balance: f.balance };
  }
  const f = await tenantFin(env, t.id), ags = (await all(env, 'ag')).filter((a) => a.tenant === t.id), pays = (await all(env, 'py')).filter((p) => p.tenant === t.id && p.status === 'ok' && p.via !== 'credit').sort((a, c) => c.at - a.at).slice(0, 24);
  const us = await Promise.all(ags.filter((a) => a.status === 'active').map((a) => get(env, a.unit))), nts = (await all(env, 'nt')).filter((n) => n.aud === 'all' || us.some((u) => u && (n.aud === u.block || n.aud === 'unit:' + u.id))).sort((a, c) => c.at - a.at).slice(0, 15);
  return { tenant: { pay: t.pay || '', name: t.name, no: t.no, status: t.status }, org: { name: cfg.name, till: cfg.till, tillName: cfg.tillName, phone: cfg.phone, footer: cfg.footer, how: payFor(cfg, t).map(howText) }, agreements: ags.map((a) => ({ no: a.no, unit: a.unitNo, rent: a.rent, dueDay: a.dueDay, start: a.start, end: a.end, status: a.status, notice: a.notice || null })), invoices: f.invoices.slice(0, 40).map((i) => ({ no: i.no, day: i.day, due: i.due, kind: i.kind, items: i.items, total: i.total, paid: i.paid || 0, unit: i.unitNo })), owed: f.owed, credit: f.credit, balance: f.balance, payments: pays.map((p) => ({ no: p.no, day: p.day, amt: p.amt, via: p.via, ref: p.ref })), notices: nts.map((n) => ({ title: n.title, body: n.body, day: n.day })), groups: (await groupsFor(env, t)).map((g) => ({ id: g.id, name: g.name })) };
}

/* ---------- route ---------- */
export async function rentRoute(req, env, path, b, who) {
  needMod(env, 'rental'); const act = path.replace(/^\/api\/rent\//, '');
  if (act === 'vacant') { const cfg = await cfgOf(env); if (!cfg.portal) return J({ units: [], org: {} }); return J({ org: { name: cfg.name, phone: cfg.phone, address: cfg.address, applyOpen: cfg.applyOpen, how: methodsOf(cfg).map(howText) }, units: (await all(env, 'u')).filter((u) => u.status === 'vacant' && u.listed !== false).sort((a, c) => a.no.localeCompare(c.no)).map((u) => ({ id: u.id, no: u.no, block: u.blockName, floor: u.floor, type: u.type, rent: u.rent, deposit: u.deposit, features: u.features })) }); }
  if (act === 'apply') return J(await apply(env, req, b));
  if (act === 'portal') return J(await portal(env, req, b));
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.'); need(isClerk(who), 'You have no rental rights.');
  switch (act) {
    case 'cfg': { const cfg = await cfgOf(env); await ensureGeneral(env); return J({ cfg: { ...cfg, hook: isMgr(who) ? cfg.hook : '' }, me: { mgr: isMgr(who), id: who.id || 'dev', name: nameOf(who) }, asat: await today(env), origin: new URL(req.url).origin }); }
    case 'cfg-save': need(isMgr(who), 'Only the manager changes setup.'); await env.DB.batch([putStmt(env, 'rt', 'cfg', cfgClean(b.data || {}, (await getDoc(env, 'rt/cfg')) || {})), bump(env, 'rt')]); return J({ ok: true });
    case 'token': { need(isMgr(who), 'Only the manager makes the key.'); const old = (await getDoc(env, 'rt/cfg')) || {}, tk = rnd(16) + rnd(16); await env.DB.batch([putStmt(env, 'rt', 'cfg', { ...DEF, ...old, t: 'cfg', hook: tk }), bump(env, 'rt')]); return J({ ok: true, hook: tk }); }
    case 'dash': return J(await dash(env));
    case 'units': { const us = (await all(env, 'u')).sort((a, c) => a.no.localeCompare(c.no)), ags = (await all(env, 'ag')).filter((a) => a.status === 'active'); return J({ units: us.map((u) => { const a = ags.find((x) => x.unit === u.id); return { ...u, tenant: a ? a.tenantName : '', tenantId: a ? a.tenant : '', agId: a ? a.id : '' }; }) }); }
    case 'unit-save': return J(await unitSave(env, b, who));
    case 'unit-import': return J(await unitImport(env, b, who));
    case 'tenants': { const ts = (await all(env, 't')).sort((a, c) => a.name.localeCompare(c.name)), ags = (await all(env, 'ag')).filter((a) => a.status === 'active'), ivs = (await all(env, 'iv')).filter((i) => i.status === 'open'); return J({ tenants: ts.map((t) => ({ ...t, code: isMgr(who) ? t.code : '', units: ags.filter((a) => a.tenant === t.id).map((a) => a.unitNo), balance: r2(ivs.filter((i) => i.tenant === t.id).reduce((a, i) => a + bal(i), 0) - (t.credit || 0)) })) }); }
    case 'tenant-import': return J(await importRows(b.rows, (r) => tenantSave(env, { data: r, src: 'import' }, who)));
    case 'tenant-save': return J(await tenantSave(env, b, who));
    case 'tenant-view': return J(await tenantView(env, b, who));
    case 'tenant-code': { need(isMgr(who), 'Only the manager.'); const t = await get(env, str(b.id, 40)); if (!t || t.t !== 't') fail('not_found', 'Tenant not found.'); const code = codeGen(); await env.DB.batch([put(env, t.id, { ...t, code }), bump(env, 'rt')]); return J({ ok: true, code }); }
    case 'apps': return J({ apps: (await all(env, 'ap')).sort((a, c) => c.at - a.at).slice(0, 200) });
    case 'app-act': return J(await appAct(env, b, who));
    case 'app-walkin': { need(isClerk(who), 'Not allowed.'); return J(await tenantSave(env, { data: b.data, src: 'walk-in' }, who)); }
    case 'agreements': { const ags = (await all(env, 'ag')).sort((a, c) => c.at - a.at); return J({ agreements: ags.map((a) => ({ ...a, terms: undefined })) }); }
    case 'agreement-save': return J(await agreementSave(env, b, who));
    case 'agreement-view': { const a = await get(env, str(b.id, 40)); if (!a || a.t !== 'ag') fail('not_found', 'Agreement not found.'); const cfg = await cfgOf(env); return J({ agreement: a, org: { name: cfg.name, address: cfg.address, phone: cfg.phone, till: cfg.till }, tenant: await get(env, a.tenant) }); }
    case 'agreement-act': return J(await agAct(env, b, who));
    case 'exit': return J(await exitSettle(env, b, who));
    case 'exit-preview': { need(isMgr(who), 'Only the manager.'); const a = await get(env, str(b.ag, 40)); if (!a || a.t !== 'ag') fail('not_found', 'Agreement not found.'); const held = await depHeld(env, a), open = (await openInv(env, a.tenant)).filter((i) => i.kind !== 'deposit'); return J({ held, owing: r2(open.reduce((x, i) => x + bal(i), 0)), invoices: open }); }
    case 'run-month': return J(await runMonth(env, b, who));
    case 'readings': return J(await readingsList(env, b, who));
    case 'readings-save': return J(await readingsSave(env, b, who));
    case 'run-late': return J(await runLate(env, b, who));
    case 'charge-add': return J(await chargeAdd(env, b, who));
    case 'invoices': { const m = MON.test(String(b.month || '')) ? b.month : ''; let l = (await all(env, 'iv')).filter((i) => (!m || i.month === m) && (!b.tenant || i.tenant === b.tenant) && (!b.open || (i.status === 'open' && bal(i) > 0.004))); return J({ invoices: l.sort((a, c) => c.at - a.at).slice(0, 400) }); }
    case 'invoice-void': return J(await invVoid(env, b, who));
    case 'pay': { const p = await receive(env, await cfgOf(env), b, who); return J({ ok: true, pay: p }); }
    case 'pay-void': return J(await payVoid(env, b, who));
    case 'credit-apply': { const n = await applyCredit(env, str(b.tenant, 40)); return J({ ok: true, applied: n }); }
    case 'payments': return J({ payments: (await all(env, 'py')).sort((a, c) => c.at - a.at).slice(0, 200) });
    case 'sms-parse': { const p = parseSms(b.text), t = await matchTenant(env, { phone: p.phone, units: p.units || [] }); return J({ parsed: p, tenant: t ? { id: t.id, name: t.name } : null, duplicate: p.ref ? !!(await getDoc(env, 'rt/rf_' + p.ref)) : false }); }
    case 'unmatched': return J({ list: (await all(env, 'um')).filter((u) => u.status === 'open').sort((a, c) => c.at - a.at) });
    case 'um-match': { need(isClerk(who), 'Not allowed.'); const u = await get(env, str(b.id, 40)); if (!u || u.t !== 'um' || u.status !== 'open') bad('Not found.'); const t = await get(env, str(b.tenant, 40)); if (!t || t.t !== 't') bad('Choose the tenant.'); const cfg = await cfgOf(env);
      await env.DB.batch([del(env, 'rf_' + u.ref)]); try { const p = await receive(env, cfg, { tenant: t.id, amt: u.amt, via: 'coop', ref: u.ref, src: 'link', note: 'Matched by ' + nameOf(who) }, who); await env.DB.batch([put(env, u.id, { ...u, status: 'matched', tenant: t.id }), bump(env, 'rt')]); return J({ ok: true, pay: p }); } catch (e) { await env.DB.batch([mk(env, 'rf_' + u.ref, { t: 'rf', um: u.id })]).catch(() => {}); throw e; } }
    case 'notices': return J({ notices: (await all(env, 'nt')).sort((a, c) => c.at - a.at).slice(0, 100), blocks: await all(env, 'b') });
    case 'notice-save': return J(await noticeSave(env, b, who));
    case 'notice-del': { need(isMgr(who), 'Only the manager.'); await env.DB.batch([del(env, str(b.id, 40)), bump(env, 'rt')]); return J({ ok: true }); }
    case 'groups': { await ensureGeneral(env); return J({ groups: await all(env, 'gc'), blocks: await all(env, 'b'), tenants: isMgr(who) ? (await all(env, 't')).map((t) => ({ id: t.id, name: t.name })) : [] }); }
    case 'group-save': { need(isMgr(who), 'Only the manager makes groups.'); const d = b.data || {}, name = str(d.name, 40); if (name.length < 2) bad('Name the group.'); const kind = ['all', 'block', 'floor', 'custom'].includes(d.kind) ? d.kind : 'custom'; const id = b.id ? str(b.id, 40) : 'gc_' + rnd(5);
      await env.DB.batch([putStmt(env, 'rt', id, { t: 'gc', name, kind, block: str(d.block, 40), floor: str(d.floor, 20), members: (Array.isArray(d.members) ? d.members : []).slice(0, 500).map((x) => str(x, 40)) }), bump(env, 'rt')]); return J({ ok: true, id }); }
    case 'chat': return J(await chatList(env, str(b.group, 40), str(b.since, 60)));
    case 'chat-send': return J(await chatSend(env, str(b.group, 40), { by: 's:' + (who.id || 'dev'), name: nameOf(who), staff: true }, b.text));
    case 'chat-del': { need(isMgr(who), 'Only the manager removes a message.'); await env.DB.batch([del(env, str(b.id, 60))]); return J({ ok: true }); }
    case 'repost': return J(await repost(env, who));
    case 'report': need(isMgr(who), 'Only the manager runs reports.'); return J(await report(env, b));
    default: fail('not_found', 'Unknown action.');
  }
}
