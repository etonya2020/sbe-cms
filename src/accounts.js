// Accounts: chart of accounts, vouchers, journals, transfers and bank reconciliations. One collection, 'acc'.
// Records are never edited or deleted; a mistake is voided with a reason, and the books can be locked up to a date.
// The balances themselves are derived from these records (see acalc.js), so there is no second copy to fall out of step.
import { hasRight, fail, getDoc } from './lib.js';

export const mayAcc = (who) => hasRight(who, 'accounts');
const DAYRE = /^\d{4}-\d\d-\d\d$/, TYPES = ['asset', 'liability', 'equity', 'income', 'expense'], CASHK = ['cash', 'bank', 'petty', 'mpesa'];
const KINDS = ['', 'cash', 'bank', 'petty', 'mpesa', 'receivable', 'inventory', 'payable'];
const cut = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const r2 = (n) => Math.round(n * 100) / 100;
const okDay = (d, now) => DAYRE.test(d || '') && Date.parse(d + 'T00:00:00Z') <= now + 2 * 86400000 && Date.parse(d + 'T00:00:00Z') > Date.parse('2000-01-01T00:00:00Z');
const amt = (v) => typeof v === 'number' && isFinite(v) && v > 0 && v <= 1e10;

async function nextNo(env, pre) {
  const r = await env.DB.prepare("SELECT MAX(CAST(json_extract(data,'$.n') AS INTEGER)) m FROM docs WHERE tn=? AND col='acc' AND json_extract(data,'$.pre')=?").bind(env.T, pre).first();
  env.__an = env.__an || {}; const k = env.T + '|' + pre, n = Math.max((r && r.m) || 0, env.__an[k] || 0) + 1; env.__an[k] = n;
  return { n, no: pre + '-' + String(n).padStart(6, '0') };
}
const account = async (env, id) => { const a = id ? await getDoc(env, 'acc/' + id) : null; return a && a.t === 'ac' ? a : null };

