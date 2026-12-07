// Admissions: applications, admission, the student file, transitions (promotion, transfer, repeat, suspension), exit, archive and readmission.
// The live student stays in `pupils/st_*`, the record every other module (academics, exams, fees, discipline, health, portal, ID cards, elections) already reads.
// This module is the only door that creates or retires a student, so the admission number is unique, every move is written to the student's history,
// and a leaver is archived (never deleted) with his fees, marks and discipline records intact.
import { J, fail, hasRight, needMod, getDoc, putStmt, bump, rnd } from './lib.js';
import { localDate } from './kiosk-logic.js';

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const need = (ok, m) => { if (!ok) fail('permission_denied', m || 'Only the admissions officer can do this.'); };
const get = (env, p) => getDoc(env, p);
const insStmt = (env, id, data) => env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, 'adm/' + id, 'adm', id, JSON.stringify(data), Date.now());
const delStmt = (env, id) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'adm/' + id);
const nameOf = (w) => (w.staff && w.staff.name) || (w.dev ? 'Developer' : 'User');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const APP_STATUS = ['enquiry', 'applied', 'interview', 'offered', 'accepted', 'waitlist', 'rejected', 'declined', 'admitted'];
export const EXIT_KINDS = { completed: 'Completed school', transfer: 'Transferred to another school', withdrawn: 'Withdrawn', expelled: 'Expelled', deceased: 'Deceased', other: 'Other' };
const DEF_DOCS = ['Birth certificate', 'Passport photos', 'Previous school report', 'Transfer or leaving letter', 'Immunisation card', 'Guardian ID copy'];

export async function admCfg(env) {
  const c = (await get(env, 'adm/cfg')) || {}, cap = {};
  Object.keys(c.cap || {}).forEach((k) => { const n = Math.floor(Number(c.cap[k])); if (n > 0 && n < 5000) cap[k] = n; });
  return { t: 'cfg', docs: (Array.isArray(c.docs) && c.docs.length ? c.docs : DEF_DOCS).map((x) => str(x, 50)).filter(Boolean).slice(0, 20), houses: (Array.isArray(c.houses) ? c.houses : []).map((x) => str(x, 30)).filter(Boolean).slice(0, 20), cap, capBlock: c.capBlock === true, lc: str(c.lc, 6).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'LC', offer: str(c.offer, 800), admit: str(c.admit, 800), exit: str(c.exit, 600), fees: str(c.fees, 400) };
}
const today = async (env) => { const off = ((await get(env, 'settings/main')) || {}).tzOffset; return localDate(Date.now(), off == null ? 180 : +off); };
const dayOk = (d, dflt) => (DAY.test(String(d || '')) ? d : dflt);
const ev = (sf, w, k, day, from, to, note) => { sf.ev = (sf.ev || []).concat({ at: Date.now(), day, k, from: from || '', to: to || '', note: str(note, 160), by: nameOf(w) }).slice(-200); };

/* ---------- applications ---------- */
const gdClean = (a) => (Array.isArray(a) ? a : []).slice(0, 4).map((g) => ({ n: str(g.n, 80), rel: str(g.rel, 30), ph: str(g.ph, 20), em: str(g.em, 80), idno: str(g.idno, 30), occ: str(g.occ, 60) })).filter((g) => g.n);
const medClean = (m) => { m = m || {}; return { allergy: str(m.allergy, 160), cond: str(m.cond, 160), meds: str(m.meds, 160), dr: str(m.dr, 60), phone: str(m.phone, 20), blood: str(m.blood, 5) }; };
const bioClean = (b) => { b = b || {}; return { nat: str(b.nat, 40), relg: str(b.relg, 30), addr: str(b.addr, 120), bcert: str(b.bcert, 30), lang: str(b.lang, 40) }; };
const prevClean = (p) => { p = p || {}; return { school: str(p.school, 80), cls: str(p.cls, 30), reason: str(p.reason, 100), marks: str(p.marks, 60) }; };
const docsClean = (d, cfg) => { const o = {}; cfg.docs.forEach((k) => { if (d && d[k]) o[k] = true; }); return o; };
function appClean(d, cfg, old) {
  const name = str(d.name, 80); if (name.length < 2) bad('Type the applicant’s full name.');
  const o = { t: 'ap', name, gender: ['Female', 'Male'].includes(d.gender) ? d.gender : '', dob: dayOk(d.dob, ''), upi: str(d.upi, 20), lvl: str(d.lvl, 40), cls: str(d.cls, 40), boarding: d.boarding === true, house: str(d.house, 30), src: str(d.src, 60), notes: str(d.notes, 400), bio: bioClean(d.bio), gd: gdClean(d.gd), med: medClean(d.med), prev: prevClean(d.prev), docs: docsClean(d.docs, cfg) };
  if (!o.gd.length) bad('Add at least one parent or guardian with a phone number.');
  if (!o.gd.some((g) => g.ph)) bad('Add a phone number for a parent or guardian.');
  if (old) { o.status = old.status; o.log = old.log; o.created = old.created; o.itv = old.itv; o.stu = old.stu; o.offer = old.offer; }
  return o;
}
const alog = (a, w, t) => { a.log = (a.log || []).concat({ at: Date.now(), by: nameOf(w), a: str(t, 160) }).slice(-60); };

