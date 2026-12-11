// SACCO layer on top of the chama records: share capital, front office (joining, member view) and back office (requests that a second person approves,
// dividends and interest on deposits with withholding tax, closing a period, provisioning, daily summary). Rules the server enforces:
//  - shares are bought only through a receipt (cash, M-Pesa, bank), at the price in Setup; a refund or transfer needs a request approved by a different person
//  - a member cannot leave, and shares cannot be refunded, while the member has an open loan; at least the minimum shares stay unless every share is refunded
//  - a dividend is worked out on the TIME-WEIGHTED average of the shares and of the deposits over the period, prepared by one person, approved by another, posted once
//  - tax withheld is kept in its own account until it is paid over; it can never be paid out more than what was withheld
//  - closing a period stops any receipt, reversal or expense dated in it; only an administrator can reopen it, with a reason that is logged
import { J, fail, hasRight, needMod, getDoc, putStmt, bump, rnd } from './lib.js';
import { r2, daysBetween, monthOf } from './chcalc.js';
import { CM, chamaSync } from './chama.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const isMgr = (w) => hasRight(w, 'saccomgr');
const whoId = (w) => (w.dev ? 'dev' : w.id || '');
const allow = (ok, m) => { if (!ok) fail('permission_denied', m || 'Your role does not allow this.'); };
const OPEN_LOAN = ['approved', 'disbursed', 'applied', 'assessed'];

const held = (c, mem) => { const e = c.shl.filter((q) => q.mem === mem); return { n: r2(e.reduce((a, q) => a + q.shares, 0)), v: r2(e.reduce((a, q) => a + q.amt, 0)) }; };
function avgBal(ent, from, to) { // time-weighted average balance over from..to (inclusive)
  const days = daysBetween(from, to) + 1; let cur = r2(ent.filter((e) => e.day < from).reduce((a, e) => a + e.amt, 0)), prev = from, area = 0;
  for (const e of ent.filter((e) => e.day >= from && e.day <= to).sort((a, b) => a.day.localeCompare(b.day))) { area += cur * daysBetween(prev, e.day); cur += e.amt; prev = e.day; }
  area += cur * (daysBetween(prev, to) + 1); return area / days;
}

/* ---------- front office ---------- */
async function m360(env, b) {
  const cfg = await CM.cfgOf(env), c = await CM.load(env), asat = await CM.today(env), q = str(b.q, 60).toLowerCase(), dg = q.replace(/\D/g, '');
  let m = b.mem ? c.by[str(b.mem, 40)] : null;
  if (!m) {
    if (q.length < 2) bad('Type a member number, name, ID number or phone.');
    const hits = c.mem.filter((x) => (x.no || '').toLowerCase() === q || (x.idno || '').toLowerCase() === q || (dg.length >= 6 && (x.phone || '').endsWith(dg.slice(-9))) || (x.name || '').toLowerCase().includes(q)).slice(0, 15);
    if (hits.length !== 1) return { hits: hits.map((x) => ({ id: x.id, no: x.no, name: x.name, idno: x.idno, phone: x.phone, status: x.status })) };
    m = hits[0];
  }
  if (!m || m.t !== 'm') fail('not_found', 'Member not found.');
  const f = CM.finOf(c, m, asat, cfg), loans = c.loans.filter((l) => l.mem === m.id).slice(0, 30).map((l) => { const s = CM.loanStand(c, l, asat, cfg); return { id: l.id, status: l.status, product: l.product || '', amt: l.principal || l.amtOk || l.amt || 0, balance: s ? s.balance : 0, daysLate: s ? s.daysLate : 0 }; });
  const guar = c.loans.filter((l) => l.mem !== m.id && ['approved', 'disbursed'].includes(l.status)).flatMap((l) => (l.guarantors || []).filter((g) => g.mem === m.id && g.status === 'accepted').map((g) => ({ loan: l.id, for: (c.by[l.mem] || {}).name || '', amt: g.amt })));
  const recent = c.pay.filter((p) => p.mem === m.id && p.status !== 'void').sort((a, x) => (x.at || 0) - (a.at || 0)).slice(0, 8).map((p) => ({ id: p.id, no: p.no, day: p.day, amt: p.amt, via: p.via }));
  return { member: m, fin: f, loans, guar, recent, shares: c.shl.filter((q) => q.mem === m.id).sort((a, x) => x.day.localeCompare(a.day)).slice(0, 30), cfg: { shPrice: cfg.shPrice, shMin: cfg.shMin, regFee: cfg.regFee, shWhole: cfg.shWhole }, asat };
}
async function join(env, b, w) {
  allow(CM.isOfficer(w), 'Only the officer registers members.'); const cfg = await CM.cfgOf(env), r = await CM.addMembers(env, [b.data || {}], w, cfg), mem = r.made[0];
  const amt = Number(b.amt) > 0 ? CM.money(b.amt) : 0; let rec = null, warn = '';
  if (amt > 0) { try { const c = await CM.load(env); rec = await CM.receive(env, c, cfg, { mem: mem.id, amt, via: b.via, ref: b.ref, target: 'auto', day: '', byName: '' }, w); } catch (e) { warn = 'The member was registered, but the payment was not recorded: ' + (e.message || e) + ' Receive it from the member’s page.'; } }
  return { ok: true, member: mem, receipt: rec ? { id: rec.id, no: rec.no, alloc: rec.alloc, amt: rec.amt } : null, warn };
}

