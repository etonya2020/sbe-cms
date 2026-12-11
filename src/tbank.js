// Table banking groups inside the chama / SACCO: small groups of members who meet, buy shares, lend from the group's own box, run a merry-go-round and share out at the end of the cycle.
// Everything is a ledger entry; balances, loans and fines are always worked out from the entries, never typed in, so a mistake is corrected by voiding the entry (kept, with a reason).
// Rules the server enforces:
//  - only the group's leaders (and the chama officer/manager) work on the group; a leader sees only their own groups
//  - the box can never go below zero: a loan, expense or payout larger than the cash in the box is refused
//  - a loan is limited to a multiple of the borrower's shares (less what is still owed) and a member cannot be paid out more than they put in plus their share of the profit
//  - one entry per member per meeting for the social fee and the kitty (markers), and every save carries a key, so a double click cannot record twice
//  - a leader can void only entries of a meeting that is still open; the officer or manager can void older ones, with a reason; loans paid on and payouts cannot be voided
//  - the share-out is calculated from shares and profit, takes what each member still owes, and runs once
import { J, fail, hasRight, needMod, getDoc, bump, rnd } from './lib.js';
import { r2, daysBetween, addMonths } from './chcalc.js';
import { CM } from './chama.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const num = (v, lo, hi, def) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : def; };
const whoId = (w) => (w.dev ? 'dev' : w.id || '');
const isLead = (w) => hasRight(w, 'tbleader');
const isStaff = (w) => CM.isOfficer(w) || hasRight(w, 'saccomgr') || w.lvl >= 3;
const FREQ = ['weekly', 'biweekly', 'monthly'];

function gClean(d, old, members) {
  const ids = [...new Set((Array.isArray(d.mems) ? d.mems : old ? old.mems : []).map((x) => str(x, 40)))];
  ids.forEach((id) => { const m = members.get(id); if (!m || m.t !== 'm' || m.status !== 'active') bad('Every group member must be an active member of the chama.'); });
  if (ids.length < 2 || ids.length > 80) bad('A group needs between 2 and 80 members.');
  const name = str(d.name, 60); if (name.length < 2) bad('Give the group a name.');
  const start = CM.DAY.test(String(d.start || '')) ? d.start : old ? old.start : ''; if (!start) bad('Give the day the cycle starts.');
  const end = CM.DAY.test(String(d.end || '')) ? d.end : old ? old.end : ''; if (end && end < start) bad('The cycle cannot end before it starts.');
  const mgrOn = d.mgrOn === true || (d.mgrOn === undefined && old && old.mgrOn);
  const order = (Array.isArray(d.mgrOrder) ? d.mgrOrder : old ? old.mgrOrder || [] : []).filter((x) => ids.includes(x));
  return { name, mems: ids, ops: [...new Set((Array.isArray(d.ops) ? d.ops : old ? old.ops || [] : []).map((x) => str(x, 40)).filter(Boolean))].slice(0, 10), chair: ids.includes(d.chair) ? d.chair : old && ids.includes(old.chair) ? old.chair : '',
    freq: FREQ.includes(d.freq) ? d.freq : old ? old.freq : 'weekly', start, end, shareValue: num(d.shareValue, 1, 1e6, old ? old.shareValue : 100), maxShares: Math.floor(num(d.maxShares, 1, 1000, old ? old.maxShares : 10)), socialFee: num(d.socialFee, 0, 1e5, old ? old.socialFee : 0),
    fineLate: num(d.fineLate, 0, 1e5, old ? old.fineLate : 0), fineAbsent: num(d.fineAbsent, 0, 1e5, old ? old.fineAbsent : 0), loanRate: num(d.loanRate, 0, 100, old ? old.loanRate : 10), loanMult: num(d.loanMult, 0, 100, old ? old.loanMult : 3), loanMax: Math.floor(num(d.loanMax, 1, 60, old ? old.loanMax : 3)),
    mgrOn, mgrAmt: num(d.mgrAmt, 0, 1e6, old ? old.mgrAmt : 0), mgrOrder: order.length ? order : mgrOn ? ids : [] };
}
async function visible(env, w) { // groups this person may work on
  const all = (await CM.all(env, 'tbg')).sort((a, b) => a.name.localeCompare(b.name));
  if (isStaff(w)) return all; if (isLead(w)) return all.filter((g) => (g.ops || []).includes(whoId(w))); fail('permission_denied', 'You have no rights in table banking.');
}
async function grp(env, id, w) { const g = (await visible(env, w)).find((x) => x.id === str(id, 40)); if (!g) fail('not_found', 'Group not found, or it is not yours.'); return g; }
const sum = (a, f) => r2(a.reduce((s, x) => s + f(x), 0));

