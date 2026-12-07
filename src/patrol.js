// Security patrol and incidents: duty sessions, hourly patrol punches and the incident register.
// The server stamps every time, checks the scanned code and the place, and keeps guards to their own records.
import { hasRight, fail, getDoc, SKEW_MS } from './lib.js';

const DAYRE = /^\d{4}-\d\d-\d\d$/;
const PN_ID = /^\d{4}-\d\d-\d\d_.+_[a-z0-9]+$/;
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const dist = (a, b) => { const R = 6371000, r = (x) => x * Math.PI / 180, dLa = r(b.lat - a.lat), dLn = r(b.lng - a.lng), h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLn / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))) };

export async function ptOfficer(env, who, cfg) {            // supervisors: HR/admin, the patrol right, or named in the patrol rules
  if (who.lvl >= 3 || hasRight(who, 'patrol')) return true;
  const c = cfg || (await getDoc(env, 'patrol/cfg')) || {};
  return !!(who.id && Array.isArray(c.supervisors) && c.supervisors.includes(who.id));
}
async function ptGuard(env, who, cfg) {                     // members of the patrol team: chosen departments plus named people
  if (await ptOfficer(env, who, cfg)) return true;
  const s = await getDoc(env, 'staff/' + who.id);
  if (!s || s.active === false) return false;
  return (Array.isArray(cfg.depts) && s.deptId && cfg.depts.includes(s.deptId)) || (Array.isArray(cfg.extra) && cfg.extra.includes(who.id));
}
export const ptSanitize = (id, d, officer) => { if (!officer && id.startsWith('pt_') && d && d.tok) { const o = { ...d }; delete o.tok; return o } return d };

const SH_SELF = ['t', 'emp', 'name', 'dept', 'start', 'end', 'status', 'day', 'site', 'note', 'endNote', 'gps', 'endGps', 'iv', 'gr'];
const INC_SELF = ['t', 'emp', 'name', 'type', 'sev', 'place', 'desc', 'pt', 'gps', 'people', 'police', 'day'];

