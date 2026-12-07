// Ticketing: packages and prices, sales, payment approval, receipts, entry vouchers, gift vouchers and the gate scanner.
// Rules the server enforces (the browser cannot get round them):
//  - only an administrator changes items, packages, prices and settings
//  - a sale starts "pending" with a random payment reference; a receipt number exists only after the payment is approved
//  - cash is approved by the person who receives it; M-Pesa, bank, cheque and card by finance (accountant) or an administrator,
//    who may not approve their own sale (administrators excepted); the same payment reference is never accepted twice
//  - receipt numbers are sequential and cannot repeat; vouchers carry random codes that cannot be guessed
//  - a voucher is used at the gate only as many times as it allows, even if two gates scan at the same moment
//  - voiding a receipt voids every voucher it produced
import { J, fail, hasRight, needMod, getDoc, putStmt, bump, rnd, throttle } from './lib.js';
import { localDate } from './kiosk-logic.js';

const bad = (m) => fail('invalid_argument', m);
const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const T = (t) => "json_extract(data,'$.t')='" + t + "'";
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const money = (v) => { const n = Math.round(Number(v) * 100) / 100; return Number.isFinite(n) && n >= 0 && n <= 100000000 ? n : bad('Enter a valid amount.'); };
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = (n) => { const a = crypto.getRandomValues(new Uint8Array(n)); let s = ''; a.forEach((x) => (s += ALPHA[x % ALPHA.length])); return s; };
const norm = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const KINDS = ['entry', 'dinner', 'transport', 'activity', 'accommodation', 'gift', 'other'];
export const MODES = ['cash', 'mpesa', 'bank', 'cheque', 'card'];
const DEF_MODES = { cash: { on: true, by: 'receiver' }, mpesa: { on: true, by: 'finance' }, bank: { on: true, by: 'finance' }, cheque: { on: true, by: 'finance' }, card: { on: true, by: 'finance' } };
const isSeller = (w) => hasRight(w, 'tickets');
const isFin = (w) => hasRight(w, 'tixfin');
const isGate = (w) => hasRight(w, 'tixgate') || hasRight(w, 'tickets');
const isAdmin = (w) => w.lvl >= 3;
const need = (ok, m) => { if (!ok) fail('permission_denied', m || 'Your role does not allow this.'); };
const nameOf = (w) => (w.staff && w.staff.name) || (w.dev ? 'Developer' : 'User');
const logOf = (o, w, a) => { o.log = (o.log || []).concat({ at: Date.now(), by: nameOf(w), a }).slice(-40); };
const insStmt = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, 'tix/' + id, 'tix', id, JSON.stringify(data), Date.now());
const delStmt = (env, id) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'tix/' + id);
const get = async (env, id) => getDoc(env, 'tix/' + id);


const gatesOf = (c) => (Array.isArray(c.gates) && c.gates.length ? c.gates : ['Main gate']).map((g) => str(g, 40)).filter(Boolean).slice(0, 12);
const cleanAssign = (a, gates) => { const o = {}; gates.forEach((g) => { const x = (a && a[g]) || {}, ids = (l) => (Array.isArray(l) ? l : []).map((i) => str(i, 40)).filter(Boolean).slice(0, 60); o[g] = { sell: ids(x.sell), scan: ids(x.scan) }; }); return o; };
// Gates a person may work at. Administrators and finance may use every gate. Anyone not named at any gate is not restricted (as before).
const gatesFor = (cfg, w, kind) => { if (isAdmin(w) || isFin(w)) return cfg.gates; const mine = cfg.gates.filter((g) => ((cfg.assign[g] || {})[kind] || []).includes(w.id)); const anyone = cfg.gates.some((g) => ((cfg.assign[g] || {})[kind] || []).includes(w.id)); return anyone ? mine : cfg.gates; };
const pickGate = (cfg, w, kind, want) => { const ok = gatesFor(cfg, w, kind); if (want && cfg.gates.includes(want)) { if (!ok.includes(want)) fail('permission_denied', 'You are not assigned to ' + want + '.'); return want; } return ok[0] || cfg.gates[0]; };

export async function tixCfg(env) {
  const c = (await get(env, 'cfg')) || {};
  const modes = {}; MODES.forEach((m) => { const x = (c.modes || {})[m] || {}; modes[m] = { on: x.on === undefined ? DEF_MODES[m].on : !!x.on, by: x.by === 'receiver' || x.by === 'finance' ? x.by : DEF_MODES[m].by }; });
  return { t: 'cfg', prefix: str(c.prefix, 6).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'RCT', vat: Math.min(30, Math.max(0, Number(c.vat) || 0)), modes, pay: str(c.pay, 600), foot: str(c.foot, 300), gates: (Array.isArray(c.gates) && c.gates.length ? c.gates : ['Main gate']).map((g) => str(g, 40)).filter(Boolean).slice(0, 12), gv: c.gv !== false, assign: cleanAssign(c.assign, gatesOf(c)) };
}
const may = (cfg, mode, w) => (mode === 'cash' ? (cfg.modes.cash.by === 'receiver' ? isSeller(w) || isFin(w) : isFin(w)) : cfg.modes[mode].by === 'receiver' ? isSeller(w) || isFin(w) : isFin(w));

