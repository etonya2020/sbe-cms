// Stores and procurement: items, suppliers, goods received (purchases and fees paid in kind), issues and supplier payments.
// One collection, 'stk'. Records are never edited or deleted: a mistake is voided with a reason. The server issues the numbers
// and refuses an issue that would take stock below zero.
import { hasRight, fail, getDoc } from './lib.js';

export const mayStores = (who) => hasRight(who, 'stores');
export const mayProc = (who) => hasRight(who, 'procure');
const isBoss = (who) => who.lvl >= 3;
const DAYRE = /^\d{4}-\d\d-\d\d$/;
export const SPAY_METHODS = ['Cash', 'M-Pesa', 'Bank', 'Cheque', 'Other'];
const cut = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const okDay = (d, now) => DAYRE.test(d || '') && Date.parse(d + 'T00:00:00Z') <= now + 2 * 86400000;
const money = (n) => Math.round(n * 100) / 100, qty3 = (n) => Math.round(n * 1000) / 1000;

// stock on hand of one item, in one store ('' is the main store) or, when no store is given, in all stores together.
// received (not void) - issued (not void) + transferred in - transferred out
const inStore = (store) => (store === undefined ? ['', []] : [" AND COALESCE(json_extract(d.data,'$.store'),'')=?", [store]]);
async function sumLines(env, t, item, field, store) {
  const w = store === undefined ? ['', []] : [" AND COALESCE(json_extract(d.data,'$." + field + "'),'')=?", [store]];
  const r = await env.DB.prepare("SELECT COALESCE(SUM(json_extract(l.value,'$.qty')),0) s FROM docs d, json_each(d.data,'$.lines') l WHERE d.tn=? AND d.col='stk' AND json_extract(d.data,'$.t')=? AND json_extract(d.data,'$.void') IS NOT 1 AND json_extract(l.value,'$.item')=?" + w[0]).bind(env.T, t, item, ...w[1]).first();
  return (r && r.s) || 0;
}
export async function stockOf(env, item, store) {
  const rec = await sumLines(env, 'sg', item, 'store', store);
  const [w, wp] = inStore(store);
  const x = await env.DB.prepare("SELECT COALESCE(SUM(json_extract(d.data,'$.qty')),0) s FROM docs d WHERE d.tn=? AND d.col='stk' AND json_extract(d.data,'$.t')='sx' AND json_extract(d.data,'$.void') IS NOT 1 AND json_extract(d.data,'$.item')=?" + w).bind(env.T, item, ...wp).first();
  let net = rec - ((x && x.s) || 0);
  if (store !== undefined) net += (await sumLines(env, 'sm', item, 'to', store)) - (await sumLines(env, 'sm', item, 'from', store));
  return qty3(net);
}
// store ids: '' is the main store; others are 'ss_' records that must exist and be active
async function storeOk(env, st, label) {
  if (st == null || st === '') return '';
  const d = await getDoc(env, 'stk/' + st);
  if (!d || d.t !== 'ss') fail('invalid_argument', 'The ' + (label || 'store') + ' does not exist.');
  if (d.active === false) fail('invalid_argument', d.name + ' is marked inactive.');
  return st;
}
// quantity of each item already received against a purchase order (not void), plus those in the same batch
async function poReceived(env, po, item) {
  const r = await env.DB.prepare("SELECT COALESCE(SUM(json_extract(l.value,'$.qty')),0) s FROM docs d, json_each(d.data,'$.lines') l WHERE d.tn=? AND d.col='stk' AND json_extract(d.data,'$.t')='sg' AND json_extract(d.data,'$.po')=? AND json_extract(d.data,'$.void') IS NOT 1 AND json_extract(l.value,'$.item')=?").bind(env.T, po, item).first();
  return (r && r.s) || 0;
}
// next number for a series; several records saved in one batch are all checked before any is stored, so the numbers already given are remembered
async function nextNo(env, pre) {
  const r = await env.DB.prepare("SELECT MAX(CAST(json_extract(data,'$.n') AS INTEGER)) m FROM docs WHERE tn=? AND col='stk' AND json_extract(data,'$.pre')=?").bind(env.T, pre).first();
  env.__sn = env.__sn || {}; const k = env.T + '|' + pre;
  const n = Math.max((r && r.m) || 0, env.__sn[k] || 0) + 1; env.__sn[k] = n;
  return { n, no: pre + '-' + String(n).padStart(6, '0') };
}
async function itemDoc(env, id) { const it = await getDoc(env, 'stk/' + id); return it && it.t === 'si' ? it : null }

