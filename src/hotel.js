// Hospitality (hotel, lodge, guest house): room types and rooms, bookings (online request, phone or walk-in), check-in and check-out,
// guest bills with room, food, drink, laundry and other charges, payments and refunds, housekeeping, reports, Accounts postings.
// Rules the server enforces:
//  - a room can be held by one booking for a given night (one marker per room per night; a clash aborts the whole save)
//  - a type booked without a room still cannot be oversold: free rooms of that type are counted first
//  - check-in needs the guest's ID or passport, an assigned room that is clean (the manager can override), and books the room nights to the bill
//  - check-out needs the bill settled; a credit is refunded first; only the manager can leave an amount owing
//  - M-Pesa and bank codes are used once; charges and payments can only be reversed by the manager, with a reason, and post reversing journals
//  - online guests only send a request; staff confirm it and give a room
import { J, fail, hasRight, hasMod, needMod, getDoc, putStmt, bump, rnd, throttle } from './lib.js';
import { localDate } from './kiosk-logic.js';
import { r2 } from './chcalc.js';
import { posRoute, posRights } from './hotelpos.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const need = (ok, m) => { if (!ok) fail('permission_denied', m || 'Your role does not allow this.'); };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isMgr = (w) => hasRight(w, 'hotel');
const isDesk = (w) => hasRight(w, 'hotel') || hasRight(w, 'hotelfd');
const nameOf = (w) => (w && w.staff && w.staff.name) || (w && w.dev ? 'Developer' : (w && w.sys) || 'User');
const get = async (env, id) => { const d = await getDoc(env, 'ht/' + id); return d ? { ...d, id } : d; };
const mk = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, 'ht/' + id, 'ht', id, JSON.stringify(data), Date.now());
const put = (env, id, d) => { const { id: _x, ...rest } = d; return putStmt(env, 'ht', id, rest); };
const del = (env, id) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'ht/' + id);
const inc = (env, id, field, delta) => env.DB.prepare("UPDATE docs SET data=json_set(data,'$." + field + "',round(COALESCE(json_extract(data,'$." + field + "'),0)+?,2)),ver=ver+1,upd=? WHERE tn=? AND path=?").bind(delta, Date.now(), env.T, 'ht/' + id);
const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const all = (env, t) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='ht' AND json_extract(data,'$.t')=? LIMIT 50000", t);
const byBk = (env, t, bk) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='ht' AND json_extract(data,'$.t')=? AND json_extract(data,'$.bk')=? LIMIT 5000", t, bk);
const today = async (env) => { const off = ((await getDoc(env, 'settings/main')) || {}).tzOffset; return localDate(Date.now(), off == null ? 180 : +off); };
const money = (v, max) => { const n = r2(Number(v)); return Number.isFinite(n) && n > 0 && n <= (max || 100000000) ? n : bad('Enter a valid amount.'); };
const num = (v, lo, hi, d) => { if (v === '' || v == null) return d; const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : d; };
const phone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1); else if (/^[17]\d{8}$/.test(d)) d = '254' + d; return /^254[17]\d{8}$/.test(d) ? d : ''; };
const pad = (n, w) => String(n).padStart(w, '0');
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const nights = (ci, co) => { const o = []; for (let d = ci; d < co; d = addDays(d, 1)) o.push(d); return o; };
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20);

/* ---------- setup ---------- */
export const DEF = { name: '', address: '', phone: '', email: '', till: '', tillName: 'Payment till', checkIn: '14:00', checkOut: '10:00', vatRate: 16, online: true, maxNights: 60, policy: 'Check-in from 14:00 and check-out by 10:00. A valid ID or passport is needed at check-in. Cancellations: please contact us before arrival.', footer: 'Thank you for staying with us' };
const cfgOf = async (env) => ({ ...DEF, ...((await getDoc(env, 'ht/cfg')) || {}) });
function cfgClean(d, old) {
  return { ...old, t: 'cfg', name: str(d.name, 80), address: str(d.address, 120), phone: str(d.phone, 30), email: str(d.email, 80), till: String(d.till || '').replace(/\D/g, '').slice(0, 12), tillName: str(d.tillName, 40) || 'Payment till', checkIn: str(d.checkIn, 5) || '14:00', checkOut: str(d.checkOut, 5) || '10:00', vatRate: num(d.vatRate, 0, 30, 16), online: d.online !== false, maxNights: Math.round(num(d.maxNights, 1, 365, 60)), policy: str(d.policy, 800), footer: str(d.footer, 120) };
}
async function seq(env, key, off) { const q = (await getDoc(env, 'ht/sq_' + key)) || { n: 0 }, n = (q.n || 0) + 1 + (off || 0); return { n, stm: [mk(env, 'n_' + key + '_' + n, { t: 'mn' }), putStmt(env, 'ht', 'sq_' + key, { t: 'sq', n })] }; }

/* ---------- Accounts ---------- */
async function journal(env, jid, date, no, desc, lines, src) {
  const acc = (await getDoc(env, 'acc/cfg')) || {}, M = acc.map || {};
  if (acc.post && acc.post.hotel === false) return { reason: 'Posting to Accounts is switched off.' };
  const L = lines.filter((l) => Math.abs(l.amt) > 0.004).map((l) => ({ acc: M[l.k], dr: l.amt > 0 ? r2(l.amt) : 0, cr: l.amt < 0 ? r2(-l.amt) : 0, k: l.k }));
  if (!L.length) return { none: true };
  const miss = L.find((l) => !l.acc); if (miss) return { reason: 'The Accounts mapping for “' + miss.k + '” is not set.' };
  if (acc.lock && date <= acc.lock) return { reason: 'The books are closed up to ' + acc.lock + '.' };
  const dr = r2(L.reduce((a, l) => a + l.dr, 0)), cr = r2(L.reduce((a, l) => a + l.cr, 0)); if (Math.abs(dr - cr) > 0.005) return { reason: 'The journal does not balance (' + dr + ' against ' + cr + ').' };
  return { stm: putStmt(env, 'acc', jid, { t: 'aj', date, no, desc, lines: L.map((l) => ({ acc: l.acc, dr: l.dr, cr: l.cr })), auto: 'hotel', src, at: Date.now(), by: 'Hotel' }) };
}
const dbl = (k, a) => ({ k, amt: a });
const INC = { room: 'htRoom', food: 'htFood', drink: 'htFood', laundry: 'htOther', service: 'htOther', other: 'htOther' };
const VIA = { cash: 'cash', mpesa: 'mpesa', card: 'bank', bank: 'bank', cheque: 'bank' };
const vatOf = (amt, rate) => (rate > 0 ? r2(amt * rate / (100 + rate)) : 0);
const chLines = (c, s) => [dbl('htRec', s * c.amt), dbl(INC[c.kind] || 'htOther', -s * r2(c.amt - c.vat)), dbl('htVat', -s * c.vat)];
const pyLines = (p, s) => p.kind === 'refund' ? [dbl('htRec', s * p.amt), dbl(VIA[p.via] || 'bank', -s * p.amt)] : [dbl(VIA[p.via] || 'bank', s * p.amt), dbl('htRec', -s * p.amt)];
const jid = (id, tag) => 'aj_ht' + (tag || '') + id.slice(-9);