/* ---------- back office: requests approved by a second person ---------- */
async function shareRefund(env, rq, who) {
  const cfg = await CM.cfgOf(env), c = await CM.load(env), asat = await CM.today(env), m = c.by[rq.mem]; if (!m || m.t !== 'm') fail('not_found', 'Member not found.');
  const h = held(c, m.id), cnt = r2(Number(rq.shares)); if (!(cnt > 0) || cnt > h.n + 0.0001) bad('The member holds ' + h.n + ' shares.');
  if (c.loans.some((l) => l.mem === m.id && OPEN_LOAN.includes(l.status))) bad('The member has a loan. Clear it first.');
  if (CM.locksOf(c, m.id) > 0) bad('The member guarantees a loan that is still running.');
  const left = r2(h.n - cnt); if (left > 0.0001 && cfg.shMin > 0 && left < cfg.shMin) bad('The member must keep at least ' + cfg.shMin + ' shares, or refund them all.');
  const val = cnt >= h.n - 0.0001 ? h.v : r2(h.v * cnt / h.n), stm = await CM.payoutCreate(env, c, cfg, m, 'shares', val, asat, 'Refund of ' + cnt + ' shares', { by: rq.by, rq: rq.id });
  stm.unshift(CM.insStmt(env, 'rqx_' + rq.id, { t: 'rqx' })); stm.push(CM.insStmt(env, 'shl_' + rnd(6), { t: 'shl', mem: m.id, day: asat, kind: 'refund', shares: -cnt, amt: -val, price: cfg.shPrice, rq: rq.id, status: 'ok', by: rq.by }), bump(env, 'cm'));
  try { await env.DB.batch(stm); } catch (e) { bad('This request was already carried out.'); } return { refunded: val };
}
async function shareTransfer(env, rq, who) {
  const cfg = await CM.cfgOf(env), c = await CM.load(env), asat = await CM.today(env), a = c.by[rq.mem], z = c.by[rq.to];
  if (!a || a.t !== 'm' || !z || z.t !== 'm' || z.status !== 'active' || a.id === z.id) bad('Choose two different active members.');
  const h = held(c, a.id), cnt = r2(Number(rq.shares)); if (!(cnt > 0) || cnt > h.n + 0.0001) bad('The member holds ' + h.n + ' shares.');
  if (c.loans.some((l) => l.mem === a.id && OPEN_LOAN.includes(l.status)) && cfg.shInCover) bad('The shares count as cover for the member’s loan. Clear it first.');
  const left = r2(h.n - cnt); if (left > 0.0001 && cfg.shMin > 0 && left < cfg.shMin) bad('The member must keep at least ' + cfg.shMin + ' shares, or transfer them all.');
  if (cfg.shMax > 0 && held(c, z.id).n + cnt > cfg.shMax) bad('The receiving member would hold more than the most allowed (' + cfg.shMax + ').');
  const val = cnt >= h.n - 0.0001 ? h.v : r2(h.v * cnt / h.n), stm = [CM.insStmt(env, 'rqx_' + rq.id, { t: 'rqx' }), CM.insStmt(env, 'shl_' + rnd(6), { t: 'shl', mem: a.id, day: asat, kind: 'transfer-out', shares: -cnt, amt: -val, to: z.id, rq: rq.id, status: 'ok', by: rq.by }), CM.insStmt(env, 'shl_' + rnd(6), { t: 'shl', mem: z.id, day: asat, kind: 'transfer-in', shares: cnt, amt: val, from: a.id, rq: rq.id, status: 'ok', by: rq.by })];
  if (cfg.shTransferFee > 0) stm.push(CM.insStmt(env, 'ch_' + rnd(6), { t: 'ch', mem: a.id, kind: 'fee', amt: cfg.shTransferFee, paid: 0, why: 'Share transfer fee', day: asat, at: Date.now(), status: 'ok', by: rq.by }));
  stm.push(bump(env, 'cm')); try { await env.DB.batch(stm); } catch (e) { bad('This request was already carried out.'); } return { moved: cnt };
}
async function rqNew(env, b, w) {
  allow(CM.isOfficer(w), 'Only the officer sends a request.'); const kind = String(b.kind || ''); if (!['share-refund', 'share-transfer', 'withdraw'].includes(kind)) bad('Choose the kind of request.');
  const c = await CM.load(env), m = c.by[str(b.mem, 40)]; if (!m || m.t !== 'm') fail('not_found', 'Choose the member.'); const note = str(b.note, 160); if (note.length < 3) bad('Write the reason.');
  const d = { t: 'rq', kind, mem: m.id, memNo: m.no, memName: m.name, note, status: 'pending', by: CM.nameOf(w), byId: whoId(w), at: Date.now() };
  if (kind === 'withdraw') { d.amt = CM.money(b.amt); } else { d.shares = r2(Number(b.shares)); if (!(d.shares > 0)) bad('Type the number of shares.'); if (d.shares > held(c, m.id).n + 0.0001) bad('The member holds only ' + held(c, m.id).n + ' shares.'); }
  if (kind === 'share-transfer') { const z = c.by[str(b.to, 40)]; if (!z || z.t !== 'm' || z.status !== 'active' || z.id === m.id) bad('Choose another active member to receive the shares.'); d.to = z.id; d.toName = z.name; d.toNo = z.no; }
  const id = 'rq_' + rnd(6); await env.DB.batch([CM.insStmt(env, id, d), bump(env, 'cm')]); return { ok: true, id };
}
async function rqAct(env, b, w) {
  allow(isMgr(w), 'Only the manager approves requests.'); const rq = await CM.get(env, str(b.id, 40)); if (!rq || rq.t !== 'rq') fail('not_found', 'Request not found.'); if (rq.status !== 'pending') bad('This request was already ' + rq.status + '.');
  const me = whoId(w), now = { decidedBy: CM.nameOf(w), decidedById: me, decidedAt: Date.now() };
  if (b.decision === 'decline') { const why = str(b.why, 160); if (why.length < 3) bad('Write why it is declined.'); await env.DB.batch([CM.put(env, rq.id, { ...rq, ...now, status: 'declined', why }), bump(env, 'cm')]); return { ok: true }; }
  if (b.decision !== 'approve') bad('Approve or decline.');
  if (me && me === rq.byId) bad('A different person must approve this request. The person who sent it cannot approve it.');
  let res = {};
  if (rq.kind === 'share-refund') res = await shareRefund(env, rq, w); else if (rq.kind === 'share-transfer') res = await shareTransfer(env, rq, w);
  else if (rq.kind === 'withdraw') { const ow = { ...w, rights: [...(w.rights || []), 'chama'] }; await CM.memberAct(env, 'withdraw', { mem: rq.mem, amt: rq.amt }, ow, { approved: true }); }
  await env.DB.batch([CM.put(env, rq.id, { ...rq, ...now, status: 'done', result: res }), bump(env, 'cm')]); return { ok: true, ...res };
}
async function rqList(env) { const r = (await CM.all(env, 'rq')).sort((a, b) => b.at - a.at).slice(0, 200); return { list: r }; }

