// Hospitality selling points: restaurant, bar, coffee shop and bakery, events, games and recreation, transport and any other centre.
// Waiters post orders; every line goes to the queue of the selling point that sells the item; cashiers with shifts take payments
// (cash, M-Pesa till, card, cheque, several at once); supervisors can merge, split and transfer bills; every centre has summary and detailed reports.
// Rules the server enforces:
//  - a line goes to the centre of its item, with its own status (new, ready, served, void); a waiter can cancel only his or her own line that has not been started
//  - a bill is settled only when its payments cover it; a cashier needs an open shift; a transaction code is used once across the hotel
//  - merge, split and transfer need the cashier supervisor right; none works on a bill that already has payments (split and transfer) or is closed
//  - a bill moved to a guest's room becomes charges on the folio; moved to a customer account it raises that account's balance (limit checked)
//  - a waiter sees only his or her own bills; revenue posts to Accounts when a bill is settled or moved, with reversing journals for reversals
import { hasRight, getDoc, putStmt, bump, rnd, fail, J } from './lib.js';
import { splitOf, bad, str, need, num, money, pad, DAY, addDays, isMgr, nameOf, get, mk, put, del, inc, rows, all, today, seq, journal, dbl, INC, VIA, vatOf, cfgOf, chargeStm, r2 } from './hotel.js';

export const posRights = (w) => ({ mgr: isMgr(w), wt: hasRight(w, 'hotelwt'), cs: hasRight(w, 'hotelcs'), cx: hasRight(w, 'hotelcx'), sp: hasRight(w, 'hotelsp') });
const meOf = (w) => ({ id: w.id || 'dev', name: nameOf(w) });
const scl = (l, to) => { const sp = Array.isArray(l.split) ? l.split : []; let left = r2(to); return sp.map((s, i) => { const a = i === sp.length - 1 ? left : r2(s.amt * to / (l.amt || 1)); left = r2(left - a); return { ...s, amt: a }; }); };
const setf = (env, id, o) => { const ks = Object.keys(o); return env.DB.prepare('UPDATE docs SET data=json_set(data,' + ks.map((k) => "'$." + k + "',json(?)").join(',') + '),ver=ver+1,upd=? WHERE tn=? AND path=?').bind(...ks.map((k) => JSON.stringify(o[k])), Date.now(), env.T, 'ht/' + id); };
const byOd = (env, t, od) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='ht' AND json_extract(data,'$.t')=? AND json_extract(data,'$.od')=? LIMIT 3000", t, od);
const canWait = (r) => r.mgr || r.wt || r.cs, canCash = (r) => r.mgr || r.cs, canX = (r) => r.mgr || (r.cs && r.cx);
const KINDS = ['restaurant', 'bar', 'kitchen', 'coffee', 'events', 'recreation', 'transport', 'other'];
const SEED = [['Restaurant', 'restaurant'], ['Bar', 'bar'], ['Coffee shop and bakery', 'coffee'], ['Conferences and events', 'events'], ['Games and recreation', 'recreation'], ['Guest pickups and van services', 'transport']];
const live = (l) => l.status !== 'void';

/* ---------- selling points ---------- */
async function spList(env) { return (await all(env, 'sp')).sort((a, c) => a.name.localeCompare(c.name)); }
async function spSave(env, b, r) {
  need(r.mgr, 'Only the manager changes selling points.'); const d = b.data || {}, name = str(d.name, 40); if (name.length < 2) bad('Name the selling point.'); const old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'sp')) fail('not_found', 'Selling point not found.');
  const id = old ? old.id : 'sp_' + rnd(4), doc = { ...(old || {}), t: 'sp', name, kind: KINDS.includes(d.kind) ? d.kind : 'other', team: (Array.isArray(d.team) ? d.team : []).slice(0, 60).map((x) => str(x, 40)), active: d.active !== false };
  await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'ht')]); return { ok: true, id };
}
async function spSeed(env, r) {
  need(r.mgr, 'Only the manager.'); if ((await all(env, 'sp')).length) bad('Selling points already exist.');
  await env.DB.batch([...SEED.map(([name, kind]) => mk(env, 'sp_' + rnd(4), { t: 'sp', name, kind, team: [], active: true })), bump(env, 'ht')]); return { ok: true };
}
const inTeam = (sp, w, r) => r.mgr || (r.sp && (sp.team || []).includes(w.id));

