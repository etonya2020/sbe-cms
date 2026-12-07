// Petrol station: pumps and nozzle meters, attendant shifts with meter readings, prices, tanks with deliveries and dips, credit (fleet) customers,
// cash-up, Accounts journals and reports. Rules the server enforces:
//  - what a shift should bring in is worked out from the meters (closing minus opening, less litres returned to the tank) at the price fixed when the shift opened
//  - a nozzle opens at the last closing reading; a different opening reading needs the manager and a reason
//  - a nozzle is in one open shift, an attendant has one open shift, and prices change only when no shift is open
//  - tank stock falls by the metered litres when a shift closes and rises by the measured litres of a delivery (dip after minus dip before)
//  - credit sales are limited by each customer's limit; M-Pesa codes are used once
//  - closing a shift counts the cash against what the meters say it should be, and posts one journal to Accounts when the accounts are mapped
import { J, fail, hasRight, needMod, getDoc, putStmt, bump, rnd } from './lib.js';
import { localDate } from './kiosk-logic.js';
import { r2, r3, tally, expectedCash } from './flcalc.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const need = (ok, m) => { if (!ok) fail('permission_denied', m || 'Your role does not allow this.'); };
const DAY = /^\d{4}-\d{2}-\d{2}$/, IDR = /^[a-z0-9_]{1,12}$/;
const isMgr = (w) => hasRight(w, 'fuel');
const isAtt = (w) => hasRight(w, 'fuel') || hasRight(w, 'fuelatt');
const nameOf = (w) => (w.staff && w.staff.name) || (w.dev ? 'Developer' : 'User');
const colOf = (id) => (/^(sh|cs|cp)_\d{8}_/.test(id) ? 'fls' : 'fl');
const get = async (env, id) => { const d = await getDoc(env, colOf(id) + '/' + id); return d ? { ...d, id } : d; };
const ins = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, colOf(id) + '/' + id, colOf(id), id, JSON.stringify(data), Date.now());
const put = (env, id, d) => { const { id: _x, ...rest } = d; return putStmt(env, colOf(id), id, rest); };
const del = (env, id) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'fl/' + id);
const inc = (env, id, field, delta, dp) => env.DB.prepare("UPDATE docs SET data=json_set(data,'$." + field + "',round(COALESCE(json_extract(data,'$." + field + "'),0)+?," + (dp || 2) + ")),ver=ver+1,upd=? WHERE tn=? AND path=?").bind(delta, Date.now(), env.T, 'fl/' + id);
const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const all = (env, t) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='fl' AND json_extract(data,'$.t')=? LIMIT 50000", t);
const d8 = (d) => String(d).replace(/-/g, '');
const range = (env, kind, from, to) => rows(env, 'SELECT id,data FROM docs WHERE tn=? AND path>=? AND path<? LIMIT 100000', 'fls/' + kind + '_' + (from ? d8(from) : '00000000'), 'fls/' + kind + '_' + (to ? d8(to) : '99999999') + '~');
const today = async (env) => { const off = ((await getDoc(env, 'settings/main')) || {}).tzOffset; return localDate(Date.now(), off == null ? 180 : +off); };
const money = (v, max) => { const n = r2(Number(v)); return Number.isFinite(n) && n > 0 && n <= (max || 100000000) ? n : bad('Enter a valid amount.'); };
const num = (v, lo, hi, dflt) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : dflt; };
const phone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1); else if (/^[17]\d{8}$/.test(d)) d = '254' + d; return /^254[17]\d{8}$/.test(d) ? d : ''; };
const mk = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, 'fl/' + id, 'fl', id, JSON.stringify(data), Date.now());

/* ---------- setup ---------- */
export const DEF = { name: '', kraPin: '', vatNo: '', vatRate: 16, footer: 'Thank you. Drive safely',
  products: [{ id: 'pms', name: 'Petrol (Super)', price: 0, cost: 0, vat: 'S' }, { id: 'ago', name: 'Diesel', price: 0, cost: 0, vat: 'S' }, { id: 'ik', name: 'Kerosene', price: 0, cost: 0, vat: 'S' }],
  tanks: [], pumps: [] };