/* ---------- catalog (administrators only) ---------- */
async function catalog(env) {
  const its = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('it')), pks = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('pk'));
  return { its, pks };
}
const itemClean = (d) => {
  const o = { t: 'it', name: str(d.name, 60), kind: KINDS.includes(d.kind) ? d.kind : 'other', price: money(d.price), open: d.open === true, min: d.open === true ? money(d.min || 0) : 0, days: Math.min(366, Math.max(1, Math.floor(Number(d.days) || 1))), uses: Math.min(50, Math.max(1, Math.floor(Number(d.uses) || 1))), active: d.active !== false, note: str(d.note, 120) };
  if (!o.name) bad('Give the item a name.');
  return o;
};
const pkgClean = async (env, d) => {
  const o = { t: 'pk', name: str(d.name, 60), desc: str(d.desc, 160), lines: [], price: d.price === '' || d.price == null ? null : money(d.price), active: d.active !== false };
  if (!o.name) bad('Give the package a name.');
  const its = {}; (await catalog(env)).its.forEach((i) => (its[i.id] = i));
  (Array.isArray(d.lines) ? d.lines : []).slice(0, 20).forEach((l) => { const it = its[l.item]; if (!it) bad('A package line refers to an item that does not exist.'); o.lines.push({ item: l.item, qty: Math.min(50, Math.max(1, Math.floor(Number(l.qty) || 1))) }); });
  if (!o.lines.length) bad('Add at least one item to the package.');
  if (o.price == null) o.price = Math.round(o.lines.reduce((s, l) => s + its[l.item].price * l.qty, 0) * 100) / 100;
  return o;
};

/* ---------- a sale ---------- */
async function priceSale(env, b, cfg) {
  const { its, pks } = await catalog(env), im = {}, pm = {};
  its.forEach((i) => (im[i.id] = i)); pks.forEach((p) => (pm[p.id] = p));
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > 30) bad('Choose what the customer is buying.');
  const lines = []; let total = 0, ntk = 0;
  for (const l of b.lines) {
    const qty = Math.min(500, Math.max(1, Math.floor(Number(l.qty) || 1)));
    if (l.pk) {
      const p = pm[l.pk]; if (!p || !p.active) bad('A package you chose is no longer on sale.');
      const parts = p.lines.map((x) => { const it = im[x.item]; if (!it) bad('Package "' + p.name + '" contains an item that was removed. Ask the administrator.'); return { item: it.id, name: it.name, kind: it.kind, qty: x.qty, days: it.days, uses: it.uses, value: it.kind === 'gift' ? it.price : 0 }; });
      lines.push({ pk: p.id, name: p.name, qty, unit: p.price, total: Math.round(p.price * qty * 100) / 100, parts }); total += p.price * qty;
    } else {
      const it = im[l.item]; if (!it || !it.active) bad('An item you chose is no longer on sale.');
      let unit = it.price;
      if (it.open) { unit = money(l.price); if (unit < it.min) bad(it.name + ': the price cannot be below ' + it.min + '.'); if (unit <= 0) bad(it.name + ': enter the price.'); }
      lines.push({ item: it.id, name: it.name, qty, unit, total: Math.round(unit * qty * 100) / 100, parts: [{ item: it.id, name: it.name, kind: it.kind, qty: 1, days: it.days, uses: it.uses, value: it.kind === 'gift' ? unit : 0 }] });
      total += unit * qty;
    }
  }
  lines.forEach((l) => l.parts.forEach((p) => { ntk += p.qty * l.qty; }));
  if (ntk > 120) bad('That is more than 120 vouchers in one sale. Split it into two sales.');
  return { lines, total: Math.round(total * 100) / 100 };
}
const refClean = (mode, r) => {
  r = r || {};
  if (mode === 'mpesa') { const c = norm(r.code); if (c.length < 8 || c.length > 12) bad('Type the M-Pesa transaction code (for example QGH7X2K9LM).'); return { code: c, phone: str(r.phone, 20) }; }
  if (mode === 'bank') { const c = norm(r.code); if (c.length < 4) bad('Type the bank reference or deposit slip number.'); return { code: c, bank: str(r.bank, 40), date: str(r.date, 10) }; }
  if (mode === 'cheque') { const c = norm(r.code); if (c.length < 3) bad('Type the cheque number.'); if (!str(r.bank, 40)) bad('Type the bank on the cheque.'); return { code: c, bank: str(r.bank, 40), date: str(r.date, 10), drawer: str(r.drawer, 60) }; }
  if (mode === 'card') { const c = norm(r.code); if (c.length < 4) bad('Type the card approval code from the slip.'); return { code: c, last4: str(r.last4, 4).replace(/\D/g, ''), kind: str(r.kind, 20) }; }
  return {};
};
const holdVoucher = async (env, gcode, amt) => {                       // takes the amount off a gift voucher now, so two sales cannot spend it twice
  const r = await env.DB.prepare("UPDATE docs SET data=json_set(data,'$.bal',json_extract(data,'$.bal')-?), ver=ver+1, upd=? WHERE tn=? AND path=? AND json_extract(data,'$.status')='valid' AND json_extract(data,'$.bal')>=?").bind(amt, Date.now(), env.T, 'tix/gv_' + gcode, amt).run();
  return Number(r.meta && r.meta.changes) === 1;
};
const refundVoucher = (env, gcode, amt) => env.DB.prepare("UPDATE docs SET data=json_set(data,'$.bal',json_extract(data,'$.bal')+?), ver=ver+1, upd=? WHERE tn=? AND path=?").bind(amt, Date.now(), env.T, 'tix/gv_' + gcode).run();

