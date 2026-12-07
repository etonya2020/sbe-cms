// Asset depreciation, shared by the browser and the tests. Dates are YYYY-MM-DD. Depreciation starts in the month of purchase (a full month).
export const asDayBefore = (d) => new Date(Date.parse(d + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
export const asMonths = (from, to) => (to < from ? 0 : (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7)) + 1);
const asR = (n) => Math.round(n * 100) / 100;
// accumulated depreciation of one asset up to and including a date
export function asAccDep(a, asof) {
  if (!a || a.void || a.method === 'none') return 0;
  const end = a.status === 'disposed' && a.ddate && a.ddate < asof ? a.ddate : asof, m = asMonths(a.date, end);
  if (m <= 0) return 0;
  const base = a.cost - (a.salv || 0);
  if (a.method === 'sl') return asR(Math.min(base, (base / (a.life * 12)) * m));
  let nbv = a.cost, acc = 0; const mr = a.rate / 1200;
  for (let i = 0; i < Math.min(m, 1200); i++) { const c = Math.min(nbv * mr, nbv - (a.salv || 0)); if (c <= 0) break; nbv -= c; acc += c }
  return asR(acc);
}
export const asNbv = (a, asof) => asR(a.cost - asAccDep(a, asof));
// depreciation charged inside a period
export const asDepPeriod = (a, from, to) => asR(asAccDep(a, to) - (from ? asAccDep(a, asDayBefore(from)) : 0));
// gain (+) or loss (-) on disposal: proceeds less the book value on the day of disposal
export const asGain = (a) => (a.status === 'disposed' ? asR((a.proceeds || 0) - asNbv(a, a.ddate)) : 0);
// months of life left (straight line only), for the renewal planning report
export const asLeft = (a, asof) => (a.method === 'sl' && a.status !== 'disposed' ? Math.max(0, a.life * 12 - asMonths(a.date, asof)) : null);