/* ---------- availability ---------- */
const live = (b) => b.status === 'confirmed' || b.status === 'in';
const overlaps = (b, ci, co) => b.checkIn < co && b.checkOut > ci;
async function freeRooms(env, ci, co, typeId, skipBk) {
  const rooms = (await all(env, 'rm')).filter((r) => r.hk !== 'oos' && (!typeId || r.type === typeId)), bks = (await all(env, 'bk')).filter((b) => live(b) && b.id !== skipBk && overlaps(b, ci, co));
  const busy = new Set(bks.filter((b) => b.room).map((b) => b.room)), free = rooms.filter((r) => !busy.has(r.id)), pending = bks.filter((b) => !b.room && (!typeId || b.type === typeId)).length;
  return { free, spare: free.length - pending, total: rooms.length };
}
function dates(b, cfg, asat) {
  const ci = DAY.test(String(b.checkIn || '')) ? b.checkIn : '', co = DAY.test(String(b.checkOut || '')) ? b.checkOut : ''; if (!ci || !co) bad('Choose the arrival and departure dates.');
  if (co <= ci) bad('The departure date must be after the arrival date.'); if (nights(ci, co).length > cfg.maxNights) bad('The stay is longer than ' + cfg.maxNights + ' nights.');
  if (asat && ci < addDays(asat, -1)) bad('The arrival date has passed.'); return { ci, co };
}

/* ---------- charges and payments ---------- */
async function chargeStm(env, cfg, bk, o) {
  const id = 'ch_' + rnd(5), amt = r2(o.amt), doc = { t: 'ch', bk: bk.id, bkNo: bk.no, guest: bk.guest.name, room: bk.roomNo || '', day: o.day, kind: INC[o.kind] ? o.kind : 'other', desc: str(o.desc, 120), qty: o.qty || 1, unit: o.unit == null ? amt : o.unit, amt, vat: vatOf(amt, cfg.vatRate), status: 'ok', at: Date.now(), by: o.by || '', ...(o.extra || {}) };
  const j = await journal(env, jid(id), o.day, bk.no, 'Hotel charge ' + bk.no + ' ' + doc.desc, chLines(doc, 1), id); doc.posted = !!j.stm || !!j.none; if (j.reason) doc.unposted = j.reason;
  return { id, doc, stm: [mk(env, id, doc), inc(env, bk.id, 'chg', amt), ...(j.stm ? [j.stm] : [])] };
}
async function addCharge(env, b, w) {
  need(isDesk(w), 'Not allowed.'); const cfg = await cfgOf(env), bk = await get(env, str(b.bk, 40)); if (!bk || bk.t !== 'bk') fail('not_found', 'Booking not found.'); if (bk.status !== 'in') bad('Charges can only be added to a guest who is in the hotel.');
  const asat = await today(env); let desc = str(b.desc, 120), amt, qty = Math.round(num(b.qty, 1, 1000, 1)), kind = b.kind, extra = {};
  if (b.item) { const s = await get(env, str(b.item, 40)); if (!s || s.t !== 'sv' || s.active === false) bad('That item is not on the price list.'); desc = s.name; kind = s.kind; amt = r2(s.price * qty); extra = { item: s.id, meal: s.meal || '', split: await splitOf(env, s, amt) }; } else { if (desc.length < 2) bad('Describe the charge.'); amt = money(b.amt); if (!INC[kind] || kind === 'room') bad('Choose the kind of charge.'); if (qty > 1) amt = r2(amt * qty); }
  const c = await chargeStm(env, cfg, bk, { day: asat, kind, desc: qty > 1 ? qty + ' x ' + desc : desc, qty, unit: r2(amt / qty), amt, by: nameOf(w), extra }); await env.DB.batch([...c.stm, bump(env, 'ht'), bump(env, 'acc')]); return { ok: true, id: c.id };
}
async function chargeVoid(env, b, w) {
  need(isMgr(w), 'Only the manager removes a charge.'); const c = await get(env, str(b.id, 40)); if (!c || c.t !== 'ch' || c.status === 'void') bad('Charge not found.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.');
  const st = [put(env, c.id, { ...c, status: 'void', voidWhy: why, voidBy: nameOf(w) }), inc(env, c.bk, 'chg', -c.amt)];
  if (c.posted) { const j = await journal(env, jid(c.id, 'r'), await today(env), c.bkNo, 'Reversal of charge ' + c.desc, chLines(c, -1), c.id); if (j.stm) st.push(j.stm); }
  await env.DB.batch([...st, bump(env, 'ht'), bump(env, 'acc')]); return { ok: true };
}
async function receive(env, b, w, kind) {
  need(isDesk(w), 'Not allowed.'); const bk = await get(env, str(b.bk, 40)); if (!bk || bk.t !== 'bk') fail('not_found', 'Booking not found.'); if (['cancelled', 'requested'].includes(bk.status)) bad('This booking is not confirmed.');
  const amt = money(b.amt), via = Object.keys(VIA).includes(b.via) ? b.via : 'cash', ref = str(b.ref, 40).toUpperCase().replace(/\s+/g, ''); if (via !== 'cash' && ref.length < (via === 'cheque' ? 3 : 6)) bad('Type the transaction code or reference.');
  if (kind === 'refund') { need(isMgr(w), 'Only the manager gives a refund.'); if (amt > r2((bk.paid || 0) - (bk.chg || 0)) + 0.004) bad('The refund is more than the guest has overpaid.'); }
  const asat = await today(env), day = DAY.test(String(b.day || '')) && b.day <= asat ? b.day : asat, s = await seq(env, 'py'), id = 'py_' + rnd(5), no = (kind === 'refund' ? 'RF-' : 'RC-') + pad(s.n, 5);
  const doc = { t: 'py', no, bk: bk.id, bkNo: bk.no, guest: bk.guest.name, kind: kind || 'pay', amt, via, ref, day, note: str(b.note, 120), at: Date.now(), by: nameOf(w), status: 'ok' };
  const j = await journal(env, jid(id), day, no, (kind === 'refund' ? 'Refund ' : 'Receipt ') + no + ' ' + bk.guest.name, pyLines(doc, 1), id); doc.posted = !!j.stm; if (j.reason) doc.unposted = j.reason;
  const st = []; if (via !== 'cash') st.push(mk(env, 'rf_' + ref, { t: 'rf', py: id })); st.push(...s.stm, mk(env, id, doc), inc(env, bk.id, 'paid', kind === 'refund' ? -amt : amt)); if (j.stm) st.push(j.stm); st.push(bump(env, 'ht'), bump(env, 'acc'));
  try { await env.DB.batch(st); } catch (e) { bad('This code or reference has already been used, or another receipt was saved at the same moment. Try again.'); } return { id, ...doc };
}
async function payVoid(env, b, w) {
  need(isMgr(w), 'Only the manager reverses a payment.'); const p = await get(env, str(b.id, 40)); if (!p || p.t !== 'py' || p.status === 'void') bad('Payment not found.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.');
  const st = [put(env, p.id, { ...p, status: 'void', voidWhy: why, voidBy: nameOf(w) }), inc(env, p.bk, 'paid', p.kind === 'refund' ? p.amt : -p.amt)]; if (p.via !== 'cash' && p.ref) st.push(del(env, 'rf_' + p.ref));
  if (p.posted) { const j = await journal(env, jid(p.id, 'r'), await today(env), p.no, 'Reversal of ' + p.no, pyLines(p, -1), p.id); if (j.stm) st.push(j.stm); }
  await env.DB.batch([...st, bump(env, 'ht'), bump(env, 'acc')]); return { ok: true };
}
async function repost(env, w) {
  need(isMgr(w), 'Only the manager posts to Accounts.'); const st = []; let n = 0, left = 0;
  for (const c of (await all(env, 'ch')).filter((x) => x.status === 'ok' && !x.posted)) { const j = await journal(env, jid(c.id), c.day, c.bkNo, 'Hotel charge ' + c.bkNo + ' ' + c.desc, chLines(c, 1), c.id); if (j.stm) { st.push(j.stm, put(env, c.id, (({ unposted, ...r }) => ({ ...r, posted: true }))(c))); n++; } else left++; }
  for (const p of (await all(env, 'py')).filter((x) => x.status === 'ok' && !x.posted)) { const j = await journal(env, jid(p.id), p.day, p.no, 'Receipt ' + p.no, pyLines(p, 1), p.id); if (j.stm) { st.push(j.stm, put(env, p.id, (({ unposted, ...r }) => ({ ...r, posted: true }))(p))); n++; } else left++; }
  if (st.length) await env.DB.batch([...st, bump(env, 'ht'), bump(env, 'acc')]); return { ok: true, posted: n, left };
}