/* ---------- dividends and interest on deposits ---------- */
async function divCalc(env, b, w) {
  allow(CM.isOfficer(w) || isMgr(w), 'Only the officer or manager prepares a dividend.'); const cfg = await CM.cfgOf(env), c = await CM.load(env), asat = await CM.today(env);
  const from = String(b.from || ''), to = String(b.to || ''); if (!CM.DAY.test(from) || !CM.DAY.test(to) || from > to) bad('Choose the period: from and to dates.'); if (to > asat) bad('The period cannot end in the future.'); const days = daysBetween(from, to) + 1; if (days > 400) bad('A period is at most about one year.');
  const mode = ['deposits', 'shares', 'payout'].includes(b.mode) ? b.mode : 'deposits', fac = days / 365, nn = (v, hi) => { const x = Number(v); return Number.isFinite(x) && x >= 0 && x <= hi ? x : 0; };
  const mem = c.mem.filter((m) => m.status === 'active'), rows = mem.map((m) => ({ mem: m.id, no: m.no, name: m.name, avgSh: r2(avgBal(c.shl.filter((q) => q.mem === m.id), from, to)), avgDep: r2(avgBal(c.sv.filter((q) => q.mem === m.id && q.acct === 'main'), from, to)) })).filter((r) => r.avgSh > 0 || r.avgDep > 0);
  if (!rows.length) bad('No member held shares or deposits in this period.');
  const sumSh = rows.reduce((a, r) => a + r.avgSh * fac, 0), sumDep = rows.reduce((a, r) => a + r.avgDep * fac, 0);
  const shPool = nn(b.shPool, 1e10), depPool = nn(b.depPool, 1e10); let shRate = nn(b.shRate, 100), depRate = nn(b.depRate, 100);
  if (shPool > 0) shRate = sumSh > 0 ? Math.min(100, r2(shPool / sumSh * 100 * 10000) / 10000) : 0; if (depPool > 0) depRate = sumDep > 0 ? Math.min(100, r2(depPool / sumDep * 100 * 10000) / 10000) : 0;
  const wd = b.whtDiv === undefined ? cfg.whtDiv : nn(b.whtDiv, 50), wi = b.whtInt === undefined ? cfg.whtInt : nn(b.whtInt, 50);
  rows.forEach((r) => { r.shDiv = r2(r.avgSh * fac * shRate / 100); r.depInt = r2(r.avgDep * fac * depRate / 100); r.gross = r2(r.shDiv + r.depInt); r.wht = r2(r.shDiv * wd / 100 + r.depInt * wi / 100); r.net = r2(r.gross - r.wht); });
  const out = rows.filter((r) => r.gross > 0), tot = { gross: r2(out.reduce((a, r) => a + r.gross, 0)), wht: r2(out.reduce((a, r) => a + r.wht, 0)), net: r2(out.reduce((a, r) => a + r.net, 0)), sh: r2(out.reduce((a, r) => a + r.shDiv, 0)), dep: r2(out.reduce((a, r) => a + r.depInt, 0)) };
  if (!out.length) bad('With these rates nobody earns anything.'); if (mode === 'shares' && !(cfg.shPrice > 0)) bad('Set the price of one share in Setup to pay in shares.');
  const id = b.id ? str(b.id, 40) : 'sd_' + rnd(6); let old = null; if (b.id) { old = await CM.get(env, id); if (!old || old.t !== 'sd') fail('not_found', 'Dividend not found.'); if (old.status !== 'draft') bad('Only a draft can be recalculated.'); }
  const d = { ...(old || {}), t: 'sd', title: str(b.title, 80) || 'Dividend and interest ' + from + ' to ' + to, from, to, days, mode, shRate: r2(shRate * 10000) / 10000, depRate: r2(depRate * 10000) / 10000, shPool, depPool, whtDiv: wd, whtInt: wi, rows: out, tot, status: 'draft', by: CM.nameOf(w), byId: whoId(w), at: Date.now() };
  await env.DB.batch([old ? CM.put(env, id, d) : CM.insStmt(env, id, d), bump(env, 'cm')]); return { ok: true, id, ...d };
}
async function divAct(env, act, b, w) {
  const d = await CM.get(env, str(b.id, 40)); if (!d || d.t !== 'sd') fail('not_found', 'Dividend not found.');
  if (act === 'sdv-del') { allow(CM.isOfficer(w) || isMgr(w)); if (d.status !== 'draft') bad('A posted or approved dividend stays on record.'); await env.DB.batch([env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'cm/' + d.id), bump(env, 'cm')]); return { ok: true }; }
  if (act === 'sdv-approve') { allow(isMgr(w), 'Only the manager approves a dividend.'); if (d.status !== 'draft') bad('Only a draft is approved.'); if (whoId(w) && whoId(w) === d.byId) bad('A different person must approve it. The person who prepared it cannot approve it.'); await env.DB.batch([CM.put(env, d.id, { ...d, status: 'approved', approvedBy: CM.nameOf(w), approvedAt: Date.now() }), bump(env, 'cm')]); return { ok: true }; }
  if (act === 'sdv-post') {
    allow(CM.isOfficer(w) || isMgr(w), 'Only the officer or manager posts a dividend.'); if (d.status !== 'approved') bad(d.status === 'posted' ? 'This dividend was already posted.' : 'The manager must approve it first.');
    const cfg = await CM.cfgOf(env), c = await CM.load(env), asat = await CM.today(env); if (cfg.closedTo && asat <= cfg.closedTo) bad('Today is in a closed period.');
    const stm = [CM.insStmt(env, 'sdp_' + d.id, { t: 'sdp' })]; let paidSh = 0;
    for (const r of d.rows) {
      const m = c.by[r.mem]; if (!m || m.status !== 'active') continue;
      if (d.mode === 'deposits') stm.push(CM.insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: 'main', day: asat, amt: r.net, wht: r.wht, kind: 'dividend', month: '', sd: d.id, shDiv: r.shDiv, depInt: r.depInt }));
      else if (d.mode === 'shares') {
        const cnt = cfg.shWhole !== false ? Math.floor(r.net / cfg.shPrice + 1e-9) : r2(r.net / cfg.shPrice), cost = r2(cnt * cfg.shPrice), rem = r2(r.net - cost);
        if (cnt > 0) { stm.push(CM.insStmt(env, 'shl_' + rnd(6), { t: 'shl', mem: m.id, day: asat, kind: 'bonus', shares: cnt, amt: cost, wht: r.wht, price: cfg.shPrice, sd: d.id, status: 'ok', by: CM.nameOf(w) })); paidSh += cnt; if (rem > 0) stm.push(CM.insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: 'main', day: asat, amt: rem, wht: 0, kind: 'dividend', month: '', sd: d.id })); }
        else stm.push(CM.insStmt(env, 'sv_' + rnd(6), { t: 'sv', mem: m.id, acct: 'main', day: asat, amt: r.net, wht: r.wht, kind: 'dividend', month: '', sd: d.id }));
      } else stm.push(...(await CM.payoutCreate(env, c, cfg, m, 'dividend', r.net, asat, d.title, { by: CM.nameOf(w), sd: d.id, wht: r.wht })));
    }
    stm.push(CM.put(env, d.id, { ...d, status: 'posted', postedDay: asat, postedBy: CM.nameOf(w), postedAt: Date.now(), bonusShares: paidSh }), bump(env, 'cm'));
    try { await env.DB.batch(stm); } catch (e) { bad('This dividend was already posted.'); } return { ok: true, total: d.tot.net, wht: d.tot.wht };
  }
}
async function whtState(env) {
  const c = await CM.load(env), w = (await CM.all(env, 'w')).filter(CM.live), x = (await CM.all(env, 'x')).filter((q) => q.kind === 'whtpay' && q.status !== 'void');
  const withheld = r2(c.sv.reduce((a, s) => a + (s.wht || 0), 0) + c.shl.reduce((a, s) => a + (s.wht || 0), 0) + w.reduce((a, s) => a + (s.wht || 0), 0)), paid = r2(x.reduce((a, q) => a + q.amt, 0));
  return { withheld, paid, owed: r2(withheld - paid), list: x.sort((a, b) => b.at - a.at).slice(0, 50) };
}
async function whtPay(env, b, w) {
  allow(CM.isOfficer(w) || isMgr(w), 'Only the officer or manager pays tax over.'); const st = await whtState(env), amt = CM.money(b.amt); if (amt > st.owed + 0.004) bad('Only KES ' + st.owed + ' of tax is waiting to be paid over.');
  const c = await CM.load(env), via = ['cash', 'mpesa', 'bank', 'cheque'].includes(b.via) ? b.via : 'bank', pos = CM.cashPos(c); if (amt > pos.ch[via] + 0.004) bad('The ' + via + ' balance is only ' + pos.ch[via] + '.');
  const asat = await CM.today(env), cfg = await CM.cfgOf(env); if (cfg.closedTo && asat <= cfg.closedTo) bad('Today is in a closed period.');
  await env.DB.batch([CM.insStmt(env, 'x_' + rnd(6), { t: 'x', kind: 'whtpay', via, amt, day: asat, ref: str(b.ref, 40), note: 'Tax paid to KRA', at: Date.now(), by: CM.nameOf(w) }), bump(env, 'cm')]); return { ok: true };
}

