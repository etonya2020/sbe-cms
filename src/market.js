// Supermarket: products with barcodes and VAT, stock, suppliers and goods received, stock counts and write-offs, the till with cashier shifts and cash-up,
// refunds and voids, promotions, customers with loyalty points and credit accounts, and reports. Rules the server enforces:
//  - prices, VAT and promotions are recomputed here from the product records; the browser's figures are never trusted
//  - a sale carries a client-made unique id, so a resent sale (poor network) is recorded once
//  - receipt numbers, barcodes, one open shift per cashier and per till are unique markers in the database
//  - stock and customer balances change in the same atomic batch as the sale (SQL increments, not read-modify-write)
//  - a sale can be voided only by a manager while its shift is open; after that it is refunded
//  - closing a shift counts the cash against what the system expects, and posts one journal to Accounts when the accounts are mapped
//  - sales sit in their own collection with date-ordered ids, so reports read only the dates asked for
import { J, fail, hasRight, needMod, getDoc, putStmt, bump, rnd } from './lib.js';
import { localDate } from './kiosk-logic.js';
import { r2, priceLines, cashUp, loyaltyEarn, TENDERS, VATC } from './mkcalc.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const need = (ok, m) => { if (!ok) fail('permission_denied', m || 'Your role does not allow this.'); };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isMgr = (w) => hasRight(w, 'market');
const isCash = (w) => hasRight(w, 'market') || hasRight(w, 'marketcash');
const nameOf = (w) => (w.staff && w.staff.name) || (w.dev ? 'Developer' : 'User');
const colOf = (id) => (/^(s|sh|cp)_\d{8}_/.test(id) ? 'mks' : 'mk');
const get = async (env, id) => { const d = await getDoc(env, colOf(id) + '/' + id); return d ? { ...d, id } : d; };
const ins = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, colOf(id) + '/' + id, colOf(id), id, JSON.stringify(data), Date.now());
const put = (env, id, d) => { const { id: _x, ...rest } = d; return putStmt(env, colOf(id), id, rest); };
const mk = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, 'mk/' + id, 'mk', id, JSON.stringify(data), Date.now());
const del = (env, id) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'mk/' + id);
const inc = (env, id, field, delta, dp) => env.DB.prepare("UPDATE docs SET data=json_set(data,'$." + field + "',round(COALESCE(json_extract(data,'$." + field + "'),0)+?," + (dp || 2) + ")),ver=ver+1,upd=? WHERE tn=? AND path=?").bind(delta, Date.now(), env.T, 'mk/' + id);
const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const all = (env, t) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='mk' AND json_extract(data,'$.t')=? LIMIT 50000", t);
const d8 = (d) => String(d).replace(/-/g, '');
const range = (env, kind, from, to) => rows(env, 'SELECT id,data FROM docs WHERE tn=? AND path>=? AND path<? LIMIT 100000', 'mks/' + kind + '_' + (from ? d8(from) : '00000000'), 'mks/' + kind + '_' + (to ? d8(to) : '99999999') + '~');
const today = async (env) => { const off = ((await getDoc(env, 'settings/main')) || {}).tzOffset; return localDate(Date.now(), off == null ? 180 : +off); };
const money = (v, max) => { const n = r2(Number(v)); return Number.isFinite(n) && n > 0 && n <= (max || 100000000) ? n : bad('Enter a valid amount.'); };
const num = (v, lo, hi, dflt) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : dflt; };
const phone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1); else if (/^[17]\d{8}$/.test(d)) d = '254' + d; return /^254[17]\d{8}$/.test(d) ? d : ''; };

/* ---------- settings ---------- */
export const DEF = { name: '', kraPin: '', vatNo: '', vatRate: 16, footer: 'Thank you for shopping with us', cashierDisc: 0, allowNegative: false, earnPer: 100, pointValue: 1, creditLimit: 0, tills: ['Till 1', 'Till 2'], cats: ['General', 'Groceries', 'Beverages', 'Household', 'Fresh produce', 'Toiletries'] };
const cfgOf = async (env) => ({ ...DEF, ...((await getDoc(env, 'mk/cfg')) || {}) });
function cfgClean(d, old) {
  const list = (v, n) => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[,\n]/)).map((x) => str(x, 40)).filter(Boolean))].slice(0, n);
  const tills = list(d.tills, 20), cats = list(d.cats, 60); if (!tills.length) bad('Name at least one till.'); if (!cats.length) bad('Keep at least one category.');
  return { ...old, t: 'cfg', name: str(d.name, 80), kraPin: str(d.kraPin, 20).toUpperCase(), vatNo: str(d.vatNo, 20), vatRate: num(d.vatRate, 0, 30, 16), footer: str(d.footer, 120), cashierDisc: num(d.cashierDisc, 0, 100, 0), allowNegative: d.allowNegative === true, earnPer: num(d.earnPer, 0, 1e6, 100), pointValue: num(d.pointValue, 0, 1000, 1), creditLimit: num(d.creditLimit, 0, 1e8, 0), tills, cats };
}

/* ---------- numbering ---------- */
async function seq(env, key) {
  const q = (await getDoc(env, 'mk/sq_' + key)) || { n: 0 }, n = (q.n || 0) + 1;
  return { n, stm: [mk(env, 'n_' + key + '_' + n, { t: 'mn' }), putStmt(env, 'mk', 'sq_' + key, { t: 'sq', n })] };
}

/* ---------- Accounts: one journal per closed shift, goods received, supplier payment, write-off ---------- */
async function journal(env, jid, date, no, desc, lines, src) {
  const acc = (await getDoc(env, 'acc/cfg')) || {}, M = acc.map || {};
  if (acc.post && acc.post.market === false) return { reason: 'Posting to Accounts is switched off.' };
  const L = lines.filter((l) => Math.abs(l.amt) > 0.004).map((l) => ({ acc: M[l.k], dr: l.amt > 0 ? r2(l.amt) : 0, cr: l.amt < 0 ? r2(-l.amt) : 0, k: l.k }));
  if (!L.length) return { none: true };
  const miss = L.find((l) => !l.acc); if (miss) return { reason: 'The Accounts mapping for “' + miss.k + '” is not set.' };
  if (acc.lock && date <= acc.lock) return { reason: 'The books are closed up to ' + acc.lock + '.' };
  const dr = r2(L.reduce((a, l) => a + l.dr, 0)), cr = r2(L.reduce((a, l) => a + l.cr, 0)); if (Math.abs(dr - cr) > 0.005) return { reason: 'The journal does not balance (' + dr + ' against ' + cr + ').' };
  const doc = { t: 'aj', date, no, desc, lines: L.map((l) => ({ acc: l.acc, dr: l.dr, cr: l.cr })), auto: 'market', src, at: Date.now(), by: 'Supermarket' };
  return { stm: putStmt(env, 'acc', jid, doc) };
}
const dbl = (k, a) => ({ k, amt: a });   // positive = debit, negative = credit
async function shiftJournal(env, sh, cfg) {
  const t = sh.totals, ln = [dbl('cash', t.cash + t.cpCash + sh.variance), dbl('mpesa', t.mpesa + t.cpMpesa), dbl('card', t.card), dbl('mkDebtors', t.credit - t.cpCash - t.cpMpesa), dbl('mkSales', t.points), dbl('mkSales', -t.exvat), dbl('mkVat', -t.vat), dbl('mkCogs', t.cost), dbl('inventory', -t.cost)];
  if (Math.abs(sh.variance) > 0.004) ln.push(dbl('mkShort', -sh.variance));
  ln.forEach((l) => { if (l.k === 'card') l.k = 'bank'; });
  return journal(env, 'aj_mk' + sh.id.slice(-8), sh.day, 'SH-' + sh.no, 'Supermarket takings, ' + sh.till + ', ' + sh.cashierName, ln, sh.id);
}