/* ---------- room types, rooms, price list ---------- */
async function typeSave(env, b, w) {
  need(isMgr(w), 'Only the manager changes room types.'); const d = b.data || {}, name = str(d.name, 40); if (name.length < 2) bad('Name the room type.'); const rate = r2(num(d.rate, 0, 1e7, 0)); if (!(rate > 0)) bad('Type the rate per night.');
  const old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'rtp')) fail('not_found', 'Room type not found.'); const id = old ? old.id : 'rtp_' + rnd(4);
  const doc = { ...(old || {}), t: 'rtp', name, rate, weekend: r2(num(d.weekend, 0, 1e7, 0)), people: Math.round(num(d.people, 1, 20, 2)), desc: str(d.desc, 200), listed: d.listed !== false };
  await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'ht')]); return { ok: true, id };
}
async function roomSave(env, b, w) {
  need(isMgr(w), 'Only the manager changes rooms.'); const d = b.data || {}, no = str(d.no, 20).toUpperCase().replace(/\s+/g, ''); if (!/^[A-Z0-9\-\/]{1,20}$/.test(no)) bad('Give the room a number like 101 (letters, numbers, - or /).');
  const type = await get(env, str(d.type, 40)); if (!type || type.t !== 'rtp') bad('Choose the room type.'); const old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'rm')) fail('not_found', 'Room not found.');
  const id = old ? old.id : 'rm_' + rnd(4), doc = { ...(old || { hk: 'clean', cur: '' }), t: 'rm', no, type: type.id, typeName: type.name, floor: str(d.floor, 20) || 'Ground', note: str(d.note, 120) };
  const st = []; if (old && old.no !== no) st.push(del(env, 'rn_' + old.no)); if (!old || old.no !== no) st.push(mk(env, 'rn_' + no, { t: 'm', r: id })); st.push(old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'ht'));
  try { await env.DB.batch(st); } catch (e) { bad('Room number ' + no + ' already exists.'); } return { ok: true, id };
}
async function roomImport(env, b, w) {
  need(isMgr(w), 'Only the manager adds rooms.'); const list = (Array.isArray(b.list) ? b.list : []).slice(0, 300); if (!list.length) bad('Nothing to import.'); const types = await all(env, 'rtp'), st = [], seen = new Set();
  for (const d of list) { const no = str(d.no, 20).toUpperCase().replace(/\s+/g, ''); if (!/^[A-Z0-9\-\/]{1,20}$/.test(no)) bad('Room number “' + str(d.no, 20) + '” is not valid.'); if (seen.has(no)) bad('Room ' + no + ' appears twice.'); seen.add(no);
    const ty = types.find((t) => t.name.toLowerCase() === str(d.type, 40).toLowerCase()); if (!ty) bad('Room ' + no + ': the room type “' + str(d.type, 40) + '” does not exist. Add the type first.'); const id = 'rm_' + rnd(4);
    st.push(mk(env, 'rn_' + no, { t: 'm', r: id }), mk(env, id, { t: 'rm', no, type: ty.id, typeName: ty.name, floor: str(d.floor, 20) || 'Ground', hk: 'clean', cur: '', note: '' })); }
  st.push(bump(env, 'ht')); try { await env.DB.batch(st); } catch (e) { bad('One of the room numbers already exists.'); } return { ok: true, n: list.length };
}
async function housekeeping(env, b, w) {
  need(isDesk(w), 'Not allowed.'); const r = await get(env, str(b.id, 40)); if (!r || r.t !== 'rm') fail('not_found', 'Room not found.'); const hk = ['clean', 'dirty', 'inspect', 'oos'].includes(b.hk) ? b.hk : bad('Unknown status.');
  if (hk === 'oos' || r.hk === 'oos') need(isMgr(w), 'Only the manager takes a room out of service or puts it back.'); if (r.cur && hk === 'oos') bad('A guest is in this room.');
  await env.DB.batch([put(env, r.id, { ...r, hk, hkNote: str(b.note, 100), hkAt: Date.now() }), bump(env, 'ht')]); return { ok: true };
}
const MEALS = ['breakfast', 'lunch', 'dinner', 'buffet', 'snack'];
// Share an amount among selling points or departments by percentage (the last one takes the rounding); an item with no shares goes whole to its own selling point.
async function splitOf(env, sv, amt) {
  const sh = Array.isArray(sv.split) && sv.split.length ? sv.split : (sv.sp ? [{ sp: sv.sp, pct: 100 }] : []), out = []; let left = r2(amt);
  for (let i = 0; i < sh.length; i++) { const x = await get(env, sh[i].sp), a = i === sh.length - 1 ? left : r2(amt * sh[i].pct / 100); left = r2(left - a); out.push({ sp: sh[i].sp, name: x ? x.name : '', pct: sh[i].pct, amt: a }); }
  return out;
}
async function svSave(env, b, w) {
  need(isMgr(w), 'Only the manager changes the price list.'); const d = b.data || {}, name = str(d.name, 60); if (name.length < 2) bad('Name the item.'); const open = !!d.open, price = r2(num(d.price, 0, 1e7, 0)); if (!open && !(price > 0)) bad('Type the price.'); const kind = ['food', 'drink', 'laundry', 'service', 'other'].includes(d.kind) ? d.kind : 'other';
  let sp = str(d.sp, 40); if (sp) { const x = await get(env, sp); if (!x || x.t !== 'sp') bad('Choose a selling point from the list.'); }
  const meal = MEALS.includes(d.meal) && (kind === 'food' || kind === 'drink') ? d.meal : ''; const split = [];
  for (const x of (Array.isArray(d.split) ? d.split : []).slice(0, 6)) { const p = r2(num(x.pct, 0, 100, 0)); if (!str(x.sp, 40) || !(p > 0)) continue; const c = await get(env, str(x.sp, 40)); if (!c || c.t !== 'sp') bad('Choose the departments from the selling point list.'); if (split.some((y) => y.sp === c.id)) bad('A department is listed twice.'); split.push({ sp: c.id, pct: p }); }
  if (split.length && Math.abs(split.reduce((a, x) => a + x.pct, 0) - 100) > 0.05) bad('The shares must add up to 100%.');
  const old = b.id ? await get(env, str(b.id, 40)) : null; const id = old ? old.id : 'sv_' + rnd(4), doc = { ...(old || {}), t: 'sv', name, price, kind, sp, open, meal, split, active: d.active !== false };
  await env.DB.batch([old ? put(env, id, doc) : mk(env, id, doc), bump(env, 'ht')]); return { ok: true, id };
}