const cfgOf = async (env) => ({ ...DEF, ...((await getDoc(env, 'fl/cfg')) || {}) });
const nozzles = (cfg) => cfg.pumps.flatMap((p) => p.nozzles.map((n) => ({ id: n.id, name: p.name + ' ' + n.name, prod: n.prod, tank: n.tank })));
async function cfgSave(env, b, w) {
  need(isMgr(w), 'Only the manager changes setup.'); const d = b.data || {}, old = await cfgOf(env), stm = [];
  const ids = (list, what) => { const s = new Set(); list.forEach((x) => { if (!IDR.test(x.id)) bad(what + ' code “' + x.id + '” may use only small letters, numbers and _ (up to 12).'); if (s.has(x.id)) bad(what + ' code ' + x.id + ' is used twice.'); s.add(x.id); }); return s; };
  const prods = (Array.isArray(d.products) ? d.products : []).slice(0, 12).map((p) => { const o = old.products.find((x) => x.id === p.id); return { id: str(p.id, 12), name: str(p.name, 40), price: o ? o.price : r2(num(p.price, 0, 100000, 0)), cost: o ? o.cost : r2(num(p.cost, 0, 100000, 0)), vat: ['S', 'Z', 'E'].includes(p.vat) ? p.vat : 'S' }; });
  if (!prods.length) bad('Keep at least one fuel.'); const pid = ids(prods, 'Fuel'); if (prods.some((p) => p.name.length < 2)) bad('Name every fuel.');
  const tanks = (Array.isArray(d.tanks) ? d.tanks : []).slice(0, 30).map((t) => ({ id: str(t.id, 12), name: str(t.name, 30), prod: str(t.prod, 12), cap: num(t.cap, 1, 1e7, 0), min: num(t.min, 0, 1e7, 0) }));
  const tid = ids(tanks, 'Tank'); tanks.forEach((t) => { if (!pid.has(t.prod)) bad('Tank ' + t.name + ' holds a fuel that is not listed.'); if (!(t.cap > 0)) bad('Give the capacity of tank ' + t.name + '.'); if (t.name.length < 1) bad('Name every tank.'); });
  const pumps = (Array.isArray(d.pumps) ? d.pumps : []).slice(0, 40).map((p) => ({ id: str(p.id, 12), name: str(p.name, 30), nozzles: (Array.isArray(p.nozzles) ? p.nozzles : []).slice(0, 6).map((n) => ({ id: str(n.id, 12), name: str(n.name, 20), prod: str(n.prod, 12), tank: str(n.tank, 12) })) }));
  ids(pumps, 'Pump'); const nz = pumps.flatMap((p) => p.nozzles); ids(nz, 'Nozzle');
  pumps.forEach((p) => { if (!p.name) bad('Name every pump.'); p.nozzles.forEach((n) => { if (!tid.has(n.tank)) bad(p.name + ': the tank of a nozzle is not listed.'); const t = tanks.find((x) => x.id === n.tank); if (t.prod !== n.prod) bad(p.name + ' ' + n.name + ': the nozzle fuel differs from the fuel in its tank.'); if (!n.name) bad('Name every nozzle.'); }); });
  const had = (id) => getDoc(env, 'fl/' + id);
  for (const o of old.tanks) if (!tid.has(o.id) && (await had('tk_' + o.id))) bad('Tank ' + o.name + ' has stock records and cannot be removed.');
  const oldNz = new Set(nozzles(old).map((n) => n.id));
  for (const id of oldNz) if (!nz.some((n) => n.id === id) && (await had('nz_' + id))) bad('A nozzle with meter records cannot be removed.');
  for (const t of tanks) if (!(await had('tk_' + t.id))) stm.push(mk(env, 'tk_' + t.id, { t: 'tk', qoh: 0 }));
  for (const n of nz) if (!(await had('nz_' + n.id))) stm.push(mk(env, 'nz_' + n.id, { t: 'nz', last: null }));
  const cfg = { ...old, t: 'cfg', name: str(d.name, 80), kraPin: str(d.kraPin, 20).toUpperCase(), vatNo: str(d.vatNo, 20), vatRate: num(d.vatRate, 0, 30, 16), footer: str(d.footer, 120), products: prods, tanks, pumps };
  stm.push(putStmt(env, 'fl', 'cfg', cfg), bump(env, 'fl')); await env.DB.batch(stm); return { ok: true };
}
async function openShifts(env) { return (await range(env, 'sh', '', '')).filter((s) => s.status === 'open'); }
async function priceSet(env, b, w) {
  need(isMgr(w), 'Only the manager changes prices.'); const cfg = await cfgOf(env), p = cfg.products.find((x) => x.id === b.prod); if (!p) bad('Choose the fuel.');
  const price = r2(Number(b.price)); if (!(price > 0) || price > 10000) bad('Enter the price per litre, VAT included.');
  if ((await openShifts(env)).length) bad('A shift is open. Close every shift before changing a price, so that each shift is sold at one price.');
  const asat = await today(env), id = 'ph_' + rnd(5);
  cfg.products = cfg.products.map((x) => (x.id === p.id ? { ...x, price } : x));
  await env.DB.batch([putStmt(env, 'fl', 'cfg', cfg), mk(env, id, { t: 'ph', prod: p.id, name: p.name, from: p.price, to: price, day: asat, at: Date.now(), by: nameOf(w), note: str(b.note, 100) }), bump(env, 'fl')]); return { ok: true };
}