async function create(env, b, w, cfg) {
  need(isSeller(w), 'You are not allowed to make sales.');
  const cust = { name: str(b.cust && b.cust.name, 80), phone: str(b.cust && b.cust.phone, 20), email: str(b.cust && b.cust.email, 80), idno: str(b.cust && b.cust.idno, 30), org: str(b.cust && b.cust.org, 60) };
  if (cust.name.length < 2) bad('Type the customer’s name.');
  const now = Date.now(), off = (await getDoc(env, 'settings/main') || {}).tzOffset, today = localDate(now, off == null ? 180 : +off);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(b.day || '')) ? b.day : today;
  if (day < today) bad('The visit date cannot be in the past.');
  const gate = pickGate(cfg, w, 'sell', b.gate);
  const pr = await priceSale(env, b, cfg);
  let gv = null, due = pr.total;
  if (b.gv && b.gv.code) {
    if (!cfg.gv) bad('Gift vouchers are not accepted.');
    const gc = norm(b.gv.code), g = await get(env, 'gv_' + gc);
    if (!g || g.status !== 'valid') bad('That gift voucher code is not valid.');
    if (g.exp && g.exp < today) bad('That gift voucher has expired.');
    if (pr.lines.some((l) => l.parts.some((p) => p.kind === 'gift'))) bad('A gift voucher cannot be used to buy another gift voucher.');
    const amt = Math.min(g.bal, pr.total, b.gv.amt ? money(b.gv.amt) : pr.total);
    if (amt <= 0) bad('That gift voucher has no balance.');
    gv = { code: gc, amt }; due = Math.round((pr.total - amt) * 100) / 100;
  }
  const mode = due === 0 ? 'voucher' : MODES.includes(b.mode) ? b.mode : bad('Choose how the customer is paying.');
  if (mode !== 'voucher' && !cfg.modes[mode].on) bad('That payment method is switched off.');
  const ref = mode === 'voucher' ? {} : refClean(mode, b.ref);
  const id = 'sl_' + rnd(6);
  const s = { t: 'sl', day, at: now, by: w.id || '', byName: nameOf(w), gate, cust, lines: pr.lines, total: pr.total, gv, due, mode, ref, payref: 'PAY-' + code(8), status: 'pending', log: [] };
  logOf(s, w, 'Sale created');
  if (gv && !(await holdVoucher(env, gv.code, gv.amt))) bad('That gift voucher no longer has enough balance.');
  try { await env.DB.batch([insStmt(env, id, s), bump(env, 'tix')]); } catch (e) { if (gv) await refundVoucher(env, gv.code, gv.amt); throw e; }
  s.id = id;
  const auto = mode === 'voucher' || (mode === 'cash' && b.receive === true && may(cfg, 'cash', w));
  if (auto) return await approve(env, { id, tendered: b.tendered }, w, cfg);
  return { sale: s };
}
async function approve(env, b, w, cfg) {
  const s = await get(env, b.id); if (!s || s.t !== 'sl') fail('not_found', 'Sale not found.');
  if (s.status !== 'pending') bad('This sale is already ' + s.status + '.');
  if (s.mode !== 'voucher') {
    need(may(cfg, s.mode, w), s.mode === 'cash' ? 'Cash is approved by the person who receives it.' : 'This payment is approved by finance or an administrator.');
    if (s.mode !== 'cash' && s.by && s.by === w.id && !isAdmin(w)) fail('permission_denied', 'You made this sale, so someone else must approve the payment.');
  }
  let tendered = 0, change = 0;
  if (s.mode === 'cash') { tendered = money(b.tendered == null || b.tendered === '' ? s.due : b.tendered); if (tendered < s.due) bad('The cash received is less than the amount due (' + s.due + ').'); change = Math.round((tendered - s.due) * 100) / 100; }
  const ref = { ...s.ref }; if (b.ref && typeof b.ref === 'object' && s.mode !== 'cash' && s.mode !== 'voucher') { const r = refClean(s.mode, { ...s.ref, ...b.ref }); Object.assign(ref, r); }
  const now = Date.now(), off = (await getDoc(env, 'settings/main') || {}).tzOffset;
  for (let attempt = 0; attempt < 6; attempt++) {
    const sq = (await get(env, 'sq')) || { n: 0 }, n = (sq.n || 0) + 1;
    const rcno = cfg.prefix + '-' + localDate(now, off == null ? 180 : +off).slice(0, 4) + '-' + String(n).padStart(6, '0');
    const sale = { ...s, ref, status: 'approved', rcno, rtok: code(14), rcat: now, rcby: w.id || '', rcbyName: nameOf(w), tendered, change, tix: [] };
    const st = [insStmt(env, 'rn_' + n, { t: 'rn', n, sale: b.id }), putStmt(env, 'tix', 'sq', { t: 'sq', n })];
    if (ref.code) st.push(insStmt(env, 'rf_' + s.mode + '_' + (s.mode === 'cheque' ? norm(ref.bank) + '_' : '') + ref.code, { t: 'rf', sale: b.id }));
    const gvs = [];
    s.lines.forEach((l) => l.parts.forEach((p) => {
      const reps = p.qty * l.qty;
      for (let i = 0; i < reps; i++) {
        if (p.kind === 'gift') { const gc = code(10); gvs.push(gc); st.push(insStmt(env, 'gv_' + gc, { t: 'gv', code: gc, amt: p.value, bal: p.value, holder: s.cust.name, exp: '', status: 'valid', sale: b.id, by: nameOf(w), at: now, log: [] })); }
        else {
          const tc = code(12), to = (() => { const d = new Date(s.day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + p.days - 1); return d.toISOString().slice(0, 10); })();
          sale.tix.push(tc);
          st.push(insStmt(env, 'tk_' + tc, { t: 'tk', code: tc, sale: b.id, rcno, item: p.name, kind: p.kind, holder: s.cust.name, from: s.day, to, uses: p.uses, used: 0, status: 'valid', n: sale.tix.length }));
        }
      }
    }));
    sale.gvs = gvs;
    logOf(sale, w, 'Payment approved. Receipt ' + rcno);
    st.push(putStmt(env, 'tix', b.id, sale), bump(env, 'tix'));
    try { await env.DB.batch(st); return { sale: { ...sale, id: b.id } }; }
    catch (e) {
      if (ref.code && (await env.DB.prepare('SELECT 1 x FROM docs WHERE tn=? AND path=?').bind(env.T, 'tix/rf_' + s.mode + '_' + (s.mode === 'cheque' ? norm(ref.bank) + '_' : '') + ref.code).first())) bad('That ' + (s.mode === 'mpesa' ? 'M-Pesa code' : 'payment reference') + ' has already been used on another sale.');
      if (attempt === 5) throw e;
    }
  }
  fail('unavailable', 'Could not issue the receipt. Try again.');
}
async function reject(env, b, w, cfg) {
  const s = await get(env, b.id); if (!s || s.t !== 'sl') fail('not_found', 'Sale not found.');
  if (s.status !== 'pending') bad('This sale is already ' + s.status + '.');
  need(s.mode === 'voucher' || may(cfg, s.mode, w) || s.by === w.id, 'You cannot decline this payment.');
  const reason = str(b.reason, 200); if (!reason) bad('Give a reason.');
  s.status = 'rejected'; s.reason = reason; s.rjBy = nameOf(w); s.rjAt = Date.now(); logOf(s, w, 'Declined: ' + reason);
  await env.DB.batch([putStmt(env, 'tix', b.id, s), bump(env, 'tix')]);
  if (s.gv) await refundVoucher(env, s.gv.code, s.gv.amt);
  return { sale: { ...s, id: b.id } };
}
async function voidSale(env, b, w) {
  need(isFin(w), 'Only finance or an administrator can void a receipt.');
  const s = await get(env, b.id); if (!s || s.t !== 'sl') fail('not_found', 'Sale not found.');
  if (s.status !== 'approved') bad('Only an approved receipt can be voided.');
  const reason = str(b.reason, 200); if (!reason) bad('Give the reason for voiding this receipt.');
  const st = [], tks = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('tk') + " AND json_extract(data,'$.sale')=?", b.id);
  tks.forEach((k) => st.push(putStmt(env, 'tix', 'tk_' + k.code, { ...k, id: undefined, status: 'void', voidReason: 'Receipt voided' })));
  for (const gc of s.gvs || []) { const g = await get(env, 'gv_' + gc); if (g) st.push(putStmt(env, 'tix', 'gv_' + gc, { ...g, status: 'void', bal: 0 })); }
  s.status = 'void'; s.reason = reason; s.voidBy = nameOf(w); s.voidAt = Date.now(); logOf(s, w, 'Receipt voided: ' + reason);
  st.push(putStmt(env, 'tix', b.id, s), bump(env, 'tix'));
  await env.DB.batch(st);
  if (s.gv) await refundVoucher(env, s.gv.code, s.gv.amt);
  return { sale: { ...s, id: b.id } };
}