/* ---------- bills and lines ---------- */
async function billNew(env, b, w, r) {
  need(canWait(r), 'You cannot open bills.'); const label = str(b.label, 40); if (label.length < 1) bad('Type the table or a name for the bill, like Table 4 or Counter.'); const me = meOf(w), asat = await today(env);
  const s = await seq(env, 'od'), id = 'od_' + rnd(5), no = 'TB-' + pad(s.n, 5), doc = { t: 'od', no, label, waiter: me.id, waiterName: me.name, status: 'open', total: 0, paid: 0, day: asat, at: Date.now(), note: str(b.note, 120) };
  await env.DB.batch([...s.stm, mk(env, id, doc), bump(env, 'ht')]); return { ok: true, id, no };
}
async function loadBill(env, id) { const od = await get(env, str(id, 40)); if (!od || od.t !== 'od') fail('not_found', 'Bill not found.'); return od; }
const mayTouch = (od, w, r) => r.mgr || r.cs || od.waiter === (w.id || 'dev');
async function linesAdd(env, b, w, r) {
  need(canWait(r), 'You cannot post orders.'); const od = await loadBill(env, b.od); if (od.status !== 'open') bad('This bill is ' + od.status + '.'); need(mayTouch(od, w, r), 'This is another waiter’s bill.');
  const list = (Array.isArray(b.items) ? b.items : []).slice(0, 60); if (!list.length) bad('Choose at least one item.'); const me = meOf(w), asat = await today(env), st = [], out = []; let tot = 0; const sps = {};
  for (const it of list) {
    const sv = await get(env, str(it.item, 40)); if (!sv || sv.t !== 'sv' || sv.active === false || !sv.sp) bad('An item is not on the selling list.'); const sp = sps[sv.sp] || (sps[sv.sp] = await get(env, sv.sp)); if (!sp || sp.active === false) bad(sv.name + ': its selling point is not active.');
    const qty = Math.round(num(it.qty, 1, 1000, 1)), price = sv.open ? money(it.price, 1e7) : sv.price, amt = r2(price * qty), id = 'ol_' + rnd(5);
    st.push(mk(env, id, { t: 'ol', od: od.id, odNo: od.no, label: od.label, sp: sp.id, spName: sp.name, item: sv.id, name: sv.name, kind: sv.kind, meal: sv.meal || '', split: await splitOf(env, sv, amt), qty, price, amt, note: str(it.note, 80), status: 'new', by: me.id, byName: me.name, at: Date.now(), day: asat })); tot += amt; out.push({ id, sp: sp.name, name: sv.name, qty, amt });
  }
  await env.DB.batch([...st, inc(env, od.id, 'total', r2(tot)), bump(env, 'ht')]); return { ok: true, lines: out, total: r2(od.total + tot) };
}
async function lineAct(env, b, w, r) {
  const l = await get(env, str(b.id, 40)); if (!l || l.t !== 'ol') fail('not_found', 'Line not found.'); const od = await loadBill(env, l.od), what = str(b.what, 8), sp = await get(env, l.sp), me = meOf(w);
  if (what === 'ready') { need(sp && inTeam(sp, w, r), 'Only the staff of ' + l.spName + ' mark an item ready.'); if (l.status !== 'new') bad('This item is already ' + l.status + '.'); await env.DB.batch([setf(env, l.id, { status: 'ready', readyAt: Date.now(), readyBy: me.name }), bump(env, 'ht')]); return { ok: true }; }
  if (what === 'served') { need((sp && inTeam(sp, w, r)) || mayTouch(od, w, r), 'Not allowed.'); if (!['new', 'ready'].includes(l.status)) bad('This item is already ' + l.status + '.'); await env.DB.batch([setf(env, l.id, { status: 'served', servedAt: Date.now(), servedBy: me.name }), bump(env, 'ht')]); return { ok: true }; }
  if (what === 'void') {
    if (od.status !== 'open') bad('This bill is ' + od.status + '.'); if (l.status === 'void') bad('Already cancelled.'); const why = str(b.reason, 120);
    const own = l.by === me.id && l.status === 'new'; if (!own) { need(canX(r), 'Only a supervisor or the manager cancels an item that has been started.'); if (why.length < 3) bad('Write the reason.'); }
    if (r2(od.total - l.amt) < r2(od.paid) - 0.004) bad('The payments already taken are more than the bill would be. Reverse a payment first.');
    await env.DB.batch([setf(env, l.id, { status: 'void', voidWhy: why, voidBy: me.name }), inc(env, od.id, 'total', -l.amt), bump(env, 'ht')]); return { ok: true };
  }
  bad('Unknown action.');
}
async function billView(env, id, w, r) {
  const od = await loadBill(env, id); if (!(r.mgr || r.cs || od.waiter === (w.id || 'dev'))) need(false, 'This is another waiter’s bill.');
  const [ls, ps] = await Promise.all([byOd(env, 'ol', od.id), byOd(env, 'bp', od.id)]); return { bill: od, lines: ls.sort((a, c) => a.at - c.at), payments: ps.sort((a, c) => a.at - c.at), balance: r2(od.total - od.paid) };
}
async function billsList(env, b, w, r) {
  let l = await all(env, 'od'); const me = w.id || 'dev', st = str(b.status, 12), asat = await today(env);
  if (!(r.mgr || r.cs)) l = l.filter((x) => x.waiter === me); else if (b.mine) l = l.filter((x) => x.waiter === me);
  if (st === 'open') l = l.filter((x) => x.status === 'open'); else if (st) l = l.filter((x) => x.status === st); const from = DAY.test(String(b.from || '')) ? b.from : (st === 'open' ? '' : asat);
  if (from) l = l.filter((x) => x.day >= from || x.status === 'open'); if (b.waiter && (r.mgr || r.cs)) l = l.filter((x) => x.waiter === str(b.waiter, 40));
  return { bills: l.sort((a, c) => c.at - a.at).slice(0, 400), asat };
}