/* ---------- products ---------- */
function prodClean(d, cfg, old) {
  const name = str(d.name, 80); if (name.length < 2) bad('Type the product name.');
  const price = r2(Number(d.price)); if (!(price >= 0) || price > 1e7) bad('Check the selling price.'); const cost = r2(Number(d.cost) || 0); if (cost < 0) bad('Check the cost price.');
  const bc = [...new Set((Array.isArray(d.barcodes) ? d.barcodes : String(d.barcodes || '').split(/[\s,;]+/)).map((x) => str(x, 40).toUpperCase()).filter(Boolean))].slice(0, 6);
  if (bc.some((b) => !/^[A-Z0-9\-._]{3,40}$/.test(b))) bad('A barcode may use only letters, numbers and - . _ (3 to 40 characters).');
  const o = { ...(old || {}), t: 'p', name, sku: str(d.sku, 30).toUpperCase(), barcodes: bc, cat: str(d.cat, 40) || 'General', unit: str(d.unit, 10) || 'pc', dec: d.dec === true, price, cost, vat: ['S', 'Z', 'E'].includes(d.vat) ? d.vat : 'S', reorder: num(d.reorder, 0, 1e7, 0), sup: str(d.sup, 40), itemCode: str(d.itemCode, 30), active: d.active !== false };
  if (!old) o.qoh = 0;
  return o;
}
async function prodSave(env, b, w) {
  need(isMgr(w), 'Only the manager changes products.');
  const cfg = await cfgOf(env), id = b.id ? str(b.id, 40) : 'p_' + rnd(5), old = b.id ? await get(env, id) : null; if (b.id && (!old || old.t !== 'p')) fail('not_found', 'Product not found.');
  const o = prodClean(b.data || {}, cfg, old), stm = [];
  if (old) { (old.barcodes || []).filter((x) => !o.barcodes.includes(x)).forEach((x) => stm.push(del(env, 'bc_' + x))); }
  o.barcodes.filter((x) => !old || !(old.barcodes || []).includes(x)).forEach((x) => stm.push(mk(env, 'bc_' + x, { t: 'bc', p: id })));
  stm.push(put(env, id, o), bump(env, 'mk'));
  try { await env.DB.batch(stm); } catch (e) { bad('One of the barcodes already belongs to another product.'); } return { ok: true, id };
}
async function prodImport(env, b, w) {
  need(isMgr(w), 'Only the manager imports products.');
  const cfg = await cfgOf(env), list = Array.isArray(b.list) ? b.list.slice(0, 500) : []; if (!list.length) bad('Nothing to import.');
  const seen = new Set(), stm = []; let n = 0;
  for (const d of list) {
    const o = prodClean(d, cfg, null), id = 'p_' + rnd(5);
    o.barcodes.forEach((x) => { if (seen.has(x)) bad(o.name + ': barcode ' + x + ' appears twice in the list.'); seen.add(x); stm.push(mk(env, 'bc_' + x, { t: 'bc', p: id })); });
    o.qoh = num(d.qoh, 0, 1e7, 0); stm.push(mk(env, id, o)); n++;
  }
  stm.push(bump(env, 'mk')); try { await env.DB.batch(stm); } catch (e) { bad('One of the barcodes already belongs to an existing product.'); } return { ok: true, n };
}
const products = async (env) => (await all(env, 'p')).sort((a, b) => a.name.localeCompare(b.name));

