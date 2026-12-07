// Budget planner maths for the Projects and household module (pure functions, no database).
// A plan is a list of lines. Each line has a type (income, expense or capex), an amount, a first month and how it repeats:
//   once    the amount falls in the first month
//   monthly the amount falls in every month, for `months` months
//   total   the amount is the total, spread equally over `months` months
// Capex lines are the cost of land, structures and machinery: cash goes out in the month bought and the cost is depreciated in a straight line (months = life x 12).
import { r2 } from './chcalc.js';

export const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
export const ymAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number), t = y * 12 + (m - 1) + n; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); };
export const ymDiff = (a, b) => { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 * 12 + m2) - (y1 * 12 + m1); };
export const lineAmt = (l) => (l.qty > 0 && l.rate > 0 ? r2(l.qty * l.rate) : r2(l.amount || 0));
const sum = (a) => r2(a.reduce((x, y) => x + y, 0));

/** Spread one line over the months of the horizon. Returns {ym: amount}. */
export function spread(l) {
  const a = lineAmt(l), n = Math.max(1, Math.floor(l.months || 1)), out = {};
  if (l.how === 'monthly') { for (let i = 0; i < n; i++) out[ymAdd(l.month, i)] = a; }
  else if (l.how === 'total') { const each = r2(a / n); let left = a; for (let i = 0; i < n; i++) { const v = i === n - 1 ? r2(left) : each; out[ymAdd(l.month, i)] = v; left = r2(left - v); } }
  else out[l.month] = a;
  return out;
}
/** Straight-line depreciation of a capex line by month (starting in the month bought). */
export function depSpread(l) {
  const out = {}, cost = lineAmt(l), life = Math.floor((l.life || 0) * 12); if (!(life > 0)) return out;
  const each = (cost - (l.salvage || 0)) / life; for (let i = 0; i < life; i++) out[ymAdd(l.month, i)] = each; return out;
}
/** The whole plan by month. open = cash available at the start. */
export function planCalc(lines, start, n, open) {
  const months = Array.from({ length: n }, (_, i) => ymAdd(start, i)), ix = Object.fromEntries(months.map((m, i) => [m, i]));
  const inc = Array(n).fill(0), exp = Array(n).fill(0), cap = Array(n).fill(0), dep = Array(n).fill(0), by = {};
  for (const l of lines) {
    const sp = l.type === 'capex' ? { [l.month]: lineAmt(l) } : spread(l), key = l.type + '|' + (l.type === 'capex' ? l.id : l.cat);
    const row = by[key] = by[key] || { type: l.type, cat: l.cat || '', name: l.type === 'capex' ? l.name : (l.catName || l.name), group: l.group || '', plan: 0 };
    for (const [m, v] of Object.entries(sp)) { const i = ix[m]; if (i == null) continue; (l.type === 'income' ? inc : l.type === 'expense' ? exp : cap)[i] += v; row.plan = r2(row.plan + v); }
    if (l.type === 'capex') for (const [m, v] of Object.entries(depSpread(l))) { const i = ix[m]; if (i != null) dep[i] += v; }
  }
  const R = (a) => a.map(r2), I = R(inc), E = R(exp), C = R(cap), D = R(dep);
  const profit = months.map((_, i) => r2(I[i] - E[i] - D[i])), flow = months.map((_, i) => r2(I[i] - E[i] - C[i]));
  let c = r2(open || 0), cp = 0, lowCash = c, lowMonth = '', cum = [], cumProfit = [], payback = '', breakEven = '', neg = false, negP = false, cf = 0;
  months.forEach((m, i) => {
    c = r2(c + flow[i]); cum.push(c); cp = r2(cp + profit[i]); cumProfit.push(cp); cf = r2(cf + flow[i]);
    if (c < lowCash) { lowCash = c; lowMonth = m; }
    if (cf < 0) neg = true; else if (neg && !payback && cf >= 0) payback = m;
    if (cp < 0) negP = true; else if (negP && !breakEven && cp >= 0) breakEven = m;
  });
  const T = { inc: sum(I), exp: sum(E), cap: sum(C), dep: sum(D), profit: sum(profit) };
  const cost = r2(T.exp + T.cap);
  return { months, inc: I, exp: E, cap: C, dep: D, profit, flow, cum, cumProfit, by: Object.values(by), total: T, margin: T.inc > 0 ? r2(100 * T.profit / T.inc) : 0, roi: cost > 0 ? r2(100 * T.profit / cost) : 0, payback, breakEven, lowCash, lowMonth, open: r2(open || 0) };
}