/* ---------- Accounts ---------- */
async function journal(env, jid, date, no, desc, lines, src) {
  const acc = (await getDoc(env, 'acc/cfg')) || {}, M = acc.map || {};
  if (acc.post && acc.post.fuel === false) return { reason: 'Posting to Accounts is switched off.' };
  const L = lines.filter((l) => Math.abs(l.amt) > 0.004).map((l) => ({ acc: M[l.k], dr: l.amt > 0 ? r2(l.amt) : 0, cr: l.amt < 0 ? r2(-l.amt) : 0, k: l.k }));
  if (!L.length) return { none: true };
  const miss = L.find((l) => !l.acc); if (miss) return { reason: 'The Accounts mapping for “' + miss.k + '” is not set.' };
  if (acc.lock && date <= acc.lock) return { reason: 'The books are closed up to ' + acc.lock + '.' };
  const dr = r2(L.reduce((a, l) => a + l.dr, 0)), cr = r2(L.reduce((a, l) => a + l.cr, 0)); if (Math.abs(dr - cr) > 0.005) return { reason: 'The journal does not balance (' + dr + ' against ' + cr + ').' };
  return { stm: putStmt(env, 'acc', jid, { t: 'aj', date, no, desc, lines: L.map((l) => ({ acc: l.acc, dr: l.dr, cr: l.cr })), auto: 'fuel', src, at: Date.now(), by: 'Petrol station' }) };
}
const dbl = (k, a) => ({ k, amt: a });
function shiftJournal(env, sh) {
  const c = sh.collect, ln = [dbl('cash', c.cash), dbl('mpesa', c.mpesa), dbl('bank', c.card), dbl('fuDebtors', c.credit), dbl('fuSales', -sh.tot.exvat), dbl('fuVat', -sh.tot.vat), dbl('fuCogs', sh.cost), dbl('inventory', -sh.cost)];
  if (Math.abs(sh.variance) > 0.004) ln.push(dbl('fuShort', -sh.variance));
  return journal(env, 'aj_fl' + sh.id.slice(-8), sh.day, 'FS-' + sh.no, 'Fuel takings, shift ' + sh.no + ', ' + sh.attName, ln, sh.id);
}
async function seq(env, key) { const q = (await getDoc(env, 'fl/sq_' + key)) || { n: 0 }, n = (q.n || 0) + 1; return { n, stm: [mk(env, 'n_' + key + '_' + n, { t: 'mn' }), putStmt(env, 'fl', 'sq_' + key, { t: 'sq', n })] }; }

