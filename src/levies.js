// Levies: money collected from students for things outside school fees (revision papers, remedial classes, a geography tour, activities),
// set per class and term, collected by a teacher (or the bursar), handed over to the bursar, and reported clearly.
// Rules the server enforces:
//  - only the levies officer (bursar or administrator) sets levies, receives handovers and reverses a handed-over payment
//  - a collector records payments only for the classes and levies the officer gave him, and never more than a student still owes
//  - two payments for one student recorded at the same moment cannot overpay (a unique sequence marker settles them)
//  - money stays "held" by the collector until a handover is made, and counts as banked only when the officer receives it and counts the cash
//  - a handover cannot include the same payment twice; each received handover gets a unique sequential number; a shortage needs a note
//  - nothing is deleted: a reversed payment stays on record as void with its reason
import { J, fail, hasRight, needMod, getDoc, putStmt, bump, rnd } from './lib.js';
import { localDate } from './kiosk-logic.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const need = (ok, m) => { if (!ok) fail('permission_denied', m || 'Your role does not allow this.'); };
const get = async (env, id) => { const d = await getDoc(env, 'lev/' + id); return d ? { ...d, id } : d; };
const insStmt = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, 'lev/' + id, 'lev', id, JSON.stringify(data), Date.now());
const delStmt = (env, id) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'lev/' + id);
const nameOf = (w) => (w.staff && w.staff.name) || (w.dev ? 'Developer' : 'User');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (x) => Math.round(x * 100) / 100;
const money = (v) => { const n = r2(Number(v)); return Number.isFinite(n) && n > 0 && n <= 10000000 ? n : bad('Enter a valid amount.'); };
const KINDS = { revision: 'Revision papers', remedial: 'Remedial classes', trip: 'Trip or tour', activity: 'Activity', other: 'Other' };
const isOfficer = (w) => hasRight(w, 'levies');
const isCollector = (w) => hasRight(w, 'levcol');
const today = async (env) => { const off = ((await getDoc(env, 'settings/main')) || {}).tzOffset; return localDate(Date.now(), off == null ? 180 : +off); };

