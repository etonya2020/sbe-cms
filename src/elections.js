// Elections and voting: every election is set up, run, counted and announced here.
// Rules the server enforces (the browser cannot get round them):
//  - only the election officer (administrator or "Elections officer") sets up, vets, opens, closes and publishes
//  - nominees must belong to the category of the post they stand for; a person stands for one post per election
//  - the voter roll is built by the server from the school/staff/welfare records; each person is on it once
//  - a vote needs the voter's own code (students and parents) or their own staff sign-in; one roll entry = one ballot
//  - ballots hold no name; officers see who has voted, never what anyone voted; counts show only after voting closes
import { J, fail, hasRight, hasMod, needMod, getDoc, putStmt, bump, rnd, hex, same, throttle, clearThrottle, enc } from './lib.js';
import { vtTally, vtNormCode } from './vcalc.js';

const bad = (m) => fail('invalid_argument', m);
const KINDS = ['student', 'class', 'club', 'welfare', 'staff', 'exec', 'custom'];
const SRCS = ['students', 'parents', 'staff', 'welfare', 'club', 'elected'];
const rows = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(env.T, ...b).all()).results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
const T = (t) => "json_extract(data,'$.t')='" + t + "'";
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const list = (v, n) => (Array.isArray(v) ? v.map((x) => str(x, 60)).filter(Boolean).slice(0, n) : []);
export const vtOfficer = (who) => !!who && who.lvl >= 1 && (who.lvl >= 3 || hasRight(who, 'elections'));
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => { const a = crypto.getRandomValues(new Uint8Array(8)); let s = ''; a.forEach((x) => (s += ALPHA[x % ALPHA.length])); return s.slice(0, 4) + '-' + s.slice(4); };
const needOfficer = (who) => { if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.'); if (!vtOfficer(who)) fail('permission_denied', 'Only the election officer or an administrator can do this.'); };

/* ---------- who is who: the categories voters and nominees come from ---------- */
async function classes(env) { const m = {}; (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='school' AND " + T('cl'))).forEach((c) => (m[c.id] = c)); return m; }
export async function vtPeople(env, src, f) {
  f = f || {};
  const out = [];
  if (src === 'students' || src === 'parents' || src === 'club') {
    needMod(env, 'school');
    const cl = await classes(env), lv = new Set(list(f.levels, 30)), cs = new Set(list(f.cls, 80));
    (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND " + T('st'))).forEach((s) => {
      if (s.active === false) return;
      const c = cl[s.cls] || {}, level = c.level || c.name || '';
      if (lv.size && !lv.has(level)) return;
      if (cs.size && !cs.has(s.cls)) return;
      if (src === 'club' && !(Array.isArray(s.acts) && s.acts.includes(f.club))) return;
      out.push({ type: src === 'parents' ? 'parent' : 'student', ref: s.id, name: src === 'parents' ? (str(s.guardian, 80) || 'Parent of ' + s.name) : s.name, child: s.name, cls: c.name || '', level, adm: s.adm || '', phone: s.phone || '', gender: s.gender || '' });
    });
  } else if (src === 'staff' || src === 'welfare') {
    const dp = new Set(list(f.depts, 40)), st = {};
    (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='staff'")).forEach((s) => (st[s.id] = s));
    if (src === 'staff') Object.values(st).forEach((s) => { if (s.active !== false && (!dp.size || dp.has(s.deptId))) out.push({ type: 'staff', ref: s.id, name: s.name, cls: '', level: '', adm: s.code || '', phone: s.phone || '', gender: s.gender || '' }); });
    else (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='welfare' AND " + T('mem'))).forEach((m) => { const s = st[m.emp]; if (m.status === 'active' && s && s.active !== false) out.push({ type: 'staff', ref: s.id, name: s.name, cls: '', level: '', adm: s.code || '', phone: s.phone || '', gender: s.gender || '' }); });
  } else if (src === 'elected') {
    const ld = await getDoc(env, 'vote/ld_' + str(f.ev, 40));
    if (!ld) bad('The earlier election has not been announced yet, so there are no elected leaders to use.');
    (ld.leaders || []).forEach((l) => out.push({ type: l.type, ref: l.ref, name: l.name, cls: l.cls || '', level: l.level || '', adm: l.adm || '', phone: '', gender: '' }));
  } else bad('Unknown category.');
  const seen = new Set();
  return out.filter((p) => { const k = p.type + p.ref; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
const catOk = (c) => { const o = { src: SRCS.includes(c && c.src) ? c.src : bad('Choose where the people come from.') }; o.levels = list(c.levels, 30); o.cls = list(c.cls, 80); o.depts = list(c.depts, 40); o.club = str(c.club, 40); o.ev = str(c.ev, 40); if (o.src === 'club' && !o.club) bad('Choose the club.'); if (o.src === 'elected' && !o.ev) bad('Choose the earlier election.'); return o; };
const clean = (d, old) => {
  const o = { t: 'ev', title: str(d.title, 120), kind: KINDS.includes(d.kind) ? d.kind : 'custom', year: str(d.year, 10), desc: str(d.desc, 600) };
  if (!o.title) bad('Give the election a name.');
  o.voters = catOk(d.voters || {});
  if (!Array.isArray(d.posts) || !d.posts.length || d.posts.length > 40) bad('Add at least one post (for example Head prefect).');
  const seen = new Set(); o.posts = d.posts.map((p, i) => { let id = str(p.id, 20).replace(/[^A-Za-z0-9]/g, '') || 'p' + (i + 1); while (seen.has(id)) id += 'x'; seen.add(id); const name = str(p.name, 80); if (!name) bad('Every post needs a name.'); return { id, name, seats: Math.min(20, Math.max(1, Math.round(Number(p.seats)) || 1)), cat: catOk(p.cat || {}) }; });
  o.selfNom = d.selfNom === true;
  o.from = Number(d.from) > 0 ? Number(d.from) : 0; o.to = Number(d.to) > 0 ? Number(d.to) : 0;
  if (o.from && o.to && o.to <= o.from) bad('Voting must end after it starts.');
  if (old) { o.status = old.status; o.by = old.by; o.at = old.at; o.log = old.log || []; o.decisions = old.decisions || {}; o.showVotes = old.showVotes; o.openedAt = old.openedAt; o.closedAt = old.closedAt; o.publishedAt = old.publishedAt; }
  return o;
};
const logOf = (ev, who, a) => { ev.log = (ev.log || []).concat({ at: Date.now(), by: (who && (who.staff && who.staff.name)) || (who && who.dev ? 'Developer' : 'System'), a }).slice(-80); };
const save = (env, id, d, ...more) => env.DB.batch([putStmt(env, 'vote', id, d), ...more, bump(env, 'vote')]);
async function getEv(env, id) { id = str(id, 40); if (!/^ev_[a-f0-9]{6,20}$/.test(id)) bad('Unknown election.'); const e = await getDoc(env, 'vote/' + id); if (!e || e.t !== 'ev') fail('not_found', 'That election does not exist.'); return { id, e }; }
const nomsOf = (env, ev) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='vote' AND " + T('nm') + " AND json_extract(data,'$.ev')=?", ev);
const rollOf = (env, ev) => rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='vote' AND " + T('vr') + " AND json_extract(data,'$.ev')=?", ev);
const rollKey = (p) => (p.type === 'student' ? 'st_' : p.type === 'parent' ? 'pa_' : 'sf_') + p.ref;
const rollId = (ev, key) => 'vr_' + ev + '_' + key;

/* ---------- the voter roll ---------- */
async function buildRoll(env, evId, e) {
  const people = await vtPeople(env, e.voters.src, e.voters), have = new Set((await rollOf(env, evId)).map((r) => r.key)), slips = [], stmts = [];
  for (const p of people) {
    const key = rollKey(p); if (have.has(key)) continue;
    const salt = rnd(8), r = { t: 'vr', ev: evId, key, type: p.type, ref: p.ref, name: p.name, child: p.child || '', cls: p.cls, level: p.level, adm: p.adm, voted: false, s: salt };
    if (p.type !== 'staff') { const code = newCode(); r.ch = await sha(salt + vtNormCode(code)); slips.push({ key, type: p.type, name: p.name, child: p.child || '', cls: p.cls, adm: p.adm, phone: p.phone, code }); }
    stmts.push(putStmt(env, 'vote', rollId(evId, key), r));
  }
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  return { slips, added: stmts.length };
}
const votingOpen = (e) => { const n = Date.now(); if (e.status !== 'voting') fail('failed_precondition', 'Voting is not open for this election.'); if (e.from && n < e.from) fail('failed_precondition', 'Voting has not started yet.'); if (e.to && n > e.to) fail('failed_precondition', 'Voting has ended.'); };

/* ---------- casting a vote (one ballot per roll entry, enforced by the database) ---------- */
async function cast(env, evId, e, entry, picks) {
  votingOpen(e);
  if (entry.voted) fail('failed_precondition', 'This vote has already been cast. Each person may vote only once.');
  if (!picks || typeof picks !== 'object') bad('Choose your candidates.');
  const noms = (await nomsOf(env, evId)).filter((n) => n.status === 'approved'), clean = {};
  for (const k of Object.keys(picks)) if (!e.posts.some((p) => p.id === k)) bad('That post is not part of this election.');
  for (const p of e.posts) {
    const ids = [...new Set(Array.isArray(picks[p.id]) ? picks[p.id] : [])];
    if (ids.length > p.seats) bad('For ' + p.name + ' you may choose at most ' + p.seats + '.');
    ids.forEach((id) => { if (!noms.some((n) => n.id === id && n.post === p.id)) bad('One choice for ' + p.name + ' is not a candidate.'); });
    clean[p.id] = ids;
  }
  const bid = 'vb_' + (await sha('ballot|' + evId + '|' + entry.s)).slice(0, 28);
  const ins = env.DB.prepare('INSERT INTO docs(tn,path,col,id,data,ver,upd) VALUES(?,?,?,?,?,1,?)').bind(env.T, 'vote/' + bid, 'vote', bid, JSON.stringify({ t: 'vb', ev: evId, picks: clean, d: new Date().toISOString().slice(0, 10) }), Date.now());
  try { await env.DB.batch([ins, putStmt(env, 'vote', rollId(evId, entry.key), { ...entry, voted: true, vat: new Date().toISOString().slice(0, 10) }), bump(env, 'vote')]); }
  catch (er) { fail('failed_precondition', 'This vote has already been cast. Each person may vote only once.'); }
  return { ok: true };
}
const entryDoc = async (env, evId, key) => { const r = await getDoc(env, 'vote/' + rollId(evId, key)); return r && r.t === 'vr' ? r : null; };
const pubEv = (id, e, extra) => ({ id, title: e.title, kind: e.kind, year: e.year, desc: e.desc, to: e.to || 0, from: e.from || 0, ...extra });
const ballotView = async (env, id, e) => { const noms = (await nomsOf(env, id)).filter((n) => n.status === 'approved'); return { id, title: e.title, desc: e.desc, posts: e.posts.map((p) => ({ id: p.id, name: p.name, seats: p.seats, cands: noms.filter((n) => n.post === p.id).sort((a, b) => String(a.name).localeCompare(String(b.name))).map((n) => ({ id: n.id, name: n.name, cls: n.cls || '', manifesto: n.manifesto || '' })) })) }; };

/* ---------- results ---------- */
async function tallyOf(env, evId, e) {
  const noms = (await nomsOf(env, evId)).filter((n) => n.status === 'approved'), roll = await rollOf(env, evId);
  const ballots = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='vote' AND " + T('vb') + " AND json_extract(data,'$.ev')=?", evId));
  return vtTally({ posts: e.posts, nominees: noms, ballots, roll, decisions: e.decisions });
}
async function leadersOf(env, evId, e) {
  const t = await tallyOf(env, evId, e), noms = (await nomsOf(env, evId)), leaders = [];
  t.posts.forEach((p) => p.rows.filter((r) => r.win).forEach((r) => { const n = noms.find((x) => x.id === r.id) || {}; leaders.push({ post: p.name, postId: p.id, nom: r.id, type: n.type, ref: n.ref, name: r.name, cls: n.cls || '', level: n.level || '', adm: n.adm || '', votes: r.votes, rank: r.rank, unopposed: r.unopposed }); }));
  return { t, leaders };
}

/* ---------- routes ---------- */
export async function voteRoute(req, env, path, b, who) {
  needMod(env, 'elections');
  const act = path.replace(/^\/api\/vote\//, '');
  if (act.startsWith('pub-')) return pub(req, env, act.slice(4), b);
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.');
  const me = who.id || '';
  switch (act) {
    case 'save': {
      needOfficer(who);
      let id, old = null;
      if (b.ev) { const g = await getEv(env, b.ev); id = g.id; old = g.e; if (!['draft', 'nomination'].includes(old.status)) { const d = clean(b.data || {}, old); const keep = { ...old, title: d.title, desc: d.desc, year: d.year, to: d.to, from: d.from }; logOf(keep, who, 'Details changed'); await save(env, id, keep); return J({ ok: true, id }); } }
      else id = 'ev_' + rnd(5);
      const d = clean(b.data || {}, old);
      if (old) { const used = new Set((await nomsOf(env, id)).map((n) => n.post)); used.forEach((pid) => { if (!d.posts.some((p) => p.id === pid)) bad('A post that already has nominees cannot be removed. Remove or reject its nominees first.'); }); }
      if (!old) { d.status = 'draft'; d.by = who.staff ? who.staff.name : 'Developer'; d.at = Date.now(); d.log = []; d.decisions = {}; }
      if (d.voters.src === 'elected' || d.posts.some((p) => p.cat.src === 'elected')) { /* checked when people are listed */ }
      logOf(d, who, old ? 'Setup changed' : 'Election created');
      await save(env, id, d); return J({ ok: true, id });
    }
    case 'remove': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev); if (!['draft', 'nomination'].includes(e.status)) fail('failed_precondition', 'Only an election that has not opened can be deleted.');
      const del = [...(await nomsOf(env, id))].map((n) => env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'vote/' + n.id));
      await env.DB.batch([...del, env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'vote/' + id), bump(env, 'vote')]); return J({ ok: true });
    }
    case 'stage': {   // draft <-> nomination
      needOfficer(who); const { id, e } = await getEv(env, b.ev), to = b.to;
      if (!(to === 'nomination' && e.status === 'draft') && !(to === 'draft' && e.status === 'nomination')) fail('failed_precondition', 'That change is not possible now.');
      e.status = to; logOf(e, who, to === 'nomination' ? 'Nominations opened' : 'Back to draft'); await save(env, id, e); return J({ ok: true });
    }
    case 'nominate': {
      const { id, e } = await getEv(env, b.ev); if (e.status !== 'nomination') fail('failed_precondition', 'Nominations are not open for this election.');
      const post = e.posts.find((p) => p.id === b.post); if (!post) bad('Choose the post.');
      const officer = vtOfficer(who), type = str(b.type, 10), ref = str(b.ref, 80);
      const pool = await vtPeople(env, post.cat.src, post.cat), person = pool.find((p) => p.type === type && p.ref === ref);
      if (!person) bad('That person is not in the category for ' + post.name + '.');
      if (!officer) { if (!(e.selfNom && person.type === 'staff' && ref === me)) fail('permission_denied', 'Nominations are entered by the election officer.'); }
      const all = await nomsOf(env, id);
      if (all.some((n) => n.type === type && n.ref === ref && n.status !== 'rejected')) bad(person.name + ' is already nominated in this election. A person may stand for one post only.');
      const nid = 'nm_' + rnd(5);
      const d = { t: 'nm', ev: id, post: post.id, type, ref, name: str(b.name, 80) || person.name, cls: person.cls, level: person.level, adm: person.adm, manifesto: str(b.manifesto, 400), proposer: str(b.proposer, 80), seconder: str(b.seconder, 80), status: officer ? 'approved' : 'pending', by: who.staff ? who.staff.name : 'Developer', at: Date.now() };
      await save(env, nid, d); return J({ ok: true, id: nid });
    }
    case 'vet': {
      needOfficer(who); const nm = await getDoc(env, 'vote/' + str(b.id, 40)); if (!nm || nm.t !== 'nm') fail('not_found', 'No such nomination.');
      const { e } = await getEv(env, nm.ev); if (e.status !== 'nomination') fail('failed_precondition', 'Nominations can be changed only while they are open.');
      if (b.remove) { await env.DB.batch([env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'vote/' + b.id), bump(env, 'vote')]); return J({ ok: true }); }
      if (!['approved', 'rejected', 'pending'].includes(b.status)) bad('Choose approve or reject.');
      nm.status = b.status; nm.reason = str(b.reason, 200); await save(env, b.id, nm); return J({ ok: true });
    }
    case 'open': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev); if (e.status !== 'nomination') fail('failed_precondition', 'Open nominations first, then open voting.');
      const noms = (await nomsOf(env, id)).filter((n) => n.status === 'approved');
      for (const p of e.posts) if (!noms.some((n) => n.post === p.id)) bad('Post "' + p.name + '" has no approved nominee yet.');
      if ((await nomsOf(env, id)).some((n) => n.status === 'pending')) bad('Some nominations are still waiting for a decision. Approve or reject them first.');
      const r = await buildRoll(env, id, e);
      if (!(await rollOf(env, id)).length) bad('There is nobody on the voter roll. Check the voter category.');
      e.status = 'voting'; e.openedAt = Date.now(); logOf(e, who, 'Voting opened'); await save(env, id, e);
      return J({ ok: true, slips: r.slips });
    }
    case 'addvoters': {   // people added since voting opened (a new student, a new member): they get a code now
      needOfficer(who); const { id, e } = await getEv(env, b.ev); if (e.status !== 'voting') fail('failed_precondition', 'Voting is not open.');
      const r = await buildRoll(env, id, e); if (r.added) { logOf(e, who, r.added + ' voter(s) added'); await save(env, id, e); } return J({ ok: true, slips: r.slips });
    }
    case 'roll': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev), r = await rollOf(env, id);
      return J({ roll: r.map((x) => ({ key: x.key, type: x.type, name: x.name, child: x.child, cls: x.cls, adm: x.adm, voted: !!x.voted })).sort((a, c) => String(a.name).localeCompare(String(c.name))), status: e.status });
    }
    case 'reissue': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev); if (e.status !== 'voting') fail('failed_precondition', 'Voting is not open.');
      const r = await entryDoc(env, id, str(b.key, 100)); if (!r) fail('not_found', 'That person is not on the roll.');
      if (r.voted) fail('failed_precondition', 'This person has already voted.'); if (r.type === 'staff') bad('Staff vote with their own sign-in; they need no code.');
      const code = newCode(); r.ch = await sha(r.s + vtNormCode(code)); await save(env, rollId(id, r.key), r);
      logOf(e, who, 'Code reissued for ' + r.name); await save(env, id, e); return J({ ok: true, slip: { key: r.key, type: r.type, name: r.name, child: r.child, cls: r.cls, adm: r.adm, code } });
    }
    case 'close': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev); if (e.status !== 'voting') fail('failed_precondition', 'Voting is not open.');
      e.status = 'closed'; e.closedAt = Date.now(); logOf(e, who, 'Voting closed'); await save(env, id, e); return J({ ok: true });
    }
    case 'reopen': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev); if (e.status !== 'closed') fail('failed_precondition', 'Only a closed election can be reopened.');
      e.status = 'voting'; e.decisions = {}; logOf(e, who, 'Voting reopened'); await save(env, id, e); return J({ ok: true });
    }
    case 'tally': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev);
      if (!['closed', 'published'].includes(e.status)) fail('failed_precondition', 'Counts are shown only after voting is closed.');
      return J({ tally: await tallyOf(env, id, e) });
    }
    case 'decide': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev); if (e.status !== 'closed') fail('failed_precondition', 'Ties are settled after voting closes and before results are announced.');
      const t = (await tallyOf(env, id, { ...e, decisions: {} })), p = t.posts.find((x) => x.id === b.post);
      if (!p || !p.tie) bad('That post has no tie to settle.');
      const ids = [...new Set(Array.isArray(b.ids) ? b.ids : [])].filter((x) => p.tie.ids.includes(x));
      if (ids.length !== p.tie.need) bad('Choose exactly ' + p.tie.need + ' of the tied candidates.');
      e.decisions = { ...(e.decisions || {}), [p.id]: ids }; logOf(e, who, 'Tie settled for ' + p.name + (b.note ? ': ' + str(b.note, 120) : '')); await save(env, id, e); return J({ ok: true });
    }
    case 'publish': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev); if (e.status !== 'closed') fail('failed_precondition', 'Close voting before announcing results.');
      const { t, leaders } = await leadersOf(env, id, e);
      if (t.unresolved) fail('failed_precondition', 'A tie has not been settled yet.');
      e.status = 'published'; e.publishedAt = Date.now(); e.showVotes = b.showVotes !== false; logOf(e, who, 'Results announced');
      await save(env, id, e, putStmt(env, 'vote', 'ld_' + id, { t: 'ld', ev: id, title: e.title, kind: e.kind, year: e.year, at: Date.now(), leaders }));
      return J({ ok: true, leaders });
    }
    case 'unpublish': {
      needOfficer(who); const { id, e } = await getEv(env, b.ev); if (e.status !== 'published') fail('failed_precondition', 'Results are not announced.');
      const evs = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='vote' AND " + T('ev'));
      if (evs.some((x) => x.id !== id && x.status !== 'draft' && ((x.voters.src === 'elected' && x.voters.ev === id) || x.posts.some((p) => p.cat.src === 'elected' && p.cat.ev === id)))) fail('failed_precondition', 'Another election already uses these leaders.');
      e.status = 'closed'; logOf(e, who, 'Announcement withdrawn'); await env.DB.batch([putStmt(env, 'vote', id, e), env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'vote/ld_' + id), bump(env, 'vote')]); return J({ ok: true });
    }
    case 'meta': {   // lists the officer chooses from when setting up an election
      needOfficer(who); const m = { classes: [], levels: [], clubs: [], depts: [], elected: [], school: hasMod(env, 'school'), welfare: hasMod(env, 'welfare') };
      if (m.school) { const cl = Object.values(await classes(env)); m.classes = cl.map((c) => ({ id: c.id, name: c.name, level: c.level || c.name })).sort((a, c) => String(a.name).localeCompare(String(c.name), undefined, { numeric: true })); m.levels = [...new Set(m.classes.map((c) => c.level))]; m.clubs = ((await getDoc(env, 'school/cfg')) || {}).acts || []; m.clubs = m.clubs.map((a) => ({ id: a.id, name: a.name })); }
      m.depts = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='departments'")).map((d) => ({ id: d.id, name: d.name })).sort((a, c) => String(a.name).localeCompare(c.name));
      m.elected = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='vote' AND " + T('ld'))).map((l) => ({ id: l.ev, name: l.title, n: (l.leaders || []).length }));
      return J(m);
    }
    case 'people': { needOfficer(who); const src = str(b.src, 20); return J({ people: (await vtPeople(env, src, b.f || {})).slice(0, 3000).map((p) => ({ type: p.type, ref: p.ref, name: p.name, child: p.child, cls: p.cls, adm: p.adm })) }); }
    case 'mine': {   // what this signed-in person can do: vote, or stand
      const evs = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='vote' AND " + T('ev') + " AND json_extract(data,'$.status') IN ('voting','closed','published')"), out = [];
      for (const e of evs) {
        const r = who.id ? await entryDoc(env, e.id, 'sf_' + who.id) : null;
        if (r && e.status === 'voting') { let open = true; try { votingOpen(e); } catch (x) { open = false; } out.push({ ...pubEv(e.id, e), voted: !!r.voted, open }); }
      }
      return J({ elections: out });
    }
    case 'ballot': { const { id, e } = await getEv(env, b.ev); const r = who.id ? await entryDoc(env, id, 'sf_' + who.id) : null; if (!r) fail('permission_denied', 'You are not on the voter roll of this election.'); votingOpen(e); return J({ ballot: await ballotView(env, id, e), voted: !!r.voted }); }
    case 'cast': {
      const { id, e } = await getEv(env, b.ev); const r = who.id ? await entryDoc(env, id, 'sf_' + who.id) : null;
      if (!r) fail('permission_denied', 'You are not on the voter roll of this election.');
      return J(await cast(env, id, e, r, b.picks));
    }
    default: fail('not_found', 'Unknown action.');
  }
}