/* ---------- shifts ---------- */
async function myShift(env, w) { const r = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='fls' AND path>=? AND path<? AND json_extract(data,'$.t')='sh' AND json_extract(data,'$.status')='open' AND json_extract(data,'$.att')=? LIMIT 1", 'fls/sh_', 'fls/sh_~', w.id || 'dev'); return r[0] || null; }
async function shiftOpen(env, b, w) {
  need(isAtt(w), 'Not allowed.'); const cfg = await cfgOf(env), all2 = nozzles(cfg), me = w.id || 'dev';
  const want = (Array.isArray(b.nozzles) ? b.nozzles : []).map((x) => str(x, 12)); if (!want.length) bad('Choose the nozzles you will serve from.'); if (new Set(want).size !== want.length) bad('A nozzle is listed twice.');
  const noz = [], stm = [], diffs = [];
  for (const id of want) {
    const n = all2.find((x) => x.id === id); if (!n) bad('Unknown nozzle.'); const p = cfg.products.find((x) => x.id === n.prod); if (!(p.price > 0)) bad('Set the price of ' + p.name + ' first.');
    const r = Number(b.readings && b.readings[id]); if (!Number.isFinite(r) || r < 0) bad('Type the opening meter reading of ' + n.name + '.');
    const nz = await getDoc(env, 'fl/nz_' + id); if (nz && nz.last != null && Math.abs(nz.last - r) > 0.0005) { diffs.push(n.name + ': last closed at ' + nz.last + ', opened at ' + r); }
    noz.push({ id, name: n.name, prod: n.prod, tank: n.tank, open: r, price: p.price, vat: p.vat }); stm.push(mk(env, 'on_' + id, { t: 'm' }));
  }
  const note = str(b.note, 160); if (diffs.length) { need(isMgr(w), 'The opening reading does not match the last closing reading (' + diffs[0] + '). Ask the manager to open this shift.'); if (note.length < 3) bad('The opening reading differs from the last closing reading. Write the reason.'); }
  const asat = await today(env), id = 'sh_' + d8(asat) + '_' + rnd(5), s = await seq(env, 'sh');
  try { await env.DB.batch([mk(env, 'oa_' + me, { t: 'm' }), ...stm, ...s.stm, ins(env, id, { t: 'sh', no: String(s.n).padStart(5, '0'), att: me, attName: nameOf(w), day: asat, openAt: Date.now(), status: 'open', noz, vatRate: cfg.vatRate, openNote: note, openDiffs: diffs }), bump(env, 'fls')]); }
  catch (e) { bad('You already have an open shift, or one of these nozzles is already in an open shift. Close it first.'); } return { ok: true, id };
}
const creditsOf = async (env, sh) => (await range(env, 'cs', sh.day, '')).filter((x) => x.shift === sh.id && x.status !== 'void');
async function creditSale(env, b, w) {
  need(isAtt(w), 'Not allowed.'); const sh = await get(env, str(b.shift, 40)); if (!sh || sh.t !== 'sh' || sh.status !== 'open') bad('The shift is not open.'); need(isMgr(w) || sh.att === (w.id || 'dev'), 'This is not your shift.');
  const c = await getDoc(env, 'fl/' + str(b.cust, 40)); if (!c || c.t !== 'c' || c.active === false) bad('Choose the credit customer.');
  const n = sh.noz.find((x) => x.prod === b.prod); if (!n) bad('That fuel is not sold from your nozzles.');
  const litres = r3(Number(b.litres)); if (!(litres > 0) || litres > 5000) bad('Check the litres.'); const veh = str(b.veh, 12).toUpperCase(); if (veh.length < 3) bad('Type the vehicle registration.');
  const amt = r2(litres * n.price); if ((c.bal || 0) + amt > (c.limit || 0) + 0.004) bad('That is above the credit limit of ' + (c.limit || 0) + ' (the customer owes ' + (c.bal || 0) + ').');
  const id = 'cs_' + d8(sh.day) + '_' + rnd(5), doc = { t: 'cs', shift: sh.id, cust: str(b.cust, 40), custName: c.name, prod: b.prod, litres, price: n.price, amt, veh, ref: str(b.ref, 30), day: sh.day, at: Date.now(), by: nameOf(w), status: 'ok' };
  await env.DB.batch([ins(env, id, doc), inc(env, b.cust, 'bal', amt), bump(env, 'fl'), bump(env, 'fls')]); return { ok: true, id, amt };
}
async function creditVoid(env, b, w) {
  need(isMgr(w), 'Only the manager voids a credit sale.'); const s = await get(env, str(b.id, 40)); if (!s || s.t !== 'cs' || s.status === 'void') bad('Credit sale not found.');
  const sh = await get(env, s.shift); if (!sh || sh.status !== 'open') bad('The shift is closed.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.');
  await env.DB.batch([put(env, s.id, { ...s, status: 'void', voidWhy: why, voidBy: nameOf(w) }), inc(env, s.cust, 'bal', -s.amt), bump(env, 'fl'), bump(env, 'fls')]); return { ok: true };
}
async function shiftClose(env, b, w) {
  const sh = b.id ? await get(env, str(b.id, 40)) : await myShift(env, w); if (!sh || sh.t !== 'sh') bad('There is no open shift.'); if (sh.status !== 'open') bad('This shift is already closed.');
  need(isMgr(w) || sh.att === (w.id || 'dev'), 'Only the attendant or the manager closes a shift.');
  const cfg = await cfgOf(env); let t; try { t = tally(sh.noz, b.close || {}, b.returned || {}, sh.vatRate); } catch (e) { bad(e.message); }
  const cs = await creditsOf(env, sh), credit = r2(cs.reduce((a, x) => a + x.amt, 0)), mp = (Array.isArray(b.mpesa) ? b.mpesa : []).filter((x) => Number(x.amt) > 0).slice(0, 300).map((x) => ({ ref: str(x.ref, 20).toUpperCase().replace(/\s+/g, ''), amt: r2(Number(x.amt)) }));
  if (mp.some((x) => x.ref.length < 6)) bad('Every M-Pesa amount needs its code.'); if (new Set(mp.map((x) => x.ref)).size !== mp.length) bad('An M-Pesa code is listed twice.');
  const mpesa = r2(mp.reduce((a, x) => a + x.amt, 0)), card = r2(Math.max(0, Number(b.card && b.card.amt) || 0)), cref = str(b.card && b.card.ref, 30); if (card > 0 && cref.length < 3) bad('Type the card slip or batch reference.');
  const counted = Number(b.counted); if (!Number.isFinite(counted) || counted < 0) bad('Count the cash and type it.');
  const expCash = expectedCash(t, credit, mpesa, card), variance = r2(counted - expCash), note = str(b.note, 160);
  if (expCash < -0.004) bad('Credit, M-Pesa and card (' + r2(credit + mpesa + card) + ') are more than the pumps sold (' + t.amt + '). Check them.');
  if (Math.abs(variance) > 0.004 && note.length < 3) bad('The cash is ' + (variance < 0 ? 'short' : 'over') + ' by ' + Math.abs(variance) + '. Write a short note.');
  const cost = r2(Object.entries(t.byProd).reduce((a, [p, x]) => a + x.litres * ((cfg.products.find((y) => y.id === p) || {}).cost || 0), 0));
  const done = { ...sh, status: 'closed', closeAt: Date.now(), rows: t.rows, tot: { litres: t.litres, amt: t.amt, vat: t.vat, exvat: t.exvat }, byProd: t.byProd, cost, collect: { cash: r2(counted), mpesa, card, credit, mp, cref }, expCash, variance, note, closedBy: nameOf(w) };
  const j = await shiftJournal(env, done); done.posted = !!j.stm || !!j.none; if (j.reason) done.unposted = j.reason;
  const st = [putStmt(env, 'fls', sh.id, (({ id, ...r }) => r)(done)), del(env, 'oa_' + sh.att), ...sh.noz.map((n) => del(env, 'on_' + n.id)), bump(env, 'fls'), bump(env, 'fl')];
  t.rows.forEach((r) => { st.push(env.DB.prepare("UPDATE docs SET data=json_set(data,'$.last',?),ver=ver+1,upd=? WHERE tn=? AND path=?").bind(r.close, Date.now(), env.T, 'fl/nz_' + r.id)); });
  const byTank = {}; t.rows.forEach((r) => { byTank[r.tank] = (byTank[r.tank] || 0) + r.net; }); Object.entries(byTank).forEach(([k, v]) => st.push(inc(env, 'tk_' + k, 'qoh', -v, 3)));
  mp.forEach((x) => st.push(mk(env, 'rf_' + x.ref, { t: 'rf', shift: sh.id }))); if (j.stm) st.push(j.stm, bump(env, 'acc'));
  try { await env.DB.batch(st); } catch (e) { bad('One of the M-Pesa codes has already been used.'); } return { ok: true, shift: done };
}
async function repost(env, w) {
  need(isMgr(w), 'Only the manager posts to Accounts.'); const st = []; let n = 0, left = 0;
  for (const sh of (await range(env, 'sh', '', '')).filter((x) => x.status === 'closed' && !x.posted)) { const j = await shiftJournal(env, sh); const clean = (({ id, unposted, ...r }) => ({ ...r, posted: true }))(sh); if (j.stm) { st.push(j.stm, putStmt(env, 'fls', sh.id, clean)); n++; } else if (j.none) st.push(putStmt(env, 'fls', sh.id, clean)); else left++; }
  if (st.length) await env.DB.batch([...st, bump(env, 'fls'), bump(env, 'acc')]); return { ok: true, posted: n, left };
}

/* ---------- tanks, deliveries, dips ---------- */
async function tanksView(env) {
  const cfg = await cfgOf(env), dips = (await all(env, 'dp')).sort((a, c) => c.at - a.at); const out = [];
  for (const t of cfg.tanks) { const tk = (await getDoc(env, 'fl/tk_' + t.id)) || { qoh: 0 }, ld = dips.find((d) => d.tank === t.id); out.push({ ...t, qoh: r3(tk.qoh || 0), lastDip: ld ? { day: ld.day, litres: ld.litres, diff: ld.diff, adjusted: ld.adjusted } : null }); }
  return out;
}
async function deliver(env, b, w) {
  need(isMgr(w), 'Only the manager receives fuel.'); const cfg = await cfgOf(env), t = cfg.tanks.find((x) => x.id === b.tank); if (!t) bad('Choose the tank.');
  const asat = await today(env), day = DAY.test(String(b.day || '')) ? b.day : asat; if (day > asat) bad('The date cannot be in the future.');
  const sup = str(b.sup, 60), inv = str(b.inv, 40); if (sup.length < 2) bad('Type the supplier.'); if (!inv) bad('Type the delivery note or invoice number.');
  const note = r3(Number(b.noteLitres)), before = r3(Number(b.dipBefore)), after = r3(Number(b.dipAfter)), cost = r2(Number(b.cost));
  if (!(note > 0)) bad('Type the litres on the delivery note.'); if (!Number.isFinite(before) || before < 0 || !Number.isFinite(after)) bad('Type the dip readings (litres) before and after.'); if (after <= before) bad('The dip after the delivery must be higher than before.'); if (after > t.cap + 1e-6) bad('The dip after is above the tank capacity of ' + t.cap + ' litres.'); if (!(cost > 0)) bad('Type the cost per litre.');
  const key = 'inv_' + sup.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20) + '_' + inv.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20); if (await getDoc(env, 'fl/' + key)) bad('This delivery note was already received from this supplier.');
  const measured = r3(after - before), tk = (await getDoc(env, 'fl/tk_' + t.id)) || { qoh: 0 }, bookDiff = r3(before - (tk.qoh || 0)), amt = r2(note * cost);
  let stock = 0; for (const x of cfg.tanks.filter((y) => y.prod === t.prod)) stock += Math.max(0, ((await getDoc(env, 'fl/tk_' + x.id)) || {}).qoh || 0);
  const p = cfg.products.find((x) => x.id === t.prod), avg = stock + measured > 0 ? r2((stock * (p.cost || 0) + measured * cost) / (stock + measured)) : cost;
  const id = 'dl_' + rnd(5), s = await seq(env, 'dl'), no = 'FD-' + String(s.n).padStart(5, '0'), doc = { t: 'dl', no, day, tank: t.id, tankName: t.name, prod: t.prod, prodName: p.name, sup, inv, veh: str(b.veh, 20).toUpperCase(), noteLitres: note, dipBefore: before, dipAfter: after, measured, transit: r3(measured - note), bookDiff, cost, amt, at: Date.now(), by: nameOf(w) };
  const j = await journal(env, 'aj_fld' + id.slice(3), day, no, 'Fuel delivery ' + p.name + ' from ' + sup + ' note ' + inv, [dbl('inventory', amt), dbl('payable', -amt)], id); doc.posted = !!j.stm; if (j.reason) doc.unposted = j.reason;
  const cfg2 = { ...cfg, products: cfg.products.map((x) => (x.id === p.id ? { ...x, cost: avg } : x)) };
  const st = [mk(env, key, { t: 'iv' }), ...s.stm, mk(env, id, doc), inc(env, 'tk_' + t.id, 'qoh', measured, 3), putStmt(env, 'fl', 'cfg', cfg2)]; if (j.stm) st.push(j.stm); st.push(bump(env, 'fl'), bump(env, 'acc'));
  try { await env.DB.batch(st); } catch (e) { bad('Another delivery was saved at the same moment. Try again.'); } return { ok: true, no, measured, transit: doc.transit };
}
async function dip(env, b, w) {
  need(isMgr(w), 'Only the manager records dips.'); const cfg = await cfgOf(env), t = cfg.tanks.find((x) => x.id === b.tank); if (!t) bad('Choose the tank.');
  const lit = r3(Number(b.litres)); if (!Number.isFinite(lit) || lit < 0 || lit > t.cap + 1e-6) bad('The dip must be between 0 and ' + t.cap + ' litres.');
  if ((await openShifts(env)).some((s) => s.noz.some((n) => n.tank === t.id))) bad('A shift is selling from this tank. Take dips between shifts so the book stock is up to date.');
  const asat = await today(env), tk = (await getDoc(env, 'fl/tk_' + t.id)) || { qoh: 0 }, diff = r3(lit - (tk.qoh || 0)), adjust = b.adjust === true;
  const id = 'dp_' + rnd(5), p = cfg.products.find((x) => x.id === t.prod), val = r2(diff * (p.cost || 0)), doc = { t: 'dp', tank: t.id, tankName: t.name, day: asat, litres: lit, book: r3(tk.qoh || 0), diff, adjusted: adjust, note: str(b.note, 120), val: adjust ? val : 0, at: Date.now(), by: nameOf(w) };
  if (adjust && Math.abs(diff) > 0.0005 && doc.note.length < 3) bad('Write a note for the adjustment.');
  const st = [mk(env, id, doc)]; if (adjust && Math.abs(diff) > 0.0005) { const j = await journal(env, 'aj_fla' + id.slice(3), asat, 'DIP-' + id.slice(3), 'Tank ' + t.name + ' dip adjustment', [dbl('fuLoss', -val), dbl('inventory', val)], id); doc.posted = !!j.stm || !!j.none; if (j.reason) doc.unposted = j.reason; st[0] = mk(env, id, doc); st.push(inc(env, 'tk_' + t.id, 'qoh', diff, 3)); if (j.stm) st.push(j.stm); }
  st.push(bump(env, 'fl'), bump(env, 'acc')); await env.DB.batch(st); return { ok: true, diff, book: doc.book };
}

