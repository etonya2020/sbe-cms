// Chama calculations shared by the server and the browser: loan amortisation, savings projections and loan arrears.
// Everything is in whole shillings and cents (rounded to 2 places). Dates are 'YYYY-MM-DD'.
export const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
export const METHODS = { reducing: 'Reducing balance (equal instalments)', flat: 'Flat rate', equalprin: 'Reducing balance (equal principal)' };

export function addMonths(d, n) {
  const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1, day = +d.slice(8, 10);
  const t = y * 12 + m + n, yy = Math.floor(t / 12), mm = t % 12, last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return yy + '-' + String(mm + 1).padStart(2, '0') + '-' + String(Math.min(day, last)).padStart(2, '0');
}
export const monthOf = (d) => String(d).slice(0, 7);
export const monthsBetween = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// Repayment schedule. Instalments fall due monthly, the first one month after `start`.
export function schedule(o) {
  const P = r2(o.principal), n = Math.floor(o.months), rate = Number(o.rate) || 0, i = rate / 1200, method = METHODS[o.method] ? o.method : 'reducing';
  if (!(P > 0) || !(n >= 1) || n > 360) return [];
  const rows = []; let bal = P, pay = 0;
  if (method === 'reducing') pay = i === 0 ? P / n : (P * i) / (1 - Math.pow(1 + i, -n));
  for (let k = 1; k <= n; k++) {
    let int, prin;
    if (method === 'flat') { int = r2((P * rate / 100 * n / 12) / n); prin = r2(P / n); }
    else if (method === 'equalprin') { int = r2(bal * i); prin = r2(P / n); }
    else { int = r2(bal * i); prin = r2(pay - bal * i); }
    if (k === n) prin = r2(bal);                         // the last instalment clears the rounding
    const open = bal; bal = r2(bal - prin);
    rows.push({ n: k, due: o.start ? addMonths(o.start, k) : '', open, prin, int, pay: r2(prin + int), close: Math.max(0, bal) });
  }
  return rows;
}
export const totals = (rows) => ({ prin: r2(rows.reduce((s, x) => s + x.prin, 0)), int: r2(rows.reduce((s, x) => s + x.int, 0)), pay: r2(rows.reduce((s, x) => s + x.pay, 0)) });

// What a person who can afford `payment` a month could borrow (reducing balance).
export function affordable(o) {
  const i = (Number(o.rate) || 0) / 1200, n = Math.floor(o.months), p = Number(o.payment);
  if (!(p > 0) || !(n >= 1)) return 0;
  return r2(i === 0 ? p * n : (p * (1 - Math.pow(1 + i, -n))) / i);
}

// Savings growth. Interest is earned on the balance at the start of each month and credited at month end; deposits for the month are added after.
export function projectSavings(o) {
  const rows = []; let bal = r2(o.balance || 0); const rate = (Number(o.rate) || 0) / 1200, dep = Number(o.monthly) || 0, n = Math.min(Math.floor(o.months) || 0, 600);
  for (let m = 1; m <= n; m++) { const int = r2(bal * rate); bal = r2(bal + int + dep); rows.push({ m, month: o.start ? addMonths(o.start, m) : '', open: r2(bal - int - dep), deposit: dep, interest: int, bal }); }
  return rows;
}

// How much a member may borrow: a multiple of savings, less loans already taken, and the guarantees needed for any amount above savings.
export function loanLimit(o) {
  const cap = r2((o.savings || 0) * (o.mult || 0));
  const free = Math.max(0, r2(cap - (o.owed || 0)));
  return { cap, free, selfCover: r2(Math.max(0, (o.savings || 0) - (o.owed || 0))), needsGuarantee: (amt) => Math.max(0, r2(amt - Math.max(0, (o.savings || 0) - (o.owed || 0)))) };
}

// Share payments out against the schedule, oldest instalment first, interest before principal. Returns arrears and what is still due.
export function standing(rows, paid, asat, graceDays) {
  let left = r2(paid), out = { rows: [], dueNow: 0, dueToDate: 0, overdueRows: 0, oldestDue: '', daysLate: 0, prinLeft: 0, intLeft: 0, balance: 0, next: null };
  const g = graceDays || 0;
  rows.forEach((x) => {
    const iPaid = Math.min(x.int, left); left = r2(left - iPaid);
    const pPaid = Math.min(x.prin, left); left = r2(left - pPaid);
    const owe = r2(x.pay - iPaid - pPaid), late = x.due && daysBetween(x.due, asat) > g && owe > 0.004;
    out.rows.push({ ...x, paid: r2(iPaid + pPaid), owe, late });
    if (x.due && x.due <= asat && owe > 0.004) out.dueToDate = r2(out.dueToDate + owe);
    out.intLeft = r2(out.intLeft + (x.int - iPaid)); out.prinLeft = r2(out.prinLeft + (x.prin - pPaid));
    if (late) { out.dueNow = r2(out.dueNow + owe); out.overdueRows++; if (!out.oldestDue) { out.oldestDue = x.due; out.daysLate = daysBetween(x.due, asat); } }
    else if (owe > 0.004 && !out.next) out.next = { due: x.due, owe };
  });
  out.balance = r2(out.prinLeft + out.intLeft); out.extra = left;
  return out;
}
export const aging = (days) => (days <= 0 ? 'Current' : days <= 30 ? '1-30 days' : days <= 60 ? '31-60 days' : days <= 90 ? '61-90 days' : 'Over 90 days');

// How many saving days fall in a month for a member who saves daily or weekly (monthly = 1). fromDay: the member's join date, nothing counts before it.
export function periodsIn(mon, freq, weekday, dailyDays, fromDay) {
  if (freq !== 'daily' && freq !== 'weekly') return 1;
  const y = +mon.slice(0, 4), m = +mon.slice(5, 7), last = new Date(Date.UTC(y, m, 0)).getUTCDate(); let n = 0;
  for (let d = 1; d <= last; d++) {
    const iso = mon + '-' + String(d).padStart(2, '0'); if (fromDay && iso < fromDay) continue; const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (freq === 'weekly') { if (dow === weekday) n++; } else if (dailyDays === 'all' || (dailyDays === 'mon-fri' && dow >= 1 && dow <= 5) || (dailyDays !== 'mon-fri' && dailyDays !== 'all' && dow >= 1 && dow <= 6)) n++;
  }
  return n;
}