/* ---------- stock: goods received, supplier payments, write-offs, counts ---------- */
async function supSave(env, b, w) {
  need(isMgr(w), 'Only the manager changes suppliers.'); const d = b.data || {}, name = str(d.name, 80); if (name.length < 2) bad('Type the supplier name.');
  const id = b.id ? str(b.id, 40) : 'v_' + rnd(5), old = b.id ? await getDoc(env, 'mk/' + id) : null;
  await env.DB.batch([putStmt(env, 'mk', id, { ...(old || {}), t: 'v', name, phone: str(d.phone, 30), pin: str(d.pin, 20).toUpperCase(), terms: str(d.terms, 60), active: d.active !== false }), bump(env, 'mk')]); return { ok: true, id };
}
async function receive(env, b, w) {
  need(isMgr(w), 'Only the manager receives stock.');
  const asat = await today(env), day = DAY.test(String(b.day || '')) ? b.day : asat; if (day > asat) bad('The date cannot be in the future.');
  const sup = await getDoc(env, 'mk/' + str(b.sup, 40)); if (!sup || sup.t !== 'v') bad('Choose the supplier.');
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 200); if (!lines.length) bad('Add at least one product.');
  const inv = str(b.inv, 40); if (!inv) bad('Type the supplier’s invoice or delivery note number.');
  const dup = await env.DB.prepare('SELECT 1 x FROM docs WHERE tn=? AND path=?').bind(env.T, 'mk/inv_' + str(b.sup, 40) + '_' + inv.toUpperCase().replace(/\s+/g, '')).first(); if (dup) bad('Invoice ' + inv + ' from this supplier has already been received.');
  const stm = [], out = []; let total = 0; const seenP = new Set();
  for (const l of lines) {
    const p = await getDoc(env, 'mk/' + str(l.p, 40)); if (!p || p.t !== 'p') bad('A product on the list does not exist.'); if (seenP.has(l.p)) bad(p.name + ' is listed twice.'); seenP.add(l.p);
    const qty = num(l.qty, 0.001, 1e6, 0), cost = r2(Number(l.cost)); if (!(qty > 0)) bad('Check the quantity of ' + p.name + '.'); if (!(cost >= 0)) bad('Check the cost of ' + p.name + '.');
    const q0 = Math.max(0, p.qoh || 0), nc = q0 + qty > 0 ? r2((q0 * (p.cost || 0) + qty * cost) / (q0 + qty)) : cost;
    stm.push(inc(env, l.p, 'qoh', qty, 3), env.DB.prepare("UPDATE docs SET data=json_set(data,'$.cost',?" + (l.price != null && l.price !== '' ? ",'$.price',?" : '') + "),ver=ver+1,upd=? WHERE tn=? AND path=?").bind(...[nc].concat(l.price != null && l.price !== '' ? [r2(Number(l.price))] : []), Date.now(), env.T, 'mk/' + l.p));
    out.push({ p: l.p, name: p.name, qty, cost, amt: r2(qty * cost) }); total += qty * cost;
  }
  total = r2(total); const id = 'gr_' + rnd(5), s = await seq(env, 'gr'), no = 'GR-' + String(s.n).padStart(5, '0');
  const doc = { t: 'gr', no, sup: b.sup, supName: sup.name, inv, day, lines: out, total, at: Date.now(), by: nameOf(w), note: str(b.note, 120) };
  const j = await journal(env, 'aj_mkg' + id.slice(3), day, no, 'Goods received from ' + sup.name + ' invoice ' + inv, [dbl('inventory', total), dbl('payable', -total)], id);
  doc.posted = !!j.stm; if (j.reason) doc.unposted = j.reason;
  const all2 = [mk(env, 'inv_' + b.sup + '_' + inv.toUpperCase().replace(/\s+/g, ''), { t: 'iv' }), ...s.stm, mk(env, id, doc), ...stm]; if (j.stm) all2.push(j.stm); all2.push(bump(env, 'mk'), bump(env, 'acc'));
  try { await env.DB.batch(all2); } catch (e) { bad('Another delivery was saved at the same moment, or this invoice was already received. Try again.'); } return { ok: true, no, total };
}
async function supPay(env, b, w) {
  need(isMgr(w), 'Only the manager pays suppliers.');
  const asat = await today(env), day = DAY.test(String(b.day || '')) ? b.day : asat; if (day > asat) bad('The date cannot be in the future.');
  const sup = await getDoc(env, 'mk/' + str(b.sup, 40)); if (!sup || sup.t !== 'v') bad('Choose the supplier.'); const via = ['cash', 'mpesa', 'bank'].includes(b.via) ? b.via : 'bank', amt = money(b.amt), ref = str(b.ref, 40);
  if (via !== 'cash' && ref.length < 4) bad('Type the transaction reference.');
  const id = 'sp_' + rnd(5), s = await seq(env, 'sp'), no = 'SP-' + String(s.n).padStart(5, '0'), doc = { t: 'sp', no, sup: b.sup, supName: sup.name, day, amt, via, ref, at: Date.now(), by: nameOf(w) };
  const j = await journal(env, 'aj_mkp' + id.slice(3), day, no, 'Paid ' + sup.name, [dbl('payable', amt), dbl(via, -amt)], id); doc.posted = !!j.stm; if (j.reason) doc.unposted = j.reason;
  const st = [...s.stm, mk(env, id, doc)]; if (j.stm) st.push(j.stm); st.push(bump(env, 'mk'), bump(env, 'acc'));
  try { await env.DB.batch(st); } catch (e) { bad('Another payment was saved at the same moment. Try again.'); } return { ok: true, no };
}
const supBalances = async (env) => { const [v, g, p] = await Promise.all([all(env, 'v'), all(env, 'gr'), all(env, 'sp')]); return v.map((s) => ({ ...s, bought: r2(g.filter((x) => x.sup === s.id).reduce((a, x) => a + x.total, 0)), paid: r2(p.filter((x) => x.sup === s.id).reduce((a, x) => a + x.amt, 0)) })).map((s) => ({ ...s, bal: r2(s.bought - s.paid) })); };
const REASONS = ['damage', 'expiry', 'theft', 'found', 'own use', 'other'];
async function adjust(env, b, w) {
  need(isMgr(w), 'Only the manager adjusts stock.');
  const p = await get(env, str(b.p, 40)); if (!p || p.t !== 'p') fail('not_found', 'Product not found.'); const qty = Number(b.qty); if (!Number.isFinite(qty) || qty === 0 || Math.abs(qty) > 1e6) bad('Type the quantity (use a minus for stock lost).');
  const reason = REASONS.includes(b.reason) ? b.reason : 'other', note = str(b.note, 120); if (note.length < 3) bad('Write a short note.'); const asat = await today(env);
  if (qty < 0 && -qty > (p.qoh || 0) + 1e-9) bad('Only ' + (p.qoh || 0) + ' in stock.');
  const id = 'ad_' + rnd(5), val = r2(qty * (p.cost || 0)), doc = { t: 'ad', p: p.id, name: p.name, qty, reason, note, day: asat, val, at: Date.now(), by: nameOf(w) };
  const j = await journal(env, 'aj_mka' + id.slice(3), asat, 'ADJ-' + id.slice(3), 'Stock adjustment: ' + p.name + ' (' + reason + ')', [dbl('mkCogs', -val), dbl('inventory', val)], id); doc.posted = !!j.stm || !!j.none; if (j.reason) doc.unposted = j.reason;
  const st = [inc(env, p.id, 'qoh', qty, 3), mk(env, id, doc)]; if (j.stm) st.push(j.stm); st.push(bump(env, 'mk'), bump(env, 'acc')); await env.DB.batch(st); return { ok: true };
}
async function countAct(env, act, b, w) {
  need(isMgr(w), 'Only the manager does stock counts.'); const asat = await today(env);
  if (act === 'count-start') {
    const cat = str(b.cat, 40), ps = (await products(env)).filter((p) => p.active !== false && (!cat || p.cat === cat)); if (!ps.length) bad('No products to count.');
    const id = 'cn_' + rnd(5), s = await seq(env, 'cn'); await env.DB.batch([...s.stm, mk(env, id, { t: 'cn', no: 'CNT-' + String(s.n).padStart(4, '0'), cat, day: asat, status: 'open', lines: ps.map((p) => ({ p: p.id, name: p.name, sku: p.sku, sys: p.qoh || 0, cost: p.cost || 0, counted: null })), at: Date.now(), by: nameOf(w) }), bump(env, 'mk')]); return { ok: true, id };
  }
  const c = await getDoc(env, 'mk/' + str(b.id, 40)); if (!c || c.t !== 'cn') fail('not_found', 'Count sheet not found.'); if (c.status !== 'open') bad('This count is already ' + c.status + '.');
  if (act === 'count-save') {
    const m = new Map((Array.isArray(b.lines) ? b.lines : []).map((l) => [l.p, l.counted])); c.lines.forEach((l) => { if (m.has(l.p)) { const v = m.get(l.p); l.counted = v === '' || v == null ? null : num(v, 0, 1e7, l.counted); } });
    await env.DB.batch([putStmt(env, 'mk', str(b.id, 40), c), bump(env, 'mk')]); return { ok: true };
  }
  if (act === 'count-post') {
    const diffs = c.lines.filter((l) => l.counted != null && Math.abs(l.counted - l.sys) > 1e-9); const st = []; let val = 0;
    diffs.forEach((l) => { const d = r2(l.counted - l.sys); st.push(inc(env, l.p, 'qoh', d, 3)); val += d * l.cost; });
    val = r2(val); const j = await journal(env, 'aj_mkc' + str(b.id, 40).slice(3), asat, c.no, 'Stock count ' + c.no, [dbl('mkCogs', -val), dbl('inventory', val)], c.id || b.id);
    const doc = { ...c, status: 'posted', postedDay: asat, postedBy: nameOf(w), diffs: diffs.length, value: val, posted: !!j.stm || !!j.none }; if (j.reason) doc.unposted = j.reason;
    st.push(putStmt(env, 'mk', str(b.id, 40), doc)); if (j.stm) st.push(j.stm); st.push(bump(env, 'mk'), bump(env, 'acc')); await env.DB.batch(st); return { ok: true, diffs: diffs.length, value: val };
  }
  if (act === 'count-cancel') { await env.DB.batch([putStmt(env, 'mk', str(b.id, 40), { ...c, status: 'cancelled' }), bump(env, 'mk')]); return { ok: true }; }
  bad('Unknown action.');
}