/* ---------- shifts and payments ---------- */
const sums = (ps) => { const m = {}; ps.forEach((p) => { m[p.via] = r2((m[p.via] || 0) + p.amt); }); return m; };
async function shiftNow(env, w) { return (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='ht' AND json_extract(data,'$.t')='cs' AND json_extract(data,'$.cashier')=? AND json_extract(data,'$.status')='open' LIMIT 5", w.id || 'dev'))[0] || null; }
async function shiftTotals(env, sh) {
  const [bp, cl] = await Promise.all([rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='ht' AND json_extract(data,'$.t')='bp' AND json_extract(data,'$.shift')=? AND json_extract(data,'$.status')='ok' LIMIT 5000", sh.id), rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='ht' AND json_extract(data,'$.t')='cl' AND json_extract(data,'$.shift')=? AND json_extract(data,'$.kind')='pay' LIMIT 5000", sh.id)]);
  const all2 = [...bp.map((p) => ({ via: p.via, amt: p.amt })), ...cl.map((p) => ({ via: p.via, amt: p.amt }))], by = sums(all2); return { by, total: r2(all2.reduce((a, p) => a + p.amt, 0)), count: bp.length + cl.length, expected: r2((sh.float || 0) + (by.cash || 0)) };
}
async function shiftOpen(env, b, w, r) {
  need(canCash(r), 'Only cashiers open a shift.'); if (await shiftNow(env, w)) bad('You already have an open shift.'); const s = await seq(env, 'cs'), id = 'cs_' + rnd(5), me = meOf(w), flt = r2(num(b.float, 0, 1e7, 0));
  try { await env.DB.batch([mk(env, 'os_' + String(me.id).slice(-12), { t: 'm', sh: id }), ...s.stm, mk(env, id, { t: 'cs', no: 'SH-' + pad(s.n, 4), cashier: me.id, cashierName: me.name, float: flt, status: 'open', openAt: Date.now(), day: await today(env) }), bump(env, 'ht')]); } catch (e) { bad('You already have an open shift.'); } return { ok: true, id };
}
async function shiftClose(env, b, w, r) {
  need(canCash(r), 'Only cashiers close a shift.'); const sh = await shiftNow(env, w); if (!sh) bad('You have no open shift.'); const t = await shiftTotals(env, sh), counted = r2(num(b.counted, 0, 1e9, -1)); if (counted < 0) bad('Type the cash you counted.');
  const diff = r2(counted - t.expected); if (Math.abs(diff) > 0.004 && str(b.note, 160).length < 3) bad('The cash is ' + (diff > 0 ? 'over' : 'short') + ' by KES ' + Math.abs(diff).toFixed(2) + '. Write a note.');
  await env.DB.batch([setf(env, sh.id, { status: 'closed', closeAt: Date.now(), counted, expected: t.expected, diff, totals: t.by, count: t.count, total: t.total, note: str(b.note, 160) }), env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'ht/os_' + String(sh.cashier).slice(-12)), bump(env, 'ht')]); return { ok: true, expected: t.expected, counted, diff, by: t.by, total: t.total };
}
async function settleLines(env, od, cfg, ps) { // revenue lines for the journal when a bill closes
  const ls = (await byOd(env, 'ol', od.id)).filter(live), g = {};
  ls.forEach((l) => { const k = INC[l.kind] || 'htOther'; g[k] = (g[k] || 0) + l.amt; }); const out = []; let vat = 0;
  for (const k of Object.keys(g)) { const v = vatOf(g[k], cfg.vatRate); vat += v; out.push(dbl(k, -r2(g[k] - v))); } if (vat) out.push(dbl('htVat', -r2(vat)));
  return { ls, rev: out, ps };
}
async function postBill(env, od, cfg, ps, debit) { // debit: lines for the receiving side
  const g = await settleLines(env, od, cfg), id = 'aj_hs' + rnd(5);
  const j = await journal(env, id, od.day, od.no, 'Sale ' + od.no + ' ' + od.label, [...debit, ...g.rev], od.id); return { j, id };
}
async function pay(env, b, w, r) {
  need(canCash(r), 'Only cashiers take payments.'); const od = await loadBill(env, b.od); if (od.status !== 'open') bad('This bill is ' + od.status + '.'); if (!(od.total > 0)) bad('The bill is empty.');
  const sh = await shiftNow(env, w); if (!sh && !r.mgr) bad('Open your shift before taking payments.'); const parts = (Array.isArray(b.parts) ? b.parts : []).slice(0, 8); if (!parts.length) bad('Type the payment.');
  const cfg = await cfgOf(env), asat = await today(env), me = meOf(w); let left = r2(od.total - od.paid), applied = 0, change = 0; const st = [], docs = [], refs = new Set();
  const sq = await seq(env, 'bp');
  let n = 0;
  for (const p of parts) {
    const via = Object.keys(VIA).includes(p.via) ? p.via : 'cash', amt = money(p.amt), ref = str(p.ref, 40).toUpperCase().replace(/\s+/g, ''); if (via !== 'cash' && ref.length < (via === 'cheque' ? 3 : 6)) bad('Type the transaction code or reference for ' + via + '.'); if (via !== 'cash' && refs.has(ref)) bad('The same code is typed twice.'); refs.add(ref);
    let use = amt; if (amt > left + 0.004) { if (via !== 'cash') bad('The ' + via + ' payment is more than the balance (KES ' + left.toFixed(2) + ').'); use = left; change = r2(change + amt - left); } if (use <= 0.004) continue;
    left = r2(left - use); applied = r2(applied + use); const id = 'bp_' + rnd(5), no = 'PR-' + pad(sq.n + n, 5); st.push(mk(env, 'n_bp_' + (sq.n + n), { t: 'mn' })); n++;
    const doc = { t: 'bp', od: od.id, odNo: od.no, no, amt: use, tendered: amt, via, ref, shift: sh ? sh.id : '', cashier: me.id, cashierName: me.name, day: asat, at: Date.now(), status: 'ok' }; docs.push(doc); st.push(mk(env, id, doc)); if (via !== 'cash') st.push(mk(env, 'rf_' + ref, { t: 'rf', bp: id }));
  }
  if (!docs.length) bad('Type the payment.'); const settled = left <= 0.004, upd = [inc(env, od.id, 'paid', applied)];
  let jr = null, jstm = null; if (settled) { const old = (await byOd(env, 'bp', od.id)).filter((x) => x.status === 'ok'), all2 = [...old, ...docs]; const debit = Object.entries(sums(all2)).map(([via, a]) => dbl(VIA[via] || 'bank', a)); const q = await postBill(env, od, cfg, all2, debit); jr = q.id; jstm = q.j; }
  upd.push(...(settled ? [setf(env, od.id, { status: 'settled', settledAt: Date.now(), settledBy: me.name, posted: !!(jstm && jstm.stm), jrn: jstm && jstm.stm ? jr : '', unposted: jstm && jstm.reason ? jstm.reason : '' })] : [])); if (jstm && jstm.stm) upd.push(jstm.stm);
  try { await env.DB.batch([putStmt(env, 'ht', 'sq_bp', { t: 'sq', n: sq.n + n - 1 }), ...st, ...upd, bump(env, 'ht'), bump(env, 'acc')]); } catch (e) { bad('A code has already been used, or another payment was saved at the same moment. Check the bill and try again.'); }
  return { ok: true, settled, change, applied, balance: left, receipts: docs.map((d) => d.no) };
}
async function payVoid(env, b, w, r) {
  need(r.mgr, 'Only the manager reverses a payment.'); const p = await get(env, str(b.id, 40)); if (!p || p.t !== 'bp' || p.status === 'void') bad('Payment not found.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.'); const od = await loadBill(env, p.od);
  if (od.status !== 'open' && od.status !== 'settled') bad('This bill is ' + od.status + '.'); const st = [setf(env, p.id, { status: 'void', voidWhy: why, voidBy: nameOf(w) }), inc(env, od.id, 'paid', -p.amt)]; if (p.via !== 'cash' && p.ref) st.push(del(env, 'rf_' + p.ref));
  if (od.status === 'settled') { st.push(setf(env, od.id, { status: 'open', reopened: true })); if (od.jrn) { const j = await getDoc(env, 'acc/' + od.jrn); if (j) st.push(putStmt(env, 'acc', 'aj_hr' + rnd(5), { ...j, no: od.no, desc: 'Reversal of sale ' + od.no, lines: j.lines.map((l) => ({ acc: l.acc, dr: l.cr, cr: l.dr })), date: await today(env), at: Date.now() })); st.push(setf(env, od.id, { jrn: '', posted: false })); } }
  await env.DB.batch([...st, bump(env, 'ht'), bump(env, 'acc')]); return { ok: true };
}