/* ---------- closing a period ---------- */
async function closePeriod(env, b, w) {
  allow(isMgr(w), 'Only the manager closes a period.'); const cfg = await CM.cfgOf(env), asat = await CM.today(env), upto = String(b.upto || ''); if (!CM.DAY.test(upto)) bad('Choose the last day to close.'); if (upto >= asat) bad('You can close up to yesterday at the latest.');
  if (cfg.closedTo && upto <= cfg.closedTo) bad('The books are already closed up to ' + cfg.closedTo + '.');
  const raw = (await getDoc(env, 'cm/cfg')) || { t: 'cfg' }, log = { t: 'plog', kind: 'close', upto, by: CM.nameOf(w), at: Date.now() };
  await env.DB.batch([CM.put(env, 'cfg', { ...raw, t: 'cfg', closedTo: upto }), CM.insStmt(env, 'plog_' + rnd(6), log), bump(env, 'cm')]); return { ok: true, closedTo: upto };
}
async function reopenPeriod(env, b, w) {
  allow(w.lvl >= 3, 'Only an administrator reopens a closed period.'); const cfg = await CM.cfgOf(env), to = String(b.to || ''), why = str(b.why, 160); if (to !== '' && !CM.DAY.test(to)) bad('Choose the new closing day, or leave it empty to open everything.'); if (cfg.closedTo && to && to >= cfg.closedTo) bad('That is not earlier than the current closing day.'); if (why.length < 5) bad('Write the reason (at least 5 letters). It is kept in the log.');
  const raw = (await getDoc(env, 'cm/cfg')) || { t: 'cfg' };
  await env.DB.batch([CM.put(env, 'cfg', { ...raw, t: 'cfg', closedTo: to }), CM.insStmt(env, 'plog_' + rnd(6), { t: 'plog', kind: 'reopen', upto: to, from: cfg.closedTo, why, by: CM.nameOf(w), at: Date.now() }), bump(env, 'cm')]); return { ok: true, closedTo: to };
}
async function periodState(env) { const cfg = await CM.cfgOf(env), log = (await CM.all(env, 'plog')).sort((a, b) => b.at - a.at).slice(0, 30); return { closedTo: cfg.closedTo || '', log, asat: await CM.today(env) }; }