/* ---------- credit customers ---------- */
async function custSave(env, b, w) {
  need(isMgr(w), 'Only the manager changes credit customers.'); const d = b.data || {}, name = str(d.name, 80); if (name.length < 2) bad('Type the customer name.'); const ph = phone(d.phone); if (d.phone && !ph) bad('The phone number is not valid.');
  const old = b.id ? await getDoc(env, 'fl/' + str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'c')) fail('not_found', 'Customer not found.');
  const vehs = [...new Set(String(d.vehicles || '').split(/[,\n]/).map((x) => str(x, 12).toUpperCase()).filter(Boolean))].slice(0, 100), lim = num(d.limit, 0, 1e9, 0);
  if (old) { await env.DB.batch([putStmt(env, 'fl', b.id, { ...old, name, phone: ph, limit: lim, vehicles: vehs, terms: str(d.terms, 40), active: d.active !== false }), bump(env, 'fl')]); return { ok: true, id: b.id }; }
  const id = 'c_' + rnd(5), s = await seq(env, 'c'); await env.DB.batch([...s.stm, mk(env, id, { t: 'c', no: 'FC' + String(s.n).padStart(3, '0'), name, phone: ph, limit: lim, vehicles: vehs, terms: str(d.terms, 40), bal: 0, active: true }), bump(env, 'fl')]); return { ok: true, id };
}
async function custPay(env, b, w) {
  need(isMgr(w), 'Only the manager receives payments.'); const c = await getDoc(env, 'fl/' + str(b.cust, 40)); if (!c || c.t !== 'c') fail('not_found', 'Customer not found.');
  const amt = money(b.amt), via = ['cash', 'mpesa', 'bank'].includes(b.via) ? b.via : 'bank', ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, ''); if (amt > (c.bal || 0) + 0.004) bad('The customer owes only ' + (c.bal || 0) + '.'); if (via !== 'cash' && ref.length < 4) bad('Type the reference.');
  const asat = await today(env), day = DAY.test(String(b.day || '')) && b.day <= asat ? b.day : asat, id = 'cp_' + d8(day) + '_' + rnd(5), s = await seq(env, 'cp'), no = 'FR-' + String(s.n).padStart(5, '0');
  const doc = { t: 'cp', no, cust: str(b.cust, 40), custName: c.name, amt, via, ref, day, at: Date.now(), by: nameOf(w) }, j = await journal(env, 'aj_flc' + id.slice(-8), day, no, 'Received from ' + c.name, [dbl(via, amt), dbl('fuDebtors', -amt)], id); doc.posted = !!j.stm; if (j.reason) doc.unposted = j.reason;
  const st = [...s.stm, ins(env, id, doc), inc(env, str(b.cust, 40), 'bal', -amt)]; if (via !== 'cash' && ref) st.unshift(mk(env, 'rf_' + ref, { t: 'rf' })); if (j.stm) st.push(j.stm); st.push(bump(env, 'fl'), bump(env, 'fls'), bump(env, 'acc'));
  try { await env.DB.batch(st); } catch (e) { bad('This reference was already used, or another receipt was saved at the same moment.'); } return { ok: true, no };
}
async function custStmt(env, b, w) {
  need(isMgr(w), 'Only the manager.'); const c = await getDoc(env, 'fl/' + str(b.cust, 40)); if (!c || c.t !== 'c') fail('not_found', 'Customer not found.');
  const cs = (await range(env, 'cs', '', '')).filter((x) => x.cust === b.cust && x.status !== 'void'), cp = (await range(env, 'cp', '', '')).filter((x) => x.cust === b.cust);
  return { customer: { id: b.cust, ...c }, lines: [...cs.map((x) => ({ day: x.day, at: x.at, kind: 'Fuel', desc: x.litres + ' L ' + x.prod + ' ' + x.veh + (x.ref ? ' ' + x.ref : ''), dr: x.amt, cr: 0 })), ...cp.map((x) => ({ day: x.day, at: x.at, kind: 'Payment', desc: x.no + ' ' + x.via + (x.ref ? ' ' + x.ref : ''), dr: 0, cr: x.amt }))].sort((a, z) => a.at - z.at) };
}