/* ---------- bookings ---------- */
function guestClean(g, needId) {
  g = g || {}; const name = str(g.name, 80); if (name.length < 2) bad('Type the guest’s full name.'); const ph = phone(g.phone); if (!ph) bad('Type a valid mobile number, like 0712345678.'); const idNo = str(g.idNo, 20).toUpperCase(); if (needId && idNo.length < 5) bad('Type the national ID or passport number.');
  return { name, phone: ph, idNo, email: str(g.email, 80), nation: str(g.nation, 40), address: str(g.address, 120) };
}
const rateFor = (type, ci) => { const wd = new Date(ci + 'T00:00:00Z').getUTCDay(); return (type.weekend > 0 && (wd === 5 || wd === 6)) ? type.weekend : type.rate; };
async function markStm(env, room, list, bkId) { return list.map((d) => mk(env, 'oc_' + room.id.slice(3) + '_' + d, { t: 'm', bk: bkId })); }
async function bookStaff(env, b, w) {
  need(isDesk(w), 'Not allowed.'); const cfg = await cfgOf(env), asat = await today(env), d = b.data || {}, { ci, co } = dates(d, cfg, asat), type = await get(env, str(d.type, 40)); if (!type || type.t !== 'rtp') bad('Choose the room type.');
  const g = guestClean(d.guest, false), adults = Math.round(num(d.adults, 1, 20, 1)); let room = null; const list = nights(ci, co);
  if (d.room) { room = await get(env, str(d.room, 40)); if (!room || room.t !== 'rm' || room.type !== type.id) bad('That room is not of the chosen type.'); if (room.hk === 'oos') bad('Room ' + room.no + ' is out of service.'); }
  const fr = await freeRooms(env, ci, co, type.id); if (room ? !fr.free.some((r) => r.id === room.id) : fr.spare <= 0) bad(room ? 'Room ' + room.no + ' is taken on some of those nights.' : 'No ' + type.name + ' room is free for those dates.');
  const rate = d.rate !== '' && d.rate != null && isMgr(w) ? r2(num(d.rate, 0, 1e7, rateFor(type, ci))) : rateFor(type, ci); if (d.rate !== '' && d.rate != null && !isMgr(w) && r2(num(d.rate, 0, 1e7, rate)) !== rate) need(false, 'Only the manager changes the rate.');
  const s = await seq(env, 'bk'), id = 'bk_' + rnd(5), no = 'BK-' + pad(s.n, 5);
  const doc = { t: 'bk', no, guest: g, guestPhone: g.phone, type: type.id, typeName: type.name, room: room ? room.id : '', roomNo: room ? room.no : '', checkIn: ci, checkOut: co, nights: list.length, adults, rate, status: 'confirmed', src: str(d.src, 12) || 'walk-in', note: str(d.note, 200), chg: 0, paid: 0, at: Date.now(), by: nameOf(w) };
  const st = [...s.stm, mk(env, id, doc), ...(room ? await markStm(env, room, list, id) : []), bump(env, 'ht')];
  try { await env.DB.batch(st); } catch (e) { bad('The room was taken at the same moment. Choose another.'); } return { ok: true, id, no };
}
async function bookOnline(env, req, b) {
  const cfg = await cfgOf(env); if (!cfg.online) fail('permission_denied', 'Online booking is closed at the moment. Please call us.');
  const ip = req.headers.get('cf-connecting-ip') || 'local'; await throttle(env, 'hb|' + ip, false); const asat = await today(env), { ci, co } = dates(b, cfg, asat), type = await get(env, str(b.type, 40)); if (!type || type.t !== 'rtp' || type.listed === false) bad('Choose a room type.');
  const g = guestClean({ name: b.name, phone: b.phone, email: b.email }, false); if (!b.consent) bad('Please tick the box to allow us to keep your details for this booking.');
  const fr = await freeRooms(env, ci, co, type.id); if (fr.spare <= 0) bad('Sorry, no ' + type.name + ' is free for those dates. Try other dates.');
  const dup = (await all(env, 'bk')).find((x) => x.guestPhone === g.phone && x.status === 'requested' && x.checkIn === ci && Date.now() - x.at < 86400000); if (dup) bad('We already have your request (reference ' + dup.no + '). We will contact you.');
  const s = await seq(env, 'bk'), id = 'bk_' + rnd(5), no = 'BK-' + pad(s.n, 5); await throttle(env, 'hb|' + ip, true);
  await env.DB.batch([...s.stm, mk(env, id, { t: 'bk', no, guest: g, guestPhone: g.phone, type: type.id, typeName: type.name, room: '', roomNo: '', checkIn: ci, checkOut: co, nights: nights(ci, co).length, adults: Math.round(num(b.adults, 1, 20, 1)), rate: rateFor(type, ci), status: 'requested', src: 'online', note: str(b.note, 200), chg: 0, paid: 0, at: Date.now(), by: 'Guest' }), bump(env, 'ht')]);
  return { ok: true, ref: no, phone: cfg.phone };
}
async function assign(env, bk, room, w, fromDay) {
  // gives (or moves) the booking to a room; markers are held for the nights from fromDay
  const list = nights(fromDay > bk.checkIn ? fromDay : bk.checkIn, bk.checkOut); if (room.type !== bk.type && !isMgr(w)) need(false, 'Only the manager puts a guest in a different room type.'); if (room.hk === 'oos') bad('Room ' + room.no + ' is out of service.');
  const fr = await freeRooms(env, bk.checkIn, bk.checkOut, '', bk.id); if (!fr.free.some((r) => r.id === room.id)) bad('Room ' + room.no + ' is taken on some of those nights.');
  const st = []; if (bk.room) for (const d of list) st.push(del(env, 'oc_' + bk.room.slice(3) + '_' + d)); st.push(...(await markStm(env, room, list, bk.id)));
  return st;
}
async function bkAct(env, b, w) {
  need(isDesk(w), 'Not allowed.'); const cfg = await cfgOf(env), bk = await get(env, str(b.id, 40)); if (!bk || bk.t !== 'bk') fail('not_found', 'Booking not found.'); const act = str(b.what, 14), asat = await today(env);
  if (act === 'confirm') {
    if (bk.status !== 'requested') bad('This booking is already confirmed.'); const room = b.room ? await get(env, str(b.room, 40)) : null; if (b.room && (!room || room.t !== 'rm')) bad('Room not found.'); const fr = await freeRooms(env, bk.checkIn, bk.checkOut, bk.type, bk.id);
    if (!room && fr.spare <= 0) bad('No room of this type is free for those dates.'); const st = room ? await assign(env, bk, room, w, bk.checkIn) : [];
    await env.DB.batch([...st, put(env, bk.id, { ...bk, status: 'confirmed', room: room ? room.id : '', roomNo: room ? room.no : '', confirmedBy: nameOf(w) }), bump(env, 'ht')]).catch(() => bad('The room was taken at the same moment. Choose another.')); return { ok: true };
  }
  if (act === 'assign') {
    if (!['confirmed', 'in'].includes(bk.status)) bad('Only a confirmed booking or an in-house guest can be given a room.'); const room = await get(env, str(b.room, 40)); if (!room || room.t !== 'rm') bad('Choose the room.'); if (room.id === bk.room) bad('The guest is already in this room.');
    if (bk.status === 'in' && (room.cur || room.hk !== 'clean') && !isMgr(w)) bad('Room ' + room.no + ' is not clean and free.'); const from = bk.status === 'in' ? asat : bk.checkIn, st = await assign(env, bk, room, w, from);
    const nb = { ...bk, room: room.id, roomNo: room.no, type: room.type, typeName: room.typeName }; const ex = [put(env, bk.id, nb)];
    if (bk.status === 'in') { const old = await get(env, bk.room); ex.push(put(env, room.id, { ...room, cur: bk.id }), ...(old ? [put(env, old.id, { ...old, cur: '', hk: 'dirty' })] : [])); }
    await env.DB.batch([...st, ...ex, bump(env, 'ht')]).catch(() => bad('The room was taken at the same moment. Choose another.')); return { ok: true };
  }
  if (act === 'checkin') {
    if (bk.status !== 'confirmed') bad('Only a confirmed booking can be checked in.'); if (!bk.room) bad('Give the guest a room first.'); if (bk.checkIn > asat) bad('The arrival date is ' + bk.checkIn + '. Change the dates first.');
    const g = b.guest ? guestClean({ ...bk.guest, ...b.guest }, true) : guestClean(bk.guest, true), room = await get(env, bk.room); if (room.cur) bad('Room ' + room.no + ' is still occupied by another guest.'); if (room.hk === 'oos') bad('Room ' + room.no + ' is out of service.');
    if (room.hk !== 'clean' && !(isMgr(w) && b.force)) bad('Room ' + room.no + ' is ' + (room.hk === 'dirty' ? 'not cleaned yet' : room.hk === 'inspect' ? 'waiting for inspection' : room.hk) + '. Clean it first' + (isMgr(w) ? ', or tick “check in anyway”.' : '.'));
    const n = nights(bk.checkIn, bk.checkOut).length, total = r2(bk.rate * n), c = await chargeStm(env, cfg, { ...bk, guest: g, roomNo: room.no }, { day: asat, kind: 'room', desc: 'Room ' + room.no + ' ' + n + ' night(s) at ' + bk.rate + ' (' + bk.checkIn + ' to ' + bk.checkOut + ')', qty: n, unit: bk.rate, amt: total, by: nameOf(w) });
    await env.DB.batch([put(env, bk.id, { ...bk, guest: g, status: 'in', inAt: Date.now(), inDay: asat }), put(env, room.id, { ...room, cur: bk.id }), ...c.stm, bump(env, 'ht'), bump(env, 'acc')]); return { ok: true };
  }
  if (act === 'dates') {
    if (!['confirmed', 'in'].includes(bk.status)) bad('This booking cannot be changed.'); const co = DAY.test(String(b.checkOut || '')) ? b.checkOut : ''; let ci = bk.checkIn; if (bk.status === 'confirmed' && DAY.test(String(b.checkIn || ''))) ci = b.checkIn;
    if (!co || co <= ci || co <= (bk.status === 'in' ? asat : ci)) bad('Check the dates.'); if (nights(ci, co).length > cfg.maxNights) bad('The stay is longer than ' + cfg.maxNights + ' nights.'); if (ci === bk.checkIn && co === bk.checkOut) bad('The dates did not change.');
    if (bk.status === 'in' && co < bk.checkOut) need(isMgr(w), 'Only the manager shortens a stay that is already billed.');
    const oldN = nights(bk.checkIn, bk.checkOut), newN = nights(ci, co), st = [], fr = await freeRooms(env, ci, co, bk.type, bk.id);
    if (bk.room) { const add = newN.filter((d) => !oldN.includes(d)), drop = oldN.filter((d) => !newN.includes(d)); if (add.length && !fr.free.some((r) => r.id === bk.room)) bad('Room ' + bk.roomNo + ' is taken on the new nights.'); const room = await get(env, bk.room); drop.forEach((d) => st.push(del(env, 'oc_' + bk.room.slice(3) + '_' + d))); st.push(...(await markStm(env, room, add, bk.id))); }
    else if (fr.spare <= 0) bad('No room of this type is free for the new dates.');
    if (bk.status === 'in') { const diff = newN.length - oldN.length, c = await chargeStm(env, cfg, bk, { day: asat, kind: 'room', desc: diff > 0 ? 'Extra ' + diff + ' night(s) in room ' + bk.roomNo : 'Stay shortened by ' + -diff + ' night(s)', qty: Math.abs(diff), unit: bk.rate, amt: r2(bk.rate * diff), by: nameOf(w) }); st.push(...c.stm); }
    await env.DB.batch([put(env, bk.id, { ...bk, checkIn: ci, checkOut: co, nights: newN.length, hist: [...(bk.hist || []), { at: Date.now(), from: bk.checkIn + ' to ' + bk.checkOut, by: nameOf(w) }] }), ...st, bump(env, 'ht'), bump(env, 'acc')]).catch(() => bad('The room was taken at the same moment.')); return { ok: true };
  }
  if (act === 'checkout') {
    if (bk.status !== 'in') bad('This guest is not checked in.'); const bal = r2((bk.chg || 0) - (bk.paid || 0));
    if (bal > 0.004 && !(isMgr(w) && b.allowOwing)) bad('The guest still owes KES ' + bal.toFixed(2) + '. Take the payment first' + (isMgr(w) ? ', or tick “leave the amount owing”.' : '.')); if (bal < -0.004) bad('The guest has paid KES ' + (-bal).toFixed(2) + ' too much. Refund it first.');
    const room = await get(env, bk.room), st = [put(env, bk.id, { ...bk, status: 'out', outAt: Date.now(), outDay: asat, owing: bal > 0 ? bal : 0 })]; if (room) st.push(put(env, room.id, { ...room, cur: '', hk: 'dirty' }));
    if (bk.checkOut > asat) nights(asat, bk.checkOut).forEach((d) => st.push(del(env, 'oc_' + bk.room.slice(3) + '_' + d)));
    await env.DB.batch([...st, bump(env, 'ht')]); return { ok: true, owing: bal > 0 ? bal : 0 };
  }
  if (act === 'cancel') {
    if (!['requested', 'confirmed'].includes(bk.status)) bad('Only a booking that has not checked in can be cancelled.'); const why = str(b.reason, 160); if (why.length < 3) bad('Write the reason.'); if (Math.abs(bk.paid || 0) > 0.004) bad('The guest has paid KES ' + bk.paid + '. Refund it first.');
    const st = []; if (bk.room) nights(bk.checkIn, bk.checkOut).forEach((d) => st.push(del(env, 'oc_' + bk.room.slice(3) + '_' + d))); await env.DB.batch([...st, put(env, bk.id, { ...bk, status: 'cancelled', cancelWhy: why, cancelBy: nameOf(w) }), bump(env, 'ht')]); return { ok: true };
  }
  if (act === 'guest') { const g = guestClean({ ...bk.guest, ...(b.guest || {}) }, false); await env.DB.batch([put(env, bk.id, { ...bk, guest: g, guestPhone: g.phone, note: b.note != null ? str(b.note, 200) : bk.note }), bump(env, 'ht')]); return { ok: true }; }
  bad('Unknown action.');
}