/* ---------- students, parents and the public: no staff sign-in; their own code ---------- */
async function pub(req, env, act, b) {
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  if (act === 'list') {
    const evs = await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='vote' AND " + T('ev') + " AND json_extract(data,'$.status') IN ('voting','published')");
    return J({ org: env.TEN && env.TEN.name, open: evs.filter((e) => e.status === 'voting').map((e) => pubEv(e.id, e)), published: evs.filter((e) => e.status === 'published').sort((a, c) => (c.publishedAt || 0) - (a.publishedAt || 0)).map((e) => pubEv(e.id, e, { at: e.publishedAt })) });
  }
  if (act === 'results') {
    const { id, e } = await getEv(env, b.ev); if (e.status !== 'published') fail('permission_denied', 'The results of this election have not been announced.');
    const t = await tallyOf(env, id, e);
    return J({ title: e.title, org: env.TEN && env.TEN.name, at: e.publishedAt, showVotes: e.showVotes !== false, turnout: { eligible: t.turnout.eligible, voted: t.turnout.voted, pct: t.turnout.pct }, posts: t.posts.map((p) => ({ name: p.name, seats: p.seats, unopposed: p.unopposed, rows: p.rows.map((r) => ({ name: r.name, cls: r.cls, win: r.win, rank: r.rank, votes: e.showVotes !== false ? r.votes : undefined, pct: e.showVotes !== false ? r.pct : undefined })) })) });
  }
  if (act !== 'ballot' && act !== 'cast') fail('not_found', 'Unknown action.');
  const adm = str(b.adm, 30), code = vtNormCode(b.code);
  if (!adm || !code) bad('Type the admission number and your voting code.');
  const k1 = 'vt|' + ip, k2 = 'va|' + adm.toLowerCase();
  await throttle(env, k1, false); await throttle(env, k2, false);
  const nope = async () => { await throttle(env, k1, true); await throttle(env, k2, true); fail('permission_denied', 'The admission number and voting code do not match. Check them and try again.'); };
  const { id, e } = await getEv(env, b.ev);
  const st = (await rows(env, "SELECT id,data FROM docs WHERE tn=? AND col='pupils' AND " + T('st') + " AND lower(json_extract(data,'$.adm'))=lower(?) LIMIT 1", adm))[0];
  if (!st) return nope();
  let entry = null;
  for (const key of ['st_' + st.id, 'pa_' + st.id]) { const r = await entryDoc(env, id, key); if (r && r.ch && same(r.ch, await sha(r.s + code))) { entry = r; break; } }
  if (!entry) return nope();
  await clearThrottle(env, k1); await clearThrottle(env, k2);
  if (act === 'ballot') { votingOpen(e); return J({ ballot: await ballotView(env, id, e), voter: { name: entry.name, cls: entry.cls, type: entry.type }, voted: !!entry.voted }); }
  return J(await cast(env, id, e, entry, b.picks));
}