function loanView(l, E, today) {
  const mine = E.filter((e) => e.loan === l.id), pP = sum(mine.filter((e) => e.kind === 'repay'), (e) => e.p), pI = sum(mine.filter((e) => e.kind === 'repay'), (e) => e.i);
  const ext = mine.filter((e) => e.kind === 'ext'), interest = r2(l.principal * l.rate / 100 * l.months + sum(ext, (e) => e.i)), due = ext.length ? ext.map((e) => e.due).sort().pop() : l.due;
  const owed = r2(l.principal + interest - pP - pI), closed = owed < 0.005;
  return { ...l, interest, prinLeft: r2(l.principal - pP), intLeft: r2(interest - pI), owed: closed ? 0 : owed, paid: r2(pP + pI), due, closed, overdue: !closed && today > due, extensions: ext.length };
}
async function data(env, g) {
  const [E, M, L] = await Promise.all([CM.all(env, 'tbe'), CM.all(env, 'tbm'), CM.all(env, 'tbl')]), today = await CM.today(env);
  const ent = E.filter((e) => e.g === g.id && e.status !== 'void'), meets = M.filter((m) => m.g === g.id).sort((a, b) => b.date.localeCompare(a.date)), loans = L.filter((l) => l.g === g.id && l.status !== 'void').map((l) => loanView(l, ent, today));
  return { ent, meets, loans, all: E.filter((e) => e.g === g.id), today };
}
function stateOf(g, D, members) {
  const { ent, loans } = D, cash = (k) => sum(ent.filter((e) => e.kind === k), (e) => e.amt), box = sum(ent, (e) => e.amt);
  const rows = g.mems.map((id) => { const m = members.get(id) || {}, my = ent.filter((e) => e.mem === id), shares = sum(my.filter((e) => e.kind === 'share'), (e) => e.n), value = sum(my.filter((e) => e.kind === 'share'), (e) => e.amt);
    const ml = loans.filter((l) => l.mem === id && !l.closed), owed = sum(ml, (l) => l.owed), fineOwed = r2(Math.max(0, sum(my.filter((e) => e.kind === 'finec'), (e) => e.due) - sum(my.filter((e) => e.kind === 'fine'), (e) => e.amt))), prin = sum(ml, (l) => l.prinLeft);
    return { id, no: m.no || '', name: m.name || '?', shares, value, loanOwed: owed, loanPrin: prin, fineOwed, kitty: sum(my.filter((e) => e.kind === 'mgrin'), (e) => e.amt), limit: g.loanMult > 0 ? r2(Math.max(0, g.loanMult * value - prin)) : null }; });
  const income = r2(sum(ent.filter((e) => e.kind === 'repay'), (e) => e.i) + cash('fine') + cash('inc')), exp = r2(-cash('exp')), socialIn = cash('social'), socialOut = r2(-ent.filter((e) => e.kind === 'exp' && e.fund === 'social').reduce((s, e) => s + e.amt, 0));
  const round = (g.mgr && g.mgr.round) || 0, kitty = sum(ent.filter((e) => e.kind === 'mgrin' && (e.round || 0) === round), (e) => e.amt), order = g.mgrOrder || [], pos = (g.mgr && g.mgr.pos) || 0;
  return { box, savings: sum(rows, (r) => r.value), shares: sum(rows, (r) => r.shares), social: r2(socialIn - socialOut), income, expenses: exp, principalOut: sum(loans.filter((l) => !l.closed), (l) => l.prinLeft), owedTotal: sum(loans.filter((l) => !l.closed), (l) => l.owed), rows, mgr: g.mgrOn ? { order, pos: order.length ? pos % order.length : 0, round, kitty, beneficiary: order.length ? order[pos % order.length] : '' } : null };
}
const memMap = async (env) => new Map((await CM.all(env, 'm')).map((m) => [m.id, m]));