export async function checkPatrol(env, who, op, col, id, data) {
  const deny = (m) => fail('permission_denied', m || 'Your role does not allow this change.');
  const bad = (m) => fail('invalid_argument', m);
  const cfg = (await getDoc(env, 'patrol/cfg')) || {};
  if (cfg.on === false && who.lvl < 3) deny('The patrol module is switched off.');
  const officer = await ptOfficer(env, who, cfg), now = Date.now();
  if (col === 'punches') {
    if (op === 'update') deny();
    if (op === 'delete') { if (officer) return; deny('Only supervisors correct patrol records.') }
    if (!data || data.t !== 'pn' || !PN_ID.test(id) || !DAYRE.test(data.day || '') || !id.startsWith(data.day + '_') || typeof data.pt !== 'string') bad('Bad patrol punch.');
    if (officer && data.how === 'manual') { data.by = who.id; if (!(data.emp && typeof data.at === 'number')) bad('A manual punch needs the guard and the time.'); return }
    if (!(await ptGuard(env, who, cfg))) deny('You are not in the patrol team.');
    if (data.emp !== who.id || !id.includes('_' + who.id + '_')) deny();
    if (await getDoc(env, 'punches/' + id)) deny();
    if (Math.abs(Date.parse(data.day + 'T12:00:00Z') - now) > 40 * 3600 * 1000) fail('clock_skew', 'The date on this device is wrong.');
    const sh = await getDoc(env, 'patrol/' + String(data.sh || ''));
    if (!sh || sh.t !== 'sh' || sh.emp !== who.id || sh.status !== 'on') bad('Start your duty first, then punch.');
    const pt = await getDoc(env, 'patrol/' + data.pt);
    if (!pt || pt.t !== 'pt' || pt.active === false) bad('That patrol point is not active.');
    const mode = cfg.mode || 'qr', how = data.how === 'gps' ? 'gps' : 'qr';
    if (mode === 'qr' && how !== 'qr') bad('Scan the QR code at the patrol point.');
    if (mode === 'gps' && how !== 'gps') bad('Punch by location at the patrol point.');
    if (how === 'qr' && (!pt.tok || String(data.tok || '').trim().toUpperCase() !== pt.tok)) bad('That code does not match the patrol point.');
    const g = data.gps && num(data.gps.lat) != null && num(data.gps.lng) != null ? { lat: data.gps.lat, lng: data.gps.lng, acc: Math.max(0, num(data.gps.acc) || 0) } : null;
    let d = null, ok = null;
    if (g && num(pt.lat) != null && num(pt.lng) != null) { d = dist(g, pt); ok = d <= (+pt.radius || +cfg.radius || 60) + Math.min(g.acc, 50) }
    if (cfg.requireGps && (!g || ok === false)) bad(!g ? 'This patrol needs your location. Allow location access and try again.' : 'You are ' + d + ' m from ' + pt.name + '. Move to the patrol point.');
    if ((how === 'gps' || mode === 'gps') && ok !== true) bad(g ? 'You are ' + d + ' m from ' + pt.name + '. Move to the patrol point.' : 'Location is not available.');
    const gap = await env.DB.prepare("SELECT MAX(json_extract(data,'$.at')) m FROM docs WHERE tn=? AND col='punches' AND json_extract(data,'$.emp')=? AND json_extract(data,'$.day')>=?").bind(env.T, who.id, new Date(now - 2 * 86400000).toISOString().slice(0, 10)).first();
    if (gap && gap.m && now - gap.m < 20000) bad('Wait a moment before the next punch.');
    const keep = { t: 'pn', day: data.day, emp: who.id, name: String(data.name || '').slice(0, 80), dept: String(data.dept || '').slice(0, 40), sh: data.sh, pt: data.pt, ptn: pt.name, how, at: now, note: String(data.note || '').slice(0, 300) };
    if (g) { keep.gps = g; keep.dist = d; keep.ok = ok }
    for (const k of Object.keys(data)) delete data[k];
    Object.assign(data, keep); return;
  }
  // everything else is in the "patrol" collection
  const prefix = id === 'cfg' ? 'cfg' : (id.match(/^(pt|sh|inc)_/) || [])[1];
  if (!prefix) bad('Bad patrol record.');
  const shape = { cfg: 'cfg', pt: 'pt', sh: 'sh', inc: 'inc' }[prefix];
  if (op === 'set' && !(data && data.t === shape)) bad('Bad patrol record.');
  if (prefix === 'cfg' || prefix === 'pt') { if (officer) return; deny('Only supervisors manage patrol points and rules.') }
  if (op === 'delete') { if (officer) return; deny('Only supervisors remove patrol records.') }
  if (prefix === 'sh') {
    if (officer && (op === 'update' || data.emp !== who.id)) return;
    if (!(await ptGuard(env, who, cfg))) deny('You are not in the patrol team.');
    const old = await getDoc(env, 'patrol/' + id);
    Object.keys(data).forEach((k) => { if (!SH_SELF.includes(k)) deny() });
    if (old) {                                             // only the guard's own open duty can be ended
      if (old.emp !== who.id) deny();
      if (op === 'set') deny();
      if (old.status !== 'on' && !officer) deny('This duty has ended.');
      if (data.emp !== undefined && data.emp !== who.id) deny();
      if (data.status && data.status !== 'ended') deny();
      if (data.status === 'ended') data.end = now; else delete data.end;
      return;
    }
    if (op !== 'set' || data.emp !== who.id) deny();
    const open = await env.DB.prepare("SELECT id FROM docs WHERE tn=? AND col='patrol' AND json_extract(data,'$.t')='sh' AND json_extract(data,'$.emp')=? AND json_extract(data,'$.status')='on'").bind(env.T, who.id).first();
    if (open) bad('You are already on duty.');
    data.status = 'on'; data.start = now; delete data.end;
    if (!DAYRE.test(data.day || '') || Math.abs(Date.parse(data.day + 'T12:00:00Z') - now) > 40 * 3600 * 1000) fail('clock_skew', 'The date on this device is wrong.');
    return;
  }
  // incidents
  if (officer) {
    if (op === 'set' && !(await getDoc(env, 'patrol/' + id))) await numberIncident(env, data);
    return;
  }
  if (!(await ptGuard(env, who, cfg))) deny('You are not in the patrol team.');
  const old = await getDoc(env, 'patrol/' + id);
  Object.keys(data).forEach((k) => { if (!INC_SELF.includes(k)) deny('Supervisors handle the status and the action taken.') });
  if (old) { if (old.emp !== who.id || old.status !== 'open') deny('Only a supervisor can change this report now.'); return }
  if (op !== 'set' || data.emp !== who.id) deny();
  if (!String(data.desc || '').trim() || !String(data.type || '').trim()) bad('Say what happened and choose the type.');
  if (!DAYRE.test(data.day || '')) data.day = new Date(now).toISOString().slice(0, 10);
  data.status = 'open'; data.at = now; data.sev = ['low', 'medium', 'high', 'critical'].includes(data.sev) ? data.sev : 'low';
  await numberIncident(env, data);
}
async function numberIncident(env, data) {                  // INC-0001, INC-0002 ... issued by the server
  const r = await env.DB.prepare("SELECT MAX(CAST(json_extract(data,'$.n') AS INTEGER)) m FROM docs WHERE tn=? AND col='patrol' AND json_extract(data,'$.t')='inc'").bind(env.T).first();
  data.n = ((r && r.m) || 0) + 1; data.no = 'INC-' + String(data.n).padStart(4, '0');
  if (typeof data.at !== 'number') data.at = Date.now();
  if (!DAYRE.test(data.day || '')) data.day = new Date(data.at).toISOString().slice(0, 10);
}