/* ---------- looking things up ---------- */
const pull = (q) => { const m = /[?&]([tr])=([A-Za-z0-9]+)/.exec(String(q || '')); if (m) return { k: m[1], v: m[2].toUpperCase() }; const s = String(q || '').trim(); const p = /^STK([TR]):(.+)$/i.exec(s); if (p) return { k: p[1].toLowerCase(), v: norm(p[2]) }; return { k: '', v: s }; };
async function saleByNo(env, q) {
  const s = String(q).trim().toUpperCase();
  return (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('sl') + " AND (upper(json_extract(data,'$.rcno'))=? OR json_extract(data,'$.rtok')=? OR json_extract(data,'$.payref')=?) LIMIT 1", s, norm(s), s))[0] || null;
}
async function check(env, q) {
  const p = pull(q), v = norm(p.v);
  let tk = p.k !== 'r' ? await get(env, 'tk_' + v) : null;
  if (tk && tk.t === 'tk') { const s = await get(env, tk.sale); return { kind: 'ticket', ticket: tk, sale: s ? { id: tk.sale, rcno: s.rcno, status: s.status, cust: s.cust, mode: s.mode, total: s.total } : null }; }
  const gv = p.k === '' ? await get(env, 'gv_' + v) : null;
  if (gv && gv.t === 'gv') return { kind: 'gift', gift: gv };
  const sl = await saleByNo(env, p.k === 'r' ? p.v : String(q));
  if (sl) return { kind: 'receipt', sale: sl };
  return { kind: 'none' };
}
async function scan(env, b, w, cfg) {
  need(isGate(w), 'You are not allowed to scan vouchers.');
  const v = norm(pull(b.code).v), now = Date.now(), off = (await getDoc(env, 'settings/main') || {}).tzOffset, today = localDate(now, off == null ? 180 : +off), gate = pickGate(cfg, w, 'scan', b.gate);
  const log = async (res, tk) => { try { await env.DB.batch([insStmt(env, 'sc_' + rnd(6), { t: 'sc', at: now, day: today, code: v.slice(0, 12), res, item: tk ? tk.item : '', holder: tk ? tk.holder : '', gate, by: nameOf(w), tk: tk ? tk.code : '' })]); } catch (e) { /* the log is secondary */ } };
  const tk = v.length >= 8 ? await get(env, 'tk_' + v) : null;
  if (!tk || tk.t !== 'tk') { await log('unknown', null); return { res: 'unknown', msg: 'Not a valid voucher.' }; }
  const out = (res, msg) => ({ res, msg, item: tk.item, kind: tk.kind, holder: tk.holder, from: tk.from, to: tk.to, uses: tk.uses, used: tk.used, rcno: tk.rcno, last: tk.last });
  if (tk.status !== 'valid') { await log('void', tk); return out('void', 'This voucher has been cancelled.'); }
  if (today < tk.from) { await log('notyet', tk); return out('notyet', 'Not valid yet. It starts on ' + tk.from + '.'); }
  if (today > tk.to) { await log('expired', tk); return out('expired', 'This voucher expired on ' + tk.to + '.'); }
  if (b.peek === true) return out('valid', 'Valid. ' + (tk.uses - tk.used) + ' use(s) left.');
  const r = await env.DB.prepare("UPDATE docs SET data=json_set(data,'$.used',json_extract(data,'$.used')+1,'$.last',?), ver=ver+1, upd=? WHERE tn=? AND path=? AND json_extract(data,'$.status')='valid' AND json_extract(data,'$.used')<json_extract(data,'$.uses')").bind(now, now, env.T, 'tix/tk_' + v).run();
  if (Number(r.meta && r.meta.changes) !== 1) { const t2 = (await get(env, 'tk_' + v)) || tk; await log('used', t2); return { ...out('used', 'Already used.'), used: t2.used, last: t2.last }; }
  await log('ok', tk);
  return { ...out('ok', 'Welcome.'), used: tk.used + 1 };
}