/* ---------- views ---------- */
async function folio(env, w, id) {
  need(isDesk(w), 'Not allowed.'); const bk = await get(env, id); if (!bk || bk.t !== 'bk') fail('not_found', 'Booking not found.'); const [ch, py] = await Promise.all([byBk(env, 'ch', bk.id), byBk(env, 'py', bk.id)]);
  return { booking: bk, charges: ch.sort((a, c) => a.at - c.at), payments: py.sort((a, c) => a.at - c.at), balance: r2((bk.chg || 0) - (bk.paid || 0)) };
}
async function dash(env) {
  const asat = await today(env), [bks, rms] = await Promise.all([all(env, 'bk'), all(env, 'rm')]), inh = bks.filter((b) => b.status === 'in'), usable = rms.filter((r) => r.hk !== 'oos').length;
  const rev = (await all(env, 'ch')).filter((c) => c.status === 'ok' && c.day === asat && c.kind !== 'room').reduce((a, c) => a + c.amt, 0);
  return { rooms: rms.length, inHouse: inh.length, occupied: rms.filter((r) => r.cur).length, usable, arrivals: bks.filter((b) => b.status === 'confirmed' && b.checkIn === asat).length, departures: inh.filter((b) => b.checkOut <= asat).length, requests: bks.filter((b) => b.status === 'requested').length, dirty: rms.filter((r) => r.hk === 'dirty').length, owing: r2(bks.filter((b) => b.status === 'in' || b.status === 'out').reduce((a, b) => a + Math.max(0, (b.chg || 0) - (b.paid || 0)), 0)), todaySales: r2(rev), asat };
}
const sum = (a, f) => r2(a.reduce((x, y) => x + f(y), 0));
// Revenue shared among departments: folio charges (room bills) and restaurant bill lines, by meal type
const CATS = [['room', 'Room cost'], ['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['buffet', 'Buffet'], ['snack', 'Snacks and tea'], ['otherfood', 'Other food and drink'], ['other', 'Other services']];
const catOf = (x) => (x.kind === 'room' ? 'room' : MEALS.includes(x.meal) ? x.meal : x.kind === 'food' || x.kind === 'drink' ? 'otherfood' : 'other');
async function deptRows(env, from, to, sel) {
  const out = []; const bills = {}; for (const o of await all(env, 'od')) bills[o.id] = o;
  for (const c of (await all(env, 'ch')).filter((x) => x.status === 'ok' && !x.od && x.day >= from && x.day <= to)) for (const s of (c.split && c.split.length ? c.split : [{ sp: '', name: c.kind === 'room' ? 'Rooms' : 'Room bill, not assigned', amt: c.amt }])) out.push({ day: c.day, src: 'Room ' + (c.room || '') + ' · ' + c.guest, dept: s.name || 'Not assigned', spId: s.sp, cat: catOf(c), item: c.desc, amt: s.amt, by: c.by, state: 'On room bill' });
  for (const l of (await all(env, 'ol')).filter((x) => x.status !== 'void' && x.day >= from && x.day <= to)) { const o = bills[l.od] || {}; for (const s of (l.split && l.split.length ? l.split : [{ sp: l.sp, name: l.spName, amt: l.amt }])) out.push({ day: l.day, src: l.odNo + ' ' + l.label, dept: s.name || l.spName, spId: s.sp, cat: catOf(l), item: l.qty + ' x ' + l.name, amt: s.amt, by: l.byName, state: o.status === 'settled' ? 'Settled' : o.status === 'transferred' ? 'Moved to account or room' : o.status === 'merged' ? 'Merged' : 'Not settled' }); }
  return sel && sel !== 'all' ? out.filter((x) => x.spId === sel) : out;
}
async function report(env, b) {
  const id = String(b.id || ''), asat = await today(env), from = DAY.test(String(b.from || '')) ? b.from : asat.slice(0, 8) + '01', to = DAY.test(String(b.to || '')) ? b.to : asat; const bks = await all(env, 'bk');
  if (id === 'ht_occupancy') { const rms = (await all(env, 'rm')).filter((r) => r.hk !== 'oos').length, R = [], held = bks.filter((x) => ['confirmed', 'in', 'out'].includes(x.status) && x.room); let revs = (await all(env, 'ch')).filter((c) => c.status === 'ok' && c.kind === 'room');
    for (let d = from, n = 0; d <= to && n < 366; d = addDays(d, 1), n++) { const o = held.filter((x) => x.checkIn <= d && x.checkOut > d).length; R.push([d, rms, o, rms ? r2(o * 100 / rms) : 0, sum(revs.filter((c) => c.day === d), (c) => c.amt)]); } return { cols: ['Date', '#Rooms', '#Occupied', '#Occupancy %', '#Room charges booked'], rows: R }; }
  if (id === 'ht_dept' || id === 'ht_dept_d') {
    const R = await deptRows(env, from, to, str(b.sp, 40));
    if (id === 'ht_dept_d') return { cols: ['Date', 'From', 'Department', 'Type', 'Item', '#Amount', 'Posted by', 'Status'], rows: R.sort((a, c) => a.day.localeCompare(c.day)).map((x) => [x.day, x.src, x.dept, (CATS.find((k) => k[0] === x.cat) || [])[1], x.item, x.amt, x.by, x.state]) };
    const m = {}; R.forEach((x) => { const k = m[x.dept] = m[x.dept] || {}; k[x.cat] = r2((k[x.cat] || 0) + x.amt); });
    const rows = Object.keys(m).sort().map((d) => [d, ...CATS.map((k) => m[d][k[0]] || 0), sum(CATS, (k) => m[d][k[0]] || 0)]); rows.push(['Total', ...CATS.map((k, i) => sum(rows, (x) => x[i + 1])), sum(rows, (x) => x[CATS.length + 1])]);
    return { cols: ['Department', ...CATS.map((k) => '#' + k[1]), '#Total'], rows };
  }
  if (id === 'ht_revenue') { const m = {}; (await all(env, 'ch')).filter((c) => c.status === 'ok' && c.day >= from && c.day <= to).forEach((c) => { const k = m[c.day] = m[c.day] || {}; k[c.kind] = (k[c.kind] || 0) + c.amt; }); const keys = ['room', 'food', 'drink', 'laundry', 'service', 'other'], R = Object.keys(m).sort().map((d) => [d, ...keys.map((k) => r2(m[d][k] || 0)), r2(keys.reduce((a, k) => a + (m[d][k] || 0), 0))]); R.push(['Total', ...[1, 2, 3, 4, 5, 6, 7].map((k) => sum(R, (x) => x[k]))]); return { cols: ['Date', '#Rooms', '#Food', '#Drinks', '#Laundry', '#Services', '#Other', '#Total'], rows: R }; }
  if (id === 'ht_arrivals') return { cols: ['Arrival', 'Booking', 'Guest', 'Phone', 'Type', 'Room', '#Nights', 'Status'], rows: bks.filter((x) => x.checkIn >= from && x.checkIn <= to && x.status !== 'cancelled').sort((a, c) => a.checkIn.localeCompare(c.checkIn)).map((x) => [x.checkIn, x.no, x.guest.name, x.guest.phone, x.typeName, x.roomNo, x.nights, x.status]) };
  if (id === 'ht_departures') return { cols: ['Departure', 'Booking', 'Guest', 'Room', '#Charged', '#Paid', '#Owing', 'Status'], rows: bks.filter((x) => x.checkOut >= from && x.checkOut <= to && ['in', 'out'].includes(x.status)).sort((a, c) => a.checkOut.localeCompare(c.checkOut)).map((x) => [x.checkOut, x.no, x.guest.name, x.roomNo, x.chg || 0, x.paid || 0, r2((x.chg || 0) - (x.paid || 0)), x.status]) };
  if (id === 'ht_inhouse') return { cols: ['Room', 'Guest', 'Phone', 'Arrived', 'Leaves', '#Charged', '#Paid', '#Balance'], rows: bks.filter((x) => x.status === 'in').sort((a, c) => (a.roomNo || '').localeCompare(c.roomNo || '')).map((x) => [x.roomNo, x.guest.name, x.guest.phone, x.checkIn, x.checkOut, x.chg || 0, x.paid || 0, r2((x.chg || 0) - (x.paid || 0))]) };
  if (id === 'ht_balances') { const R = bks.filter((x) => ['in', 'out'].includes(x.status) && Math.abs((x.chg || 0) - (x.paid || 0)) > 0.004).map((x) => [x.no, x.guest.name, x.guest.phone, x.roomNo, x.status, x.chg || 0, x.paid || 0, r2((x.chg || 0) - (x.paid || 0))]); R.push(['Total', '', '', '', '', sum(R, (x) => x[5]), sum(R, (x) => x[6]), sum(R, (x) => x[7])]); return { cols: ['Booking', 'Guest', 'Phone', 'Room', 'Status', '#Charged', '#Paid', '#Balance'], rows: R }; }
  if (id === 'ht_bookings') return { cols: ['Made', 'Booking', 'Guest', 'Type', 'Room', 'Arrive', 'Leave', 'Source', 'Status'], rows: bks.filter((x) => new Date(x.at).toISOString().slice(0, 10) >= from && new Date(x.at).toISOString().slice(0, 10) <= to).sort((a, c) => c.at - a.at).map((x) => [new Date(x.at).toISOString().slice(0, 10), x.no, x.guest.name, x.typeName, x.roomNo, x.checkIn, x.checkOut, x.src, x.status]) };
  if (id === 'ht_payments') { const m = {}; (await all(env, 'py')).filter((p) => p.status === 'ok' && p.day >= from && p.day <= to).forEach((p) => { const k = m[p.day] = m[p.day] || {}; k[p.via] = (k[p.via] || 0) + (p.kind === 'refund' ? -p.amt : p.amt); }); const keys = ['cash', 'mpesa', 'card', 'bank', 'cheque'], R = Object.keys(m).sort().map((d) => [d, ...keys.map((k) => r2(m[d][k] || 0)), r2(keys.reduce((a, k) => a + (m[d][k] || 0), 0))]); R.push(['Total', ...[1, 2, 3, 4, 5, 6].map((k) => sum(R, (x) => x[k]))]); return { cols: ['Date', '#Cash', '#M-Pesa', '#Card', '#Bank', '#Cheque', '#Net total'], rows: R }; }
  if (id === 'ht_rooms') return { cols: ['Room', 'Type', 'Floor', 'Housekeeping', 'Guest'], rows: (await all(env, 'rm')).sort((a, c) => a.no.localeCompare(c.no)).map((r) => [r.no, r.typeName, r.floor, r.hk, r.cur ? ((bks.find((x) => x.id === r.cur) || { guest: {} }).guest.name || '') : '']) };
  if (id === 'ht_items') { const m = {}; (await all(env, 'ch')).filter((c) => c.status === 'ok' && c.kind !== 'room' && c.day >= from && c.day <= to).forEach((c) => { const k = c.desc.replace(/^\d+ x /, ''), r = m[k] = m[k] || { kind: c.kind, q: 0, a: 0 }; r.q += c.qty || 1; r.a += c.amt; }); return { cols: ['Item', 'Kind', '#Quantity', '#Sales'], rows: Object.keys(m).sort().map((k) => [k, m[k].kind, m[k].q, r2(m[k].a)]) }; }
  bad('Unknown report.');
}

/* ---------- route ---------- */
export async function hotelRoute(req, env, path, b, who) {
  needMod(env, 'hotel'); const act = path.replace(/^\/api\/hotel\//, '');
  if (act === 'rooms') { // public: room types, prices and what is free for the dates asked
    const cfg = await cfgOf(env), types = (await all(env, 'rtp')).filter((t) => t.listed !== false).sort((a, c) => a.rate - c.rate), asat = await today(env), ci = DAY.test(String(b.checkIn || '')) ? b.checkIn : '', co = DAY.test(String(b.checkOut || '')) ? b.checkOut : '', out = [];
    for (const t of types) { let free = null; if (ci && co && co > ci && ci >= addDays(asat, -1)) free = Math.max(0, (await freeRooms(env, ci, co, t.id)).spare); out.push({ id: t.id, name: t.name, rate: t.rate, weekend: t.weekend, people: t.people, desc: t.desc, free }); }
    return J({ org: { name: cfg.name, phone: cfg.phone, address: cfg.address, online: cfg.online, policy: cfg.policy, checkIn: cfg.checkIn, checkOut: cfg.checkOut, till: cfg.till, tillName: cfg.tillName }, types: out });
  }
  if (act === 'book') return J(await bookOnline(env, req, b));
  if (act === 'lookup') { const ip = req.headers.get('cf-connecting-ip') || 'local', k = 'hl|' + ip; await throttle(env, k, false); const ph = phone(b.phone), ref = str(b.ref, 20).toUpperCase(); const x = ph && ref && (await all(env, 'bk')).find((y) => y.no === ref && y.guestPhone === ph); if (!x) { await throttle(env, k, true); fail('not_found', 'We could not find a booking with that reference and phone number.'); } const cfg = await cfgOf(env);
    return J({ no: x.no, status: x.status, type: x.typeName, checkIn: x.checkIn, checkOut: x.checkOut, nights: x.nights, rate: x.rate, name: x.guest.name, org: { name: cfg.name, phone: cfg.phone, till: cfg.till, tillName: cfg.tillName } }); }
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.'); const pr = posRights(who); need(isDesk(who) || pr.wt || pr.cs || pr.sp, 'You have no hotel rights.');
  if (act === 'cfg') { const cfg = await cfgOf(env); return J({ cfg: isDesk(who) ? cfg : { name: cfg.name, till: cfg.till, tillName: cfg.tillName, vatRate: cfg.vatRate, checkIn: cfg.checkIn, checkOut: cfg.checkOut, phone: cfg.phone }, me: { mgr: isMgr(who), desk: isDesk(who), id: who.id || 'dev', name: nameOf(who), wt: pr.wt || pr.mgr, cs: pr.cs || pr.mgr, cx: pr.cx || pr.mgr, sp: pr.sp }, asat: await today(env), origin: new URL(req.url).origin }); }
  if (act.startsWith('pos-') || act.startsWith('sp-') || act.startsWith('cu-') || act.startsWith('shift-')) return posRoute(req, env, act, b, who);
  need(isDesk(who), 'You have no hotel rights.');
  switch (act) {
    case 'cfg-save': need(isMgr(who), 'Only the manager changes setup.'); await env.DB.batch([putStmt(env, 'ht', 'cfg', cfgClean(b.data || {}, (await getDoc(env, 'ht/cfg')) || {})), bump(env, 'ht')]); return J({ ok: true });
    case 'dash': return J(await dash(env));
    case 'types': return J({ types: (await all(env, 'rtp')).sort((a, c) => a.rate - c.rate) });
    case 'type-save': return J(await typeSave(env, b, who));
    case 'rooms-list': { const [rms, bks] = await Promise.all([all(env, 'rm'), all(env, 'bk')]); return J({ rooms: rms.sort((a, c) => a.no.localeCompare(c.no)).map((r) => { const x = r.cur && bks.find((y) => y.id === r.cur); return { ...r, guest: x ? x.guest.name : '', leaves: x ? x.checkOut : '' }; }) }); }
    case 'room-save': return J(await roomSave(env, b, who));
    case 'room-import': return J(await roomImport(env, b, who));
    case 'hk': return J(await housekeeping(env, b, who));
    case 'items': return J({ items: (await all(env, 'sv')).sort((a, c) => a.kind.localeCompare(c.kind) || a.name.localeCompare(c.name)) });
    case 'item-save': return J(await svSave(env, b, who));
    case 'avail': { const asat = await today(env), { ci, co } = dates(b, await cfgOf(env), ''); const types = await all(env, 'rtp'), out = []; for (const t of types) { const f = await freeRooms(env, ci, co, t.id); out.push({ type: t.id, name: t.name, rate: rateFor(t, ci), spare: Math.max(0, f.spare), rooms: f.free.map((r) => ({ id: r.id, no: r.no, floor: r.floor, hk: r.hk })).sort((a, c) => a.no.localeCompare(c.no)) }); } return J({ types: out, asat }); }
    case 'bookings': { const st = str(b.status, 12); let l = await all(env, 'bk'); if (st === 'active') l = l.filter((x) => ['requested', 'confirmed', 'in'].includes(x.status)); else if (st) l = l.filter((x) => x.status === st); return J({ bookings: l.sort((a, c) => (st === 'out' ? c.checkOut.localeCompare(a.checkOut) : a.checkIn.localeCompare(c.checkIn))).slice(0, 300) }); }
    case 'book-save': return J(await bookStaff(env, b, who));
    case 'book-act': return J(await bkAct(env, b, who));
    case 'folio': return J(await folio(env, who, str(b.bk, 40)));
    case 'charge': return J(await addCharge(env, b, who));
    case 'charge-void': return J(await chargeVoid(env, b, who));
    case 'pay': return J({ ok: true, pay: await receive(env, b, who, 'pay') });
    case 'refund': return J({ ok: true, pay: await receive(env, b, who, 'refund') });
    case 'pay-void': return J(await payVoid(env, b, who));
    case 'repost': return J(await repost(env, who));
    case 'report': need(isMgr(who), 'Only the manager runs reports.'); return J(await report(env, b));
    default: fail('not_found', 'Unknown action.');
  }
}

export { splitOf, MEALS, bad, str, need, num, money, phone, pad, DAY, addDays, isMgr, nameOf, get, mk, put, del, inc, rows, all, today, seq, journal, dbl, INC, VIA, vatOf, cfgOf, chargeStm, jid, r2 };