async function list(env, w) {
  const gs = await visible(env, w), members = await memMap(env), out = [];
  for (const g of gs) { const D = await data(env, g), s = stateOf(g, D, members); out.push({ id: g.id, name: g.name, status: g.status || 'active', members: g.mems.length, box: s.box, savings: s.savings, loansOut: s.principalOut, freq: g.freq, open: D.meets.some((m) => m.status === 'open') }); }
  return { groups: out };
}
async function gstate(env, b, w) {
  const g = await grp(env, b.g, w), D = await data(env, g), members = await memMap(env), s = stateOf(g, D, members);
  return { group: g, state: s, meetings: D.meets.slice(0, 40), open: D.meets.find((m) => m.status === 'open') || null, loans: D.loans.map((l) => ({ ...l, memName: (members.get(l.mem) || {}).name || '?' })), today: D.today, canShareOut: !g.closedAt && !!D.ent.length };
}
async function save(env, b, w) {
  if (!isStaff(w)) fail('permission_denied', 'Only the chama officer or manager creates a group.');
  const members = await memMap(env); let old = null; if (b.id) { old = (await visible(env, w)).find((x) => x.id === b.id); if (!old) fail('not_found', 'Group not found.'); }
  const d = gClean(b.data || {}, old, members), ledger = old ? (await CM.all(env, 'tbe')).filter((e) => e.g === old.id && e.status !== 'void') : [];
  if (old) { const gone = old.mems.filter((x) => !d.mems.includes(x)); gone.forEach((id) => { if (ledger.some((e) => e.mem === id)) bad('A member who has entries in the group cannot be removed. Pay them out in the share-out.'); }); if (ledger.length && (d.shareValue !== old.shareValue)) bad('The price of a share cannot change once the group has entries.'); }
  const id = old ? old.id : 'tbg_' + rnd(6), doc = { ...(old || {}), ...d, t: 'tbg', status: old ? old.status || 'active' : 'active', mgr: old ? old.mgr : { round: 0, pos: 0 }, by: CM.nameOf(w), at: old ? old.at : Date.now() };
  await env.DB.batch([old ? CM.put(env, id, doc) : CM.insStmt(env, id, doc), bump(env, 'cm')]); return { ok: true, id };
}
async function openMeeting(env, b, w) {
  const g = await grp(env, b.g, w), asat = await CM.today(env), date = CM.DAY.test(String(b.date || '')) ? b.date : asat; if (date > asat) bad('A meeting cannot be in the future.'); if (g.closedAt) bad('This cycle is closed.');
  const D = await data(env, g); if (D.meets.some((m) => m.status === 'open')) bad('Close the open meeting first.');
  const id = 'tbm_' + rnd(6), doc = { t: 'tbm', g: g.id, date, status: 'open', att: {}, by: CM.nameOf(w), at: Date.now() };
  try { await env.DB.batch([CM.insStmt(env, id, doc), CM.insStmt(env, 'tbmk_' + g.id + '_' + date, { t: 'tbmk' }), bump(env, 'cm')]); } catch (e) { bad('There is already a meeting for that day.'); } return { ok: true, id };
}
async function meeting(env, g, id) { const m = await CM.get(env, str(id, 40)); if (!m || m.t !== 'tbm' || m.g !== g.id) fail('not_found', 'Meeting not found.'); return m; }
async function attend(env, b, w) {
  const g = await grp(env, b.g, w), m = await meeting(env, g, b.meeting); if (m.status !== 'open') bad('This meeting is closed.');
  const att = { ...m.att }, stm = [], D = await data(env, g);
  for (const [mem, st] of Object.entries(b.att || {})) {
    if (!g.mems.includes(mem) || !['present', 'late', 'absent', 'apology'].includes(st)) continue; if ((att[mem] || '') === st) continue;
    const old = D.ent.find((e) => e.m === m.id && e.mem === mem && e.kind === 'finec' && e.auto);
    if (old) { if (D.ent.some((e) => e.kind === 'fine' && e.mem === mem && e.m === m.id)) bad('A fine for this member was already paid at this meeting. Void the payment first.'); stm.push(CM.put(env, old.id, { ...old, status: 'void', voidBy: CM.nameOf(w), voidWhy: 'attendance changed' })); }
    att[mem] = st; const fine = st === 'late' ? g.fineLate : st === 'absent' ? g.fineAbsent : 0;
    if (fine > 0) stm.push(CM.insStmt(env, 'tbe_' + rnd(6), { t: 'tbe', g: g.id, m: m.id, day: m.date, kind: 'finec', mem, amt: 0, due: fine, auto: 1, note: st === 'late' ? 'Late' : 'Absent', status: 'ok', by: CM.nameOf(w), at: Date.now() }));
  }
  stm.push(CM.put(env, m.id, { ...m, att }), bump(env, 'cm')); await env.DB.batch(stm); return { ok: true };
}
async function record(env, b, w) { // everything one member does at the table, in one go
  const g = await grp(env, b.g, w), m = await meeting(env, g, b.meeting); if (m.status !== 'open') bad('This meeting is closed.'); const key = str(b.key, 40); if (key.length < 6) bad('Missing save key. Reload the page.');
  const mem = str(b.mem, 40); if (!g.mems.includes(mem)) bad('That member is not in this group.'); const D = await data(env, g), members = await memMap(env), s = stateOf(g, D, members), row = s.rows.find((r) => r.id === mem), st = m.att[mem] || '';
  const stm = [CM.insStmt(env, 'tbk_' + key, { t: 'tbk' })], mk = (o) => ({ t: 'tbe', g: g.id, m: m.id, day: m.date, mem, status: 'ok', by: CM.nameOf(w), at: Date.now(), ...o }), add = (o) => stm.push(CM.insStmt(env, 'tbe_' + rnd(6), mk(o)));
  const here = st === 'present' || st === 'late', n = Math.floor(num(b.shares, 0, 1000, 0)), repay = num(b.repay, 0, 1e9, 0), finePay = num(b.fine, 0, 1e9, 0); let box = s.box, cash = 0;
  if (n > 0 || b.social || b.kitty) if (!here) bad('Mark ' + (row.name) + ' present or late first.');
  if (n > 0) { const have = sum(D.ent.filter((e) => e.m === m.id && e.mem === mem && e.kind === 'share'), (e) => e.n); if (have + n > g.maxShares) bad('At most ' + g.maxShares + ' shares per meeting (already ' + have + ').'); add({ kind: 'share', n, amt: r2(n * g.shareValue) }); cash += n * g.shareValue; }
  if (b.social) { if (!(g.socialFee > 0)) bad('This group has no social fee.'); stm.push(CM.insStmt(env, 'tbs_' + m.id + '_' + mem, { t: 'tbs' })); add({ kind: 'social', amt: g.socialFee }); cash += g.socialFee; }
  if (b.kitty) { if (!g.mgrOn || !(g.mgrAmt > 0)) bad('This group has no merry-go-round.'); const rd = (g.mgr && g.mgr.round) || 0; stm.push(CM.insStmt(env, 'tbr_' + g.id + '_' + rd + '_' + mem, { t: 'tbr' })); add({ kind: 'mgrin', amt: g.mgrAmt, round: rd }); cash += g.mgrAmt; }
  if (finePay > 0) { if (finePay > row.fineOwed + 0.004) bad(row.name + ' owes fines of only KES ' + row.fineOwed + '.'); add({ kind: 'fine', amt: r2(finePay) }); cash += finePay; }
  if (repay > 0) {
    const loan = D.loans.find((l) => l.id === str(b.loan, 40) && l.mem === mem && !l.closed) || D.loans.find((l) => l.mem === mem && !l.closed); if (!loan) bad(row.name + ' has no loan to repay.'); if (repay > loan.owed + 0.004) bad('That is more than the loan owes (KES ' + loan.owed + ').');
    const i = r2(Math.min(repay, loan.intLeft)), p = r2(repay - i); add({ kind: 'repay', loan: loan.id, amt: r2(repay), p, i }); cash += repay;
  }
  if (!(cash > 0)) bad('Nothing to record.'); try { await env.DB.batch([...stm, bump(env, 'cm')]); } catch (e) { bad('That was already recorded (or the social fee / kitty for this meeting was). Reload the page.'); } return { ok: true, cash: r2(cash) };
}
async function loanNew(env, b, w) {
  const g = await grp(env, b.g, w), mem = str(b.mem, 40), amt = CM.money(b.amt), months = Math.floor(num(b.months, 1, g.loanMax, 0)); if (!g.mems.includes(mem)) bad('That member is not in this group.'); if (!months) bad('The loan is for 1 to ' + g.loanMax + ' months.'); if (g.closedAt) bad('This cycle is closed.');
  const D = await data(env, g), members = await memMap(env), s = stateOf(g, D, members), row = s.rows.find((r) => r.id === mem);
  if (row.fineOwed > 0.004) bad(row.name + ' still owes fines of KES ' + row.fineOwed + '.'); if (row.loanOwed > 0.004 && g.loanMult > 0 && amt > (row.limit || 0)) bad(row.name + ' is still repaying a loan.');
  if (g.loanMult > 0 && amt > (row.limit || 0) + 0.004) bad('The most ' + row.name + ' can borrow is KES ' + row.limit + ' (' + g.loanMult + ' times the shares, less what is still owed).');
  if (amt > s.box + 0.004) bad('The box holds only KES ' + s.box + '. A loan cannot be paid from money that is not there.');
  const asat = await CM.today(env), id = 'tbl_' + rnd(6), due = addMonths(asat, months), loan = { t: 'tbl', g: g.id, mem, principal: amt, rate: g.loanRate, months, day: asat, due, status: 'ok', by: CM.nameOf(w), at: Date.now() };
  await env.DB.batch([CM.insStmt(env, id, loan), CM.insStmt(env, 'tbe_' + rnd(6), { t: 'tbe', g: g.id, m: str(b.meeting, 40), day: asat, kind: 'loan', mem, loan: id, amt: -amt, status: 'ok', by: CM.nameOf(w), at: Date.now() }), bump(env, 'cm')]);
  return { ok: true, id, interest: r2(amt * g.loanRate / 100 * months) };
}
async function loanExt(env, b, w) { // rollover: one more month, with another month's interest on what is left
  const g = await grp(env, b.g, w), D = await data(env, g), l = D.loans.find((x) => x.id === str(b.loan, 40)); if (!l || l.closed) bad('That loan is not open.'); const i = r2(l.prinLeft * l.rate / 100), due = addMonths(l.due > D.today ? l.due : D.today, 1);
  await env.DB.batch([CM.insStmt(env, 'tbe_' + rnd(6), { t: 'tbe', g: g.id, day: D.today, kind: 'ext', mem: l.mem, loan: l.id, amt: 0, i, due, status: 'ok', by: CM.nameOf(w), at: Date.now() }), bump(env, 'cm')]); return { ok: true, interest: i, due };
}
async function expense(env, b, w) {
  const g = await grp(env, b.g, w), amt = CM.money(b.amt), why = str(b.note, 120), fund = b.fund === 'social' ? 'social' : 'box'; if (why.length < 3) bad('Write what it was for.'); const D = await data(env, g), s = stateOf(g, D, await memMap(env));
  if (amt > s.box + 0.004) bad('The box holds only KES ' + s.box + '.'); if (fund === 'social' && amt > s.social + 0.004) bad('The social fund holds only KES ' + s.social + '.');
  await env.DB.batch([CM.insStmt(env, 'tbe_' + rnd(6), { t: 'tbe', g: g.id, day: D.today, kind: 'exp', fund, amt: -amt, note: why, status: 'ok', by: CM.nameOf(w), at: Date.now() }), bump(env, 'cm')]); return { ok: true };
}
async function voidEntry(env, b, w) {
  const e = await CM.get(env, str(b.id, 40)); if (!e || e.t !== 'tbe') fail('not_found', 'Entry not found.'); const g = await grp(env, e.g, w); if (e.status === 'void') bad('Already voided.'); const why = str(b.why, 120); if (why.length < 3) bad('Write the reason.');
  if (['mgrout', 'shareout'].includes(e.kind)) bad('A payout cannot be voided.'); const m = e.m ? await CM.get(env, e.m) : null;
  if (!isStaff(w) && !(m && m.status === 'open')) bad('A leader can only correct entries of the meeting that is still open. Ask the officer.');
  const D = await data(env, g), stm = [];
  if (e.kind === 'loan') { if (D.ent.some((x) => x.loan === e.loan && x.kind !== 'loan')) bad('Payments were made on this loan. Void them first.'); const l = await CM.get(env, e.loan); if (l) stm.push(CM.put(env, l.id, { ...l, status: 'void' })); }
  if (e.kind === 'share' || e.kind === 'social' || e.kind === 'mgrin') { const s = stateOf(g, { ...D, ent: D.ent.filter((x) => x.id !== e.id) }, await memMap(env)); if (s.box < -0.004) bad('Voiding this would leave the box below zero, because the money was already lent or spent.'); }
  stm.push(CM.put(env, e.id, { ...e, status: 'void', voidBy: CM.nameOf(w), voidWhy: why, voidAt: Date.now() }), bump(env, 'cm')); await env.DB.batch(stm); return { ok: true };
}
async function closeMeeting(env, b, w) {
  const g = await grp(env, b.g, w), m = await meeting(env, g, b.meeting); if (m.status !== 'open') bad('Already closed.'); const D = await data(env, g), s = stateOf(g, D, await memMap(env)), counted = r2(Number(b.counted)); if (!Number.isFinite(counted) || counted < 0) bad('Enter the cash you counted in the box.');
  const why = str(b.note, 120), diff = r2(counted - s.box);
  if (Math.abs(diff) > 0.004 && why.length < 3) bad('The box should hold KES ' + s.box + ' but you counted KES ' + counted + '. Write the reason for the difference.');
  await env.DB.batch([CM.put(env, m.id, { ...m, status: 'closed', closedAt: Date.now(), closedBy: CM.nameOf(w), counted, expected: s.box, variance: diff, varWhy: why }), bump(env, 'cm')]); return { ok: true, variance: diff };
}
async function mgrPay(env, b, w) {
  const g = await grp(env, b.g, w); if (!g.mgrOn) bad('No merry-go-round in this group.'); const D = await data(env, g), s = stateOf(g, D, await memMap(env)), mg = s.mgr, ben = mg.beneficiary;
  if (!ben) bad('Set the order of the merry-go-round first.'); if (!D.ent.some((e) => e.kind === 'mgrin' && (e.round || 0) === mg.round && e.mem === ben)) bad('The member who receives this round has not put money in the kitty yet.'); if (!(mg.kitty > 0)) bad('The kitty is empty.');
  const id = 'tbe_' + rnd(6), next = { ...g, mgr: { round: mg.round + 1, pos: mg.pos + 1 } };
  try { await env.DB.batch([CM.insStmt(env, 'tbp_' + g.id + '_' + mg.round, { t: 'tbp' }), CM.insStmt(env, id, { t: 'tbe', g: g.id, day: D.today, kind: 'mgrout', mem: ben, round: mg.round, amt: -mg.kitty, status: 'ok', by: CM.nameOf(w), at: Date.now() }), CM.put(env, g.id, next), bump(env, 'cm')]); } catch (e) { bad('This round was already paid.'); }
  return { ok: true, paid: mg.kitty, to: ben };
}
/* ---------- share-out ---------- */
function shareOut(g, D, members) {
  const s = stateOf(g, D, members), profit = r2(s.income - s.expenses), tot = s.shares || 0;
  const rows = s.rows.map((r) => { const part = tot > 0 ? r2(profit * r.shares / tot) : 0, owes = r2(r.loanOwed + r.fineOwed), gross = r2(r.value + part), pay = r2(Math.max(0, gross - owes)); return { ...r, profitShare: part, owes, gross, pay, shortfall: r2(Math.max(0, owes - gross)) }; });
  return { rows, profit, box: s.box, social: s.social, payTotal: sum(rows, (r) => r.pay), leftInBox: r2(s.box - sum(rows, (r) => r.pay)), shortfall: sum(rows, (r) => r.shortfall) };
}
async function soCalc(env, b, w) { const g = await grp(env, b.g, w), D = await data(env, g); return shareOut(g, D, await memMap(env)); }
async function soDo(env, b, w) {
  if (!isStaff(w) && !(b.confirm === 'SHARE-OUT')) bad('Type SHARE-OUT to confirm.'); const g = await grp(env, b.g, w); if (g.closedAt) bad('The share-out was already done.'); if (String(b.confirm || '') !== 'SHARE-OUT') bad('Type SHARE-OUT to confirm.');
  const D = await data(env, g), open = D.meets.find((m) => m.status === 'open'); if (open) bad('Close the open meeting first.'); const so = shareOut(g, D, await memMap(env)); if (so.payTotal > so.box + 0.004) bad('The payouts are more than the box holds. Check the loans and the box.');
  const stm = [CM.insStmt(env, 'tbso_' + g.id, { t: 'tbso' })]; for (const r of so.rows) if (r.pay > 0) stm.push(CM.insStmt(env, 'tbe_' + rnd(6), { t: 'tbe', g: g.id, day: D.today, kind: 'shareout', mem: r.id, amt: -r.pay, shares: r.value, profit: r.profitShare, owes: r.owes, status: 'ok', by: CM.nameOf(w), at: Date.now() }));
  stm.push(CM.put(env, g.id, { ...g, status: 'closed', closedAt: Date.now(), closedBy: CM.nameOf(w), soTotal: so.payTotal }), bump(env, 'cm'));
  try { await env.DB.batch(stm); } catch (e) { bad('The share-out was already done.'); } return { ok: true, paid: so.payTotal, shortfall: so.shortfall };
}
async function ledger(env, b, w) {
  const g = await grp(env, b.g, w), D = await data(env, g), members = await memMap(env), mem = str(b.mem, 40);
  const list = D.all.filter((e) => !mem || e.mem === mem).sort((a, c) => (c.at || 0) - (a.at || 0)).slice(0, Math.min(400, Number(b.limit) || 200)).map((e) => ({ ...e, memName: (members.get(e.mem) || {}).name || '' }));
  return { list };
}
/* ---------- route ---------- */
export async function tbRoute(req, env, path, b, who) {
  needMod(env, 'chama'); if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.'); const act = path.replace(/^\/api\/tb\//, ''); let r;
  switch (act) {
    case 'list': r = await list(env, who); break; case 'state': r = await gstate(env, b, who); break; case 'save': r = await save(env, b, who); break;
    case 'mtg-open': r = await openMeeting(env, b, who); break; case 'att': r = await attend(env, b, who); break; case 'rec': r = await record(env, b, who); break;
    case 'loan-new': r = await loanNew(env, b, who); break; case 'loan-ext': r = await loanExt(env, b, who); break; case 'exp': r = await expense(env, b, who); break; case 'void': r = await voidEntry(env, b, who); break;
    case 'close': r = await closeMeeting(env, b, who); break; case 'mgr-pay': r = await mgrPay(env, b, who); break; case 'so-calc': r = await soCalc(env, b, who); break; case 'so-do': r = await soDo(env, b, who); break; case 'ledger': r = await ledger(env, b, who); break;
    default: fail('not_found', 'Unknown action.');
  }
  return J(r);
}