/* ---------- merge, split, transfer ---------- */
async function merge(env, b, w, r) {
  need(canX(r), 'Merging needs the cashier supervisor right.'); const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => str(x, 40)))]; if (ids.length < 2) bad('Choose at least two bills.'); const target = await loadBill(env, str(b.into, 40)); if (!ids.includes(target.id)) bad('Choose which bill to keep.');
  if (target.status !== 'open') bad('The bill to keep is ' + target.status + '.'); const st = []; let moved = 0;
  for (const id of ids.filter((x) => x !== target.id)) { const o = await loadBill(env, id); if (o.status !== 'open') bad(o.no + ' is ' + o.status + '.'); if (o.paid > 0.004) bad(o.no + ' already has payments. Reverse them first.'); const ls = (await byOd(env, 'ol', o.id)).filter(live); for (const l of ls) st.push(setf(env, l.id, { od: target.id, odNo: target.no, label: target.label, from: o.no })); moved = r2(moved + ls.reduce((a, l) => a + l.amt, 0)); st.push(setf(env, o.id, { status: 'merged', into: target.id, intoNo: target.no, total: 0 })); }
  await env.DB.batch([...st, inc(env, target.id, 'total', moved), bump(env, 'ht')]); return { ok: true, total: r2(target.total + moved) };
}
async function split(env, b, w, r) {
  need(canX(r), 'Splitting needs the cashier supervisor right.'); const od = await loadBill(env, b.od); if (od.status !== 'open') bad('This bill is ' + od.status + '.'); if (od.paid > 0.004) bad('This bill already has payments. Reverse them first.');
  const pick = (Array.isArray(b.items) ? b.items : []).slice(0, 80); if (!pick.length) bad('Choose what to move to the new bill.'); const ls = (await byOd(env, 'ol', od.id)).filter(live); const s = await seq(env, 'od'), nid = 'od_' + rnd(5), no = 'TB-' + pad(s.n, 5), st = []; let moved = 0, count = 0;
  for (const p of pick) { const l = ls.find((x) => x.id === p.line); if (!l) bad('A line is not on this bill.'); const q = Math.round(num(p.qty, 1, l.qty, l.qty)); if (q >= l.qty) { st.push(setf(env, l.id, { od: nid, odNo: no, label: str(b.label, 40) || od.label + ' (split)', from: od.no })); moved += l.amt; } else { const a = r2(l.price * q); st.push(setf(env, l.id, { qty: l.qty - q, amt: r2(l.amt - a), split: scl(l, r2(l.amt - a)) }), mk(env, 'ol_' + rnd(5), { ...l, od: nid, odNo: no, label: str(b.label, 40) || od.label + ' (split)', qty: q, amt: a, split: scl(l, a), from: od.no, id: undefined })); moved += a; } count++; }
  if (r2(moved) >= r2(od.total) - 0.004) bad('That is the whole bill. Choose part of it.');
  await env.DB.batch([...s.stm, mk(env, nid, { t: 'od', no, label: str(b.label, 40) || od.label + ' (split)', waiter: od.waiter, waiterName: od.waiterName, status: 'open', total: r2(moved), paid: 0, day: od.day, at: Date.now(), from: od.no }), ...st, inc(env, od.id, 'total', -r2(moved)), bump(env, 'ht')]); return { ok: true, id: nid, no, moved: r2(moved) };
}
async function transfer(env, b, w, r) {
  need(canX(r), 'Transfer needs the cashier supervisor right.'); const od = await loadBill(env, b.od); if (od.status !== 'open') bad('This bill is ' + od.status + '.'); if (od.paid > 0.004) bad('This bill already has payments. Reverse them first.'); if (!(od.total > 0)) bad('The bill is empty.');
  const cfg = await cfgOf(env), asat = await today(env), me = meOf(w), ls = (await byOd(env, 'ol', od.id)).filter(live);
  if (b.to === 'room') {
    const bk = await get(env, str(b.bk, 40)); if (!bk || bk.t !== 'bk' || bk.status !== 'in') bad('Choose a guest who is in the hotel.'); const g = {}; ls.forEach((l) => { (g[l.kind] = g[l.kind] || []).push(l); }); const st = [];
    for (const k of Object.keys(g)) { const amt = r2(g[k].reduce((a, l) => a + l.amt, 0)), desc = (od.no + ' ' + od.label + ': ' + g[k].map((l) => l.qty + ' ' + l.name).join(', ')).slice(0, 120), c = await chargeStm(env, cfg, bk, { day: asat, kind: k, desc, qty: 1, unit: amt, amt, by: me.name, extra: { od: od.id } }); st.push(...c.stm); }
    await env.DB.batch([...st, setf(env, od.id, { status: 'transferred', to: { type: 'room', id: bk.id, name: bk.guest.name + ' room ' + bk.roomNo }, transferredBy: me.name, transferredAt: Date.now() }), bump(env, 'ht'), bump(env, 'acc')]); return { ok: true, to: bk.guest.name };
  }
  if (b.to === 'cust') {
    const cu = await get(env, str(b.cu, 40)); if (!cu || cu.t !== 'cu' || cu.active === false) bad('Choose the customer account.'); if (cu.limit > 0 && r2((cu.bal || 0) + od.total) > cu.limit + 0.004) bad('This would take the account over its limit of KES ' + cu.limit + '. Current balance KES ' + (cu.bal || 0) + '.');
    const q = await postBill(env, od, cfg, [], [dbl('htRec', od.total)]); const lid = 'cl_' + rnd(5);
    await env.DB.batch([mk(env, lid, { t: 'cl', cu: cu.id, kind: 'charge', amt: od.total, od: od.id, odNo: od.no, day: asat, at: Date.now(), by: me.name, desc: od.no + ' ' + od.label }), inc(env, cu.id, 'bal', od.total), setf(env, od.id, { status: 'transferred', to: { type: 'cust', id: cu.id, name: cu.name }, transferredBy: me.name, transferredAt: Date.now(), posted: !!q.j.stm, jrn: q.j.stm ? q.id : '', unposted: q.j.reason || '' }), ...(q.j.stm ? [q.j.stm] : []), bump(env, 'ht'), bump(env, 'acc')]); return { ok: true, to: cu.name };
  }
  bad('Choose where to move the bill.');
}