/* ---------- reports ---------- */
const sum = (a, f) => r2(a.reduce((x, y) => x + f(y), 0));
async function report(env, b) {
  const id = String(b.id || ''), cfg = await cfgOf(env), asat = await today(env), from = DAY.test(String(b.from || '')) ? b.from : asat.slice(0, 8) + '01', to = DAY.test(String(b.to || '')) ? b.to : asat;
  const closed = async () => (await range(env, 'sh', from, to)).filter((s) => s.status === 'closed' && s.day >= from && s.day <= to);
  const pn = (p) => (cfg.products.find((x) => x.id === p) || { name: p }).name;
  if (id === 'fl_daily') { const m = {}; (await closed()).forEach((s) => { const k = m[s.day] = m[s.day] || { l: 0, a: 0, v: 0, c: 0 }; k.l += s.tot.litres; k.a += s.tot.amt; k.v += s.tot.vat; k.c += s.cost; }); const R = Object.keys(m).sort().map((d) => [d, r3(m[d].l), r2(m[d].a), r2(m[d].v), r2(m[d].a - m[d].v), r2(m[d].a - m[d].v - m[d].c)]); R.push(['Total', r3(R.reduce((a, x) => a + x[1], 0)), sum(R, (x) => x[2]), sum(R, (x) => x[3]), sum(R, (x) => x[4]), sum(R, (x) => x[5])]); return { cols: ['Date', '#Litres', '#Sales (incl VAT)', '#VAT', '#Excl VAT', '#Gross profit'], rows: R }; }
  if (id === 'fl_product' || id === 'fl_margin') { const m = {}; (await closed()).forEach((s) => Object.entries(s.byProd).forEach(([p, x]) => { const k = m[p] = m[p] || { l: 0, a: 0, v: 0, c: 0 }; k.l += x.litres; k.a += x.amt; k.v += x.vat; k.c += x.litres * ((cfg.products.find((y) => y.id === p) || {}).cost || 0); })); return { cols: ['Fuel', '#Litres', '#Sales (incl VAT)', '#Excl VAT', '#Cost (average)', '#Gross profit'], rows: Object.keys(m).map((p) => [pn(p), r3(m[p].l), r2(m[p].a), r2(m[p].a - m[p].v), r2(m[p].c), r2(m[p].a - m[p].v - m[p].c)]) }; }
  if (id === 'fl_pump') { const R = []; (await closed()).sort((a, c) => a.openAt - c.openAt).forEach((s) => s.rows.forEach((r) => R.push([s.day, s.no, r.name, pn(r.prod), r.open, r.close, r.ret, r.net, r.price, r.amt]))); return { cols: ['Date', 'Shift', 'Nozzle', 'Fuel', '#Opening', '#Closing', '#Returned', '#Litres sold', '#Price', '#Amount'], rows: R }; }
  if (id === 'fl_attendant') { const m = {}; (await closed()).forEach((s) => { const k = m[s.attName] = m[s.attName] || { n: 0, l: 0, e: 0, v: 0 }; k.n++; k.l += s.tot.litres; k.e += s.tot.amt; k.v += s.variance; }); return { cols: ['Attendant', '#Shifts', '#Litres', '#Pump sales', '#Cash difference'], rows: Object.keys(m).sort().map((a) => [a, m[a].n, r3(m[a].l), r2(m[a].e), r2(m[a].v)]) }; }
  if (id === 'fl_shifts') return { cols: ['Date', 'Shift', 'Attendant', '#Litres', '#Pump sales', '#Credit', '#M-Pesa', '#Card', '#Cash expected', '#Cash counted', '#Difference', 'Status', 'Accounts'], rows: (await range(env, 'sh', from, to)).sort((a, c) => c.openAt - a.openAt).map((s) => s.status === 'open' ? [s.day, s.no, s.attName, '', '', '', '', '', '', '', '', 'Open', ''] : [s.day, s.no, s.attName, s.tot.litres, s.tot.amt, s.collect.credit, s.collect.mpesa, s.collect.card, s.expCash, s.collect.cash, s.variance, 'Closed', s.posted ? 'Posted' : s.unposted || 'Not posted']) };
  if (id === 'fl_vat') { const m = {}; (await closed()).forEach((s) => { const k = m[s.day] = m[s.day] || { a: 0, v: 0 }; k.a += s.tot.amt; k.v += s.tot.vat; }); const R = Object.keys(m).sort().map((d) => [d, r2(m[d].a - m[d].v), r2(m[d].v), r2(m[d].a)]); R.push(['Total', sum(R, (x) => x[1]), sum(R, (x) => x[2]), sum(R, (x) => x[3])]); return { cols: ['Date', '#Excl VAT', '#VAT', '#Incl VAT'], rows: R }; }
  if (id === 'fl_tank') return { cols: ['Tank', 'Fuel', '#Capacity', '#Book stock', '#Full %', 'Last dip', '#Dip difference', 'Level'], rows: (await tanksView(env)).map((t) => [t.name, pn(t.prod), t.cap, t.qoh, r2(t.qoh * 100 / t.cap), t.lastDip ? t.lastDip.day + ' ' + t.lastDip.litres + ' L' : 'none', t.lastDip ? t.lastDip.diff : '', t.min && t.qoh <= t.min ? 'LOW: reorder' : 'OK']) };
  if (id === 'fl_dips') return { cols: ['Date', 'Tank', '#Dip (litres)', '#Book (litres)', '#Difference', 'Adjusted', '#Value at cost', 'Note'], rows: (await all(env, 'dp')).filter((d) => d.day >= from && d.day <= to).sort((a, c) => c.at - a.at).map((d) => [d.day, d.tankName, d.litres, d.book, d.diff, d.adjusted ? 'Yes' : 'No', d.val, d.note]) };
  if (id === 'fl_deliv') return { cols: ['Date', 'No', 'Supplier', 'Note no', 'Tank', 'Fuel', '#Note litres', '#Measured', '#Transit loss(-)', '#Cost/litre', '#Amount', 'Accounts'], rows: (await all(env, 'dl')).filter((d) => d.day >= from && d.day <= to).sort((a, c) => c.day.localeCompare(a.day)).map((d) => [d.day, d.no, d.sup, d.inv, d.tankName, d.prodName, d.noteLitres, d.measured, d.transit, d.cost, d.amt, d.posted ? 'Posted' : d.unposted || 'Not posted']) };
  if (id === 'fl_credit') return { cols: ['No', 'Customer', 'Phone', '#Limit', '#Owes'], rows: (await all(env, 'c')).filter((c) => (c.bal || 0) !== 0).sort((a, c) => c.bal - a.bal).map((c) => [c.no, c.name, c.phone, c.limit, c.bal]) };
  if (id === 'fl_credsales') return { cols: ['Date', 'Customer', 'Vehicle', 'Fuel', '#Litres', '#Price', '#Amount', 'Ref'], rows: (await range(env, 'cs', from, to)).filter((x) => x.status !== 'void' && x.day >= from && x.day <= to).sort((a, c) => a.at - c.at).map((x) => [x.day, x.custName, x.veh, pn(x.prod), x.litres, x.price, x.amt, x.ref]) };
  if (id === 'fl_prices') return { cols: ['Date', 'Fuel', '#From', '#To', 'By', 'Note'], rows: (await all(env, 'ph')).sort((a, c) => c.at - a.at).map((p) => [p.day, p.name, p.from, p.to, p.by, p.note]) };
  bad('Unknown report.');
}