/* ---------- admission number ---------- */
async function nextAdm(env, skip) {
  const pfx = (((await get(env, 'school/cfg')) || {}).adm || 'ADM').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'ADM';
  const re = new RegExp('^' + pfx + '-(\\d+)$', 'i');
  let n = 0; (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND json_extract(data,'$.t')='st'")).forEach((s) => { const m = re.exec(String(s.adm || '')); if (m) n = Math.max(n, +m[1]); });
  return pfx + '-' + String(n + 1 + (skip || 0)).padStart(4, '0');
}
const admKey = (a) => 'ad_' + String(a).toLowerCase().replace(/[^a-z0-9]/g, '');
const enrolled = async (env, cls) => (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND json_extract(data,'$.t')='st' AND json_extract(data,'$.cls')=?", cls)).filter((s) => s.active !== false).length;
const capCheck = async (env, cfg, cls, extra, force) => { const cap = cfg.cap[cls]; if (!cap || !cfg.capBlock || force) return; const n = await enrolled(env, cls); if (n + extra > cap) bad('That class is full (' + n + ' of ' + cap + '). An administrator can override.'); };

async function admit(env, b, w, cfg) {
  const ap = await get(env, 'adm/' + b.id); if (!ap || ap.t !== 'ap') fail('not_found', 'Application not found.');
  if (ap.status === 'admitted') bad('This applicant has already been admitted.');
  if (['rejected', 'declined'].includes(ap.status)) bad('Change the status of this application before admitting.');
  const cl = await get(env, 'school/' + b.cls); if (!cl || cl.t !== 'cl') bad('Choose the class the student joins.');
  await capCheck(env, cfg, b.cls, 1, b.force === true && w.lvl >= 3);
  const day = dayOk(b.day, await today(env)), explicit = str(b.adm, 20);
  if (explicit && (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND lower(json_extract(data,'$.adm'))=lower(?) LIMIT 1", explicit)).length) bad('Admission number ' + explicit + ' is already used.');
  const stuId = 'st_' + rnd(6);
  for (let k = 0; k < 8; k++) {
    const adm = explicit || (await nextAdm(env, k)), g0 = ap.gd[0] || {};
    const st = { t: 'st', name: ap.name, adm, cls: b.cls, gender: ap.gender, boarding: b.boarding === undefined ? ap.boarding : b.boarding === true, guardian: g0.n || '', phone: g0.ph || '', yr: +day.slice(0, 4), dob: ap.dob, upi: ap.upi, house: str(b.house || ap.house, 30), awards: '', acts: [], active: true, sts: 'active', admDay: day, app: b.id };
    const sf = { t: 'sf', stu: stuId, bio: ap.bio, gd: ap.gd, med: ap.med, prev: ap.prev, docs: ap.docs, app: b.id, ev: [] };
    ev(sf, w, 'admit', day, '', cl.name, 'Admitted' + (ap.lvl ? ' (applied for ' + ap.lvl + ')' : ''));
    const a2 = { ...ap, status: 'admitted', stu: stuId, admDay: day }; alog(a2, w, 'Admitted as ' + adm + ' into ' + cl.name);
    try {
      await env.DB.batch([insStmt(env, admKey(adm), { t: 'ad', stu: stuId }), putStmt(env, 'pupils', stuId, st), putStmt(env, 'adm', 'sf_' + stuId, sf), putStmt(env, 'adm', b.id, a2), bump(env, 'adm'), bump(env, 'pupils')]);
      return { stu: stuId, adm, student: { ...st, id: stuId } };
    } catch (e) { if (explicit || k === 7) throw e; }
  }
  fail('unavailable', 'Could not allocate an admission number. Try again.');
}

/* ---------- the student file ---------- */
async function fileOf(env, id) { return (await get(env, 'adm/sf_' + id)) || { t: 'sf', stu: id, bio: {}, gd: [], med: {}, prev: {}, docs: {}, ev: [] }; }
async function stuSave(env, b, w, cfg) {
  const st = await get(env, 'pupils/' + b.id); if (!st || st.t !== 'st') fail('not_found', 'Student not found.');
  const d = b.st || {}, f = b.sf || {}, sf = await fileOf(env, b.id);
  const name = str(d.name === undefined ? st.name : d.name, 80); if (name.length < 2) bad('A student needs a name.');
  const adm = str(d.adm === undefined ? st.adm : d.adm, 20); if (!adm) bad('A student needs an admission number.');
  if (adm.toLowerCase() !== String(st.adm).toLowerCase() && (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND id<>? AND lower(json_extract(data,'$.adm'))=lower(?) LIMIT 1", b.id, adm)).length) bad('Another student already has admission number ' + adm + '.');
  const gd = f.gd === undefined ? sf.gd : gdClean(f.gd);
  const n = { ...st, name, adm, gender: d.gender === undefined ? st.gender : (['Female', 'Male'].includes(d.gender) ? d.gender : ''), boarding: d.boarding === undefined ? st.boarding : d.boarding === true, dob: d.dob === undefined ? st.dob : dayOk(d.dob, ''), upi: d.upi === undefined ? st.upi : str(d.upi, 20), house: d.house === undefined ? st.house : str(d.house, 30), guardian: gd[0] ? gd[0].n : st.guardian, phone: gd[0] ? gd[0].ph : st.phone };
  if (d.yr !== undefined && d.yr !== '') { const y = Math.floor(+d.yr); if (!(y >= 1950 && y <= 2100)) bad('That year of admission is not valid.'); n.yr = y; }
  const s2 = { ...sf, bio: f.bio === undefined ? sf.bio : bioClean(f.bio), gd, med: f.med === undefined ? sf.med : medClean(f.med), prev: f.prev === undefined ? sf.prev : prevClean(f.prev), docs: f.docs === undefined ? sf.docs : docsClean(f.docs, cfg) };
  if (name !== st.name || adm !== st.adm) ev(s2, w, 'edit', await today(env), '', '', (name !== st.name ? 'Name changed from ' + st.name + '. ' : '') + (adm !== st.adm ? 'Admission number changed from ' + st.adm + '.' : ''));
  await env.DB.batch([putStmt(env, 'pupils', b.id, n), putStmt(env, 'adm', 'sf_' + b.id, s2), bump(env, 'adm'), bump(env, 'pupils')]);
  return { ok: true };
}

/* ---------- transitions ---------- */
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
async function move(env, b, w, cfg) {
  const ids = [...new Set(Array.isArray(b.ids) ? b.ids : [])].slice(0, 500); if (!ids.length) bad('Choose the students.');
  const to = await get(env, 'school/' + b.to); if (!to || to.t !== 'cl') bad('Choose the class they move to.');
  const kind = ['promote', 'transfer', 'repeat'].includes(b.kind) ? b.kind : 'transfer', day = dayOk(b.day, await today(env));
  await capCheck(env, cfg, b.to, ids.length, b.force === true && w.lvl >= 3);
  let n = 0;
  for (const part of chunk(ids, 40)) {
    const st = [];
    for (const id of part) {
      const s = await get(env, 'pupils/' + id); if (!s || s.t !== 'st' || s.active === false) continue;
      if (s.cls === b.to && kind !== 'repeat') continue;
      const from = (await get(env, 'school/' + s.cls)) || {}, sf = await fileOf(env, id);
      ev(sf, w, kind, day, from.name, to.name, b.note);
      st.push(putStmt(env, 'pupils', id, { ...s, cls: b.to, promoted: day }), putStmt(env, 'adm', 'sf_' + id, sf)); n++;
    }
    if (st.length) await env.DB.batch(st.concat(bump(env, 'adm'), bump(env, 'pupils')));
  }
  return { moved: n };
}
async function setStatus(env, b, w) {
  const s = await get(env, 'pupils/' + b.id); if (!s || s.t !== 'st' || s.active === false) fail('not_found', 'Student not found.');
  const to = b.to === 'suspended' ? 'suspended' : 'active', sf = await fileOf(env, b.id), day = dayOk(b.day, await today(env));
  if ((s.sts || 'active') === to) bad('The student is already ' + to + '.');
  ev(sf, w, to === 'suspended' ? 'suspend' : 'reinstate', day, '', '', b.note);
  await env.DB.batch([putStmt(env, 'pupils', b.id, { ...s, sts: to }), putStmt(env, 'adm', 'sf_' + b.id, sf), bump(env, 'adm'), bump(env, 'pupils')]);
  return { ok: true };
}
async function exit(env, b, w, cfg) {
  const ids = [...new Set(Array.isArray(b.ids) ? b.ids : [])].slice(0, 500); if (!ids.length) bad('Choose the students.');
  const kind = EXIT_KINDS[b.kind] ? b.kind : bad('Choose why the student is leaving.'), day = dayOk(b.day, await today(env)), reason = str(b.reason, 120), dest = str(b.dest, 80);
  if ((kind === 'withdrawn' || kind === 'expelled' || kind === 'other') && !reason) bad('Give the reason.');
  const clr = { fees: ['paid', 'waived', 'owing'].includes(b.clr && b.clr.fees) ? b.clr.fees : '', books: b.clr && b.clr.books === true, property: b.clr && b.clr.property === true, note: str(b.clr && b.clr.note, 160) };
  if (ids.length === 1 && kind === 'transfer' && !clr.fees) bad('Record whether fees are paid, waived or owing.');
  let n = 0;
  for (const id of ids) {
    const s = await get(env, 'pupils/' + id); if (!s || s.t !== 'st' || s.active === false) continue;
    const from = (await get(env, 'school/' + s.cls)) || {}, sf = await fileOf(env, id);
    for (let attempt = 0; attempt < 6; attempt++) {
      const sq = (await get(env, 'adm/sq')) || { n: 0 }, num = (sq.n || 0) + 1, cert = kind === 'completed' || kind === 'transfer' ? cfg.lc + '-' + day.slice(0, 4) + '-' + String(num).padStart(5, '0') : '';
      const x = { day, kind, reason, dest, cls: from.name || '', level: from.level || '', clr, cert, by: nameOf(w), at: Date.now(), feeBal: Number.isFinite(+b.feeBal) && ids.length === 1 ? Math.round(+b.feeBal * 100) / 100 : null };
      const sf2 = { ...sf, exit: x }; ev(sf2, w, 'exit', day, from.name, EXIT_KINDS[kind], (reason || dest) + (cert ? ' · certificate ' + cert : ''));
      const stm = [putStmt(env, 'pupils', id, { ...s, active: false, sts: 'exited', left: day, leftWhy: reason || EXIT_KINDS[kind], exitKind: kind }), putStmt(env, 'adm', 'sf_' + id, sf2), bump(env, 'adm'), bump(env, 'pupils')];
      if (cert) stm.unshift(insStmt(env, 'lc_' + num, { t: 'lc', stu: id }), putStmt(env, 'adm', 'sq', { t: 'sq', n: num }));
      try { await env.DB.batch(stm); n++; break; } catch (e) { if (!cert || attempt === 5) throw e; }
    }
  }
  return { exited: n };
}
async function readmit(env, b, w, cfg) {
  const s = await get(env, 'pupils/' + b.id); if (!s || s.t !== 'st') fail('not_found', 'Student not found.');
  if (s.active !== false) bad('This student is already at school.');
  const cl = await get(env, 'school/' + b.cls); if (!cl || cl.t !== 'cl') bad('Choose the class.');
  await capCheck(env, cfg, b.cls, 1, b.force === true && w.lvl >= 3);
  const day = dayOk(b.day, await today(env)), sf = await fileOf(env, b.id);
  sf.past = (sf.past || []).concat(sf.exit ? [sf.exit] : []).slice(-10); delete sf.exit; ev(sf, w, 'readmit', day, '', cl.name, b.note);
  const n = { ...s, active: true, sts: 'active', cls: b.cls }; delete n.left; delete n.leftWhy; delete n.exitKind;
  await env.DB.batch([putStmt(env, 'pupils', b.id, n), putStmt(env, 'adm', 'sf_' + b.id, sf), bump(env, 'adm'), bump(env, 'pupils')]);
  return { ok: true };
}

/* ---------- route ---------- */
export async function admRoute(req, env, path, b, who) {
  needMod(env, 'admissions');
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.');
  need(hasRight(who, 'admissions'), 'Only the admissions officer can do this.');
  const act = path.replace(/^\/api\/adm\//, ''), cfg = await admCfg(env);
  switch (act) {
    case 'cfg': return J({ cfg });
    case 'cfg-save': {
      const d = b.cfg || {}, cap = {}; Object.keys(d.cap || {}).forEach((k) => { if (/^cl_[A-Za-z0-9]+$/.test(k)) cap[k] = d.cap[k]; });
      const n = { t: 'cfg', docs: String(Array.isArray(d.docs) ? d.docs.join('\n') : d.docs || '').split('\n'), houses: String(Array.isArray(d.houses) ? d.houses.join('\n') : d.houses || '').split('\n'), cap, capBlock: d.capBlock === true, lc: str(d.lc, 6), offer: str(d.offer, 800), admit: str(d.admit, 800), exit: str(d.exit, 600), fees: str(d.fees, 400) };
      const c2 = { ...n, docs: n.docs.map((x) => str(x, 50)).filter(Boolean).slice(0, 20), houses: n.houses.map((x) => str(x, 30)).filter(Boolean).slice(0, 20) };
      await env.DB.batch([putStmt(env, 'adm', 'cfg', c2), bump(env, 'adm')]); return J({ ok: true });
    }
    case 'next-adm': return J({ adm: await nextAdm(env, 0) });
    case 'app-save': {
      const old = b.id ? await get(env, 'adm/' + b.id) : null; if (b.id && (!old || old.t !== 'ap')) fail('not_found', 'Application not found.');
      if (old && old.status === 'admitted') bad('This applicant is already a student. Edit the student file instead.');
      const id = b.id || 'ap_' + rnd(5), a = appClean(b.data || {}, cfg, old);
      if (!old) { a.status = APP_STATUS.includes(b.data && b.data.status) && !['admitted'].includes(b.data.status) ? b.data.status : 'applied'; a.created = Date.now(); a.log = []; alog(a, who, 'Application recorded (' + a.status + ')'); }
      await env.DB.batch([putStmt(env, 'adm', id, a), bump(env, 'adm')]); return J({ ok: true, id });
    }
    case 'app-status': {
      const a = await get(env, 'adm/' + b.id); if (!a || a.t !== 'ap') fail('not_found', 'Application not found.');
      if (a.status === 'admitted') bad('Already admitted.');
      const st = APP_STATUS.includes(b.status) && b.status !== 'admitted' ? b.status : bad('Choose a status.');
      if (['rejected', 'declined'].includes(st) && !str(b.note, 160)) bad('Give a short reason.');
      a.status = st;
      if (st === 'interview') a.itv = { day: dayOk(b.day, ''), time: str(b.time, 10), venue: str(b.venue, 60), panel: str(b.panel, 80) };
      if (b.result !== undefined && a.itv) a.itv = { ...a.itv, result: str(b.result, 160) };
      if (st === 'offered') a.offer = { day: dayOk(b.day, await today(env)), by: nameOf(who), note: str(b.note, 160) };
      alog(a, who, 'Status: ' + st + (b.note ? ' · ' + str(b.note, 100) : ''));
      await env.DB.batch([putStmt(env, 'adm', b.id, a), bump(env, 'adm')]); return J({ ok: true });
    }
    case 'app-del': {
      const a = await get(env, 'adm/' + b.id); if (!a || a.t !== 'ap') fail('not_found', 'Application not found.');
      if (a.status === 'admitted') bad('An admitted applicant cannot be deleted. The student file keeps the record.');
      await env.DB.batch([delStmt(env, b.id), bump(env, 'adm')]); return J({ ok: true });
    }
    case 'admit': return J(await admit(env, b, who, cfg));
    case 'direct': {                                              // walk-in who is admitted straight away (application is recorded and admitted in one step)
      const id = 'ap_' + rnd(5), a = appClean(b.data || {}, cfg, null); a.status = 'accepted'; a.created = Date.now(); a.log = []; alog(a, who, 'Direct admission');
      await env.DB.batch([putStmt(env, 'adm', id, a), bump(env, 'adm')]);
      return J(await admit(env, { id, cls: b.cls, adm: b.adm, day: b.day, boarding: b.data && b.data.boarding === true, house: b.data && b.data.house, force: b.force }, who, cfg));
    }
    case 'stu-save': return J(await stuSave(env, b, who, cfg));
    case 'move': return J(await move(env, b, who, cfg));
    case 'status': return J(await setStatus(env, b, who));
    case 'exit': return J(await exit(env, b, who, cfg));
    case 'readmit': return J(await readmit(env, b, who, cfg));
    default: fail('not_found', 'Unknown action.');
  }
}