/* ---------- customer accounts ---------- */
async function cuSave(env, b, w, r) {
  need(canX(r), 'Only a supervisor or the manager changes customer accounts.'); const d = b.data || {}, name = str(d.name, 60); if (name.length < 2) bad('Type the customer’s name.'); const old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'cu')) fail('not_found', 'Account not found.');
  const id = old ? old.id : 'cu_' + rnd(4), doc = { bal: 0, ...(old || {}), t: 'cu', name, phone: str(d.phone, 20), limit: r2(num(d.limit, 0, 1e8, 0)), active: d.active !== false }; await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'ht')]); return { ok: true, id };
}
async function cuPay(env, b, w, r) {
  need(canCash(r), 'Only cashiers take payments.'); const cu = await get(env, str(b.cu, 40)); if (!cu || cu.t !== 'cu') bad('Account not found.'); const sh = await shiftNow(env, w); if (!sh && !r.mgr) bad('Open your shift before taking payments.');
  const via = Object.keys(VIA).includes(b.via) ? b.via : 'cash', amt = money(b.amt), ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, ''); if (via !== 'cash' && ref.length < (via === 'cheque' ? 3 : 6)) bad('Type the transaction code or reference.'); if (amt > r2(cu.bal || 0) + 0.004) bad('The payment is more than the balance of KES ' + (cu.bal || 0) + '.');
  const asat = await today(env), id = 'cl_' + rnd(5), s = await seq(env, 'bp'), no = 'PR-' + pad(s.n, 5), me = meOf(w);
  const j = await journal(env, 'aj_hc' + id.slice(-9), asat, no, 'Receipt ' + no + ' ' + cu.name, [dbl(VIA[via] || 'bank', amt), dbl('htRec', -amt)], id);
  try { await env.DB.batch([...(via !== 'cash' ? [mk(env, 'rf_' + ref, { t: 'rf', cl: id })] : []), ...s.stm, mk(env, id, { t: 'cl', cu: cu.id, kind: 'pay', amt, via, ref, no, shift: sh ? sh.id : '', cashier: me.id, cashierName: me.name, day: asat, at: Date.now(), posted: !!j.stm }), inc(env, cu.id, 'bal', -amt), ...(j.stm ? [j.stm] : []), bump(env, 'ht'), bump(env, 'acc')]); } catch (e) { bad('This code has already been used.'); } return { ok: true, no };
}