/* ---------- gift vouchers ---------- */
async function gvIssue(env, b, w) {
  need(isFin(w), 'Only finance or an administrator can issue gift vouchers.');
  const amt = money(b.amt); if (amt <= 0) bad('Enter the value of the gift voucher.');
  const gc = code(10), exp = /^\d{4}-\d{2}-\d{2}$/.test(String(b.exp || '')) ? b.exp : '';
  const g = { t: 'gv', code: gc, amt, bal: amt, holder: str(b.holder, 80), exp, status: 'valid', sale: '', by: nameOf(w), at: Date.now(), note: str(b.note, 120), log: [] };
  await env.DB.batch([insStmt(env, 'gv_' + gc, g), bump(env, 'tix')]);
  return { gift: g };
}

/* ---------- reports and lists ---------- */
const between = (f, t) => [/^\d{4}-\d{2}-\d{2}$/.test(String(f)) ? f : '0000-00-00', /^\d{4}-\d{2}-\d{2}$/.test(String(t)) ? t : '9999-99-99'];
async function salesIn(env, f, t, extra) {
  const [a, c] = between(f, t);
  return rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('sl') + " AND json_extract(data,'$.day')>=? AND json_extract(data,'$.day')<=?" + (extra || '') + ' ORDER BY json_extract(data,\'$.at\') DESC LIMIT 2000', a, c);
}
const dayOf = (ms, off) => localDate(ms, off);

