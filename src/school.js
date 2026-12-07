// School academics: timetable, lesson reports, roll call, syllabus coverage and class marks.
// Teachers write only what they teach; the server stamps every time and checks the timetable.
import { hasRight, fail, getDoc } from './lib.js';

const DAYRE = /^\d{4}-\d\d-\d\d$/;
const MARK = ['p', 'a', 'l', 'e'];
const dowOf = (day) => new Date(day + 'T12:00:00Z').getUTCDay();
const near = (day, back, fwd) => { const d = Date.parse(day + 'T12:00:00Z') - Date.now(); return d >= -back * 86400000 - 43200000 && d <= fwd * 86400000 + 43200000 };
const one = (env, sql, ...b) => env.DB.prepare(sql).bind(env.T, ...b).first();
const T = (t) => "json_extract(data,'$.t')='" + t + "'";

export async function scOfficer(env, who, cfg) {
  if (who.lvl >= 3 || hasRight(who, 'school')) return true;
  const c = cfg || (await getDoc(env, 'school/cfg')) || {};
  return !!(who.id && Array.isArray(c.heads) && c.heads.includes(who.id));
}
export async function scMember(env, who) {                    // anyone who may see school records: heads, teaching departments, named teachers, or anyone on the timetable
  const cfg = (await getDoc(env, 'school/cfg')) || {};
  if (await scOfficer(env, who, cfg)) return true;
  if (!who.id) return false;
  const s = await getDoc(env, 'staff/' + who.id);
  if (!s || s.active === false) return false;
  if (s.isTeacher) return true;                               // ticked as a teacher on the employee form
  if (Array.isArray(cfg.hide) && s.deptId && cfg.hide.includes(s.deptId)) return false;   // departments hidden from Academics (kitchen, security...)
  if ((Array.isArray(cfg.depts) && s.deptId && cfg.depts.includes(s.deptId)) || (Array.isArray(cfg.extra) && cfg.extra.includes(who.id))) return true;
  return !!(await one(env, "SELECT 1 x FROM docs WHERE tn=? AND col='school' AND " + T('tt') + " AND json_extract(data,'$.teacher')=? LIMIT 1", who.id));
}
const teaches = async (env, id, cls, subj) => !!(await one(env, "SELECT 1 x FROM docs WHERE tn=? AND col='school' AND " + T('tt') + " AND json_extract(data,'$.teacher')=? AND json_extract(data,'$.cls')=? AND json_extract(data,'$.subj')=? LIMIT 1", id, cls, subj));
const teachesAny = async (env, id, subj) => !!(await one(env, "SELECT 1 x FROM docs WHERE tn=? AND col='school' AND " + T('tt') + " AND json_extract(data,'$.teacher')=? AND json_extract(data,'$.subj')=? LIMIT 1", id, subj));