/* ---------- queues, summaries, reports ---------- */
async function queue(env, b, w, r) {
  const sp = await get(env, str(b.sp, 40)); if (!sp || sp.t !== 'sp') fail('not_found', 'Selling point not found.'); need(inTeam(sp, w, r), 'You are not in the team of ' + sp.name + '.');
  const ls = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='ht' AND json_extract(data,'$.t')='ol' AND json_extract(data,'$.sp')=? AND json_extract(data,'$.status') IN ('new','ready') LIMIT 500", sp.id)).sort((a, c) => a.at - c.at); return { sp, lines: ls };
}
async function mySales(env, w, r) {
  const me = w.id || 'dev', asat = await today(env), bills = (await all(env, 'od')).filter((x) => x.waiter === me && x.day === asat), ls = (await all(env, 'ol')).filter((l) => l.by === me && l.day === asat && live(l)), st = { settled: 0, pending: 0, moved: 0 };
  const odm = Object.fromEntries((await all(env, 'od')).map((o) => [o.id, o])); ls.forEach((l) => { const o = odm[l.od]; if (!o) return; if (o.status === 'settled') st.settled += l.amt; else if (o.status === 'transferred') st.moved += l.amt; else st.pending += l.amt; });
  const out = { day: asat, bills: bills.length, sales: r2(ls.reduce((a, l) => a + l.amt, 0)), settled: r2(st.settled), pending: r2(st.pending), moved: r2(st.moved) }; if (canCash(r)) { const sh = await shiftNow(env, w); if (sh) out.shift = { ...sh, ...(await shiftTotals(env, sh)) }; } return out;
}
const sum = (a, f) => r2(a.reduce((x, y) => x + f(y), 0));
async function report(env, b, w, r) {
  need(canX(r), 'Reports need the manager or a cashier supervisor.'); const asat = await today(env), from = DAY.test(String(b.from || '')) ? b.from : asat, to = DAY.test(String(b.to || '')) ? b.to : asat, mode = str(b.mode, 12) || 'summary', sp = str(b.sp, 40) || 'all', by = str(b.by, 10) || 'item';
  const ods = Object.fromEntries((await all(env, 'od')).map((o) => [o.id, o])); let ls = (await all(env, 'ol')).filter((l) => l.day >= from && l.day <= to && (sp === 'all' || l.sp === sp)); const st = (l) => { if (l.status === 'void') return 'cancelled'; const o = ods[l.od]; if (!o) return '?'; return o.status === 'settled' ? 'settled' : o.status === 'transferred' ? 'moved to account' : o.status === 'merged' ? 'merged' : 'pending'; };
  if (mode === 'detail') { const cash = {}; for (const p of (await all(env, 'bp')).filter((x) => x.status === 'ok')) cash[p.od] = p.cashierName; return { cols: ['Date', 'Time', 'Bill', 'Table', 'Centre', 'Item', '#Qty', '#Amount', 'Posted by', 'Item status', 'Bill status', 'Cashier'], rows: ls.sort((a, c) => a.at - c.at).map((l) => [l.day, new Date(l.at + 3 * 3600e3).toISOString().slice(11, 16), l.odNo, l.label, l.spName, l.name, l.qty, l.status === 'void' ? 0 : l.amt, l.byName, l.status, st(l), cash[l.od] || '']) }; }
  const key = (l) => (by === 'waiter' ? l.byName : by === 'day' ? l.day : by === 'centre' ? l.spName : l.name + (sp === 'all' ? ' (' + l.spName + ')' : '')), m = {};
  ls.forEach((l) => { const k = key(l), x = m[k] = m[k] || { q: 0, a: 0, s: 0, p: 0, t: 0, v: 0 }; if (l.status === 'void') { x.v += l.amt; return; } x.q += l.qty; x.a += l.amt; const s2 = st(l); if (s2 === 'settled') x.s += l.amt; else if (s2 === 'moved to account') x.t += l.amt; else x.p += l.amt; });
  const R = Object.keys(m).sort().map((k) => [k, m[k].q, r2(m[k].a), r2(m[k].s), r2(m[k].t), r2(m[k].p), r2(m[k].v)]); R.push(['Total', sum(R, (x) => x[1]), sum(R, (x) => x[2]), sum(R, (x) => x[3]), sum(R, (x) => x[4]), sum(R, (x) => x[5]), sum(R, (x) => x[6])]);
  return { cols: [by === 'waiter' ? 'Waiter' : by === 'day' ? 'Date' : by === 'centre' ? 'Selling point' : 'Item', '#Quantity', '#Sold', '#Settled', '#Moved to account', '#Pending', '#Cancelled'], rows: R };
}
async function cashierReport(env, b, w, r) {
  need(canX(r), 'Reports need the manager or a cashier supervisor.'); const asat = await today(env), from = DAY.test(String(b.from || '')) ? b.from : asat, to = DAY.test(String(b.to || '')) ? b.to : asat; const shs = (await all(env, 'cs')).filter((s) => s.day >= from && s.day <= to).sort((a, c) => a.openAt - c.openAt), R = [];
  for (const s of shs) { const t = s.status === 'closed' ? { by: s.totals || {}, total: s.total, expected: s.expected } : await shiftTotals(env, s); R.push([s.day, s.no, s.cashierName, s.float, t.by.cash || 0, t.by.mpesa || 0, t.by.card || 0, t.by.cheque || 0, t.by.bank || 0, t.total || 0, t.expected, s.status === 'closed' ? s.counted : '', s.status === 'closed' ? s.diff : '', s.status]); }
  return { cols: ['Date', 'Shift', 'Cashier', '#Float', '#Cash', '#M-Pesa', '#Card', '#Cheque', '#Bank', '#Total received', '#Cash expected', '#Cash counted', '#Difference', 'Status'], rows: R };
}
function parseSms(text) {
  const t = String(text || '').replace(/\s+/g, ' '), out = {}; const ref = t.match(/\b([A-Z]{2,3}[A-Z0-9]{7,9})\b/); if (ref && /\d/.test(ref[1])) out.ref = ref[1];
  const amt = t.match(/(?:Ksh\.?|KES|KSH)\s*([\d,]+(?:\.\d{1,2})?)/i); if (amt) out.amt = r2(parseFloat(amt[1].replace(/,/g, ''))); const nm = t.match(/(?:from|by)\s+([A-Za-z][A-Za-z .'-]{2,40}?)(?:\s+(?:\+?254|0)[17]\d{8}|\s+on\s|\s+at\s|\.|$)/i); if (nm) out.name = nm[1].trim(); return out;
}

/* ---------- route ---------- */
export async function posRoute(req, env, act, b, w) {
  const r = posRights(w), anyPos = r.mgr || r.wt || r.cs || r.sp || hasRight(w, 'hotelfd'); if (!anyPos) fail('permission_denied', 'You have no hotel rights.');
  switch (act) {
    case 'pos-menu': { need(canWait(r) || r.cs, 'Not allowed.'); const [sps, items] = await Promise.all([spList(env), all(env, 'sv')]); return J({ sps: sps.filter((s) => s.active !== false), items: items.filter((i) => i.active !== false && i.sp).sort((a, c) => a.name.localeCompare(c.name)) }); }
    case 'sp-list': return J({ sps: await spList(env) });
    case 'sp-save': return J(await spSave(env, b, r));
    case 'sp-seed': return J(await spSeed(env, r));
    case 'pos-bill-new': return J(await billNew(env, b, w, r));
    case 'pos-lines-add': return J(await linesAdd(env, b, w, r));
    case 'pos-line': return J(await lineAct(env, b, w, r));
    case 'pos-bill': return J(await billView(env, b.id, w, r));
    case 'pos-bills': return J(await billsList(env, b, w, r));
    case 'pos-pay': return J(await pay(env, b, w, r));
    case 'pos-pay-void': return J(await payVoid(env, b, w, r));
    case 'pos-merge': return J(await merge(env, b, w, r));
    case 'pos-split': return J(await split(env, b, w, r));
    case 'pos-transfer': return J(await transfer(env, b, w, r));
    case 'pos-inhouse': { need(canX(r), 'Not allowed.'); return J({ guests: (await all(env, 'bk')).filter((x) => x.status === 'in').sort((a, c) => (a.roomNo || '').localeCompare(c.roomNo || '')).map((x) => ({ id: x.id, room: x.roomNo, name: x.guest.name })) }); }
    case 'pos-queue': return J(await queue(env, b, w, r));
    case 'pos-my': return J(await mySales(env, w, r));
    case 'pos-sms': { need(canCash(r), 'Not allowed.'); const p = parseSms(b.text); return J({ parsed: p, duplicate: p.ref ? !!(await getDoc(env, 'ht/rf_' + p.ref)) : false }); }
    case 'shift-now': { need(canCash(r), 'Not allowed.'); const sh = await shiftNow(env, w); return J({ shift: sh ? { ...sh, ...(await shiftTotals(env, sh)) } : null }); }
    case 'shift-open': return J(await shiftOpen(env, b, w, r));
    case 'shift-close': return J(await shiftClose(env, b, w, r));
    case 'cu-list': { need(canCash(r) || r.mgr, 'Not allowed.'); return J({ list: (await all(env, 'cu')).sort((a, c) => a.name.localeCompare(c.name)) }); }
    case 'cu-save': return J(await cuSave(env, b, w, r));
    case 'cu-pay': return J(await cuPay(env, b, w, r));
    case 'cu-statement': { need(canX(r) || r.cs, 'Not allowed.'); const cu = await get(env, str(b.cu, 40)); if (!cu || cu.t !== 'cu') fail('not_found', 'Account not found.'); const l = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='ht' AND json_extract(data,'$.t')='cl' AND json_extract(data,'$.cu')=? LIMIT 3000", cu.id)).sort((a, c) => a.at - c.at); return J({ cu, ledger: l }); }
    case 'pos-report': return J(await report(env, b, w, r));
    case 'pos-cashier-report': return J(await cashierReport(env, b, w, r));
    default: fail('not_found', 'Unknown action.');
  }
}