// Cash a cashier took at a gate on a day (approved cash receipts only), worked out on the server.
async function expectedCash(env, day, gate, cashier) {
  const sl = (await salesIn(env, day, day)).filter((s) => s.status === 'approved' && s.mode === 'cash' && (!gate || (s.gate || '') === gate) && (!cashier || s.rcby === cashier));
  return { cash: Math.round(sl.reduce((x, s) => x + (s.due || 0), 0) * 100) / 100, n: sl.length, name: sl[0] ? sl[0].rcbyName : '' };
}
async function report(env, b, cfg) {
  const id = String(b.id || ''), [f, t] = between(b.from, b.to), off = ((await getDoc(env, 'settings/main')) || {}).tzOffset, o = off == null ? 180 : +off;
  const sales = id.startsWith('tx_gate') || id === 'tx_gv' || id === 'tx_cashup' ? [] : await salesIn(env, f, t);
  const ok = sales.filter((s) => s.status === 'approved');
  const sum = (a, k) => Math.round(a.reduce((x, y) => x + (y[k] || 0), 0) * 100) / 100;
  if (id === 'tx_sales') return { cols: ['Receipt', 'Date', 'Client', 'Phone', 'What was bought', 'Payment', 'Reference', '#Amount', 'Status', 'Sold by', 'Approved by'], rows: sales.map((s) => [s.rcno || '(' + s.payref + ')', s.day, s.cust.name, s.cust.phone, s.lines.map((l) => l.qty + ' x ' + l.name).join(', '), (s.gv ? 'Gift voucher + ' : '') + s.mode, (s.ref && s.ref.code) || s.payref, s.total, s.status, s.byName, s.rcbyName || '']) };
  if (id === 'tx_items') { const m = {}; ok.forEach((s) => s.lines.forEach((l) => { const k = l.name; m[k] = m[k] || { n: 0, v: 0 }; m[k].n += l.qty; m[k].v += l.total; })); return { cols: ['Item or package', '#Quantity sold', '#Amount'], rows: Object.keys(m).sort().map((k) => [k, m[k].n, Math.round(m[k].v * 100) / 100]) }; }
  if (id === 'tx_modes') { const m = {}; ok.forEach((s) => { const k = s.mode; m[k] = m[k] || { n: 0, v: 0 }; m[k].n++; m[k].v += s.due; if (s.gv) { m.giftvoucher = m.giftvoucher || { n: 0, v: 0 }; m.giftvoucher.n++; m.giftvoucher.v += s.gv.amt; } }); return { cols: ['Payment mode', '#Receipts', '#Amount'], rows: Object.keys(m).sort().map((k) => [k === 'giftvoucher' ? 'Gift voucher (part payment)' : k, m[k].n, Math.round(m[k].v * 100) / 100]) }; }
  if (id === 'tx_cash') { const m = {}; ok.filter((s) => s.mode === 'cash').forEach((s) => { const k = dayOf(s.rcat, o) + '|' + s.rcbyName; m[k] = m[k] || { n: 0, v: 0 }; m[k].n++; m[k].v += s.due; }); return { cols: ['Date', 'Cash received by', '#Receipts', '#Cash to bank'], rows: Object.keys(m).sort().map((k) => [k.split('|')[0], k.split('|')[1], m[k].n, Math.round(m[k].v * 100) / 100]) }; }
  if (id === 'tx_bygate') { const m = {}; ok.forEach((s) => { const k = (s.gate || 'Not recorded') + '|' + (s.rcbyName || s.byName); m[k] = m[k] || { n: 0, cash: 0, other: 0 }; m[k].n++; if (s.mode === 'cash') m[k].cash += s.due; else m[k].other += s.due; }); const r2 = (x) => Math.round(x * 100) / 100; return { cols: ['Gate', 'Cashier', '#Receipts', '#Cash', '#Other payments', '#Total'], rows: Object.keys(m).sort().map((k) => [k.split('|')[0], k.split('|')[1], m[k].n, r2(m[k].cash), r2(m[k].other), r2(m[k].cash + m[k].other)]) }; }
  if (id === 'tx_cashup') { const cu = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('cu') + " AND json_extract(data,'$.day')>=? AND json_extract(data,'$.day')<=? ORDER BY json_extract(data,'$.day') DESC LIMIT 2000", f, t); return { cols: ['Date', 'Gate', 'Cashier', '#Receipts', '#Expected cash', '#Counted', '#Difference', 'Note', 'Recorded by'], rows: cu.map((x) => [x.day, x.gate, x.cashierName, x.receipts, x.expected, x.counted, x.diff, x.note, x.by]) }; }
  if (id === 'tx_pend') return { cols: ['Date', 'Payment ref', 'Client', 'Mode', 'Reference', '#Amount due', 'Sold by'], rows: sales.filter((s) => s.status === 'pending').map((s) => [s.day, s.payref, s.cust.name, s.mode, (s.ref && s.ref.code) || '', s.due, s.byName]) };
  if (id === 'tx_void') return { cols: ['Receipt', 'Date', 'Client', '#Amount', 'Status', 'Reason', 'By'], rows: sales.filter((s) => s.status === 'void' || s.status === 'rejected').map((s) => [s.rcno || s.payref, s.day, s.cust.name, s.total, s.status, s.reason || '', s.voidBy || s.rjBy || '']) };
  if (id === 'tx_gate') { const sc = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('sc') + " AND json_extract(data,'$.day')>=? AND json_extract(data,'$.day')<=? ORDER BY json_extract(data,'$.at') DESC LIMIT 3000", f, t); return { cols: ['Date', 'Time', 'Voucher', 'Holder', 'Gate', 'Result', 'Scanned by'], rows: sc.map((x) => { const d = new Date(x.at + o * 60000); return [x.day, d.toISOString().slice(11, 16), x.item || x.code, x.holder, x.gate, x.res === 'ok' ? 'Admitted' : x.res, x.by]; }) }; }
  if (id === 'tx_gv') { const g = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('gv') + ' LIMIT 2000'); return { cols: ['Code', 'Holder', '#Value', '#Balance', 'Expires', 'Status', 'Issued by'], rows: g.map((x) => [x.code, x.holder, x.amt, x.bal, x.exp, x.status, x.by]) }; }
  bad('Unknown report.');
}

