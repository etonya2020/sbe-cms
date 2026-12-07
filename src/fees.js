// School fees: fee structure by term and level, payments, waivers and receipts.
// The ledger is append-only: an entry is never changed or deleted, only voided with a reason. The server stamps the receipt number, time and cashier.
import { hasRight, fail, getDoc } from './lib.js';

const DAYRE = /^\d{4}-\d\d-\d\d$/;
const TYPES = ['pay', 'waiver', 'charge', 'refund', 'bf', 'bfc'], METHODS = ['Cash', 'M-Pesa', 'Bank', 'Cheque', 'Other'], PAY_METHODS = METHODS.concat('In kind');
const PREFIX = { pay: 'RCPT', refund: 'REF', waiver: 'WVR', charge: 'CHG', bf: 'BF', bfc: 'BF' };

export const feAllowed = (who) => hasRight(who, 'fees');

export async function checkFees(env, who, op, col, id, data) {
  const deny = (m) => fail('permission_denied', m || 'Your role does not allow this change.');
  const bad = (m) => fail('invalid_argument', m);
  if (!feAllowed(who)) deny('Only the bursar and administrators handle school fees.');
  const now = Date.now();
  if (col === 'fees') {
    if (op === 'delete') { if (/^fs_/.test(id)) return; deny() }
    if (id === 'cfg') { if (op === 'set' && !(data && data.t === 'cfg')) bad('Bad fees setup.'); return }
    if (!/^fs_[A-Za-z0-9_\-]{1,60}$/.test(id)) bad('Bad record.');
    const d = op === 'set' ? data : { ...((await getDoc(env, col + '/' + id)) || {}), ...data };
    if (op === 'set' && !(data && data.t === 'fs')) bad('Bad fee structure.');
    if (!String(d.term || '').trim() || !String(d.level || '').trim()) bad('Choose the term and the level.');
    if (!Array.isArray(d.items) || !d.items.length || d.items.length > 40) bad('Add between 1 and 40 fee items.');
    for (const it of d.items) {
      if (!String(it.name || '').trim() || String(it.name).length > 60) bad('Every fee item needs a name.');
      if (!(typeof it.amt === 'number' && isFinite(it.amt) && it.amt >= 0 && it.amt <= 1e8)) bad('Every fee item needs an amount.');
      if (it.who && !['all', 'day', 'boarding'].includes(it.who)) bad('Say whether an item is for all, day or boarding students.');
    }
    return;
  }
  // col === 'feepay': the ledger
  if (op === 'delete') deny('Fee records are never deleted. Void the entry with a reason instead.');
  if (!/^fp_[A-Za-z0-9]{6,40}$/.test(id)) bad('Bad record.');
  const old = await getDoc(env, col + '/' + id);
  if (op === 'update' || (op === 'set' && old)) {
    if (!old) bad('That entry does not exist.');
    const keys = Object.keys(data || {}), allowed = ['void', 'voidWhy', 'voidBy', 'voidAt'];
    if (op === 'set' || keys.some((k) => !allowed.includes(k))) deny('A fee entry cannot be changed. Void it with a reason and make a new one.');
    if (old.void) bad('This entry is already void.');
    if (data.void !== true || !String(data.voidWhy || '').trim()) bad('Give the reason for voiding.');
    data.voidWhy = String(data.voidWhy).trim().slice(0, 200); data.voidBy = who.id || 'developer'; data.voidAt = now; return;
  }
  const d = data || {};
  if (d.t !== 'fe') bad('Bad fee entry.');
  if (!TYPES.includes(d.type)) bad('Unknown entry type.');
  if (!(typeof d.amt === 'number' && isFinite(d.amt) && d.amt > 0 && d.amt <= 1e8)) bad('Enter an amount above zero.');
  d.amt = Math.round(d.amt * 100) / 100;
  const stu = await getDoc(env, 'pupils/' + d.stu); if (!stu || stu.t !== 'st') bad('That student does not exist.');
  if (!Number.isInteger(d.yr) || d.yr < 2000 || d.yr > 2100) bad('The year is not valid.');
  d.term = String(d.term || '').slice(0, 40);
  if (!DAYRE.test(d.date || '') || Date.parse(d.date + 'T00:00:00Z') > now + 2 * 86400000) bad('The date is not valid.');
  d.note = String(d.note || '').slice(0, 200); d.ref = String(d.ref || '').trim().slice(0, 60);
  delete d.ik; if (d.type !== 'pay' || d.method !== 'In kind') delete d.grn;
  if (d.type === 'pay' && d.method === 'In kind') {
    // fees paid in goods: the entry is built from a delivery the storekeeper recorded for this student, so the value and the items cannot be invented here
    const g = await getDoc(env, 'stk/' + d.grn);
    if (!g || g.t !== 'sg' || g.kind !== 'inkind') bad('Choose the delivery that was received as fees in kind.');
    if (g.void) bad('That delivery was voided.');
    if (g.stu !== d.stu) bad('That delivery belongs to another student.');
    const used = await env.DB.prepare("SELECT json_extract(data,'$.no') no FROM docs WHERE tn=? AND col='feepay' AND json_extract(data,'$.grn')=? AND json_extract(data,'$.void') IS NOT 1 LIMIT 1").bind(env.T, d.grn).first();
    if (used) bad('That delivery was already credited on receipt ' + used.no + '.');
    const names = {};
    for (const l of g.lines) { const it = await getDoc(env, 'stk/' + l.item); names[l.item] = it || {} }
    d.ik = g.lines.map((l) => ({ name: (names[l.item].name || '').slice(0, 80), unit: (names[l.item].unit || '').slice(0, 20), qty: l.qty, price: l.price }));
    d.amt = g.total; d.ref = g.no; if (!d.note) d.note = 'Paid in kind: ' + d.ik.map((x) => x.qty + ' ' + x.unit + ' ' + x.name).join(', ').slice(0, 150);
  } else if (d.type === 'pay' || d.type === 'refund') { if (!METHODS.includes(d.method)) bad('Choose how it was paid.'); }
  else d.method = '';
  if (d.type === 'pay' && d.ref && ['M-Pesa', 'Bank', 'Cheque'].includes(d.method)) {
    const dup = await env.DB.prepare("SELECT json_extract(data,'$.no') no FROM docs WHERE tn=? AND col='feepay' AND json_extract(data,'$.type')='pay' AND json_extract(data,'$.void') IS NOT 1 AND lower(json_extract(data,'$.ref'))=lower(?) LIMIT 1").bind(env.T, d.ref).first();
    if (dup) bad('That ' + d.method + ' reference was already recorded on receipt ' + dup.no + '.');
  }
  if ((d.type === 'waiver' || d.type === 'charge' || d.type === 'refund') && !d.note) bad('Say why (a note is needed for waivers, charges and refunds).');
  delete d.void; delete d.voidWhy; delete d.voidBy; delete d.voidAt;
  const pre = PREFIX[d.type], r = await env.DB.prepare("SELECT MAX(CAST(json_extract(data,'$.n') AS INTEGER)) m FROM docs WHERE tn=? AND col='feepay' AND json_extract(data,'$.pre')=?").bind(env.T, pre).first();
  env.__fn = env.__fn || {}; d.pre = pre; d.n = Math.max((r && r.m) || 0, env.__fn[env.T + '|' + pre] || 0) + 1; env.__fn[env.T + '|' + pre] = d.n;
  // several entries in one batch are all checked before any is saved, so remember the numbers already given
  d.no = pre + '-' + String(d.n).padStart(6, '0'); d.by = who.id || 'developer'; d.at = now;
}
