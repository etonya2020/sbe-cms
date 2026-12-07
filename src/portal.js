// Student and parent portal: admission number + stream code -> that student's results, assignments and revision papers.
// Read only. Nothing here is sent unless the code matches, and every wrong try counts against a limit.
import { J, fail, same, throttle, clearThrottle, getDoc, needMod } from './lib.js';
import { scAnalyse, scGradeOf } from './scalc.js';
import { feStatement } from './fcalc.js';
import { hasMod } from './lib.js';

const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const T = (t) => "json_extract(data,'$.t')='" + t + "'";
const slug = (s) => String(s || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function portalRoute(req, env, body) {
  needMod(env, 'school');
  const ip = req.headers.get('cf-connecting-ip') || 'local', adm = String(body.adm || '').trim().slice(0, 30), code = String(body.code || '').trim().slice(0, 20);
  if (!adm || !code) fail('invalid_argument', 'Type the admission number and the stream code.');
  const k1 = 'pt|' + ip, k2 = 'pa|' + adm.toLowerCase();
  await throttle(env, k1, false); await throttle(env, k2, false);
  const nope = async () => { await throttle(env, k1, true); await throttle(env, k2, true); fail('permission_denied', 'The admission number and stream code do not match. Check them and try again.') };
  const cfg = (await getDoc(env, 'school/cfg')) || {};
  if (cfg.portal === 'off') fail('permission_denied', 'The school has switched the portal off.');
  const st = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND " + T('st') + " AND lower(json_extract(data,'$.adm'))=lower(?) LIMIT 1", adm))[0];
  if (!st || st.active === false) return nope();
  const cl = await getDoc(env, 'school/' + st.cls);
  if (!cl || !cl.code || !same(String(cl.code).toLowerCase(), code.toLowerCase())) return nope();
  await clearThrottle(env, k1); await clearThrottle(env, k2);

  const classes = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='school' AND " + T('cl'));
  const lvlOf = (c) => c.level || c.name, myLvl = lvlOf(cl), sameLvl = classes.filter((c) => lvlOf(c) === myLvl), ids = sameLvl.map((c) => c.id);
  const clsLevel = {}; classes.forEach((c) => (clsLevel[c.id] = lvlOf(c)));
  const students = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND " + T('st'))).filter((s) => s.active !== false && ids.includes(s.cls)).map((s) => ({ id: s.id, cls: s.cls }));
  const subjects = {}; (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='school' AND " + T('su'))).forEach((s) => (subjects[s.id] = s.name));
  const asAll = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='school' AND " + T('as'))).filter((a) => ids.includes(a.cls) && a.pub);
  const asIds = new Set(asAll.map((a) => a.id)), marks = {};
  (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND " + T('mk'))).forEach((m) => { if (asIds.has(m.as)) marks[m.as] = m.marks || {} });
  const grading = cfg.grading && cfg.grading.length ? cfg.grading : [{ min: 80, g: 'A', r: 'Excellent' }, { min: 70, g: 'B', r: 'Good' }, { min: 60, g: 'C', r: 'Average' }, { min: 50, g: 'D', r: 'Below average' }, { min: 0, g: 'E', r: 'Poor' }];
  const gr = (p) => scGradeOf(grading, p), r1 = (n) => Math.round(n * 10) / 10;
  const staff = {}; (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='staff'")).forEach((s) => (staff[s.id] = s.name));

  const names = []; (cfg.terms || []).forEach((t) => names.push(t.name)); asAll.forEach((a) => { if (a.term && !names.includes(a.term)) names.push(a.term) });
  const released = new Set(cfg.rel || []);
  const assessments = asAll.map((a) => ({ id: a.id, cls: a.cls, subj: a.subj, term: a.term || '', max: a.max }));
  const resp = { school: env.TEN.name, student: { name: st.name, adm: st.adm, cls: cl.name, level: myLvl, yr: st.yr || '', acts: (st.acts || []).map((id) => ((cfg.acts || []).find((x) => x.id === id) || {}).name).filter(Boolean), awards: st.awards || '' },
    principal: cfg.principal || '', pass: +cfg.pass || 50, grading, results: [], cards: [], work: [] };
  const an = scAnalyse({ students, clsLevel, assessments, marks, term: '' });
  resp.results = asAll.filter((a) => a.cls === st.cls).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map((a) => { const v = (marks[a.id] || {})[st.id], ar = an.asRank[a.id] && an.asRank[a.id][st.id]; return { name: a.name, date: a.date || '', term: a.term || '', subj: subjects[a.subj] || '', max: a.max, mark: typeof v === 'number' ? v : v === 'abs' ? 'abs' : null, pct: typeof v === 'number' ? r1(v * 100 / a.max) : null, grade: typeof v === 'number' ? gr(v * 100 / a.max).g : '', pos: ar ? ar.pos : null, n: ar ? ar.n : null } });
  const rolls = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='rolls' AND " + T('rl') + " AND json_extract(data,'$.p')=0 AND json_extract(data,'$.cls')=?", st.cls));
  for (const term of names.filter((n) => released.has(n))) {
    const a = scAnalyse({ students, clsLevel, assessments, marks, term }), me = a.stu[st.id]; if (!me || me.mean == null) continue;
    const rc = (await getDoc(env, 'pupils/rc_' + slug(term) + '_' + st.id)) || {}, tm = (cfg.terms || []).find((t) => t.name === term);
    let att = null; if (tm) { let n = 0, p = 0; rolls.forEach((r) => { if (r.day >= tm.from && r.day <= tm.to) { const v = (r.marks || {})[st.id]; if (v) { n++; if (v === 'p' || v === 'l') p++ } } }); if (n) att = { days: n, present: p, pct: Math.round(p * 100 / n) } }
    resp.cards.push({ term, mean: r1(me.mean), grade: gr(me.mean).g, remark: gr(me.mean).r, total: r1(me.tot), posCls: me.posCls, nCls: me.nCls, posLvl: me.posLvl, nLvl: me.nLvl, att, tc: rc.tc || '', pc: rc.pc || '',
      subjects: Object.keys(me.subs).map((sj) => { const sp = (a.subjPos[sj] || {})[st.id] || {};return { subj: subjects[sj] || '', pct: r1(me.subs[sj].pct), grade: gr(me.subs[sj].pct).g, remark: gr(me.subs[sj].pct).r, posCls: sp.cls || null, nCls: sp.nCls || null } }).sort((x, y) => x.subj.localeCompare(y.subj)) });
  }
  const work = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='school' AND " + T('ag'))).filter((w) => w.pub !== false && (w.cls === st.cls || (w.all && lvlOf(classes.find((c) => c.id === w.cls) || {}) === myLvl)));
  resp.work = work.sort((a, b) => (b.posted || 0) - (a.posted || 0)).slice(0, 200).map((w) => ({ kind: w.kind, title: w.title, note: w.note || '', link: w.link || '', due: w.due || '', subj: subjects[w.subj] || '', teacher: staff[w.teacher] || '', posted: w.posted || 0 }));
  const fc = (await getDoc(env, 'fees/cfg')) || {};
  if (fc.portal === true && hasMod(env, 'fees')) {                                   // the school chose to show fee balances to parents
    const year = new Date().getUTCFullYear(), structs = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='fees' AND id LIKE 'fs\\_%' ESCAPE '\\'")),
      entries = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='feepay' AND json_extract(data,'$.stu')=? AND json_extract(data,'$.yr')=?", st.id, year),
      sm = feStatement({ ...st, id: st.id }, myLvl, structs, entries, cfg.terms || [], year, new Date().toISOString().slice(0, 10));
    resp.fees = { year, balance: sm.balance, charged: sm.charged, paid: sm.paid, note: fc.note || '', rows: sm.rows.slice(-30).map((x) => ({ date: x.date, label: x.label, dr: x.dr, cr: x.cr, no: x.no || '', bal: x.bal })) };
  }
  return resp;
}