/* ---------- routes ---------- */
export async function tixRoute(req, env, path, b, who) {
  needMod(env, 'tickets');
  const act = path.replace(/^\/api\/tix\//, '');
  if (act === 'pub-check') {
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    await throttle(env, 'tx|' + ip, false);
    const p = pull(b.q), v = norm(p.v); if (v.length < 8) { await throttle(env, 'tx|' + ip, true); return J({ kind: 'none' }); }
    if (p.k === 'r') { const s = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('sl') + " AND json_extract(data,'$.rtok')=? LIMIT 1", v))[0]; if (!s) { await throttle(env, 'tx|' + ip, true); return J({ kind: 'none' }); } return J({ kind: 'receipt', org: env.TEN && env.TEN.name, rcno: s.rcno, day: s.day, total: s.total, status: s.status, mode: s.mode }); }
    const tk = await get(env, 'tk_' + v); if (!tk || tk.t !== 'tk') { await throttle(env, 'tx|' + ip, true); return J({ kind: 'none' }); }
    const s = await get(env, tk.sale);
    return J({ kind: 'ticket', org: env.TEN && env.TEN.name, item: tk.item, holder: tk.holder, from: tk.from, to: tk.to, uses: tk.uses, used: tk.used, status: tk.status === 'valid' && s && s.status === 'approved' ? 'valid' : 'void', rcno: tk.rcno });
  }
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.');
  const cfg = await tixCfg(env);
  need(isSeller(who) || isFin(who) || isGate(who), 'You have no ticketing rights.');
  switch (act) {
    case 'cfg': { const c = await catalog(env); return J({ cfg, its: c.its, pks: c.pks, me: { sell: isSeller(who), fin: isFin(who), gate: isGate(who), admin: isAdmin(who), sellGates: gatesFor(cfg, who, 'sell'), scanGates: gatesFor(cfg, who, 'scan') } }); }
    case 'cfg-save': {
      need(isAdmin(who), 'Only an administrator changes ticketing settings.');
      const d = b.cfg || {}, modes = {}; MODES.forEach((m) => { const x = (d.modes || {})[m] || {}; modes[m] = { on: x.on !== false, by: x.by === 'receiver' ? 'receiver' : 'finance' }; });
      const n = { t: 'cfg', prefix: str(d.prefix, 6).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'RCT', vat: Math.min(30, Math.max(0, Number(d.vat) || 0)), modes, pay: str(d.pay, 600), foot: str(d.foot, 300), gates: String(Array.isArray(d.gates) ? d.gates.join('\n') : d.gates || '').split('\n').map((g) => str(g, 40)).filter(Boolean).slice(0, 12), gv: d.gv !== false };
      n.assign = cleanAssign(d.assign, n.gates);
      await env.DB.batch([putStmt(env, 'tix', 'cfg', n), bump(env, 'tix')]); return J({ ok: true });
    }
    case 'item-save': { need(isAdmin(who), 'Only an administrator changes items and prices.'); const id = b.id && /^it_[a-z0-9]+$/.test(b.id) ? b.id : 'it_' + rnd(4); await env.DB.batch([putStmt(env, 'tix', id, itemClean(b.data || {})), bump(env, 'tix')]); return J({ ok: true, id }); }
    case 'pkg-save': { need(isAdmin(who), 'Only an administrator changes packages and prices.'); const id = b.id && /^pk_[a-z0-9]+$/.test(b.id) ? b.id : 'pk_' + rnd(4); await env.DB.batch([putStmt(env, 'tix', id, await pkgClean(env, b.data || {})), bump(env, 'tix')]); return J({ ok: true, id }); }
    case 'cat-del': {
      need(isAdmin(who), 'Only an administrator changes the catalogue.');
      if (!/^(it|pk)_[a-z0-9]+$/.test(String(b.id))) bad('Bad id.');
      if (b.id.startsWith('it_')) { const used = (await catalog(env)).pks.find((p) => p.lines.some((l) => l.item === b.id)); if (used) bad('This item is part of the package "' + used.name + '". Remove it there first, or switch the item off instead.'); }
      await env.DB.batch([delStmt(env, b.id), bump(env, 'tix')]); return J({ ok: true });
    }
    case 'cashup-list': {
      need(isFin(who) || isSeller(who), 'No access.');
      const [a, c] = between(b.from, b.to); let r = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('cu') + " AND json_extract(data,'$.day')>=? AND json_extract(data,'$.day')<=? ORDER BY json_extract(data,'$.at') DESC LIMIT 500", a, c);
      if (!isFin(who)) r = r.filter((x) => x.cashier === who.id);
      return J({ cashups: r });
    }
    case 'cashup-expected': {
      need(isFin(who) || isSeller(who), 'No access.');
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(b.day || '')) ? b.day : null; if (!day) bad('Choose the day.');
      const cashier = isFin(who) ? str(b.cashier, 40) : who.id;
      return J(await expectedCash(env, day, str(b.gate, 40), cashier));
    }
    case 'cashup-save': {
      need(isFin(who), 'Only finance or an administrator records a cash-up.');
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(b.day || '')) ? b.day : bad('Choose the day.'), gate = cfg.gates.includes(b.gate) ? b.gate : bad('Choose the gate.'), cashier = str(b.cashier, 40); if (!cashier) bad('Choose the cashier.');
      const ex = await expectedCash(env, day, gate, cashier), counted = money(b.counted), id = 'cu_' + rnd(6);
      const d = { t: 'cu', day, gate, cashier, cashierName: ex.name || str(b.cashierName, 60), at: Date.now(), expected: ex.cash, receipts: ex.n, counted, diff: Math.round((counted - ex.cash) * 100) / 100, note: str(b.note, 200), by: nameOf(who) };
      if (d.diff !== 0 && d.note.length < 3) bad('There is a difference. Write a short note explaining it.');
      await env.DB.batch([insStmt(env, id, d), bump(env, 'tix')]); return J({ ok: true, id, cashup: { id, ...d } });
    }
    case 'create': return J(await create(env, b, who, cfg));
    case 'approve': return J(await approve(env, b, who, cfg));
    case 'reject': return J(await reject(env, b, who, cfg));
    case 'void': return J(await voidSale(env, b, who));
    case 'void-ticket': {
      need(isFin(who), 'Only finance or an administrator can cancel a voucher.');
      const v = norm(b.code), tk = await get(env, 'tk_' + v); if (!tk || tk.t !== 'tk') fail('not_found', 'Voucher not found.');
      const reason = str(b.reason, 200); if (!reason) bad('Give a reason.');
      await env.DB.batch([putStmt(env, 'tix', 'tk_' + v, { ...tk, status: 'void', voidReason: reason }), bump(env, 'tix')]); return J({ ok: true });
    }
    case 'list': {
      need(isSeller(who) || isFin(who), 'You cannot see sales.');
      const [f, t] = between(b.from, b.to); let x = '', a = [];
      if (['pending', 'approved', 'rejected', 'void'].includes(b.status)) x += " AND json_extract(data,'$.status')='" + b.status + "'";
      if (MODES.includes(b.mode)) x += " AND json_extract(data,'$.mode')='" + b.mode + "'";
      const q = str(b.q, 40).toLowerCase();
      let list = await salesIn(env, f, t, x);
      if (q) list = list.filter((s) => [s.rcno, s.payref, s.cust.name, s.cust.phone, s.cust.idno, s.ref && s.ref.code].join(' ').toLowerCase().includes(q));
      void a;
      return J({ sales: list.slice(0, 300), more: list.length > 300 });
    }
    case 'sale': {
      need(isSeller(who) || isFin(who), 'You cannot see sales.');
      const s = await get(env, b.id); if (!s || s.t !== 'sl') fail('not_found', 'Sale not found.');
      const tix = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('tk') + " AND json_extract(data,'$.sale')=? ORDER BY json_extract(data,'$.n')", b.id);
      const gvs = []; for (const gc of s.gvs || []) { const g = await get(env, 'gv_' + gc); if (g) gvs.push(g); }
      return J({ sale: { ...s, id: b.id }, tix, gvs, org: env.TEN && env.TEN.name });
    }
    case 'check': return J(await check(env, b.q));
    case 'scan': return J(await scan(env, b, who, cfg));
    case 'gate': {                                                 // today's gate figures and the latest scans
      need(isGate(who), 'You cannot see the gate.');
      const off = ((await getDoc(env, 'settings/main')) || {}).tzOffset, today = localDate(Date.now(), off == null ? 180 : +off);
      const sc = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('sc') + " AND json_extract(data,'$.day')=? ORDER BY json_extract(data,'$.at') DESC LIMIT 400", today);
      return J({ today, admitted: sc.filter((x) => x.res === 'ok').length, refused: sc.filter((x) => x.res !== 'ok').length, recent: sc.slice(0, 25) });
    }
    case 'gv-issue': return J(await gvIssue(env, b, who));
    case 'gv-check': { const g = await get(env, 'gv_' + norm(b.code)); if (!g || g.t !== 'gv') fail('not_found', 'No gift voucher with that code.'); return J({ gift: g }); }
    case 'gv-list': { need(isFin(who), 'Only finance or an administrator sees gift vouchers.'); return J({ gifts: (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('gv') + ' ORDER BY json_extract(data,\'$.at\') DESC LIMIT 500')) }); }
    case 'gv-void': {
      need(isFin(who), 'Only finance or an administrator can cancel a gift voucher.');
      const g = await get(env, 'gv_' + norm(b.code)); if (!g || g.t !== 'gv') fail('not_found', 'Gift voucher not found.');
      await env.DB.batch([putStmt(env, 'tix', 'gv_' + g.code, { ...g, status: 'void', bal: 0 }), bump(env, 'tix')]); return J({ ok: true });
    }
    case 'report': { need(isSeller(who) || isFin(who) || isGate(who), 'No access.'); return J(await report(env, b, cfg)); }
    case 'stats': {
      need(isSeller(who) || isFin(who), 'You cannot see sales.');
      const off = ((await getDoc(env, 'settings/main')) || {}).tzOffset, today = localDate(Date.now(), off == null ? 180 : +off), s = await salesIn(env, today, today), ok = s.filter((x) => x.status === 'approved');
      return J({ today, count: ok.length, amount: Math.round(ok.reduce((a, x) => a + x.total, 0) * 100) / 100, pending: (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='tix' AND " + T('sl') + " AND json_extract(data,'$.status')='pending'")).length });
    }
    default: fail('not_found', 'Unknown action.');
  }
}
