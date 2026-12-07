// School operations: discipline and welfare notes, and the sick bay (visits and health profiles).
// Both are private: only the people holding the matching right (and administrators) may read or write them.
import { hasRight, fail, getDoc } from './lib.js';

const DAYRE = /^\d{4}-\d\d-\d\d$/, TIMERE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const KINDS = ['discipline', 'welfare', 'commend', 'counsel'];
export const OUTCOMES = ['returned', 'rest', 'referred', 'home'];
export const mayDisc = (who) => hasRight(who, 'discipline') || hasRight(who, 'school');
export const mayHealth = (who) => hasRight(who, 'health');

const okDay = (d, now) => DAYRE.test(d || '') && Date.parse(d + 'T00:00:00Z') <= now + 2 * 86400000;
const cut = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

export async function checkDisc(env, who, op, col, id, data) {
  const deny = (m) => fail('permission_denied', m || 'Your role does not allow this change.');
  const bad = (m) => fail('invalid_argument', m);
  if (!mayDisc(who)) deny('Only the discipline and guidance team handles these notes.');
  if (op === 'delete') deny('Notes are closed, never deleted.');
  if (!/^dn_[A-Za-z0-9]{6,40}$/.test(id)) bad('Bad record.');
  const old = await getDoc(env, col + '/' + id), now = Date.now();
  if (old) {
    const keys = Object.keys(data || {}), allowed = ['status', 'action', 'parent', 'outcome'];
    if (op === 'set' || keys.some((k) => !allowed.includes(k))) deny('A note cannot be rewritten. You may close it, or add the action taken.');
    if (data.status != null && !['open', 'closed'].includes(data.status)) bad('Status is open or closed.');
    if (data.action != null) data.action = cut(data.action, 300);
    if (data.outcome != null) data.outcome = cut(data.outcome, 300);
    if (data.parent != null) data.parent = !!data.parent;
    if (data.status === 'closed') { data.closedBy = who.id || 'developer'; data.closedAt = now }
    return;
  }
  const d = data || {};
  if (d.t !== 'dn') bad('Bad note.');
  const stu = await getDoc(env, 'pupils/' + d.stu); if (!stu || stu.t !== 'st') bad('That student does not exist.');
  if (!KINDS.includes(d.kind)) bad('Choose the type of note.');
  d.sev = d.kind === 'commend' ? 1 : (Number.isInteger(d.sev) && d.sev >= 1 && d.sev <= 3 ? d.sev : bad('Choose how serious it is (1 to 3).'));
  if (!okDay(d.date, now)) bad('The date is not valid.');
  d.title = cut(d.title, 100); if (!d.title) bad('Give the note a short title.');
  d.note = cut(d.note, 1000); d.action = cut(d.action, 300); d.parent = !!d.parent;
  d.status = d.kind === 'commend' ? 'closed' : 'open';
  delete d.outcome; delete d.closedBy; delete d.closedAt;
  d.by = who.id || 'developer'; d.at = now;
}

export async function checkSick(env, who, op, col, id, data) {
  const deny = (m) => fail('permission_denied', m || 'Your role does not allow this change.');
  const bad = (m) => fail('invalid_argument', m);
  if (!mayHealth(who)) deny('Only the school nurse and administrators handle health records.');
  const now = Date.now();
  if (/^hp_/.test(id)) {                                   // a student's health profile, one per student
    if (op === 'delete') deny('Health profiles are kept.');
    const d = op === 'set' ? data : { ...((await getDoc(env, col + '/' + id)) || {}), ...data };
    if (!d || d.t !== 'hp') bad('Bad health profile.');
    const stu = await getDoc(env, 'pupils/' + id.slice(3)); if (!stu || stu.t !== 'st') bad('That student does not exist.');
    if (op === 'set') data.stu = id.slice(3);
    for (const k of ['allergies', 'conditions', 'meds']) if (data[k] != null) data[k] = cut(data[k], 300);
    for (const k of ['blood', 'ecPhone', 'ecName', 'ecRel']) if (data[k] != null) data[k] = cut(data[k], k === 'blood' ? 5 : 80);
    data.updBy = who.id || 'developer'; data.updAt = now; return;
  }
  if (!/^sk_[A-Za-z0-9]{6,40}$/.test(id)) bad('Bad record.');
  if (op === 'delete') deny('Sick-bay visits are kept. Add a correction note instead.');
  const old = await getDoc(env, col + '/' + id);
  if (old) {
    const keys = Object.keys(data || {}), allowed = ['outcome', 'treatment', 'meds', 'refTo', 'parent', 'note'];
    if (op === 'set' || keys.some((k) => !allowed.includes(k))) deny('A visit cannot be rewritten. You may add the outcome or treatment.');
    if (data.outcome != null && !OUTCOMES.includes(data.outcome)) bad('Choose a valid outcome.');
    for (const k of ['treatment', 'meds']) if (data[k] != null) data[k] = cut(data[k], 300);
    if (data.refTo != null) data.refTo = cut(data.refTo, 100);
    if (data.note != null) data.note = cut(data.note, 500);
    if (data.parent != null) data.parent = !!data.parent;
    return;
  }
  const d = data || {};
  if (d.t !== 'sv') bad('Bad visit.');
  const stu = await getDoc(env, 'pupils/' + d.stu); if (!stu || stu.t !== 'st') bad('That student does not exist.');
  if (!okDay(d.date, now)) bad('The date is not valid.');
  d.time = d.time ? (TIMERE.test(d.time) ? d.time : bad('The time is not valid.')) : '';
  d.complaint = cut(d.complaint, 200); if (!d.complaint) bad('Say what the student complained of.');
  if (d.temp != null && d.temp !== '') { if (!(typeof d.temp === 'number' && d.temp >= 30 && d.temp <= 45)) bad('The temperature is not realistic.') } else delete d.temp;
  d.treatment = cut(d.treatment, 300); d.meds = cut(d.meds, 300); d.refTo = cut(d.refTo, 100); d.note = cut(d.note, 500); d.parent = !!d.parent;
  if (!OUTCOMES.includes(d.outcome)) bad('Choose what happened next.');
  d.by = who.id || 'developer'; d.at = now;
}
