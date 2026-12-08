// Accounting engine shared by the browser (Accounts pages and statements), the server (reconciliation checks) and the tests.
// Nothing here reads a database. Every figure is derived from the source records, so the books cannot drift from them:
//  - accounts (type ac), journals (aj), payment vouchers (ax), receipt vouchers (ay), transfers (at): posted as written
//  - school fees (feepay): cash basis, income when received; in-kind receipts add to stock
//  - stores (stk): purchases, supplier payments and issues post to stock and creditors when mapped
// Voided records are left out. Debits and credits are rounded to cents.
export var CASHK = ['cash', 'bank', 'petty', 'mpesa'];
export var TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];
export var TYPE_NAME = { asset: 'Assets', liability: 'Liabilities', equity: 'Equity', income: 'Income', expense: 'Expenses' };
export function a2(n) { return Math.round((Number(n) || 0) * 100) / 100 }
function apad(n) { return String(n).padStart(2, '0') }

// A standard chart of accounts for a school or a resort. Codes follow the usual 1 assets, 2 liabilities, 3 equity, 4 income, 5 expenses.
export function standardChart() {
  var A = function (code, name, type, kind) { return { code: code, name: name, type: type, kind: kind || '' } };
  return [
    A('1000', 'Cash in hand', 'asset', 'cash'), A('1010', 'Petty cash', 'asset', 'petty'), A('1100', 'Main bank account', 'asset', 'bank'), A('1110', 'M-Pesa account', 'asset', 'mpesa'),
    A('1200', 'Fees receivable', 'asset', 'receivable'), A('1210', 'Other debtors and advances', 'asset'), A('1220', 'Customer credit accounts (shop)', 'asset'), A('1230', 'Fuel credit customers', 'asset'), A('1240', 'Tenants rent and bills receivable', 'asset'), A('1250', 'Hotel guest accounts', 'asset'), A('1300', 'Stores and inventory', 'asset', 'inventory'), A('1500', 'Land and buildings', 'asset'), A('1510', 'Furniture, equipment and vehicles', 'asset'), A('1590', 'Accumulated depreciation', 'asset'),
    A('2000', 'Suppliers (creditors)', 'liability', 'payable'), A('2100', 'Accrued expenses', 'liability'), A('2200', 'Statutory deductions payable (PAYE, NSSF, SHIF)', 'liability'), A('2210', 'VAT output payable', 'liability'), A('2220', 'Tenant deposits held', 'liability'), A('2300', 'Fees received in advance', 'liability'), A('2400', 'Loans', 'liability'),
    A('3000', 'Accumulated fund / owner\'s capital', 'equity'), A('3100', 'Drawings or distributions', 'equity'),
    A('4000', 'School fees', 'income'), A('4010', 'Boarding fees', 'income'), A('4100', 'Grants and donations', 'income'), A('4200', 'Sales and other income', 'income'), A('4220', 'Shop sales', 'income'), A('4230', 'Fuel sales', 'income'), A('4300', 'Rent and hire income', 'income'), A('4310', 'Water charges to tenants', 'income'), A('4320', 'Electricity charges to tenants', 'income'), A('4330', 'Late payment penalties and damages', 'income'), A('4340', 'Other rental charges', 'income'), A('4350', 'Room revenue', 'income'), A('4360', 'Food and beverage sales', 'income'), A('4370', 'Laundry and other hotel services', 'income'), A('4900', 'Interest received', 'income'),
    A('5000', 'Salaries and wages', 'expense'), A('5060', 'Cost of goods sold', 'expense'), A('5970', 'Fuel stock losses and gains', 'expense'), A('5960', 'Cash shortages and overs', 'expense'), A('5010', 'Statutory contributions (employer)', 'expense'), A('5100', 'Food and provisions', 'expense'), A('5110', 'Firewood, gas and fuel', 'expense'), A('5200', 'Teaching and learning materials', 'expense'), A('5300', 'Repairs and maintenance', 'expense'), A('5400', 'Electricity, water and internet', 'expense'),
    A('5500', 'Transport and travel', 'expense'), A('5600', 'Office and administration', 'expense'), A('5700', 'Cleaning and sanitation', 'expense'), A('5800', 'Insurance, licences and professional fees', 'expense'), A('5900', 'Bank charges and interest', 'expense'), A('5950', 'Depreciation', 'expense'), A('5610', 'Project labour (casuals and wages)', 'expense'), A('5620', 'Project inputs and stock', 'expense'), A('5630', 'Household and education costs', 'expense'), A('5640', 'Project costs (general)', 'expense'), A('4380', 'Gain or loss on sale of project assets', 'income'), A('5990', 'Miscellaneous expenses', 'expense'), A('1260', 'Loans to chama members', 'asset'), A('2500', 'Member savings held', 'liability'), A('2510', 'Member wallet accounts', 'liability'), A('2520', 'Payouts due to members', 'liability'), A('2590', 'Chama suspense (to be explained)', 'liability'), A('4910', 'Loan interest from members', 'income'), A('4920', 'Chama fees, fines and penalties', 'income'), A('5910', 'Interest and dividends paid to members', 'expense'), A('5930', 'Chama running costs', 'expense'), A('5940', 'Loans written off', 'expense')
  ];
}
// Default mapping of the automatic postings, by the account kinds above.
export function defaultMap(accounts) {
  var by = {}; accounts.forEach(function (a) { if (a.active !== false) by[a.code] = a.id });
  return { cash: by['1000'] || '', mpesa: by['1110'] || '', bank: by['1100'] || '', cheque: by['1100'] || '', inventory: by['1300'] || '', payable: by['2000'] || '', feesIncome: by['4000'] || '', stockUsed: by['5100'] || '', mkSales: by['4220'] || '', mkVat: by['2210'] || '', mkCogs: by['5060'] || '', mkDebtors: by['1220'] || '', mkShort: by['5960'] || '', fuSales: by['4230'] || '', fuVat: by['2210'] || '', fuCogs: by['5060'] || '', fuDebtors: by['1230'] || '', fuShort: by['5960'] || '', fuLoss: by['5970'] || '', rtRec: by['1240'] || '', rtRent: by['4300'] || '', rtWater: by['4310'] || '', rtElec: by['4320'] || '', rtPen: by['4330'] || '', rtOther: by['4340'] || '', rtDep: by['2220'] || '', htRec: by['1250'] || '', htRoom: by['4350'] || '', htFood: by['4360'] || '', htOther: by['4370'] || '', htVat: by['2210'] || '', petty: by['1010'] || '', bzInc: by['4200'] || '', bzExp: by['5640'] || '', bzExpLab: by['5610'] || '', bzExpInp: by['5620'] || '', bzExpHouse: by['5630'] || '', bzDebtors: by['1210'] || '', bzAssets: by['1510'] || '', bzCapital: by['3000'] || '', bzDraw: by['3100'] || '', bzLoan: by['2400'] || '', bzGain: by['4380'] || '', cmLoans: by['1260'] || '', cmSavings: by['2500'] || '', cmWallet: by['2510'] || '', cmPayable: by['2520'] || '', cmSusp: by['2590'] || '', cmIntInc: by['4910'] || '', cmFeeInc: by['4920'] || '', cmDivExp: by['5910'] || '', cmExp: by['5930'] || '', cmBad: by['5940'] || '' };
}
var DOCS = { aj: 1, ax: 1, ay: 1, at: 1 };
export function docKind(id) { var m = /^(ac|aj|ax|ay|at|ak|fy)_/.exec(id || ''); return m ? m[1] : '' }

