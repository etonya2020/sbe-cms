// Fixed assets register: assets (aa_) and their history (ah_: movements, maintenance, checks, disposal). One collection, 'ast'.
// Cost, date and depreciation settings are fixed once registered; a mistake is voided with a reason. History entries are never changed.
// The server issues the asset tag numbers.
import { hasRight, fail, getDoc } from './lib.js';

export const mayAssets = (who) => hasRight(who, 'assets');
const DAYRE = /^\d{4}-\d\d-\d\d$/;
const cut = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const okDay = (d, now) => DAYRE.test(d || '') && Date.parse(d + 'T00:00:00Z') <= now + 2 * 86400000;
const money = (n) => Math.round(n * 100) / 100;
export const EV_TYPES = ['move', 'maint', 'check', 'dispose'];

async function nextTag(env) {
  const r = await env.DB.prepare("SELECT MAX(CAST(json_extract(data,'$.n') AS INTEGER)) m FROM docs WHERE tn=? AND col='ast' AND json_extract(data,'$.t')='aa'").bind(env.T).first();
  env.__at = env.__at || {}; const n = Math.max((r && r.m) || 0, env.__at[env.T] || 0) + 1; env.__at[env.T] = n;
  return { n, tag: 'AST-' + String(n).padStart(6, '0') };
}