/* ---------- customers and promotions ---------- */
async function custSave(env, b, w) {
  need(isMgr(w) || isCash(w), 'Not allowed.'); const d = b.data || {}, name = str(d.name, 80); if (name.length < 2) bad('Type the customer name.'); const ph = phone(d.phone); if (d.phone && !ph) bad('The phone number is not valid.');
  const old = b.id ? await getDoc(env, 'mk/' + str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'c')) fail('not_found', 'Customer not found.');
  if (ph) { const dup = (await all(env, 'c')).find((c) => c.phone === ph && c.id !== b.id); if (dup) bad('This phone number belongs to ' + dup.name + '.'); }
  const limit = isMgr(w) ? num(d.limit, 0, 1e8, 0) : (old ? old.limit : 0);
  if (old) { await env.DB.batch([putStmt(env, 'mk', b.id, { ...old, name, phone: ph, limit, active: d.active !== false }), bump(env, 'mk')]); return { ok: true, id: b.id }; }
  const id = 'c_' + rnd(5), s = await seq(env, 'c'); await env.DB.batch([...s.stm, mk(env, id, { t: 'c', no: 'C' + String(s.n).padStart(4, '0'), name, phone: ph, limit, points: 0, bal: 0, active: true, joined: await today(env) }), bump(env, 'mk')]); return { ok: true, id };
}
async function promoSave(env, b, w) {
  need(isMgr(w), 'Only the manager sets promotions.'); const d = b.data || {}, name = str(d.name, 60); if (name.length < 2) bad('Name the promotion.');
  const kind = d.kind === 'amount' ? 'amount' : 'percent', value = num(d.value, 0.01, kind === 'percent' ? 100 : 1e6, 0); if (!value) bad('Type the discount.');
  const ps = (Array.isArray(d.ps) ? d.ps : []).map((x) => str(x, 40)).slice(0, 200), cats = (Array.isArray(d.cats) ? d.cats : []).map((x) => str(x, 40)).slice(0, 30); if (!ps.length && !cats.length) bad('Choose the products or categories.');
  const id = b.id ? str(b.id, 40) : 'pr_' + rnd(5); await env.DB.batch([putStmt(env, 'mk', id, { t: 'pr', name, kind, value, ps, cats, from: DAY.test(String(d.from || '')) ? d.from : '', to: DAY.test(String(d.to || '')) ? d.to : '', active: d.active !== false }), bump(env, 'mk')]); return { ok: true, id };
}
async function custPay(env, b, w) {
  need(isCash(w), 'Not allowed.'); const sh = await myShift(env, w); if (!sh) bad('Open your shift first.');
  const c = await getDoc(env, 'mk/' + str(b.cust, 40)); if (!c || c.t !== 'c') fail('not_found', 'Customer not found.'); const amt = money(b.amt), via = ['cash', 'mpesa'].includes(b.via) ? b.via : 'cash', ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, '');
  if (amt > (c.bal || 0) + 0.004) bad('The customer owes only ' + (c.bal || 0) + '.'); if (via === 'mpesa' && ref.length < 6) bad('Type the M-Pesa code.');
  const asat = await today(env), id = 'cp_' + d8(asat) + '_' + rnd(5), s = await seq(env, 'cp'), no = 'RC-' + String(s.n).padStart(5, '0');
  const st = [...s.stm, ins(env, id, { t: 'cp', no, shift: sh.id, cust: c.id, custName: c.name, amt, via, ref, day: asat, at: Date.now(), by: nameOf(w) }), inc(env, c.id, 'bal', -amt), bump(env, 'mk'), bump(env, 'mks')]; if (via === 'mpesa') st.unshift(mk(env, 'rf_' + ref, { t: 'rf' }));
  try { await env.DB.batch(st); } catch (e) { bad('This M-Pesa code was already used, or another receipt was saved at the same moment.'); } return { ok: true, no };
}