// All postings. ctx = { docs: {id: doc} for the acc collection, fp: [feepay entries], stk: {id: doc} (stores) }
export function postingsOf(ctx) {
  var docs = ctx.docs || {}, cfg = docs.cfg || {}, M = cfg.map || {}, post = cfg.post || {}, P = [], warn = {};
  var closing = false, push = function (key, date, no, desc, acc, dr, cr, src, docId, ref) { if (!acc || !(dr || cr)) return; P.push({ closing: closing, key: key, date: date, no: no || '', desc: desc || '', acc: acc, dr: a2(dr), cr: a2(cr), src: src, docId: docId, ref: ref || '' }) };
  var viaMethod = function (m) { return m === 'M-Pesa' ? M.mpesa : m === 'Bank' ? M.bank : m === 'Cheque' ? (M.cheque || M.bank) : M.cash };
  Object.keys(docs).forEach(function (id) {
    var d = docs[id], k = docKind(id); if (!DOCS[k] || d.void) return;
    closing = k === 'aj' && !!d.close;
    if (k === 'aj') (d.lines || []).forEach(function (l, i) { push(id + '#' + i, d.date, d.no, d.desc, l.acc, l.dr, l.cr, 'journal', id, d.ref) });
    else if (k === 'ax') { (d.lines || []).forEach(function (l, i) { push(id + '#' + i, d.date, d.no, (d.payee || '') + (l.note ? ': ' + l.note : d.desc ? ': ' + d.desc : ''), l.acc, l.amt, 0, 'payment', id, d.ref) }); push(id + '#p', d.date, d.no, d.payee || d.desc, d.pay, 0, d.total, 'payment', id, d.ref) }
    else if (k === 'ay') { push(id + '#p', d.date, d.no, d.from || d.desc, d.to, d.total, 0, 'receipt', id, d.ref); (d.lines || []).forEach(function (l, i) { push(id + '#' + i, d.date, d.no, (d.from || '') + (l.note ? ': ' + l.note : d.desc ? ': ' + d.desc : ''), l.acc, 0, l.amt, 'receipt', id, d.ref) }) }
    else if (k === 'at') { push(id + '#a', d.date, d.no, d.desc || 'Transfer', d.to, d.amt, 0, 'transfer', id, d.ref); push(id + '#b', d.date, d.no, d.desc || 'Transfer', d.from, 0, d.amt, 'transfer', id, d.ref) }
  });
  if (post.fees !== false) (ctx.fp || []).forEach(function (e) {
    if (e.void || (e.type !== 'pay' && e.type !== 'refund')) return;
    var inkind = e.method === 'In kind', dr = inkind ? M.inventory : viaMethod(e.method);
    if (!M.feesIncome || !dr) { warn.fees = (warn.fees || 0) + 1; return }
    var desc = (e.type === 'refund' ? 'Fee refund ' : 'School fees ') + (e.no || '') + (inkind ? ' (in kind)' : '');
    if (e.type === 'pay') { push('fe:' + e.id + '#a', e.date, e.no, desc, dr, e.amt, 0, 'fees', e.id, e.ref); push('fe:' + e.id + '#b', e.date, e.no, desc, M.feesIncome, 0, e.amt, 'fees', e.id, e.ref) }
    else { push('fe:' + e.id + '#a', e.date, e.no, desc, M.feesIncome, e.amt, 0, 'fees', e.id, e.ref); push('fe:' + e.id + '#b', e.date, e.no, desc, dr, 0, e.amt, 'fees', e.id, e.ref) }
  });
  if (post.stores !== false) {
    var stk = ctx.stk || {};
    Object.keys(stk).forEach(function (id) {
      var d = stk[id]; if (d.void) return;
      if (d.t === 'sg' && d.kind === 'purchase') { if (!M.inventory || !M.payable) { warn.stores = (warn.stores || 0) + 1; return } var s = stk[d.sup]; push('st:' + id + '#a', d.date, d.no, 'Purchase from ' + (s ? s.name : 'supplier') + (d.inv ? ' invoice ' + d.inv : ''), M.inventory, d.total, 0, 'stores', id, d.inv); push('st:' + id + '#b', d.date, d.no, 'Purchase from ' + (s ? s.name : 'supplier'), M.payable, 0, d.total, 'stores', id, d.inv) }
      else if (d.t === 'sy') { var cr = viaMethod(d.method); if (!M.payable || !cr) { warn.stores = (warn.stores || 0) + 1; return } var s2 = stk[d.sup]; push('st:' + id + '#a', d.date, d.no, 'Paid ' + (s2 ? s2.name : 'supplier'), M.payable, d.amt, 0, 'stores', id, d.ref); push('st:' + id + '#b', d.date, d.no, 'Paid ' + (s2 ? s2.name : 'supplier'), cr, 0, d.amt, 'stores', id, d.ref) }
      else if (d.t === 'sx') { var it = stk[d.item], v = a2((d.qty || 0) * ((it && it.val) || 0)); if (!v) return; if (!M.inventory || !M.stockUsed) { warn.stores = (warn.stores || 0) + 1; return } push('st:' + id + '#a', d.date, d.no, 'Issued to ' + d.to + ': ' + (it ? it.name : ''), M.stockUsed, v, 0, 'stores', id, ''); push('st:' + id + '#b', d.date, d.no, 'Issued to ' + d.to, M.inventory, 0, v, 'stores', id, '') }
    });
  }
  P.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.no < b.no ? -1 : a.no > b.no ? 1 : 0) });
  return { posts: P, warn: warn };
}
function byId(accounts) { var o = {}; accounts.forEach(function (a) { o[a.id] = a }); return o }
// net balance in the account's natural direction (assets and expenses positive when debit; the rest when credit)
function natural(a, dr, cr) { return a.type === 'asset' || a.type === 'expense' ? a2(dr - cr) : a2(cr - dr) }
export function balances(posts, accounts, from, to) {
  var m = {}; accounts.forEach(function (a) { m[a.id] = { dr: 0, cr: 0 } });
  posts.forEach(function (p) { if ((from && p.date < from) || (to && p.date > to) || !m[p.acc]) return; m[p.acc].dr += p.dr; m[p.acc].cr += p.cr });
  Object.keys(m).forEach(function (k) { m[k].dr = a2(m[k].dr); m[k].cr = a2(m[k].cr) });
  return m;
}
export function trialBalance(posts, accounts, asAt) {
  var b = balances(posts, accounts, '', asAt), rows = [], td = 0, tc = 0;
  accounts.slice().sort(function (a, c) { return String(a.code).localeCompare(String(c.code), undefined, { numeric: true }) }).forEach(function (a) {
    var x = b[a.id], net = a2(x.dr - x.cr); if (!net && !x.dr && !x.cr) return;
    var dr = net > 0 ? net : 0, cr = net < 0 ? -net : 0; td += dr; tc += cr;
    rows.push({ code: a.code, name: a.name, type: a.type, dr: dr, cr: cr });
  });
  return { rows: rows, dr: a2(td), cr: a2(tc), ok: Math.abs(td - tc) < 0.005 };
}
function section(accounts, b, type) {
  var rows = [], tot = 0;
  accounts.filter(function (a) { return a.type === type }).sort(function (a, c) { return String(a.code).localeCompare(String(c.code), undefined, { numeric: true }) }).forEach(function (a) {
    var v = natural(a, b[a.id].dr, b[a.id].cr); if (!v) return; rows.push({ code: a.code, name: a.name, amt: v }); tot += v;
  });
  return { rows: rows, total: a2(tot) };
}
export function incomeStatement(posts, accounts, from, to) {
  var b = balances(posts.filter(function (p) { return !p.closing }), accounts, from, to), inc = section(accounts, b, 'income'), exp = section(accounts, b, 'expense');
  return { income: inc, expense: exp, surplus: a2(inc.total - exp.total) };
}
export function balanceSheet(posts, accounts, asAt) {
  var b = balances(posts, accounts, '', asAt), A = section(accounts, b, 'asset'), L = section(accounts, b, 'liability'), E = section(accounts, b, 'equity');
  var inc = section(accounts, b, 'income').total, exp = section(accounts, b, 'expense').total, sur = a2(inc - exp);
  var eq = a2(E.total + sur);
  return { assets: A, liabilities: L, equity: E, surplus: sur, equityTotal: eq, ok: Math.abs(A.total - (L.total + eq)) < 0.005, diff: a2(A.total - L.total - eq) };
}
// ledger of one account with opening balance and running balance (natural direction)
export function ledger(posts, account, from, to) {
  var opening = 0, rows = [], run;
  posts.forEach(function (p) { if (p.acc !== account.id) return; if (from && p.date < from) opening += natural(account, p.dr, p.cr); });
  opening = a2(opening); run = opening;
  posts.forEach(function (p) { if (p.acc !== account.id || (from && p.date < from) || (to && p.date > to)) return; run = a2(run + natural(account, p.dr, p.cr)); rows.push({ p: p, bal: run }) });
  return { opening: opening, rows: rows, closing: run };
}
// Cash flow by counter-account: each document that moves cash is split over its non-cash lines
export function cashFlow(posts, accounts, from, to) {
  var A = byId(accounts), isCash = function (id) { return A[id] && A[id].type === 'asset' && CASHK.indexOf(A[id].kind) > -1 };
  var groups = {}, openCash = 0, closeCash = 0;
  posts.forEach(function (p) {
    if (!isCash(p.acc)) return;
    if (from && p.date < from) openCash += p.dr - p.cr;
    if (!to || p.date <= to) closeCash += p.dr - p.cr;
  });
  posts.forEach(function (p) { if ((from && p.date < from) || (to && p.date > to)) return; (groups[p.docId] = groups[p.docId] || []).push(p) });
  var inflow = {}, outflow = {};
  Object.keys(groups).forEach(function (id) {
    var g = groups[id], net = 0, others = [];
    g.forEach(function (p) { if (isCash(p.acc)) net += p.dr - p.cr; else others.push(p) });
    net = a2(net); if (!net || !others.length) return;
    var w = 0; others.forEach(function (p) { w += Math.abs(p.dr - p.cr) }); if (!w) return;
    others.forEach(function (p) { var share = a2(Math.abs(net) * Math.abs(p.dr - p.cr) / w), t = net > 0 ? inflow : outflow; t[p.acc] = a2((t[p.acc] || 0) + share) });
  });
  var list = function (o) { var rows = [], tot = 0; Object.keys(o).forEach(function (k) { rows.push({ code: A[k] ? A[k].code : '', name: A[k] ? A[k].name : '?', amt: o[k] }); tot += o[k] }); rows.sort(function (a, c) { return String(a.code).localeCompare(String(c.code), undefined, { numeric: true }) }); return { rows: rows, total: a2(tot) } };
  var inn = list(inflow), out = list(outflow);
  return { opening: a2(openCash), inflow: inn, outflow: out, net: a2(inn.total - out.total), closing: a2(closeCash), ok: Math.abs(openCash + inn.total - out.total - closeCash) < 0.01 };
}
// Bank reconciliation: ledger lines of the account up to the statement date that are not yet cleared by an earlier reconciliation
export function unreconciled(posts, accountId, upto, cleared) {
  return posts.filter(function (p) { return p.acc === accountId && (!upto || p.date <= upto) && !cleared[p.key] });
}
export function reconDiff(stmtBalance, clearedBefore, items) {
  // statement balance should equal what was cleared before plus the lines ticked now
  var s = Number(clearedBefore) || 0; items.forEach(function (i) { s += Number(i.amt) || 0 }); return a2(Number(stmtBalance) - s);
}
export function acLastDay(y, m) { return y + '-' + apad(m) + '-' + apad(new Date(Date.UTC(y, m, 0)).getUTCDate()) }