export async function checkAssets(env, who, op, col, id, data) {
  const deny = (m) => fail('permission_denied', m || 'Your role does not allow this change.');
  const bad = (m) => fail('invalid_argument', m);
  if (!mayAssets(who)) deny('Only the assets officer and administrators change the assets register.');
  if (op === 'delete') deny('Assets are never deleted. Void a wrong entry with a reason, or dispose of the asset.');
  const now = Date.now(), by = who.id || 'developer';
  const m = /^(aa|ah)_[A-Za-z0-9]{6,40}$/.exec(id);
  if (!m) bad('Bad record.');
  const kind = m[1], old = await getDoc(env, col + '/' + id);

  if (kind === 'ah') {
    if (old || op === 'update') deny('History entries cannot be changed.');
    const d = data || {};
    if (d.t !== 'ah' || !EV_TYPES.includes(d.type)) bad('Bad entry.');
    const a = await getDoc(env, 'ast/' + d.asset); if (!a || a.t !== 'aa') bad('That asset does not exist.');
    if (a.void) bad('That asset entry is void.');
    if (a.status === 'disposed') bad('This asset has already been disposed of.');
    if (!okDay(d.date, now)) bad('The date is not valid.');
    if (d.date < a.date) bad('The date is before the asset was bought.');
    d.note = cut(d.note, 300); d.loc = cut(d.loc, 80); d.cust = cut(d.cust, 80); d.cond = cut(d.cond, 30); d.fromLoc = a.loc || ''; d.fromCust = a.cust || '';
    if (d.type === 'move' && !d.loc && !d.cust) bad('Say the new place or the new custodian.');
    if (d.type === 'maint') { if (!d.note) bad('Say what was done.'); const c = d.cost == null || d.cost === '' ? 0 : d.cost; if (!(typeof c === 'number' && isFinite(c) && c >= 0 && c <= 1e9)) bad('Check the cost.'); d.cost = money(c) } else delete d.cost;
    if (d.type === 'dispose') {
      if (who.lvl < 3) deny('Only an administrator or manager disposes of an asset.');
      if (!d.note) bad('Give the reason for disposal.');
      const p = d.proceeds == null || d.proceeds === '' ? 0 : d.proceeds; if (!(typeof p === 'number' && isFinite(p) && p >= 0 && p <= 1e10)) bad('Check the sale proceeds.'); d.proceeds = money(p);
      d.how = ['Sold', 'Scrapped', 'Donated', 'Lost or stolen', 'Written off'].includes(d.how) ? d.how : 'Written off';
    }
    d.by = by; d.at = now; return;
  }

  /* ---- the asset itself ---- */
  if (op === 'update' || old) {
    if (!old) bad('That asset does not exist.');
    const keys = Object.keys(data || {}), ok = ['name', 'cat', 'serial', 'loc', 'cust', 'note', 'cond', 'status', 'ddate', 'proceeds', 'how', 'dwhy', 'void', 'voidWhy', 'voidBy', 'voidAt'];
    if (op === 'set' || keys.some((k) => !ok.includes(k))) deny('Only the name, category, serial number, place, custodian, condition and notes can change. Cost and depreciation settings are fixed; void a wrong entry and register it again.');
    if (old.void) bad('This asset entry is void.');
    if (data.void === true) {
      if (!String(data.voidWhy || '').trim()) bad('Give the reason for voiding.');
      if (old.status === 'disposed') bad('A disposed asset cannot be voided.');
      data.voidWhy = cut(data.voidWhy, 200); data.voidBy = by; data.voidAt = now; return;
    }
    if (old.status === 'disposed') bad('A disposed asset cannot be changed.');
    if ('status' in data) {
      if (data.status !== 'disposed') bad('Bad status.');
      if (who.lvl < 3) deny('Only an administrator or manager disposes of an asset.');
      if (!okDay(data.ddate, now) || data.ddate < old.date) bad('The disposal date is not valid.');
      const p = data.proceeds == null || data.proceeds === '' ? 0 : data.proceeds; if (!(typeof p === 'number' && isFinite(p) && p >= 0 && p <= 1e10)) bad('Check the sale proceeds.'); data.proceeds = money(p);
      data.how = ['Sold', 'Scrapped', 'Donated', 'Lost or stolen', 'Written off'].includes(data.how) ? data.how : 'Written off'; data.dwhy = cut(data.dwhy, 200);
      if (!data.dwhy) bad('Give the reason for disposal.');
    }
    for (const k of ['name', 'cat', 'serial', 'loc', 'cust', 'note', 'cond']) if (k in data) data[k] = cut(data[k], k === 'note' ? 300 : 80);
    if ('name' in data && !data.name) bad('Give the asset a name.');
    return;
  }
  const d = data || {};
  if (d.t !== 'aa') bad('Bad asset.');
  d.name = cut(d.name, 80); if (!d.name) bad('Give the asset a name.');
  d.cat = cut(d.cat, 40); d.serial = cut(d.serial, 60); d.loc = cut(d.loc, 80); d.cust = cut(d.cust, 80); d.note = cut(d.note, 300); d.sup = cut(d.sup, 80); d.ref = cut(d.ref, 60); d.cond = cut(d.cond, 30) || 'Good';
  if (!okDay(d.date, now)) bad('The purchase date is not valid.');
  if (!(typeof d.cost === 'number' && isFinite(d.cost) && d.cost > 0 && d.cost <= 1e10)) bad('Enter the cost above zero.');
  d.cost = money(d.cost);
  d.method = ['sl', 'rb', 'none'].includes(d.method) ? d.method : 'sl';
  if (d.method === 'none') { d.life = 0; d.rate = 0; d.salv = 0 }
  else if (d.method === 'sl') { if (!(typeof d.life === 'number' && d.life >= 1 && d.life <= 100)) bad('Enter the useful life in years (1 to 100).'); d.rate = 0; const s = d.salv == null || d.salv === '' ? 0 : d.salv; if (!(typeof s === 'number' && s >= 0 && s < d.cost)) bad('The residual value must be below the cost.'); d.salv = money(s) }
  else { if (!(typeof d.rate === 'number' && d.rate > 0 && d.rate <= 100)) bad('Enter the yearly rate between 1 and 100 percent.'); d.life = 0; const s = d.salv == null || d.salv === '' ? 0 : d.salv; if (!(typeof s === 'number' && s >= 0 && s < d.cost)) bad('The residual value must be below the cost.'); d.salv = money(s) }
  if (d.grn) { const g = await getDoc(env, 'stk/' + d.grn); if (!g || g.t !== 'sg') delete d.grn }
  d.status = 'active'; delete d.ddate; delete d.proceeds; delete d.how; delete d.dwhy; delete d.void; delete d.voidWhy; delete d.voidBy; delete d.voidAt;
  const s = await nextTag(env); d.n = s.n; d.tag = s.tag; d.by = by; d.at = now;
}