/* ---------- shifts ---------- */
async function myShift(env, w) { const r = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='mks' AND path>=? AND path<? AND json_extract(data,'$.t')='sh' AND json_extract(data,'$.status')='open' AND json_extract(data,'$.cashier')=? LIMIT 1", 'mks/sh_', 'mks/sh_~', w.id || 'dev'); return r[0] || null; }
async function shiftOpen(env, b, w) {
  need(isCash(w), 'Not allowed.'); const cfg = await cfgOf(env), till = str(b.till, 40); if (!cfg.tills.includes(till)) bad('Choose the till.'); const fl = Math.max(0, r2(Number(b.float) || 0)), me = w.id || 'dev';
  const asat = await today(env), id = 'sh_' + d8(asat) + '_' + rnd(5), s = await seq(env, 'sh'), no = String(s.n).padStart(5, '0');
  try { await env.DB.batch([mk(env, 'osh_' + me, { t: 'm' }), mk(env, 'ost_' + till.replace(/\s+/g, '_'), { t: 'm', sh: id }), ...s.stm, ins(env, id, { t: 'sh', no, till, cashier: me, cashierName: nameOf(w), day: asat, openAt: Date.now(), float: fl, status: 'open' }), bump(env, 'mks')]); }
  catch (e) { bad('You already have an open shift, or this till is already open under someone else. Close it first.'); } return { ok: true, id };
}
async function shiftTotals(env, sh) {
  const sales = (await range(env, 's', sh.day, '')).filter((x) => x.shift === sh.id && x.status !== 'void'), cps = (await range(env, 'cp', sh.day, '')).filter((x) => x.shift === sh.id);
  const t = { n: 0, gross: 0, discount: 0, total: 0, vat: 0, exvat: 0, cost: 0, cash: 0, mpesa: 0, card: 0, credit: 0, points: 0, refunds: 0, refundAmt: 0, cpCash: 0, cpMpesa: 0 };
  sales.forEach((s) => { if (s.kind === 'refund') { t.refunds++; t.refundAmt = r2(t.refundAmt - s.total); } else t.n++; t.gross += s.sub; t.discount += s.discount; t.total += s.total; t.vat += s.vat; t.exvat += s.exvat; t.cost += s.cost; (s.tenders || []).forEach((x) => { t[x.m] = (t[x.m] || 0) + x.amt; }); t.cash -= s.change || 0; });
  cps.forEach((c) => { if (c.via === 'cash') t.cpCash += c.amt; else t.cpMpesa += c.amt; });
  Object.keys(t).forEach((k) => { t[k] = r2(t[k]); }); return t;
}
async function shiftClose(env, b, w) {
  const sh = b.id ? await get(env, str(b.id, 40)) : await myShift(env, w); if (!sh || sh.t !== 'sh') bad('There is no open shift.'); if (sh.status !== 'open') bad('This shift is already closed.');
  need(isMgr(w) || sh.cashier === (w.id || 'dev'), 'Only the cashier or the manager closes a shift.');
  const counted = Number(b.counted); if (!Number.isFinite(counted) || counted < 0) bad('Count the cash in the drawer and type it.'); const cfg = await cfgOf(env), t = await shiftTotals(env, sh), cu = cashUp(t, sh.float, r2(counted));
  const note = str(b.note, 160); if (Math.abs(cu.variance) > 0.004 && note.length < 3) bad('The cash is ' + (cu.variance < 0 ? 'short' : 'over') + ' by ' + Math.abs(cu.variance) + '. Write a short note.');
  const done = { ...sh, status: 'closed', closeAt: Date.now(), totals: t, counted: r2(counted), expected: cu.expected, variance: cu.variance, note, closedBy: nameOf(w) };
  const j = await shiftJournal(env, done, cfg); done.posted = !!j.stm || !!j.none; if (j.reason) done.unposted = j.reason;
  const st = [putStmt(env, 'mks', sh.id, (({ id, ...r }) => r)(done)), del(env, 'osh_' + sh.cashier), del(env, 'ost_' + sh.till.replace(/\s+/g, '_')), bump(env, 'mks')]; if (j.stm) st.push(j.stm, bump(env, 'acc')); await env.DB.batch(st);
  return { ok: true, shift: done };
}
async function repost(env, w) {
  need(isMgr(w), 'Only the manager posts to Accounts.'); const cfg = await cfgOf(env), st = []; let n = 0, left = 0;
  for (const sh of (await range(env, 'sh', '', '')).filter((x) => x.status === 'closed' && !x.posted)) { const j = await shiftJournal(env, sh, cfg); if (j.stm) { st.push(j.stm, putStmt(env, 'mks', sh.id, (({ id, unposted, ...r }) => ({ ...r, posted: true }))(sh))); n++; } else if (j.none) st.push(putStmt(env, 'mks', sh.id, (({ id, unposted, ...r }) => ({ ...r, posted: true }))(sh))); else left++; }
  if (st.length) await env.DB.batch([...st, bump(env, 'mks'), bump(env, 'acc')]); return { ok: true, posted: n, left };
}

/* ---------- the sale ---------- */
async function sale(env, b, w) {
  need(isCash(w), 'You have no till rights.'); const sh = await myShift(env, w); if (!sh) bad('Open your shift first.');
  const uid = str(b.uid, 40); if (!/^[A-Za-z0-9\-]{8,40}$/.test(uid)) bad('Bad sale reference.');
  const prev = await getDoc(env, 'mk/sl_' + uid); if (prev && prev.sale) { const s = await get(env, prev.sale); return { ok: true, sale: s, again: true }; }
  const cfg = await cfgOf(env), asat = await today(env), lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 300); if (!lines.length) bad('The basket is empty.');
  const prods = {}, promos = await all(env, 'pr'); for (const l of lines) { if (!prods[l.p]) { const p = await get(env, str(l.p, 40)); if (p && p.t === 'p') prods[p.id] = p; } }
  let pr; try { pr = priceLines(prods, lines.map((l) => ({ p: str(l.p, 40), qty: l.qty, disc: l.disc })), promos, cfg, asat, isMgr(w) ? 100 : cfg.cashierDisc); } catch (e) { bad(e.message); }
  const need2 = {}; pr.lines.forEach((l) => { need2[l.p] = (need2[l.p] || 0) + l.qty; });
  if (!cfg.allowNegative) for (const [p, q] of Object.entries(need2)) if (q > (prods[p].qoh || 0) + 1e-9) bad('Only ' + (prods[p].qoh || 0) + ' of ' + prods[p].name + ' in stock.');
  let cust = null; if (b.cust) { cust = await getDoc(env, 'mk/' + str(b.cust, 40)); if (!cust || cust.t !== 'c' || cust.active === false) bad('Customer not found.'); cust.id = str(b.cust, 40); }
  const tenders = (Array.isArray(b.tenders) ? b.tenders : []).filter((x) => Number(x.amt) > 0).map((x) => ({ m: x.m, amt: r2(Number(x.amt)), ref: str(x.ref, 40).toUpperCase().replace(/\s+/g, '') })); if (!tenders.length) bad('Choose how the customer pays.');
  if (tenders.some((x) => !TENDERS[x.m])) bad('Unknown way of paying.'); const paid = r2(tenders.reduce((a, x) => a + x.amt, 0)), cashT = tenders.filter((x) => x.m === 'cash').reduce((a, x) => a + x.amt, 0);
  const change = r2(paid - pr.total); if (change < -0.004) bad('The customer has paid ' + paid + ' but the total is ' + pr.total + '.'); if (change > cashT + 0.004) bad('Change can only be given when part of the payment is cash.');
  for (const x of tenders) { if ((x.m === 'mpesa') && x.ref.length < 6) bad('Type the M-Pesa code.'); if (x.m === 'card' && x.ref.length < 4) bad('Type the card slip or approval number.'); }
  const credit = tenders.filter((x) => x.m === 'credit').reduce((a, x) => a + x.amt, 0), ptsT = tenders.filter((x) => x.m === 'points').reduce((a, x) => a + x.amt, 0);
  if ((credit || ptsT) && !cust) bad('Choose the customer for credit or points.'); if (credit && (cust.bal || 0) + credit > (cust.limit || 0) + 0.004) bad('That is above the customer’s credit limit of ' + (cust.limit || 0) + '.');
  const used = cfg.pointValue > 0 ? ptsT / cfg.pointValue : 0; if (ptsT && (!cfg.pointValue || used > (cust.points || 0) + 1e-9)) bad('The customer has only ' + (cust.points || 0) + ' points.');
  const earn = cust ? loyaltyEarn(r2(pr.total - ptsT - credit), cfg) : 0, sid = 's_' + d8(asat) + '_' + rnd(5);
  for (let i = 0; i < 6; i++) {
    const s = await seq(env, 'sale'), no = String(s.n).padStart(6, '0'), doc = { t: 's', no, shift: sh.id, till: sh.till, cashier: sh.cashier, cashierName: sh.cashierName, day: asat, at: Date.now(), kind: 'sale', lines: pr.lines, sub: pr.sub, discount: pr.discount, total: pr.total, vat: pr.vat, exvat: pr.exvat, cost: pr.cost, byClass: pr.byClass, tenders, change: Math.max(0, change), cust: cust ? cust.id : '', custName: cust ? cust.name : '', earned: earn, used, status: 'ok' };
    const st = [mk(env, 'sl_' + uid, { t: 'sl', sale: sid }), ...s.stm, ins(env, sid, doc)];
    Object.entries(need2).forEach(([p, q]) => st.push(inc(env, p, 'qoh', -q, 3)));
    if (cust) { if (credit) st.push(inc(env, cust.id, 'bal', credit)); if (earn - used) st.push(inc(env, cust.id, 'points', earn - used, 2)); }
    tenders.filter((x) => x.m === 'mpesa').forEach((x) => st.push(mk(env, 'rf_' + x.ref, { t: 'rf', sale: sid })));
    st.push(bump(env, 'mk'), bump(env, 'mks'));
    try { await env.DB.batch(st); return { ok: true, sale: { id: sid, ...doc } }; } catch (e) { const again = await getDoc(env, 'mk/sl_' + uid); if (again && again.sale) return { ok: true, sale: await get(env, again.sale), again: true }; if (tenders.some((x) => x.m === 'mpesa') && i === 5) bad('That M-Pesa code has already been used on another sale.'); }
  }
  bad('The till is busy. Try again.');
}
async function voidSale(env, b, w) {
  need(isMgr(w), 'Only the manager voids a sale.'); const s = await get(env, str(b.id, 40)); if (!s || s.t !== 's') fail('not_found', 'Sale not found.'); if (s.status === 'void') bad('Already voided.'); if (s.kind === 'refund') bad('A refund cannot be voided.');
  const sh = await get(env, s.shift); if (!sh || sh.status !== 'open') bad('That shift is closed. Refund the goods instead.'); if ((s.refunded || []).some((x) => x)) bad('Part of this sale has been refunded.');
  const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.'); const st = [];
  s.lines.forEach((l) => st.push(inc(env, l.p, 'qoh', l.qty, 3)));
  if (s.cust) { const credit = s.tenders.filter((x) => x.m === 'credit').reduce((a, x) => a + x.amt, 0); if (credit) st.push(inc(env, s.cust, 'bal', -credit)); if (s.earned - s.used) st.push(inc(env, s.cust, 'points', -(s.earned - s.used), 2)); }
  st.push(put(env, s.id, { ...s, status: 'void', voidWhy: why, voidBy: nameOf(w) }), bump(env, 'mk'), bump(env, 'mks')); await env.DB.batch(st); return { ok: true };
}
async function refund(env, b, w) {
  need(isMgr(w), 'Only the manager refunds.'); const sh = await myShift(env, w); if (!sh) bad('Open your shift first: a refund pays money out of your drawer.');
  const s = await get(env, str(b.sale, 40)); if (!s || s.t !== 's' || s.kind !== 'sale' || s.status === 'void') fail('not_found', 'Sale not found.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.');
  const method = ['cash', 'mpesa', 'card', 'credit'].includes(b.method) ? b.method : 'cash', ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, ''); if (method === 'credit' && !s.cust) bad('This sale had no customer account.'); if ((method === 'mpesa' || method === 'card') && ref.length < 4) bad('Type the reference of the refund payment.');
  const done = (s.refunded || []).slice(); const out = []; let sub = 0, tot = 0, vat = 0, cost = 0, disc = 0;
  for (const r of (Array.isArray(b.lines) ? b.lines : [])) {
    const i = Number(r.i), l = s.lines[i], q = Number(r.qty); if (!l || !(q > 0)) continue; const left = r2(l.qty - (done[i] || 0)); if (q > left + 1e-9) bad('Only ' + left + ' of ' + l.name + ' can still be refunded.');
    const f = q / l.qty, net = r2(l.net * f), vt = r2(l.vatAmt * f), g = r2(l.gross * f), c = r2(l.cost * f); done[i] = r2((done[i] || 0) + q);
    out.push({ ...l, qty: -q, gross: -g, dsc: -r2(l.dsc * f), net: -net, vatAmt: -vt, cost: -c }); sub += g; tot += net; vat += vt; cost += c; disc += r2(l.dsc * f);
  }
  if (!out.length) bad('Choose what is being returned.'); tot = r2(tot); const asat = await today(env), rid = 's_' + d8(asat) + '_' + rnd(5), q = await seq(env, 'sale'), no = String(q.n).padStart(6, '0');
  const doc = { t: 's', no, shift: sh.id, till: sh.till, cashier: sh.cashier, cashierName: sh.cashierName, day: asat, at: Date.now(), kind: 'refund', of: s.no, ofId: s.id, why, lines: out, sub: -r2(sub), discount: -r2(disc), total: -tot, vat: -r2(vat), exvat: -r2(tot - vat), cost: -r2(cost), tenders: [{ m: method, amt: -tot, ref }], change: 0, cust: s.cust || '', custName: s.custName || '', earned: 0, used: 0, status: 'ok' };
  const st = [...q.stm, ins(env, rid, doc), put(env, s.id, { ...s, refunded: done })]; out.forEach((l) => st.push(inc(env, l.p, 'qoh', -l.qty, 3)));
  if (s.cust) { if (method === 'credit') st.push(inc(env, s.cust, 'bal', -tot)); const back = loyaltyEarn(tot, await cfgOf(env)); if (back) st.push(inc(env, s.cust, 'points', -back, 2)); }
  st.push(bump(env, 'mk'), bump(env, 'mks')); await env.DB.batch(st); return { ok: true, refund: { id: rid, ...doc } };
}