export async function checkStores(env, who, op, col, id, data) {
  const deny = (m) => fail('permission_denied', m || 'Your role does not allow this change.');
  const bad = (m) => fail('invalid_argument', m);
  if (op === 'delete') deny('Stores records are never deleted. Void the entry with a reason, or mark an item, store or supplier inactive.');
  const now = Date.now(), by = who.id || 'developer';
  const m = /^(si|sp|ss|sg|sx|sy|sm|sr|so)_[A-Za-z0-9]{6,40}$/.exec(id);
  if (!m) bad('Bad record.');
  const kind = m[1], old = await getDoc(env, col + '/' + id);
  // storekeeper: items, stores, deliveries, issues, transfers. procurement officer: purchase orders. either: suppliers, supplier payments and requisitions.
  const sk = mayStores(who), pr = mayProc(who);
  if (!(kind === 'so' ? pr : ['sr', 'sp', 'sy'].includes(kind) ? sk || pr : sk)) deny(kind === 'so' ? 'Only the procurement officer and administrators raise purchase orders.' : 'Only the storekeeper and administrators change stores records.');

  /* ---- items, stores and suppliers: editable lists ---- */
  if (kind === 'si' || kind === 'sp' || kind === 'ss') {
    const d = op === 'set' ? data : { ...(old || {}), ...data };
    if (!d || d.t !== kind) bad('Bad record.');
    d.name = cut(d.name, 80); if (!d.name) bad('Give it a name.');
    const dup = await env.DB.prepare("SELECT path FROM docs WHERE tn=? AND col='stk' AND json_extract(data,'$.t')=? AND lower(json_extract(data,'$.name'))=lower(?) AND path<>? LIMIT 1").bind(env.T, kind, d.name, 'stk/' + id).first();
    if (dup) bad('There is already one called ' + d.name + '.');
    if (kind === 'si') {
      d.unit = cut(d.unit, 20) || 'pcs'; d.cat = cut(d.cat, 40);
      for (const k of ['val', 'reorder']) { const v = d[k] == null || d[k] === '' ? 0 : d[k]; if (!(typeof v === 'number' && isFinite(v) && v >= 0 && v <= 1e8)) bad('Check the ' + (k === 'val' ? 'value per unit' : 're-order level') + '.'); d[k] = money(v) }
    } else if (kind === 'sp') { d.phone = cut(d.phone, 30); d.pin = cut(d.pin, 20); d.note = cut(d.note, 200) }
    else { d.keeper = cut(d.keeper, 60); d.where = cut(d.where, 80) }
    d.active = d.active !== false;
    if (op === 'set') Object.assign(data, d); else Object.assign(data, { name: d.name, active: d.active, ...(kind === 'si' ? { unit: d.unit, cat: d.cat, val: d.val, reorder: d.reorder } : kind === 'sp' ? { phone: d.phone, pin: d.pin, note: d.note } : { keeper: d.keeper, where: d.where }) });
    return;
  }

  /* ---- records that are created once; only void, approval or closing can follow ---- */
  if (old || op === 'update') {
    if (!old) bad('That entry does not exist.');
    const keys = Object.keys(data || {}), voidK = ['void', 'voidWhy', 'voidBy', 'voidAt'];
    const decK = kind === 'sr' ? ['dec', 'decWhy', 'decBy', 'decAt'] : kind === 'so' ? ['appr', 'apprBy', 'apprAt', 'closed', 'closeWhy', 'closeBy'] : [];
    if (op === 'set' || keys.some((k) => !voidK.concat(decK).includes(k))) deny('An entry cannot be changed. Void it with a reason and make a new one.');
    if (old.void) bad('This entry is already void.');
    if (kind === 'sr' && 'dec' in data) {
      if (!isBoss(who)) deny('Only an administrator or manager approves or rejects a requisition.');
      if (old.dec) bad('This requisition was already decided.');
      if (data.dec !== 'approved' && data.dec !== 'rejected') bad('Approve or reject.');
      if (data.dec === 'rejected' && !String(data.decWhy || '').trim()) bad('Give the reason for rejecting.');
      data.decWhy = cut(data.decWhy, 200); data.decBy = by; data.decAt = now; return;
    }
    if (kind === 'so' && 'appr' in data) {
      if (!isBoss(who)) deny('Only an administrator or manager approves a purchase order.');
      if (old.appr) bad('This order is already approved.');
      if (old.closed) bad('This order is closed.');
      if (data.appr !== true) bad('Bad approval.');
      data.apprBy = by; data.apprAt = now; return;
    }
    if (kind === 'so' && 'closed' in data) {
      if (data.closed !== true || !String(data.closeWhy || '').trim()) bad('Give the reason for closing the order short.');
      if (!old.appr) bad('Void an order that was never approved instead of closing it.');
      data.closeWhy = cut(data.closeWhy, 200); data.closeBy = by; return;
    }
    if (data.void !== true || !String(data.voidWhy || '').trim()) bad('Give the reason for voiding.');
    if (kind === 'so') {
      const g = await env.DB.prepare("SELECT json_extract(data,'$.no') no FROM docs WHERE tn=? AND col='stk' AND json_extract(data,'$.t')='sg' AND json_extract(data,'$.po')=? AND json_extract(data,'$.void') IS NOT 1 LIMIT 1").bind(env.T, id).first();
      if (g) bad('Goods were already received on this order (' + g.no + '). Void the delivery first, or close the order short.');
    }
    if (kind === 'sr') {
      const x = await env.DB.prepare("SELECT json_extract(data,'$.no') no FROM docs WHERE tn=? AND col='stk' AND json_extract(data,'$.t')='sx' AND json_extract(data,'$.req')=? AND json_extract(data,'$.void') IS NOT 1 LIMIT 1").bind(env.T, id).first();
      if (x) bad('Stock was already issued against this requisition (' + x.no + ').');
    }
    if (kind === 'sg') {
      const fe = await env.DB.prepare("SELECT json_extract(data,'$.no') no FROM docs WHERE tn=? AND col='feepay' AND json_extract(data,'$.grn')=? AND json_extract(data,'$.void') IS NOT 1 LIMIT 1").bind(env.T, id).first();
      if (fe) bad('This delivery was credited to fees on receipt ' + fe.no + '. Void that fee receipt first.');
      for (const l of old.lines || []) if ((await stockOf(env, l.item, old.store || '')) - l.qty < -0.0005) bad('Voiding this delivery would take stock of an item below zero, because some of it was already issued or moved. Void those entries first.');
    }
    if (kind === 'sm') {
      for (const l of old.lines || []) if ((await stockOf(env, l.item, old.to || '')) - l.qty < -0.0005) bad('Voiding this transfer would take stock below zero in the receiving store, because some of it was already issued or moved on.');
    }
    data.voidWhy = String(data.voidWhy).trim().slice(0, 200); data.voidBy = by; data.voidAt = now; return;
  }
  const d = data || {};
  if (!okDay(d.date, now)) bad('The date is not valid.');
  d.note = cut(d.note, 300);
  delete d.void; delete d.voidWhy; delete d.voidBy; delete d.voidAt;
  const lineList = async (needPrice, max) => {
    if (!Array.isArray(d.lines) || !d.lines.length || d.lines.length > (max || 30)) bad('Add between 1 and ' + (max || 30) + ' items.');
    const seen = new Set(), lines = []; let total = 0;
    for (const l of d.lines) {
      const it = await itemDoc(env, String(l && l.item)); if (!it) bad('One of the items does not exist.');
      if (it.active === false) bad(it.name + ' is marked inactive.');
      if (seen.has(l.item)) bad('List ' + it.name + ' only once.'); seen.add(l.item);
      if (!(typeof l.qty === 'number' && isFinite(l.qty) && l.qty > 0 && l.qty <= 1e7)) bad('Enter a quantity above zero for ' + it.name + '.');
      const o = { item: l.item, qty: qty3(l.qty) };
      if (needPrice) { const price = l.price == null || l.price === '' ? 0 : l.price; if (!(typeof price === 'number' && isFinite(price) && price >= 0 && price <= 1e7)) bad('Check the price of ' + it.name + '.'); o.price = money(price); total += o.qty * o.price }
      lines.push(o);
    }
    d.lines = lines; if (needPrice) d.total = money(total);
  };
  // each batch remembers what it has already taken from a store, because every check runs before anything is stored
  const take = async (store, lines, what) => {
    env.__iss = env.__iss || {};
    for (const l of lines) {
      const it = await itemDoc(env, l.item), k = env.T + '|' + l.item + '|' + store;
      const have = (await stockOf(env, l.item, store)) - (env.__iss[k] || 0);
      if (l.qty > have + 0.0005) bad('Only ' + qty3(have) + ' ' + it.unit + ' of ' + it.name + ' is in ' + (store ? (await getDoc(env, 'stk/' + store)).name : 'stock') + (what || '') + '.');
      env.__iss[k] = (env.__iss[k] || 0) + l.qty;
    }
  };
  const number = async (pre) => { const s = await nextNo(env, pre); d.pre = pre; d.n = s.n; d.no = s.no; d.by = by; d.at = now };

  if (kind === 'sg') {
    if (d.t !== 'sg') bad('Bad delivery.');
    if (d.kind !== 'purchase' && d.kind !== 'inkind') bad('Say whether this is a purchase or fees paid in kind.');
    d.store = await storeOk(env, d.store, 'receiving store');
    await lineList(true);
    d.dnote = cut(d.dnote, 40); d.inv = cut(d.inv, 40); d.from = cut(d.from, 80);
    if (d.kind === 'purchase') {
      const sp = await getDoc(env, 'stk/' + d.sup); if (!sp || sp.t !== 'sp') bad('Choose the supplier.');
      if (!d.dnote && !d.inv) bad('Enter the delivery note number or the invoice number from the supplier.');
      delete d.stu;
      if (d.po) {
        const po = await getDoc(env, 'stk/' + d.po);
        if (!po || po.t !== 'so') bad('That purchase order does not exist.');
        if (po.void) bad('Purchase order ' + po.no + ' is void.'); if (!po.appr) bad('Purchase order ' + po.no + ' is not approved yet.'); if (po.closed) bad('Purchase order ' + po.no + ' is closed.');
        if (po.sup !== d.sup) bad('Purchase order ' + po.no + ' is for another supplier.');
        env.__po = env.__po || {};
        for (const l of d.lines) {
          const pl = po.lines.find((x) => x.item === l.item); if (!pl) bad('One of the items is not on purchase order ' + po.no + '.');
          const k = env.T + '|' + d.po + '|' + l.item, left = pl.qty - (await poReceived(env, d.po, l.item)) - (env.__po[k] || 0);
          if (l.qty > left + 0.0005) bad('Only ' + qty3(left) + ' more of ' + (await itemDoc(env, l.item)).name + ' is still to be delivered on ' + po.no + '.');
          env.__po[k] = (env.__po[k] || 0) + l.qty;
        }
      }
    } else {
      const stu = await getDoc(env, 'pupils/' + d.stu); if (!stu || stu.t !== 'st') bad('Choose the student whose fees this pays.');
      if (!(d.total > 0)) bad('Put a value on the items (value per unit) so the fee account can be credited.');
      delete d.sup; delete d.inv; delete d.po;
    }
    await number('GRN'); return;
  }
  if (kind === 'sx') {
    if (d.t !== 'sx') bad('Bad issue.');
    d.store = await storeOk(env, d.store, 'store');
    const it = await itemDoc(env, String(d.item)); if (!it) bad('That item does not exist.');
    if (!(typeof d.qty === 'number' && isFinite(d.qty) && d.qty > 0 && d.qty <= 1e7)) bad('Enter a quantity above zero.');
    d.qty = qty3(d.qty); d.to = cut(d.to, 80); if (!d.to) bad('Say who or what it is issued to (for example Kitchen).');
    if (d.req) {
      const rq = await getDoc(env, 'stk/' + d.req); if (!rq || rq.t !== 'sr') bad('That requisition does not exist.');
      if (rq.void || rq.dec !== 'approved') bad('Requisition ' + rq.no + ' is not approved.');
      if (!rq.lines.some((l) => l.item === d.item)) bad('That item is not on requisition ' + rq.no + '.');
    }
    await take(d.store, [{ item: d.item, qty: d.qty }]);
    await number('ISS'); return;
  }
  if (kind === 'sm') {
    if (d.t !== 'sm') bad('Bad transfer.');
    d.from = await storeOk(env, d.from, 'sending store'); d.to = await storeOk(env, d.to, 'receiving store');
    if (d.from === d.to) bad('Choose two different stores.');
    await lineList(false);
    await take(d.from, d.lines, '');
    await number('TRF'); return;
  }
  if (kind === 'sr') {
    if (d.t !== 'sr') bad('Bad requisition.');
    d.store = await storeOk(env, d.store, 'store'); d.dept = cut(d.dept, 80); if (!d.dept) bad('Say which department or person is asking.');
    d.needed = d.needed && DAYRE.test(d.needed) ? d.needed : ''; delete d.dec; delete d.decWhy; delete d.decBy; delete d.decAt;
    await lineList(false);
    await number('REQ'); return;
  }
  if (kind === 'so') {
    if (d.t !== 'so') bad('Bad purchase order.');
    const sp = await getDoc(env, 'stk/' + d.sup); if (!sp || sp.t !== 'sp') bad('Choose the supplier.');
    if (sp.active === false) bad(sp.name + ' is marked inactive.');
    d.store = await storeOk(env, d.store, 'delivery store'); d.expected = d.expected && DAYRE.test(d.expected) ? d.expected : ''; d.terms = cut(d.terms, 120);
    if (d.req) { const rq = await getDoc(env, 'stk/' + d.req); if (!rq || rq.t !== 'sr' || rq.void || rq.dec !== 'approved') bad('The requisition must exist and be approved.'); } else delete d.req;
    await lineList(true);
    delete d.appr; delete d.apprBy; delete d.apprAt; delete d.closed; delete d.closeWhy; delete d.closeBy;
    await number('LPO'); return;
  }
  if (kind === 'sy') {
    if (d.t !== 'sy') bad('Bad payment.');
    const sp = await getDoc(env, 'stk/' + d.sup); if (!sp || sp.t !== 'sp') bad('Choose the supplier.');
    if (!(typeof d.amt === 'number' && isFinite(d.amt) && d.amt > 0 && d.amt <= 1e9)) bad('Enter an amount above zero.');
    d.amt = money(d.amt); if (!SPAY_METHODS.includes(d.method)) bad('Choose how it was paid.');
    d.ref = cut(d.ref, 60); d.inv = cut(d.inv, 40);
    await number('SPAY'); return;
  }
}