/* ---------- reports ---------- */
const CLASS = ['Performing', 'Watch', 'Substandard', 'Doubtful', 'Loss'];
export async function saccoReport(env, b) {
  const id = String(b.id || ''), cfg = await CM.cfgOf(env), c = await CM.load(env), asat = await CM.today(env), act = c.mem.filter((m) => m.status !== 'exited').sort((a, x) => a.no.localeCompare(x.no));
  if (id === 'sc_shares') { const tot = r2(c.shl.reduce((a, q) => a + q.amt, 0)); return { cols: ['No', 'Name', '#Shares', '#Value (KES)', '#% of all shares'], rows: act.map((m) => { const h = held(c, m.id); return [m.no, m.name, h.n, h.v, tot > 0 ? r2(h.v / tot * 100) : 0]; }).concat([['', 'Total', r2(c.shl.reduce((a, q) => a + q.shares, 0)), tot, tot > 0 ? 100 : 0]]) }; }
  if (id === 'sc_equity') return { cols: ['No', 'Name', '#Shares', '#Deposits', '#Special savings', '#Wallet', '#Total equity and savings'], rows: act.map((m) => { const f = CM.finOf(c, m, asat, cfg); return [m.no, m.name, f.shares, f.save, f.special, f.wallet, r2(f.shares + f.save + f.special + f.wallet)]; }) };
  if (id === 'sc_kyc') return { cols: ['No', 'Name', 'ID no', 'KRA PIN', 'Date of birth', 'Gender', 'Phone', 'Address', 'Occupation', 'Next of kin', 'Joined', 'Status'], rows: c.mem.sort((a, x) => a.no.localeCompare(x.no)).map((m) => [m.no, m.name, m.idno, m.kra || '', m.dob || '', m.gender || '', m.phone || '', m.addr || '', m.occ || '', (m.kin && m.kin.name ? m.kin.name + (m.kin.rel ? ' (' + m.kin.rel + ')' : '') : ''), m.joined, m.status]) };
  if (id === 'sc_prov') {
    const rs = c.loans.filter(CM.isOpen).map((l) => ({ l, s: CM.loanStand(c, l, asat, cfg) })).filter((x) => x.s), P = cfg.prov || [1, 5, 25, 50, 100];
    const cls = (d) => (d <= 30 ? 0 : d <= 90 ? 1 : d <= 180 ? 2 : d <= 360 ? 3 : 4); let tp = 0, tr = 0;
    const rows = rs.sort((a, x) => x.s.daysLate - a.s.daysLate).map((x) => { const k = cls(x.s.daysLate), pr = r2(x.s.prinLeft * P[k] / 100); tp += x.s.prinLeft; tr += pr; return [(c.by[x.l.mem] || {}).no || '', (c.by[x.l.mem] || {}).name || '', x.s.prinLeft, x.s.daysLate, CLASS[k], P[k], pr]; });
    return { cols: ['No', 'Member', '#Principal outstanding', '#Days late', 'Class', '#Rate %', '#Provision'], rows: rows.concat([['', 'Total', r2(tp), '', '', '', r2(tr)]]) };
  }
  if (id === 'sc_daily') {
    const [f] = CM.between(b.from, b.from), D = CM.DAY.test(String(b.from)) ? f : asat, pays = c.pay.filter((p) => p.day === D && p.status !== 'void'), by = (k) => r2(pays.filter((p) => p.via === k).reduce((a, p) => a + p.amt, 0)), al = (k) => r2(pays.reduce((a, p) => a + (p.alloc || []).filter((x) => x.k === k).reduce((s, x) => s + x.amt, 0), 0));
    const wd = (await CM.all(env, 'w')).filter((x) => CM.live(x) && x.day === D);
    return { cols: ['Item', '#Amount (KES)'], rows: [['Receipts: cash', by('cash')], ['Receipts: M-Pesa', by('mpesa')], ['Receipts: bank and cheque', r2(by('bank') + by('cheque'))], ['Receipts total', r2(pays.reduce((a, p) => a + p.amt, 0))], ['of which: share capital', al('shares')], ['of which: savings and deposits', r2(al('save') + al('due'))], ['of which: loan repayments', al('loan')], ['of which: fees and fines', r2(al('charge') + al('reg'))], ['Withdrawals and payouts raised', r2(wd.reduce((a, x) => a + x.amt, 0))], ['Loans disbursed', r2(c.loans.filter((l) => l.disb && l.disb.day === D).reduce((a, l) => a + (l.principal || l.amtOk || 0), 0))], ['Receipts count', pays.length]] };
  }
  if (id === 'sc_div') { const d = await CM.get(env, str(b.sd, 40)); if (!d || d.t !== 'sd') fail('not_found', 'Dividend not found.'); return { cols: ['No', 'Name', '#Average shares', '#Average deposits', '#On shares', '#On deposits', '#Gross', '#Tax withheld', '#Net'], rows: d.rows.map((r) => [r.no, r.name, r.avgSh, r.avgDep, r.shDiv, r.depInt, r.gross, r.wht, r.net]).concat([['', 'Total', '', '', d.tot.sh, d.tot.dep, d.tot.gross, d.tot.wht, d.tot.net]]) }; }
  if (id === 'sc_wht') { const st = await whtState(env); return { cols: ['Item', '#KES'], rows: [['Tax withheld from members', st.withheld], ['Paid to KRA', st.paid], ['Still to pay', st.owed]] }; }
  fail('not_found', 'Unknown report.');
}