/* ---------- reports ---------- */
const sum = (a, f) => r2(a.reduce((x, y) => x + f(y), 0));
async function report(env, b) {
  const id = String(b.id || ''), cfg = await cfgOf(env), asat = await today(env), from = DAY.test(String(b.from || '')) ? b.from : asat.slice(0, 8) + '01', to = DAY.test(String(b.to || '')) ? b.to : asat;
  const sales = async () => (await range(env, 's', from, to)).filter((s) => s.status !== 'void' && s.day >= from && s.day <= to);
  const cols = (s) => ({ cols: s[0], rows: s[1] });
  if (id === 'mk_daily') { const m = {}; (await sales()).forEach((s) => { const k = m[s.day] = m[s.day] || { n: 0, g: 0, d: 0, v: 0, x: 0, c: 0, r: 0, t: 0 }; if (s.kind === 'refund') k.r -= s.total; else k.n++; k.g += s.sub; k.d += s.discount; k.t += s.total; k.v += s.vat; k.x += s.exvat; k.c += s.cost; }); const R = Object.keys(m).sort().map((d) => { const k = m[d]; return [d, k.n, r2(k.g), r2(k.d), r2(k.t), r2(k.v), r2(k.x), r2(k.r), r2(k.x - k.c)]; }); R.push(['Total', sum(R, (x) => x[1]), sum(R, (x) => x[2]), sum(R, (x) => x[3]), sum(R, (x) => x[4]), sum(R, (x) => x[5]), sum(R, (x) => x[6]), sum(R, (x) => x[7]), sum(R, (x) => x[8])]); return { cols: ['Date', '#Sales', '#Before discount', '#Discounts', '#Takings (incl VAT)', '#VAT', '#Excl VAT', '#Refunds', '#Gross profit'], rows: R }; }
  if (id === 'mk_cashier') { const m = {}; (await sales()).forEach((s) => { const k = m[s.cashierName] = m[s.cashierName] || { n: 0, t: 0, r: 0 }; if (s.kind === 'refund') k.r -= s.total; else { k.n++; } k.t += s.total; }); return { cols: ['Cashier', '#Sales', '#Net takings', '#Refunds'], rows: Object.keys(m).sort().map((c) => [c, m[c].n, r2(m[c].t), r2(m[c].r)]) }; }
  if (id === 'mk_product' || id === 'mk_cat') { const m = {}, byCat = id === 'mk_cat', pc = {}; (await all(env, 'p')).forEach((p) => { pc[p.id] = p.cat; }); (await sales()).forEach((s) => s.lines.forEach((l) => { const key = byCat ? (pc[l.p] || 'General') : l.name + (l.sku ? ' [' + l.sku + ']' : ''); const k = m[key] = m[key] || { q: 0, t: 0, c: 0 }; k.q += l.qty; k.t += l.net; k.c += l.cost; })); return { cols: [byCat ? 'Category' : 'Product', '#Quantity', '#Sales (incl VAT)', '#Cost', '#Gross profit'], rows: Object.keys(m).sort((a, c) => m[c].t - m[a].t).map((k) => [k, r2(m[k].q), r2(m[k].t), r2(m[k].c), r2(m[k].t - m[k].c)]) }; }
  if (id === 'mk_vat') { const m = {}; (await sales()).forEach((s) => s.lines.forEach((l) => { const k = m[l.vat] = m[l.vat] || { g: 0, v: 0 }; k.g += l.net; k.v += l.vatAmt; })); const R = ['S', 'Z', 'E'].filter((c) => m[c]).map((c) => [VATC[c] + (c === 'S' ? ' (' + cfg.vatRate + '%)' : ''), r2(m[c].g - m[c].v), r2(m[c].v), r2(m[c].g)]); R.push(['Total', sum(R, (x) => x[1]), sum(R, (x) => x[2]), sum(R, (x) => x[3])]); return { cols: ['VAT class', '#Excl VAT', '#VAT', '#Incl VAT'], rows: R }; }
  if (id === 'mk_tender') { const m = {}; (await sales()).forEach((s) => s.tenders.forEach((x) => { const k = m[s.day] = m[s.day] || {}; k[x.m] = (k[x.m] || 0) + x.amt; })); const keys = Object.keys(TENDERS); return { cols: ['Date', ...keys.map((k) => '#' + TENDERS[k])], rows: Object.keys(m).sort().map((d) => [d, ...keys.map((k) => r2(m[d][k] || 0))]) }; }
  if (id === 'mk_stockval' || id === 'mk_low' || id === 'mk_dead') {
    let ps = (await all(env, 'p')).filter((p) => p.active !== false);
    if (id === 'mk_low') return { cols: ['Product', 'Barcode', '#In stock', '#Reorder at', 'Supplier'], rows: ps.filter((p) => (p.qoh || 0) <= (p.reorder || 0) && p.reorder > 0).sort((a, c) => (a.qoh || 0) - (c.qoh || 0)).map((p) => [p.name, (p.barcodes || [])[0] || '', p.qoh || 0, p.reorder, p.sup || '']) };
    if (id === 'mk_dead') { const since = new Date(Date.parse(asat + 'T00:00:00Z') - 30 * 86400000).toISOString().slice(0, 10), sold = new Set(); (await range(env, 's', since, asat)).forEach((s) => s.lines.forEach((l) => sold.add(l.p))); return { cols: ['Product', '#In stock', '#Stock value (cost)'], rows: ps.filter((p) => (p.qoh || 0) > 0 && !sold.has(p.id)).sort((a, c) => (c.qoh * c.cost) - (a.qoh * a.cost)).map((p) => [p.name, p.qoh, r2(p.qoh * (p.cost || 0))]) }; }
    const R = ps.filter((p) => (p.qoh || 0) !== 0).map((p) => [p.name, p.cat, p.qoh || 0, p.cost || 0, r2((p.qoh || 0) * (p.cost || 0)), r2((p.qoh || 0) * p.price)]); R.push(['Total', '', '', '', sum(R, (x) => x[4]), sum(R, (x) => x[5])]); return { cols: ['Product', 'Category', '#In stock', '#Cost each', '#Value at cost', '#Value at selling price'], rows: R };
  }
  if (id === 'mk_suppliers') return { cols: ['Supplier', 'Phone', '#Bought', '#Paid', '#Owed'], rows: (await supBalances(env)).map((s) => [s.name, s.phone, s.bought, s.paid, s.bal]) };
  if (id === 'mk_gr') return { cols: ['Date', 'No', 'Supplier', 'Invoice', '#Total', 'Accounts'], rows: (await all(env, 'gr')).filter((g) => g.day >= from && g.day <= to).sort((a, c) => c.day.localeCompare(a.day)).map((g) => [g.day, g.no, g.supName, g.inv, g.total, g.posted ? 'Posted' : g.unposted || 'Not posted']) };
  if (id === 'mk_adj') return { cols: ['Date', 'Product', '#Quantity', 'Reason', '#Value at cost', 'Note', 'By'], rows: (await all(env, 'ad')).filter((g) => g.day >= from && g.day <= to).sort((a, c) => c.day.localeCompare(a.day)).map((g) => [g.day, g.name, g.qty, g.reason, g.val, g.note, g.by]) };
  if (id === 'mk_shifts') return { cols: ['Date', 'Shift', 'Till', 'Cashier', '#Takings', '#Float', '#Expected cash', '#Counted', '#Difference', 'Status', 'Accounts'], rows: (await range(env, 'sh', from, to)).sort((a, c) => c.openAt - a.openAt).map((s) => [s.day, s.no, s.till, s.cashierName, s.totals ? s.totals.total : '', s.float, s.expected != null ? s.expected : '', s.counted != null ? s.counted : '', s.variance != null ? s.variance : '', s.status === 'open' ? 'Open' : 'Closed', s.status === 'open' ? '' : s.posted ? 'Posted' : s.unposted || 'Not posted']) };
  if (id === 'mk_voids') { const vs = (await range(env, 's', from, to)).filter((s) => s.status === 'void' || s.kind === 'refund'); return { cols: ['Date', 'Receipt', 'Kind', 'Cashier', '#Amount', 'Reason', 'By'], rows: vs.sort((a, c) => c.at - a.at).map((s) => [s.day, s.no, s.kind === 'refund' ? 'Refund of ' + s.of : 'Voided sale', s.cashierName, s.total, s.why || s.voidWhy || '', s.voidBy || s.cashierName]) }; }
  if (id === 'mk_credit') return { cols: ['No', 'Customer', 'Phone', '#Limit', '#Owes'], rows: (await all(env, 'c')).filter((c) => (c.bal || 0) !== 0).sort((a, c) => c.bal - a.bal).map((c) => [c.no, c.name, c.phone, c.limit, c.bal]) };
  if (id === 'mk_loyalty') return { cols: ['No', 'Customer', 'Phone', '#Points', '#Worth (KES)'], rows: (await all(env, 'c')).filter((c) => (c.points || 0) > 0).sort((a, c) => c.points - a.points).map((c) => [c.no, c.name, c.phone, c.points, r2(c.points * cfg.pointValue)]) };
  bad('Unknown report.');
}