/* ---------- data helpers ---------- */
const classes = async (env) => { const o = {}; (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='school' AND json_extract(data,'$.t')='cl'")).forEach((c) => (o[c.id] = c)); return o; };
const pupils = async (env) => (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND json_extract(data,'$.t')='st'"));
const levies = async (env) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='lev' AND json_extract(data,'$.t')='lv'");
const colls = async (env, lv) => (lv ? rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='lev' AND json_extract(data,'$.t')='rc' AND json_extract(data,'$.lv')=?", lv) : rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='lev' AND json_extract(data,'$.t')='rc' LIMIT 20000"));
const hands = async (env) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='lev' AND json_extract(data,'$.t')='hd' ORDER BY json_extract(data,'$.at') DESC LIMIT 2000");
const live = (rc) => rc.status !== 'void';

function levyClean(d, cl, old) {
  const name = str(d.name, 80); if (name.length < 3) bad('Give the levy a name, for example Geography tour.');
  const amt = money(d.amt), classesIn = (Array.isArray(d.classes) ? d.classes : []).filter((c) => cl[c]).slice(0, 60);
  if (!classesIn.length) bad('Choose at least one class.');
  const yr = Math.floor(Number(d.year)); if (!(yr >= 2000 && yr <= 2100)) bad('Enter the year.');
  const term = String(d.term || '').slice(0, 10); if (!['1', '2', '3', 'all'].includes(term)) bad('Choose the term.');
  const col = {}; Object.keys(d.collectors || {}).forEach((k) => { if (classesIn.includes(k) && d.collectors[k]) col[k] = str(d.collectors[k], 40); });
  const waive = {}; Object.keys(d.waive || {}).forEach((k) => { if (d.waive[k]) waive[str(k, 40)] = str(d.waive[k] === true ? 'Waived' : d.waive[k], 80); });
  const o = { t: 'lv', name, kind: KINDS[d.kind] ? d.kind : 'other', amt, year: yr, term, classes: classesIn, collectors: col, waive, due: DAY.test(String(d.due || '')) ? d.due : '', note: str(d.note, 200), active: d.active !== false };
  if (old) { o.created = old.created; o.by = old.by; } return o;
}

// who has paid what for one levy
function ledger(lv, rcs, studs) {
  const paid = {}; rcs.filter((r) => r.lv === lv.id && live(r)).forEach((r) => { paid[r.stu] = r2((paid[r.stu] || 0) + r.amt); });
  const out = studs.filter((s) => lv.classes.includes(s.cls) && (s.active !== false || paid[s.id])).map((s) => {
    const exp = lv.waive && lv.waive[s.id] ? 0 : lv.amt, p = paid[s.id] || 0;
    return { id: s.id, name: s.name, adm: s.adm || '', cls: s.cls, exp, paid: p, bal: r2(Math.max(0, exp - p)), left: s.active === false, waived: !!(lv.waive && lv.waive[s.id]) };
  });
  return out;
}

/* ---------- collecting ---------- */
async function collect(env, b, w) {
  const lv = await get(env, str(b.lv, 40)); if (!lv || lv.t !== 'lv') fail('not_found', 'Levy not found.');
  if (!lv.active) bad('This levy is closed.');
  const cls = str(b.cls, 40); if (!lv.classes.includes(cls)) bad('This levy is not for that class.');
  const officer = isOfficer(w);
  need(officer || (isCollector(w) && lv.collectors[cls] === w.id), 'You are not the collector for this class and levy.');
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 300).map((i) => ({ stu: str(i.stu, 40), amt: Number(i.amt) })).filter((i) => i.amt > 0);
  if (!items.length) bad('Enter at least one amount.');
  const day = DAY.test(String(b.day || '')) ? b.day : await today(env); if (day > (await today(env))) bad('The date cannot be in the future.');
  const studs = (await pupils(env)).filter((s) => s.cls === cls), rcs = await colls(env, lv.id), led = {}; ledger(lv, rcs, studs).forEach((x) => (led[x.id] = x));
  const seen = {}, stm = [], now = Date.now(), made = [];
  for (const it of items) {
    if (seen[it.stu]) bad('A student appears twice in the list.'); seen[it.stu] = 1;
    const x = led[it.stu]; if (!x || x.left) bad('A student you chose is not in this class.');
    const amt = money(it.amt);
    if (amt > x.bal + 0.001) bad(x.name + ': the balance is only ' + x.bal + ', you entered ' + amt + '.');
    const n = rcs.filter((r) => r.stu === it.stu).length + 1;
    const id = 'rc_' + rnd(6), rc = { t: 'rc', lv: lv.id, lvName: lv.name, stu: it.stu, stuName: x.name, adm: x.adm, cls, amt, day, at: now, by: w.id || '', byName: nameOf(w), via: str(b.via, 60), ref: 'LV' + rnd(4).toUpperCase(), status: officer && b.direct === true ? 'handed' : 'held', hand: officer && b.direct === true ? 'direct' : '' };
    stm.push(insStmt(env, 'lq_' + lv.id + '_' + it.stu + '_' + n, { t: 'lq' }), insStmt(env, id, rc)); made.push({ id, ...rc });
  }
  try { await env.DB.batch(stm.concat([bump(env, 'lev')])); } catch (e) { bad('Another payment for one of these students was recorded at the same moment. Refresh the list and try again.'); }
  return { ok: true, count: made.length, total: r2(made.reduce((s, m) => s + m.amt, 0)), made };
}

async function voidRc(env, b, w) {
  const rc = await get(env, str(b.id, 40)); if (!rc || rc.t !== 'rc') fail('not_found', 'Payment not found.');
  if (rc.status === 'void') bad('Already reversed.');
  const reason = str(b.reason, 160); if (reason.length < 3) bad('Write the reason.');
  if (rc.status === 'held') need(isOfficer(w) || (isCollector(w) && rc.by === w.id), 'Only the collector who took it, or the levies officer, can reverse this.');
  else if (rc.status === 'handed' && rc.hand === 'direct') need(isOfficer(w), 'Only the levies officer can reverse this.');
  else bad('This payment is already in a handover. Ask the levies officer to reject the handover first.');
  await env.DB.batch([putStmt(env, 'lev', rc.id, { ...rc, status: 'void', voidBy: nameOf(w), voidAt: Date.now(), voidWhy: reason }), bump(env, 'lev')]); return { ok: true };
}

/* ---------- handover to the bursar ---------- */
async function handover(env, b, w) {
  need(isCollector(w) || isOfficer(w), 'You are not a levy collector.');
  const ids = (Array.isArray(b.ids) ? b.ids : []).map((i) => str(i, 40)).slice(0, 400); if (!ids.length) bad('Choose the payments to hand over.');
  const rcs = []; for (const i of [...new Set(ids)]) { const r = await get(env, i); if (!r || r.t !== 'rc') bad('A payment was not found.'); if (r.status !== 'held' || r.by !== w.id) bad('Only payments you collected and still hold can be handed over.'); rcs.push(r); }
  const id = 'hd_' + rnd(6), now = Date.now(), total = r2(rcs.reduce((s, r) => s + r.amt, 0)), sum = {};
  rcs.forEach((r) => { const k = r.lvName + '|' + r.cls; sum[k] = sum[k] || { lv: r.lvName, cls: r.cls, n: 0, amt: 0 }; sum[k].n++; sum[k].amt = r2(sum[k].amt + r.amt); });
  const hd = { t: 'hd', by: w.id || '', byName: nameOf(w), day: DAY.test(String(b.day || '')) ? b.day : await today(env), at: now, items: rcs.map((r) => r.id), lines: Object.values(sum), total, status: 'pending', note: str(b.note, 200) };
  const stm = [insStmt(env, id, hd)]; rcs.forEach((r) => { stm.push(insStmt(env, 'hm_' + r.id, { t: 'hm', hd: id }), putStmt(env, 'lev', r.id, { ...r, status: 'pending', hand: id })); });
  try { await env.DB.batch(stm.concat([bump(env, 'lev')])); } catch (e) { bad('One of these payments is already in a handover. Refresh and try again.'); }
  return { ok: true, id, total };
}
async function nextNo(env) { const sq = (await get(env, 'sq')) || { n: 0 }; return (sq.n || 0) + 1; }
async function receive(env, b, w) {
  need(isOfficer(w), 'Only the levies officer receives a handover.');
  const hd = await get(env, str(b.id, 40)); if (!hd || hd.t !== 'hd') fail('not_found', 'Handover not found.'); if (hd.status !== 'pending') bad('This handover is already ' + hd.status + '.');
  const counted = r2(Number(b.counted)); if (!Number.isFinite(counted) || counted < 0) bad('Type the amount you counted.'); if (counted > hd.total + 0.001) bad('You counted more than the collector recorded. Check the amount, or ask for the missing payments to be recorded first.');
  const diff = r2(counted - hd.total), note = str(b.note, 200); if (diff !== 0 && note.length < 3) bad('There is a shortage. Write a short note explaining it.');
  for (let k = 0; k < 6; k++) {
    const n = (await nextNo(env)) + k, no = 'LVH-' + String(n).padStart(5, '0'), stm = [insStmt(env, 'hn_' + n, { t: 'hn', hd: hd.id }), putStmt(env, 'lev', 'sq', { t: 'sq', n }), putStmt(env, 'lev', hd.id, { ...hd, status: 'received', no, counted, diff, rnote: note, recvBy: nameOf(w), recvAt: Date.now() })];
    for (const i of hd.items) { const r = await get(env, i); if (r) stm.push(putStmt(env, 'lev', r.id, { ...r, status: 'handed', recvAt: Date.now() })); }
    try { await env.DB.batch(stm.concat([bump(env, 'lev')])); return { ok: true, no, diff }; } catch (e) { if (k === 5) throw e; }
  }
}
async function reject(env, b, w) {
  need(isOfficer(w), 'Only the levies officer decides a handover.');
  const hd = await get(env, str(b.id, 40)); if (!hd || hd.t !== 'hd' || hd.status !== 'pending') bad('This handover cannot be rejected.');
  const note = str(b.note, 200); if (note.length < 3) bad('Write the reason.');
  const stm = [putStmt(env, 'lev', hd.id, { ...hd, status: 'rejected', rnote: note, recvBy: nameOf(w), recvAt: Date.now() })];
  for (const i of hd.items) { const r = await get(env, i); if (r) stm.push(putStmt(env, 'lev', r.id, { ...r, status: 'held', hand: '' }), delStmt(env, 'hm_' + r.id)); }
  await env.DB.batch(stm.concat([bump(env, 'lev')])); return { ok: true };
}

/* ---------- reports ---------- */
const between = (f, t) => [DAY.test(String(f)) ? f : '0000-00-00', DAY.test(String(t)) ? t : '9999-99-99'];
async function report(env, b, w) {
  const id = String(b.id || ''), [f, t] = between(b.from, b.to), cl = await classes(env), lvs = await levies(env), rcs = await colls(env), studs = await pupils(env), cn = (c) => (cl[c] || {}).name || '';
  const nm = (s) => (s && (w.staff || w.dev) ? s : s);
  const lname = {}; lvs.forEach((l) => (lname[l.id] = l));
  const mine = !isOfficer(w);
  const lvsV = mine ? lvs.filter((l) => Object.values(l.collectors || {}).includes(w.id)) : lvs;
  const rcsV = mine ? rcs.filter((r) => r.by === w.id) : rcs;
  const termOf = (l) => (l.term === 'all' ? 'All terms' : 'Term ' + l.term);
  if (id === 'lv_summary') return { cols: ['Levy', 'Kind', 'Year', 'Term', 'Classes', '#Per student', '#Expected', '#Collected', '#With collectors', '#Banked with bursar', '#Outstanding', '#% paid', 'Status'], rows: lvsV.sort((a, c) => (c.year - a.year) || String(a.name).localeCompare(c.name)).map((l) => { const led = ledger(l, rcs, studs), exp = led.reduce((s, x) => s + x.exp, 0), col = led.reduce((s, x) => s + x.paid, 0), my = rcs.filter((r) => r.lv === l.id && live(r)), held = my.filter((r) => r.status === 'held' || r.status === 'pending').reduce((s, r) => s + r.amt, 0), banked = my.filter((r) => r.status === 'handed').reduce((s, r) => s + r.amt, 0); return [l.name, KINDS[l.kind], l.year, termOf(l), l.classes.length, l.amt, r2(exp), r2(col), r2(held), r2(banked), r2(Math.max(0, exp - col)), exp ? Math.round((col / exp) * 100) : 0, l.active ? 'Open' : 'Closed']; }) };
  if (id === 'lv_class') { const o = []; lvsV.forEach((l) => l.classes.forEach((c) => { const led = ledger(l, rcs, studs).filter((x) => x.cls === c), exp = led.reduce((s, x) => s + x.exp, 0), col = led.reduce((s, x) => s + x.paid, 0), cb = l.collectors[c]; o.push([l.name, l.year + ' ' + termOf(l), cn(c), cb ? (rcs.find((r) => r.by === cb) || {}).byName || cb : '', led.length, led.filter((x) => x.exp > 0 && x.bal === 0).length, r2(exp), r2(col), r2(Math.max(0, exp - col))]); })); return { cols: ['Levy', 'Year and term', 'Class', 'Collector', '#Students', '#Fully paid', '#Expected', '#Collected', '#Outstanding'], rows: o }; }
  if (id === 'lv_def') { const o = []; lvsV.forEach((l) => ledger(l, rcs, studs).filter((x) => x.bal > 0 && !x.left).forEach((x) => o.push([l.name, l.year + ' ' + termOf(l), cn(x.cls), x.adm, x.name, x.exp, x.paid, x.bal]))); return { cols: ['Levy', 'Year and term', 'Class', 'Adm no', 'Student', '#Expected', '#Paid', '#Balance'], rows: o.sort((a, c) => String(a[0] + a[2] + a[4]).localeCompare(c[0] + c[2] + c[4])) }; }
  if (id === 'lv_coll') return { cols: ['Date', 'Levy', 'Class', 'Adm no', 'Student', '#Amount', 'Collected by', 'Brought by', 'Slip ref', 'Status'], rows: rcsV.filter((r) => r.day >= f && r.day <= t).sort((a, c) => (c.at || 0) - (a.at || 0)).map((r) => [r.day, r.lvName, cn(r.cls), r.adm, r.stuName, r.amt, r.byName, r.via, r.ref, r.status === 'void' ? 'Reversed' : r.status === 'held' ? 'With collector' : r.status === 'pending' ? 'In handover' : 'Banked']) };
  if (id === 'lv_hand') { const hs = (await hands(env)).filter((h) => h.day >= f && h.day <= t && (!mine || h.by === w.id)); return { cols: ['Handover no', 'Date', 'Collector', 'What', '#Payments', '#Recorded', '#Counted', '#Difference', 'Status', 'Received by', 'Note'], rows: hs.map((h) => [h.no || '(pending)', h.day, h.byName, h.lines.map((l) => l.lv + ' ' + cn(l.cls)).join('; '), h.items.length, h.total, h.counted == null ? '' : h.counted, h.diff == null ? '' : h.diff, h.status, h.recvBy || '', h.rnote || h.note || '']) }; }
  if (id === 'lv_held') { const m = {}; rcsV.filter((r) => live(r) && (r.status === 'held' || r.status === 'pending')).forEach((r) => { const k = r.byName + '|' + r.lvName; m[k] = m[k] || { n: 0, a: 0, old: r.day }; m[k].n++; m[k].a = r2(m[k].a + r.amt); if (r.day < m[k].old) m[k].old = r.day; }); return { cols: ['Collector', 'Levy', '#Payments held', '#Amount held', 'Oldest payment'], rows: Object.keys(m).sort().map((k) => [k.split('|')[0], k.split('|')[1], m[k].n, m[k].a, m[k].old]) }; }
  if (id === 'lv_term') { const m = {}; lvsV.forEach((l) => { const k = l.year + '|' + termOf(l), led = ledger(l, rcs, studs); m[k] = m[k] || { n: 0, e: 0, c: 0, b: 0 }; m[k].n++; m[k].e += led.reduce((s, x) => s + x.exp, 0); m[k].c += led.reduce((s, x) => s + x.paid, 0); m[k].b += rcs.filter((r) => r.lv === l.id && r.status === 'handed').reduce((s, r) => s + r.amt, 0); }); return { cols: ['Year', 'Term', '#Levies', '#Expected', '#Collected', '#Banked', '#Outstanding'], rows: Object.keys(m).sort().reverse().map((k) => [k.split('|')[0], k.split('|')[1], m[k].n, r2(m[k].e), r2(m[k].c), r2(m[k].b), r2(Math.max(0, m[k].e - m[k].c))]) }; }
  bad('Unknown report.');
}

/* ---------- route ---------- */
export async function levRoute(req, env, path, b, who) {
  needMod(env, 'levies');
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.');
  need(isOfficer(who) || isCollector(who), 'You have no levy rights.');
  const act = path.replace(/^\/api\/lev\//, '');
  switch (act) {
    case 'cfg': {
      const cl = await classes(env), lvs = await levies(env), mine = !isOfficer(who);
      const list = (mine ? lvs.filter((l) => Object.values(l.collectors || {}).includes(who.id)) : lvs).sort((a, c) => (c.year - a.year) || String(a.name).localeCompare(c.name));
      return J({ levies: list, classes: Object.values(cl).map((c) => ({ id: c.id, name: c.name })), me: { officer: isOfficer(who), collector: isCollector(who), id: who.id || '' }, kinds: KINDS });
    }
    case 'lv-save': {
      need(isOfficer(who), 'Only the levies officer sets levies.');
      const cl = await classes(env), old = b.id ? await get(env, str(b.id, 40)) : null; if (b.id && (!old || old.t !== 'lv')) fail('not_found', 'Levy not found.');
      const o = levyClean(b.data || {}, cl, old); if (!old) { o.created = Date.now(); o.by = nameOf(who); }
      const id = old ? old.id : 'lv_' + rnd(5);
      if (old) { const lost = old.classes.filter((c) => !o.classes.includes(c)); if (lost.length) { const rc = (await colls(env, old.id)).find((r) => live(r) && lost.includes(r.cls)); if (rc) bad('You cannot remove a class that already has payments on this levy.'); } if (o.amt < old.amt) { const rc = (await colls(env, old.id)).find((r) => live(r) && r.amt > o.amt); if (rc) bad('Some students already paid more than the new amount. Reverse those payments first.'); } }
      await env.DB.batch([putStmt(env, 'lev', id, o), bump(env, 'lev')]); return J({ ok: true, id });
    }
    case 'lv-close': { need(isOfficer(who), 'Only the levies officer closes a levy.'); const l = await get(env, str(b.id, 40)); if (!l || l.t !== 'lv') fail('not_found', 'Levy not found.'); await env.DB.batch([putStmt(env, 'lev', l.id, { ...l, active: b.active === true }), bump(env, 'lev')]); return J({ ok: true }); }
    case 'lv-del': { need(isOfficer(who), 'Only the levies officer deletes a levy.'); const l = await get(env, str(b.id, 40)); if (!l || l.t !== 'lv') fail('not_found', 'Levy not found.'); if ((await colls(env, l.id)).length) bad('This levy has payments on record, so it cannot be deleted. Close it instead.'); await env.DB.batch([delStmt(env, l.id), bump(env, 'lev')]); return J({ ok: true }); }
    case 'sheet': {
      const lv = await get(env, str(b.lv, 40)); if (!lv || lv.t !== 'lv') fail('not_found', 'Levy not found.'); const cls = str(b.cls, 40); if (!lv.classes.includes(cls)) bad('This levy is not for that class.');
      need(isOfficer(who) || (isCollector(who) && lv.collectors[cls] === who.id), 'You are not the collector for this class and levy.');
      const studs = (await pupils(env)).filter((s) => s.cls === cls), rcs = await colls(env, lv.id);
      return J({ levy: lv, rows: ledger(lv, rcs, studs).sort((a, c) => String(a.name).localeCompare(c.name)), payments: rcs.filter((r) => r.cls === cls).sort((a, c) => (c.at || 0) - (a.at || 0)).slice(0, 300) });
    }
    case 'waive': {
      need(isOfficer(who), 'Only the levies officer waives a levy.');
      const l = await get(env, str(b.lv, 40)); if (!l || l.t !== 'lv') fail('not_found', 'Levy not found.'); const stu = str(b.stu, 40), w2 = { ...(l.waive || {}) };
      if (b.why) { if ((await colls(env, l.id)).some((r) => r.stu === stu && live(r))) bad('This student has already paid something on this levy. Reverse the payment first.'); w2[stu] = str(b.why, 80); } else delete w2[stu];
      await env.DB.batch([putStmt(env, 'lev', l.id, { ...l, waive: w2 }), bump(env, 'lev')]); return J({ ok: true });
    }
    case 'collect': return J(await collect(env, b, who));
    case 'void-rc': return J(await voidRc(env, b, who));
    case 'mine': {
      const rcs = (await colls(env)).filter((r) => r.by === who.id && live(r) && (r.status !== 'handed' || (r.hand !== 'direct' && Date.now() - (r.recvAt || 0) < 30 * 864e5))).sort((a, c) => (c.at || 0) - (a.at || 0)).slice(0, 600);
      const hs = (await hands(env)).filter((h) => isOfficer(who) || h.by === who.id).slice(0, 100);
      return J({ rcs, hands: hs });
    }
    case 'handover': return J(await handover(env, b, who));
    case 'hands': { const hs = await hands(env); return J({ hands: isOfficer(who) ? hs : hs.filter((h) => h.by === who.id) }); }
    case 'receive': return J(await receive(env, b, who));
    case 'reject': return J(await reject(env, b, who));
    case 'stmt': {
      need(isOfficer(who), 'Only the levies officer sees a student’s levy statement.');
      const stu = str(b.stu, 40), s = (await pupils(env)).find((x) => x.id === stu); if (!s) fail('not_found', 'Student not found.');
      const lvs = (await levies(env)).filter((l) => l.classes.includes(s.cls) || false), rcs = await colls(env), out = [];
      (await levies(env)).forEach((l) => { const mine = rcs.filter((r) => r.lv === l.id && r.stu === stu && live(r)); if (!l.classes.includes(s.cls) && !mine.length) return; const exp = l.waive && l.waive[stu] ? 0 : l.amt, p = r2(mine.reduce((x, r) => x + r.amt, 0)); out.push({ levy: l.name, year: l.year, term: l.term, exp, paid: p, bal: r2(Math.max(0, exp - p)), pays: mine.map((r) => ({ day: r.day, amt: r.amt, ref: r.ref, by: r.byName })) }); });
      return J({ student: { id: s.id, name: s.name, adm: s.adm, cls: s.cls }, lines: out });
    }
    case 'report': return J(await report(env, b, who));
    default: fail('not_found', 'Unknown action.');
  }
}