/* ---------- route ---------- */
export async function saccoRoute(req, env, path, b, who) {
  needMod(env, 'chama'); if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.');
  allow(CM.isOfficer(who) || CM.isCommittee(who) || isMgr(who), 'You have no rights in the SACCO desk.');
  const act = path.replace(/^\/api\/sacco\//, ''); let r;
  switch (act) {
    case 'm360': r = await m360(env, b); break;
    case 'join': r = await join(env, b, who); break;
    case 'rq-new': r = await rqNew(env, b, who); break;
    case 'rq-act': r = await rqAct(env, b, who); break;
    case 'rq-list': r = await rqList(env); break;
    case 'sdv-calc': r = await divCalc(env, b, who); break;
    case 'sdv-list': r = { list: (await CM.all(env, 'sd')).sort((a, x) => x.at - a.at).slice(0, 60).map((d) => ({ ...d, rows: undefined })) }; break;
    case 'sdv-get': { const d = await CM.get(env, str(b.id, 40)); if (!d || d.t !== 'sd') fail('not_found', 'Dividend not found.'); r = d; break; }
    case 'sdv-approve': case 'sdv-post': case 'sdv-del': r = await divAct(env, act, b, who); break;
    case 'wht-state': r = await whtState(env); break;
    case 'wht-pay': r = await whtPay(env, b, who); break;
    case 'period-state': r = await periodState(env); break;
    case 'period-close': r = await closePeriod(env, b, who); break;
    case 'period-reopen': r = await reopenPeriod(env, b, who); break;
    case 'report': r = await saccoReport(env, b); break;
    default: fail('not_found', 'Unknown action.');
  }
  if (!/^(m360|rq-list|sdv-list|sdv-get|wht-state|period-state|report)$/.test(act)) await chamaSync(env);
  return J(r);
}