/* ---------- route ---------- */
export async function fuelRoute(req, env, path, b, who) {
  needMod(env, 'fuel');
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.');
  need(isAtt(who), 'You have no petrol station rights.');
  const act = path.replace(/^\/api\/fuel\//, '');
  switch (act) {
    case 'cfg': return J({ cfg: await cfgOf(env), me: { mgr: isMgr(who), id: who.id || 'dev', name: nameOf(who) }, asat: await today(env) });
    case 'cfg-save': return J(await cfgSave(env, b, who));
    case 'price-set': return J(await priceSet(env, b, who));
    case 'tanks': { const t = await tanksView(env); return J({ tanks: isMgr(who) ? t : t.map((x) => ({ id: x.id, name: x.name, prod: x.prod })) }); }
    case 'nozzles': { const cfg = await cfgOf(env), busy = new Set((await openShifts(env)).flatMap((s) => s.noz.map((n) => n.id))), out = []; for (const n of nozzles(cfg)) { const nz = await getDoc(env, 'fl/nz_' + n.id); out.push({ ...n, last: nz ? nz.last : null, busy: busy.has(n.id), price: (cfg.products.find((p) => p.id === n.prod) || {}).price }); } return J({ nozzles: out }); }
    case 'shift-open': return J(await shiftOpen(env, b, who));
    case 'shift-close': return J(await shiftClose(env, b, who));
    case 'shift-view': { const sh = b.id ? await get(env, str(b.id, 40)) : await myShift(env, who); if (!sh) return J({ shift: null }); return J({ shift: sh, credits: await creditsOf(env, sh) }); }
    case 'shifts': { need(isMgr(who), 'Only the manager.'); return J({ shifts: (await range(env, 'sh', b.from, b.to)).sort((a, c) => c.openAt - a.openAt).slice(0, 200) }); }
    case 'credit-sale': return J(await creditSale(env, b, who));
    case 'credit-void': return J(await creditVoid(env, b, who));
    case 'customers': { const l = (await all(env, 'c')).sort((a, c) => a.name.localeCompare(c.name)); return J({ customers: isMgr(who) ? l : l.filter((c) => c.active !== false).map((c) => ({ id: c.id, no: c.no, name: c.name, vehicles: c.vehicles, limit: c.limit, bal: c.bal })) }); }
    case 'cust-save': return J(await custSave(env, b, who));
    case 'cust-pay': return J(await custPay(env, b, who));
    case 'cust-stmt': return J(await custStmt(env, b, who));
    case 'deliver': return J(await deliver(env, b, who));
    case 'deliveries': { need(isMgr(who), 'Only the manager.'); return J({ deliveries: (await all(env, 'dl')).sort((a, c) => c.at - a.at).slice(0, 100), dips: (await all(env, 'dp')).sort((a, c) => c.at - a.at).slice(0, 100), prices: (await all(env, 'ph')).sort((a, c) => c.at - a.at).slice(0, 50) }); }
    case 'dip': return J(await dip(env, b, who));
    case 'repost': return J(await repost(env, who));
    case 'report': need(isMgr(who), 'Only the manager runs reports.'); return J(await report(env, b));
    default: fail('not_found', 'Unknown action.');
  }
}
