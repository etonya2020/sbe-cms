// Work schedules. Pure functions, shared by the Worker (clock stations) and, inlined, by the browser.
// A pattern is { id, name, type: 'timed' | 'hours' | 'open', start:'HH:MM', end:'HH:MM', hours, breakMin, grace }
//   timed: reports at start (late after the grace time), leaves at end (an end before the start means the shift ends next day)
//   hours: must work a number of hours, from whenever they arrive (an optional start still marks lateness)
//   open : no limits: no late mark, no required hours, no projected clock-out
const wsMin = (t) => { const p = String(t || '').split(':'); return (Number(p[0]) || 0) * 60 + (Number(p[1]) || 0); };
export const wsClean = (w) => {
  const seen = {}, out = [];
  ((w && w.patterns) || []).slice(0, 40).forEach((p, i) => {
    const type = ['timed', 'hours', 'open'].includes(p.type) ? p.type : 'timed';
    let id = String(p.id || 'p' + (i + 1)).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20) || 'p' + (i + 1); while (seen[id]) id += 'x'; seen[id] = 1;
    const hm = (v) => (/^\d{1,2}:\d{2}$/.test(String(v || '')) ? String(v).padStart(5, '0') : '');
    const o = { id, name: String(p.name || 'Shift ' + (i + 1)).trim().slice(0, 40), type, start: hm(p.start), end: hm(p.end), hours: Math.min(24, Math.max(0, Number(p.hours) || 0)), breakMin: Math.min(480, Math.max(0, Math.round(Number(p.breakMin) || 0))), grace: Math.min(240, Math.max(0, Math.round(p.grace == null || p.grace === '' ? 10 : Number(p.grace) || 0))) };
    if (type === 'timed' && (!o.start || !o.end)) return;
    if (type === 'hours' && !o.hours) return;
    out.push(o);
  });
  const def = out.some((p) => p.id === (w && w.def)) ? w.def : '';
  return { patterns: out, def };
};
// Which pattern applies to a person on a day: the one their head of department rostered for that day (rid, or 'off'), else their own, else their department's, else the organisation default.
export const wsPattern = (w, staff, dept, rid) => {
  if (!w || !w.patterns) return null;
  const f = (id) => (id ? w.patterns.find((p) => p.id === id) || null : null);
  if (rid === 'off') return { id: 'off', name: 'Rostered off', type: 'open', start: '', end: '', hours: 0, breakMin: 0, grace: 0 };
  return f(rid) || f(staff && staff.shift) || f(dept && dept.shift) || f(w.def) || null;
};
// The rules for one person, in the same shape as the organisation's own settings.
// base = { workHours, breakAllow, startTime, graceMin }. Returns the same fields plus mode and end (minutes after midnight, or -1).
export const wsEff = (base, p) => {
  const b = { workHours: base.workHours, breakAllow: base.breakAllow, startTime: base.startTime == null ? '08:00' : base.startTime, graceMin: base.graceMin == null ? 10 : base.graceMin, mode: 'std', end: -1, name: '' };
  if (!p) return b;
  b.name = p.name; b.mode = p.type;
  if (p.type === 'open') { b.workHours = 0; b.breakAllow = 0; b.startTime = ''; return b; }
  b.breakAllow = p.breakMin;
  if (p.type === 'timed') { const span = (wsMin(p.end) - wsMin(p.start) + 1440) % 1440 || 1440; b.workHours = span / 60; b.startTime = p.start; b.graceMin = p.grace; b.end = wsMin(p.end); }
  else { b.workHours = p.hours + p.breakMin / 60; b.startTime = p.start || ''; b.graceMin = p.grace; }
  return b;
};
// Monday of the week that holds a date, and the day number 0 (Monday) to 6 (Sunday)
export const wsMonday = (ds) => { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
export const wsDow = (ds) => (new Date(ds + 'T00:00:00Z').getUTCDay() + 6) % 7;
export const wsReq = (c) => Math.max(0, Math.round(c.workHours * 60 - c.breakAllow));
// Expected clock-out in ms, or 0 when there is none (open work). offsetMin is the clock's offset from UTC.
export const wsProj = (c, iMs, breakMin, offsetMin) => {
  if (c.mode === 'open') return 0;
  const over = Math.max(0, breakMin - c.breakAllow);
  if (c.mode === 'timed') {
    const d = new Date(iMs + offsetMin * 60000), day0 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - offsetMin * 60000;
    let e = day0 + c.end * 60000; const st = wsMin(c.startTime);
    if (c.end <= st && d.getUTCHours() * 60 + d.getUTCMinutes() >= c.end) e += 86400000;   // overnight shift: ends the next morning
    return e + over * 60000;
  }
  return iMs + (c.workHours * 60 + over) * 60000;
};
// Minutes late for a clock-in at iMs (0 when on time or when the pattern has no start).
export const wsLate = (c, iMs, offsetMin) => {
  if (!c.startTime) return 0;
  const d = new Date(iMs + offsetMin * 60000), m = d.getUTCHours() * 60 + d.getUTCMinutes() - wsMin(c.startTime);
  return m > (Number(c.graceMin) || 0) && m < 720 ? m : 0;
};
