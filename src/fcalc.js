// School fee arithmetic shared by the server (parent portal) and the browser (bursar pages). Pure functions, no imports.
export var FE_DEBIT = { charge: 1, refund: 1, bf: 1 };          // raise what the student owes
export var FE_CREDIT = { pay: 1, waiver: 1, bfc: 1 };           // reduce it
export function feTermYear(t) { return t && t.from ? +String(t.from).slice(0, 4) : 0 }
// Fees that apply to one student in one term: structures for the student's level (or '*' = every level), items for day / boarding.
export function feTermCharge(st, level, structs, term) {
  var tot = 0, items = [];
  (structs || []).forEach(function (s) {
    if (s.term !== term || !(s.level === '*' || s.level === level)) return;
    (s.items || []).forEach(function (it) {
      var w = it.who || 'all', boarder = st.boarding === true;
      if (w === 'all' || (w === 'boarding' && boarder) || (w === 'day' && !boarder)) { tot += +it.amt || 0; items.push({ name: it.name, amt: +it.amt || 0 }) }
    });
  });
  return { amt: Math.round(tot * 100) / 100, items: items };
}
// Statement for one student over one year, counting terms that have started by `through` (a yyyy-mm-dd date).
export function feStatement(st, level, structs, entries, terms, year, through) {
  var rows = [], charged = 0, paid = 0, debits = 0, credits = 0;
  (terms || []).forEach(function (t) {
    if (feTermYear(t) !== year || (through && t.from > through)) return;
    var c = feTermCharge(st, level, structs, t.name); if (c.amt) { charged += c.amt; rows.push({ kind: 'fee', term: t.name, label: 'Fees ' + t.name, dr: c.amt, cr: 0, date: t.from, items: c.items }) }
  });
  (entries || []).forEach(function (e) {
    if (e.stu !== st.id || e.void || e.yr !== year) return;
    var dr = FE_DEBIT[e.type] ? e.amt : 0, cr = FE_CREDIT[e.type] ? e.amt : 0; debits += dr; credits += cr; if (e.type === 'pay') paid += e.amt;
    rows.push({ kind: e.type, term: e.term || '', label: ({ pay: e.method === 'In kind' ? 'Payment in kind' : 'Payment', waiver: 'Waiver or bursary', charge: 'Extra charge', refund: 'Refund', bf: 'Balance brought forward', bfc: 'Credit brought forward' })[e.type] + (e.note ? ': ' + e.note : ''), dr: dr, cr: cr, date: e.date, no: e.no, method: e.method || '', ref: e.ref || '', id: e.id });
  });
  rows.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) });
  var bal = 0; rows.forEach(function (r) { bal += r.dr - r.cr; r.bal = Math.round(bal * 100) / 100 });
  return { rows: rows, charged: Math.round(charged * 100) / 100, paid: Math.round(paid * 100) / 100, balance: Math.round((charged + debits - credits) * 100) / 100 };
}