/* ---------- route ---------- */
export async function marketRoute(req, env, path, b, who) {
  needMod(env, 'market');
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.');
  need(isCash(who), 'You have no supermarket rights.');
  const act = path.replace(/^\/api\/market\//, '');
  switch (act) {
    case 'cfg': { const cfg = await cfgOf(env); return J({ cfg, me: { mgr: isMgr(who), id: who.id || 'dev', name: nameOf(who) }, asat: await today(env) }); }
    case 'cfg-save': need(isMgr(who), 'Only the manager changes setup.'); await env.DB.batch([putStmt(env, 'mk', 'cfg', cfgClean(b.data || {}, (await getDoc(env, 'mk/cfg')) || {})), bump(env, 'mk')]); return J({ ok: true });
    case 'catalog': { const [ps, pr, cu] = await Promise.all([products(env), all(env, 'pr'), all(env, 'c')]); return J({ products: ps.map((p) => (isMgr(who) ? p : { ...p, cost: undefined })), promos: pr, customers: cu.filter((c) => c.active !== false), shift: await myShift(env, who) }); }
    case 'prod-save': return J(await prodSave(env, b, who));
    case 'prod-import': return J(await prodImport(env, b, who));
    case 'adjust': return J(await adjust(env, b, who));
    case 'count-start': case 'count-save': case 'count-post': case 'count-cancel': return J(await countAct(env, act, b, who));
    case 'counts': { need(isMgr(who), 'Only the manager.'); return J({ counts: (await all(env, 'cn')).sort((a, c) => c.at - a.at).slice(0, 60) }); }
    case 'suppliers': { need(isMgr(who), 'Only the manager.'); return J({ suppliers: await supBalances(env) }); }
    case 'sup-save': return J(await supSave(env, b, who));
    case 'receive': return J(await receive(env, b, who));
    case 'sup-pay': return J(await supPay(env, b, who));
    case 'receipts-in': { need(isMgr(who), 'Only the manager.'); return J({ gr: (await all(env, 'gr')).sort((a, c) => c.at - a.at).slice(0, 100), sp: (await all(env, 'sp')).sort((a, c) => c.at - a.at).slice(0, 100), ad: (await all(env, 'ad')).sort((a, c) => c.at - a.at).slice(0, 100) }); }
    case 'cust-save': return J(await custSave(env, b, who));
    case 'cust-pay': return J(await custPay(env, b, who));
    case 'customers': return J({ customers: (await all(env, 'c')).sort((a, c) => a.name.localeCompare(c.name)) });
    case 'promo-save': return J(await promoSave(env, b, who));
    case 'shift-open': return J(await shiftOpen(env, b, who));
    case 'shift-close': return J(await shiftClose(env, b, who));
    case 'shift-view': { const sh = b.id ? await get(env, str(b.id, 40)) : await myShift(env, who); if (!sh) return J({ shift: null }); return J({ shift: sh, live: sh.status === 'open' ? await shiftTotals(env, sh) : sh.totals }); }
    case 'shifts': { need(isMgr(who), 'Only the manager.'); return J({ shifts: (await range(env, 'sh', b.from, b.to)).sort((a, c) => c.openAt - a.openAt).slice(0, 200) }); }
    case 'repost': return J(await repost(env, who));
    case 'sale': return J(await sale(env, b, who));
    case 'sale-void': return J(await voidSale(env, b, who));
    case 'refund': return J(await refund(env, b, who));
    case 'find-sale': { const no = String(b.no || '').replace(/\D/g, '').padStart(6, '0'); const r = (await range(env, 's', b.from || (await today(env)).slice(0, 8) + '01', '')).filter((s) => s.no === no); return J({ sale: r[0] || null }); }
    case 'recent': { const asat = await today(env), r = (await range(env, 's', asat, asat)).filter((s) => isMgr(who) || s.cashier === (who.id || 'dev')).sort((a, c) => c.at - a.at).slice(0, 30); return J({ sales: r }); }
    case 'report': need(isMgr(who), 'Only the manager runs reports.'); return J(await report(env, b));
    default: fail('not_found', 'Unknown action.');
  }
}