export async function checkSchool(env, who, op, col, id, data) {
  const deny = (m) => fail('permission_denied', m || 'Your role does not allow this change.');
  const bad = (m) => fail('invalid_argument', m);
  const cfg = (await getDoc(env, 'school/cfg')) || {};
  const officer = await scOfficer(env, who, cfg), now = Date.now();
  if (!officer && !(await scMember(env, who))) deny('You are not on the school team.');
  const old = op === 'set' ? null : await getDoc(env, col + '/' + id);

  if (col === 'school') {
    const pre = id === 'cfg' ? 'cfg' : (id.match(/^(cl|su|tt|ex|sy|cv|as|ag)_/) || [])[1];
    if (!pre) bad('Bad school record.');
    if (op === 'set' && !(data && data.t === pre)) bad('Bad school record.');
    if (pre === 'cfg' || pre === 'cl' || pre === 'su' || pre === 'tt' || pre === 'ex') {
      if (!officer) deny('Only the academic head sets up classes, subjects and the timetable.');
      if (op === 'delete') return;
      if (pre === 'tt') {
        const d = op === 'set' ? data : { ...(old || {}), ...data };
        if (!(d.cls && d.subj && d.teacher && d.dow >= 1 && d.dow <= 5 && d.period >= 1)) bad('A timetable slot needs the class, subject, teacher, day and period.');
        const clash = await one(env, "SELECT id FROM docs WHERE tn=? AND col='school' AND " + T('tt') + " AND id<>? AND json_extract(data,'$.dow')=? AND json_extract(data,'$.period')=? AND (json_extract(data,'$.cls')=? OR json_extract(data,'$.teacher')=?) LIMIT 1", id, d.dow, d.period, d.cls, d.teacher);
        if (clash) bad('That class or that teacher already has a lesson at this time.');
      }
      if (pre === 'ex' && op === 'set') {
        const d = data, TM = /^([01]\d|2[0-3]):[0-5]\d$/;
        if (!String(d.name || '').trim() || String(d.name).length > 60) bad('Give the exam a name, like End of Term 1.');
        if (!/^\d{4}-\d\d-\d\d$/.test(d.date || '') || !TM.test(d.from || '') || !TM.test(d.to || '') || d.to <= d.from) bad('An exam paper needs a date, a start time and a later end time.');
        if (!(await getDoc(env, 'school/' + d.cls))) bad('Choose the class.');
        if (!(await getDoc(env, 'school/' + d.subj))) bad('Choose the subject.');
        d.room = String(d.room || '').trim().slice(0, 40); d.invig = String(d.invig || '').slice(0, 60);
        const ov = " AND json_extract(data,'$.date')=? AND json_extract(data,'$.from')<? AND json_extract(data,'$.to')>?";
        let c = await one(env, "SELECT id FROM docs WHERE tn=? AND col='school' AND " + T('ex') + " AND id<>? AND json_extract(data,'$.cls')=?" + ov + " LIMIT 1", id, d.cls, d.date, d.to, d.from);
        if (c) bad('That class already has an exam paper at this time.');
        if (d.invig) { c = await one(env, "SELECT id FROM docs WHERE tn=? AND col='school' AND " + T('ex') + " AND id<>? AND json_extract(data,'$.invig')=?" + ov + " LIMIT 1", id, d.invig, d.date, d.to, d.from); if (c) bad('That invigilator is already invigilating at this time.'); }
        if (d.room) { c = await one(env, "SELECT id FROM docs WHERE tn=? AND col='school' AND " + T('ex') + " AND id<>? AND lower(json_extract(data,'$.room'))=lower(?)" + ov + " AND json_extract(data,'$.cls')<>? LIMIT 1", id, d.room, d.date, d.to, d.from, d.cls); if (c) bad('That room is used by another class at this time.'); }
      }
      if (pre === 'cl' && op === 'set') { const cd = String(data.code || '').trim(); if (cd) { if (!/^[A-Za-z0-9]{3,12}$/.test(cd)) bad('A stream code is 3 to 12 letters or digits.'); const z = await one(env, "SELECT id FROM docs WHERE tn=? AND col='school' AND " + T('cl') + " AND id<>? AND lower(json_extract(data,'$.code'))=lower(?) LIMIT 1", id, cd); if (z) bad('Another stream already uses the code ' + cd + '.') } }
      if (pre === 'cl' && op === 'set') { const n = await one(env, "SELECT id FROM docs WHERE tn=? AND col='school' AND " + T('cl') + " AND id<>? AND lower(json_extract(data,'$.name'))=lower(?) LIMIT 1", id, String(data.name || '')); if (n) bad('A class with that name already exists.') }
      if (pre === 'su' && op === 'set') { const n = await one(env, "SELECT id FROM docs WHERE tn=? AND col='school' AND " + T('su') + " AND id<>? AND lower(json_extract(data,'$.name'))=lower(?) LIMIT 1", id, String(data.name || '')); if (n) bad('A subject with that name already exists.') }
      return;
    }
    if (pre === 'sy') {                                        // syllabus topics: the head, or a teacher of that subject
      if (officer) return;
      if (op === 'delete') deny('Only the academic head removes syllabus topics.');
      const subj = (data && data.subj) || (old && old.subj);
      if (!(await teachesAny(env, who.id, subj))) deny('You can add topics only for subjects you teach.');
      return;
    }
    if (pre === 'cv') {                                        // coverage per class and subject: cv_<class>_<subject>
      const m = id.match(/^cv_(.+?)_(su_.+)$/);
      const cls = data && data.cls || (old && old.cls), subj = data && data.subj || (old && old.subj);
      if (!cls || !subj || id !== 'cv_' + cls + '_' + subj) bad('Bad coverage record.');
      if (op === 'delete') { if (officer) return; deny() }
      if (!officer && !(await teaches(env, who.id, cls, subj))) deny('You can record coverage only for classes and subjects you teach.');
      if (data) { data.by = who.id; data.at = now }
      return;
    }
    if (pre === 'ag') {                                        // assignments, revision papers and notes for a class
      const d = op === 'set' ? data : { ...(old || {}), ...data };
      if (op === 'set' && !(data && data.t === 'ag')) bad('Bad assignment.');
      if (!['assignment', 'revision', 'notes'].includes(d.kind)) bad('Say whether this is an assignment, revision paper or notes.');
      if (!String(d.title || '').trim()) bad('Give it a title.');
      if (d.link && !/^https?:\/\//i.test(String(d.link))) bad('The link must start with http:// or https://.');
      if (data && data.link && String(data.link).length > 500) bad('The link is too long.');
      if (officer) { if (data && !data.teacher && op === 'set') data.teacher = who.id; return; }
      if (op === 'set') { if (d.teacher !== who.id) deny(); } else if (!old || old.teacher !== who.id) deny('Only the teacher who posted this can change it.');
      if (!(await teaches(env, who.id, d.cls, d.subj))) deny('You can post work only for classes and subjects you teach.');
      return;
    }
    if (pre === 'as') {                                        // an assessment belongs to the teacher who set it
      if (officer) return;
      const d = op === 'set' ? data : { ...old, ...data };
      if (op === 'set') { if (d.teacher !== who.id) deny(); } else if (!old || old.teacher !== who.id) deny('Only the teacher who set this assessment can change it.');
      if (!(await teaches(env, who.id, d.cls, d.subj))) deny('You can set assessments only for classes and subjects you teach.');
      return;
    }
  }
  if (col === 'pupils') {
    if (id.startsWith('st_')) {
      if (!officer) deny('Only the academic head manages the student register.');
      if (op === 'delete') return;
      if (op === 'set') {
        if (!(data && data.t === 'st' && String(data.name || '').trim())) bad('A student needs a name.');
        if (!String(data.adm || '').trim()) bad('A student needs an admission number.');
        if (data.yr != null && data.yr !== '' && !(Number.isInteger(+data.yr) && +data.yr >= 1950 && +data.yr <= 2100)) bad('The year of admission is not a valid year.');
        if (data.acts != null && !(Array.isArray(data.acts) && data.acts.length <= 40 && data.acts.every((x) => typeof x === 'string' && x.length <= 40))) bad('Clubs and games must be a short list.');
        const dup = await one(env, "SELECT id FROM docs WHERE tn=? AND col='pupils' AND id<>? AND " + T('st') + " AND lower(json_extract(data,'$.adm'))=lower(?) LIMIT 1", id, String(data.adm));
        if (dup) bad('Another student already has admission number ' + data.adm + '.');
      }
      return;
    }
    const rc = id.match(/^rc_([A-Za-z0-9\-]+)_(st_.+)$/);
    if (rc) {                                                  // report card comments: class teacher writes hers, the head also writes the principal's
      if (op === 'delete') { if (officer) return; deny() }
      if (op === 'set' && !(data && data.t === 'rc' && data.stu === rc[2])) bad('Bad report card record.');
      if (op === 'set') data.term = String(data.term || '');
      const stu = await getDoc(env, 'pupils/' + rc[2]); if (!stu) bad('That student does not exist.');
      for (const k of ['tc', 'pc']) if (data && data[k] != null && String(data[k]).length > 300) bad('Keep comments under 300 characters.');
      if (officer) { if (data) { data.by = who.id; data.at = now } return; }
      const cl = await getDoc(env, 'school/' + stu.cls);
      if (!(cl && cl.teacher === who.id)) deny('Only the class teacher writes the report card comment.');
      if (data) { delete data.pc; if (op === 'set') { const prev = await getDoc(env, col + '/' + id); if (prev && prev.pc) data.pc = prev.pc; } data.by = who.id; data.at = now }
      return;
    }
    const m = id.match(/^mk_(as_.+)$/);
    if (!m) bad('Bad record.');
    if (op === 'delete') { if (officer) return; deny() }
    const as = await getDoc(env, 'school/' + m[1]);
    if (!as) bad('That assessment does not exist.');
    if (!officer && as.teacher !== who.id) deny('Only the teacher who set this assessment enters its marks.');
    if (op === 'set' && !(data && data.t === 'mk')) bad('Bad marks record.');
    for (const [k, v] of Object.entries((data && data.marks) || {})) if (!(v === null || v === '' || v === 'abs' || (typeof v === 'number' && v >= 0 && v <= (+as.max || 100)))) bad('A mark must be between 0 and ' + (+as.max || 100) + '.');
    if (data) { data.by = who.id; data.at = now }
    return;
  }
  // rolls: roll call (rl_) and lesson reports (ls_)
  const mm = id.match(/^(rl|ls)_(\d{4}-\d\d-\d\d)_(.+)_(\d+)$/);
  if (!mm) bad('Bad record.');
  const [, kind, day, cls, per] = mm, period = +per;
  if (op === 'delete') { if (officer) return; deny('Only the academic head removes these records.') }
  if (op === 'set' && !(data && data.t === kind && data.day === day && data.cls === cls && data.p === period)) bad('Bad record.');
  if (op === 'update') deny();
  if (officer) { if (data) { data.at = now; data.by = data.by || who.id } return }
  if (!near(day, 3, 1)) bad('Roll calls and lesson reports can be made for today and the last three days only.');
  const dow = dowOf(day), clsDoc = await getDoc(env, 'school/' + cls);
  const mine = period > 0 && !!(await one(env, "SELECT 1 x FROM docs WHERE tn=? AND col='school' AND " + T('tt') + " AND json_extract(data,'$.teacher')=? AND json_extract(data,'$.cls')=? AND json_extract(data,'$.dow')=? AND json_extract(data,'$.period')=? LIMIT 1", who.id, cls, dow, period));
  const classTeacher = !!(clsDoc && clsDoc.teacher === who.id);
  if (kind === 'ls') {
    if (!mine) deny('That is not your lesson on the timetable.');
    if (data.teacher !== who.id) deny();
    if (!['held', 'late', 'missed'].includes(data.status)) bad('Say whether the lesson was held, late or missed.');
    if (data.status === 'missed' && !String(data.reason || '').trim()) bad('Give the reason the lesson was missed.');
  } else {
    if (!(period === 0 ? classTeacher : (mine || classTeacher))) deny(period === 0 ? 'Only the class teacher takes the daily register.' : 'You can take the roll only for your own lessons or your own class.');
    for (const v of Object.values(data.marks || {})) if (!MARK.includes(v)) bad('Mark each student present, absent, late or excused.');
  }
  data.by = who.id; data.at = now;
}