export async function checkAccounts(env, who, op, col, id, data) {
  const deny = (m) => fail('permission_denied', m || 'Your role does not allow this change.');
  const bad = (m) => fail('invalid_argument', m);
  if (!mayAcc(who)) deny('Only the accountant and administrators change the accounts.');
  if (op === 'delete') deny('Accounting records are never deleted. Void the entry with a reason, or mark an account inactive.');
  const now = Date.now(), by = who.id || 'developer', cfg = (await getDoc(env, 'acc/cfg')) || {}, lock = cfg.lock || '';

  /* ---- settings: opening date, lock date, automatic posting map ---- */
  if (id === 'cfg') {
    const d = op === 'set' ? data : { ...(cfg || {}), ...data };
    if (!d || d.t !== 'cfg') bad('Bad settings.');
    for (const k of ['open', 'lock']) { d[k] = d[k] || ''; if (d[k] && !DAYRE.test(d[k])) bad('Check the ' + (k === 'open' ? 'books start date' : 'lock date') + '.'); }
    if (lock && d.lock && d.lock < lock) bad('The books are closed up to ' + lock + '. A lock date can only move forward.');
    const M = d.map || {}, out = {};
    for (const k of ['cash', 'mpesa', 'bank', 'cheque', 'inventory', 'payable', 'feesIncome', 'stockUsed', 'mkSales', 'mkVat', 'mkCogs', 'mkDebtors', 'mkShort', 'fuSales', 'fuVat', 'fuCogs', 'fuDebtors', 'fuShort', 'fuLoss', 'rtRec', 'rtRent', 'rtWater', 'rtElec', 'rtPen', 'rtOther', 'rtDep', 'htRec', 'htRoom', 'htFood', 'htOther', 'htVat', 'petty', 'bzInc', 'bzExp', 'bzExpLab', 'bzExpInp', 'bzExpHouse', 'bzDebtors', 'bzAssets', 'bzCapital', 'bzDraw', 'bzLoan', 'bzGain', 'cmLoans', 'cmSavings', 'cmWallet', 'cmPayable', 'cmSusp', 'cmIntInc', 'cmFeeInc', 'cmDivExp', 'cmExp', 'cmBad']) {
      if (!M[k]) continue; const a = await account(env, M[k]); if (!a) bad('One of the mapped accounts does not exist.');
      const want = { cash: 'asset', mpesa: 'asset', bank: 'asset', cheque: 'asset', inventory: 'asset', payable: 'liability', feesIncome: 'income', stockUsed: 'expense', mkSales: 'income', mkVat: 'liability', mkCogs: 'expense', mkDebtors: 'asset', mkShort: 'expense', fuSales: 'income', fuVat: 'liability', fuCogs: 'expense', fuDebtors: 'asset', fuShort: 'expense', fuLoss: 'expense', rtRec: 'asset', rtRent: 'income', rtWater: 'income', rtElec: 'income', rtPen: 'income', rtOther: 'income', rtDep: 'liability', htRec: 'asset', htRoom: 'income', htFood: 'income', htOther: 'income', htVat: 'liability', petty: 'asset', bzInc: 'income', bzExp: 'expense', bzExpLab: 'expense', bzExpInp: 'expense', bzExpHouse: 'expense', bzDebtors: 'asset', bzAssets: 'asset', bzCapital: 'equity', bzDraw: 'equity', bzLoan: 'liability', bzGain: 'income', cmLoans: 'asset', cmSavings: 'liability', cmWallet: 'liability', cmPayable: 'liability', cmSusp: 'liability', cmIntInc: 'income', cmFeeInc: 'income', cmDivExp: 'expense', cmExp: 'expense', cmBad: 'expense' }[k];
      if (a.type !== want) bad(a.name + ' is a ' + a.type + ' account, but ' + k + ' needs a ' + want + ' account.'); out[k] = M[k];
    }
    d.map = out; d.post = { fees: !d.post || d.post.fees !== false, stores: !d.post || d.post.stores !== false, market: !d.post || d.post.market !== false, fuel: !d.post || d.post.fuel !== false, rental: !d.post || d.post.rental !== false, hotel: !d.post || d.post.hotel !== false, biz: !d.post || d.post.biz !== false, chama: !d.post || d.post.chama !== false };
    if (op === 'set') Object.assign(data, d); else Object.assign(data, { open: d.open, lock: d.lock, map: d.map, post: d.post }); return;
  }
  const m = /^(ac|aj|ax|ay|at|ak|fy)_[A-Za-z0-9]{6,40}$/.exec(id); if (!m) bad('Bad record.');
  const kind = m[1], old = await getDoc(env, col + '/' + id);

  /* ---- chart of accounts ---- */
  if (kind === 'ac') {
    const d = op === 'set' ? data : { ...(old || {}), ...data };
    if (!d || d.t !== 'ac') bad('Bad account.');
    d.name = cut(d.name, 80); d.code = cut(d.code, 10); d.kind = d.kind || '';
    if (!d.name) bad('Give the account a name.'); if (!/^[A-Za-z0-9.\-]{1,10}$/.test(d.code)) bad('The account code uses letters, numbers, . and - (up to 10).');
    if (!TYPES.includes(d.type)) bad('Choose the account type.');
    if (!KINDS.includes(d.kind)) bad('Bad account kind.');
    if ((CASHK.includes(d.kind) || d.kind === 'receivable' || d.kind === 'inventory') && d.type !== 'asset') bad('That kind of account must be an asset account.');
    if (d.kind === 'payable' && d.type !== 'liability') bad('A suppliers account must be a liability account.');
    if (old && (old.type !== d.type || old.kind !== d.kind || old.code !== d.code)) bad('The code, type and kind of an account cannot change once it exists. Mark it inactive and add a new one.');
    const dup = await env.DB.prepare("SELECT path FROM docs WHERE tn=? AND col='acc' AND json_extract(data,'$.t')='ac' AND (json_extract(data,'$.code')=? OR lower(json_extract(data,'$.name'))=lower(?)) AND path<>? LIMIT 1").bind(env.T, d.code, d.name, 'acc/' + id).first();
    if (dup) bad('An account with that code or name already exists.');
    d.active = d.active !== false;
    if (op === 'set') Object.assign(data, d); else Object.assign(data, { name: d.name, active: d.active }); return;
  }


  /* ---- financial years: opened, then closed once with a closing journal; a closed year never changes ---- */
  if (kind === 'fy') {
    const d = op === 'set' ? data : { ...(old || {}), ...data };
    if (!d || d.t !== 'fy') bad('Bad financial year.');
    const all = (await env.DB.prepare("SELECT path,data FROM docs WHERE tn=? AND col='acc' AND json_extract(data,'$.t')='fy'").bind(env.T).all()).results.map((r) => ({ path: r.path, ...JSON.parse(r.data) }));
    if (!old) {
      d.name = cut(d.name, 40); if (!d.name) bad('Give the year a name, for example 2026/2027.');
      if (!DAYRE.test(d.start || '') || !DAYRE.test(d.end || '') || d.start >= d.end) bad('Check the start and end dates of the year.');
      if (Date.parse(d.end + 'T00:00:00Z') - Date.parse(d.start + 'T00:00:00Z') > 400 * 86400000) bad('A financial year is at most about twelve months.');
      if (all.some((f) => f.start <= d.end && f.end >= d.start)) bad('That year overlaps another financial year.');
      const prev = all.filter((f) => f.end < d.start).sort((a, b) => (a.end < b.end ? 1 : -1))[0];
      if (prev && prev.status !== 'closed') bad('Close ' + prev.name + ' before opening the next year.');
      if (cfg.open && d.start < cfg.open) bad('The books start on ' + cfg.open + '.');
      const n = { t: 'fy', name: d.name, start: d.start, end: d.end, status: 'open', re: cut(d.re, 40), note: cut(d.note, 200), by, at: now };
      if (n.re) { const a = await account(env, n.re); if (!a || a.type !== 'equity') bad('The retained earnings account must be an equity account.'); }
      Object.keys(data).forEach((k) => delete data[k]); Object.assign(data, n); return;
    }
    if (old.status === 'closed') bad('A closed financial year cannot be changed.');
    if (d.name !== old.name && cut(d.name, 40)) old.name = cut(d.name, 40);
    if (d.start !== old.start || d.end !== old.end) bad('The dates of a year cannot change. Delete is not allowed either; ask for the year to be left open and open the next one after closing.');
    const n = { ...old, name: cut(d.name, 40) || old.name, note: cut(d.note, 200), re: cut(d.re, 40) };
    if (n.re) { const a = await account(env, n.re); if (!a || a.type !== 'equity') bad('The retained earnings account must be an equity account.'); }
    if (d.status === 'closed') {
      if (Date.parse(old.end + 'T00:00:00Z') > now) bad('The year has not ended yet.');
      if (all.some((f) => f.end < old.start && f.status !== 'closed')) bad('Close the earlier year first.');
      const j = await getDoc(env, 'acc/' + cut(d.cj, 60)); if (!j || j.t !== 'aj' || j.void || j.close !== id || j.date !== old.end) bad('The closing journal is missing or does not match this year.');
      if (!lock || lock < old.end) bad('Lock the books up to ' + old.end + ' before closing the year.');
      n.status = 'closed'; n.cj = cut(d.cj, 60); n.closedAt = now; n.closedBy = by; n.sum = { income: r2(Number(d.sum && d.sum.income) || 0), expense: r2(Number(d.sum && d.sum.expense) || 0), surplus: r2(Number(d.sum && d.sum.surplus) || 0) };
    }
    Object.keys(data).forEach((k) => delete data[k]); Object.assign(data, n); return;
  }

  /* ---- everything else is written once and can only be voided ---- */
  if (old || op === 'update') {
    if (!old) bad('That entry does not exist.');
    const keys = Object.keys(data || {}), allowed = ['void', 'voidWhy', 'voidBy', 'voidAt'];
    if (op === 'set' || keys.some((k) => !allowed.includes(k))) deny('An accounting entry cannot be changed. Void it with a reason and enter it again.');
    if (old.void) bad('This entry is already void.');
    if (data.void !== true || !String(data.voidWhy || '').trim()) bad('Give the reason for voiding.');
    if (kind !== 'ak' && lock && old.date <= lock) bad('The books are closed up to ' + lock + '. This entry cannot be voided.');
    if (kind !== 'ak') {
      // a posting already ticked off in a bank reconciliation must be un-reconciled first
      const used = await env.DB.prepare("SELECT json_extract(data,'$.no') no FROM docs d, json_each(d.data,'$.items') i WHERE d.tn=? AND d.col='acc' AND json_extract(d.data,'$.t')='ak' AND json_extract(d.data,'$.void') IS NOT 1 AND substr(json_extract(i.value,'$.k'),1,?)=? LIMIT 1").bind(env.T, id.length, id).first();
      if (used) bad('This entry was cleared in bank reconciliation ' + used.no + '. Void that reconciliation first.');
    }
    data.voidWhy = String(data.voidWhy).trim().slice(0, 200); data.voidBy = by; data.voidAt = now; return;
  }
  const d = data || {};
  if (!okDay(d.date, now)) bad('The date is not valid.');
  if (kind !== 'ak' && lock && d.date <= lock) bad('The books are closed up to ' + lock + '. Use a later date.');
  if (cfg.open && kind !== 'ak' && d.date < cfg.open) bad('The books start on ' + cfg.open + '. Use that date or a later one.');
  d.desc = cut(d.desc, 200); d.ref = cut(d.ref, 60);
  for (const k of ['void', 'voidWhy', 'voidBy', 'voidAt']) delete d[k];
  const seal = async (pre) => { const s = await nextNo(env, pre); d.pre = pre; d.n = s.n; d.no = s.no; d.by = by; d.at = now };

  if (kind === 'aj') {
    if (d.t !== 'aj') bad('Bad journal.');
    if (!Array.isArray(d.lines) || d.lines.length < 2 || d.lines.length > 40) bad('A journal needs between 2 and 40 lines.');
    let dr = 0, cr = 0; const lines = [];
    for (const l of d.lines) {
      const a = await account(env, l && l.acc); if (!a) bad('One of the accounts does not exist.'); if (a.active === false) bad(a.name + ' is inactive.');
      const x = l.dr == null || l.dr === '' ? 0 : l.dr, y = l.cr == null || l.cr === '' ? 0 : l.cr;
      if (!(typeof x === 'number' && typeof y === 'number' && x >= 0 && y >= 0 && isFinite(x) && isFinite(y) && x <= 1e10 && y <= 1e10)) bad('Check the amounts.');
      if ((x > 0) === (y > 0)) bad('Each line is either a debit or a credit, not both and not empty.');
      lines.push({ acc: l.acc, dr: r2(x), cr: r2(y) }); dr += r2(x); cr += r2(y);
    }
    if (Math.abs(dr - cr) > 0.005) bad('The journal does not balance: debits ' + r2(dr) + ', credits ' + r2(cr) + '.');
    if (d.close) {
      const f = await getDoc(env, 'acc/' + cut(d.close, 60));
      if (!f || f.t !== 'fy' || f.status === 'closed' || d.date !== f.end) bad('A closing journal must be dated the last day of an open financial year.');
      d.close = cut(d.close, 60);
    } else delete d.close;
    d.lines = lines; d.total = r2(dr); await seal('JV'); return;
  }
  if (kind === 'ax') {
    if (d.t !== 'ax') bad('Bad payment voucher.');
    const pay = await account(env, d.pay); if (!pay || pay.type !== 'asset' || !CASHK.includes(pay.kind)) bad('Choose the cash, bank, M-Pesa or petty cash account it was paid from.');
    d.payee = cut(d.payee, 80); if (!d.payee) bad('Say who was paid.');
    if (!Array.isArray(d.lines) || !d.lines.length || d.lines.length > 30) bad('Add between 1 and 30 lines.');
    let tot = 0; const lines = [];
    for (const l of d.lines) {
      const a = await account(env, l && l.acc); if (!a) bad('One of the accounts does not exist.'); if (a.active === false) bad(a.name + ' is inactive.');
      if (a.type === 'income' || (a.type === 'asset' && CASHK.includes(a.kind))) bad('A payment cannot be charged to ' + a.name + '. Choose an expense, asset or liability account (use a transfer to move cash).');
      if (!amt(l.amt)) bad('Enter an amount above zero for ' + a.name + '.');
      lines.push({ acc: l.acc, amt: r2(l.amt), note: cut(l.note, 100) }); tot += r2(l.amt);
    }
    d.lines = lines; d.total = r2(tot); d.method = cut(d.method, 20);
    await seal(pay.kind === 'petty' ? 'PC' : 'PV'); return;
  }
  if (kind === 'ay') {
    if (d.t !== 'ay') bad('Bad receipt voucher.');
    const to = await account(env, d.to); if (!to || to.type !== 'asset' || !CASHK.includes(to.kind)) bad('Choose the cash, bank or M-Pesa account it was paid into.');
    d.from = cut(d.from, 80); if (!d.from) bad('Say who it was received from.');
    if (!Array.isArray(d.lines) || !d.lines.length || d.lines.length > 30) bad('Add between 1 and 30 lines.');
    let tot = 0; const lines = [];
    for (const l of d.lines) {
      const a = await account(env, l && l.acc); if (!a) bad('One of the accounts does not exist.'); if (a.active === false) bad(a.name + ' is inactive.');
      if (a.type === 'expense' || (a.type === 'asset' && CASHK.includes(a.kind))) bad('Money received cannot be credited to ' + a.name + '. Choose an income, liability or equity account.');
      if (!amt(l.amt)) bad('Enter an amount above zero for ' + a.name + '.');
      lines.push({ acc: l.acc, amt: r2(l.amt), note: cut(l.note, 100) }); tot += r2(l.amt);
    }
    d.lines = lines; d.total = r2(tot); d.method = cut(d.method, 20); await seal('RV'); return;
  }
  if (kind === 'at') {
    if (d.t !== 'at') bad('Bad transfer.');
    const a = await account(env, d.from), b = await account(env, d.to);
    if (!a || !b || a.type !== 'asset' || b.type !== 'asset' || !CASHK.includes(a.kind) || !CASHK.includes(b.kind)) bad('A transfer is between cash, bank, M-Pesa and petty cash accounts.');
    if (d.from === d.to) bad('Choose two different accounts.');
    if (!amt(d.amt)) bad('Enter an amount above zero.'); d.amt = r2(d.amt); await seal('TR'); return;
  }
  if (kind === 'ak') {
    if (d.t !== 'ak') bad('Bad reconciliation.');
    const a = await account(env, d.acc); if (!a || a.type !== 'asset' || !['bank', 'mpesa'].includes(a.kind)) bad('Only bank and M-Pesa accounts are reconciled to a statement.');
    if (typeof d.stmt !== 'number' || !isFinite(d.stmt) || Math.abs(d.stmt) > 1e10) bad('Enter the closing balance on the statement.');
    if (typeof d.before !== 'number' || !isFinite(d.before)) bad('Bad opening figure.');
    if (!Array.isArray(d.items) || d.items.length > 500) bad('Too many items in one reconciliation.');
    const seen = new Set(); let sum = 0; const items = [];
    for (const i of d.items) {
      const k = String(i && i.k || ''); if (!k || seen.has(k) || typeof i.amt !== 'number' || !isFinite(i.amt)) bad('Bad reconciliation item.'); seen.add(k);
      const used = await env.DB.prepare("SELECT json_extract(d.data,'$.no') no FROM docs d, json_each(d.data,'$.items') i WHERE d.tn=? AND d.col='acc' AND json_extract(d.data,'$.t')='ak' AND json_extract(d.data,'$.void') IS NOT 1 AND json_extract(i.value,'$.k')=? LIMIT 1").bind(env.T, k).first();
      if (used) bad('One of those entries was already cleared in reconciliation ' + used.no + '.');
      const src = k.split('#')[0]; if (/^(aj|ax|ay|at)_/.test(src)) { const sd = await getDoc(env, 'acc/' + src); if (!sd || sd.void) bad('One of those entries does not exist or was voided.'); }
      items.push({ k, amt: r2(i.amt) }); sum += r2(i.amt);
    }
    if (Math.abs(r2(d.before + sum) - r2(d.stmt)) > 0.005) bad('The statement balance does not agree with the cleared entries. Difference: ' + r2(d.stmt - d.before - sum) + '.');
    d.items = items; d.stmt = r2(d.stmt); d.before = r2(d.before); await seal('REC'); return;
  }
}
