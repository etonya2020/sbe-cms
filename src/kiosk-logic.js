// Clock-station punch rules. Pure functions: used by the Worker and, copied into the page, by the offline stand-alone version.
// Record layout (same as the browser portal): { i: clock-in ms, o: clock-out ms or 0, b: [{k, s, e}], src, km, g }

export const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');

// Local calendar date and day-of-month for an organisation whose time zone is offsetMin minutes from UTC.
export function localDate(now, offsetMin) {
  const d = new Date(now + offsetMin * 60000);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}
const hm = (ms, offsetMin) => { const d = new Date(ms + offsetMin * 60000); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); };
export const breakMin = (r, now) => Math.round((r.b || []).reduce((t, x) => t + Math.max(0, (x.e || r.o || now) - x.s), 0) / 60000);
export const projectedOut = (r, cfg, now) => cfg.fixedOut ? cfg.fixedOut(r, breakMin(r, now)) : r.i + (cfg.workHours * 60 + Math.max(0, breakMin(r, now) - cfg.breakAllow)) * 60000;
const dur = (m) => { m = Math.max(0, Math.round(m)); return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'm'; };

// Finds a sheet still open (clocked in, not out, within 20 hours): today's or yesterday's.
export function findOpen(recOf, now, offsetMin) {
  const today = localDate(now, offsetMin), yest = localDate(now - DAY, offsetMin);
  for (const ds of [today, yest]) { const r = recOf(ds); if (r && r.i && !r.o && now - r.i < 20 * 3600000) return { ds, r }; }
  return null;
}

// action: 'in' | 'out' | 'bstart' | 'bend'. Returns { ds, rec, text, detail } or throws { message }.
export function applyPunch(recOf, action, now, o) {
  const off = o.offsetMin, cfg = o.cfg, first = String(o.name || '').split(' ')[0];
  const fail = (m) => { throw { message: m }; };
  const open = findOpen(recOf, now, off), today = localDate(now, off);
  const g = { ok: true, site: o.station || 'Clock station', dist: 0, kiosk: 1 };
  if (action === 'in') {
    if (open) fail('You are already clocked in.');
    const t = recOf(today); if (t && t.o) fail('You already clocked out today. Ask HR to correct it if this was a mistake.');
    const rec = { i: now, o: 0, b: [], src: 'kiosk', km: o.method, g: { i: g } };
    return { ds: today, rec, text: 'Clocked in at ' + hm(now, off), detail: projectedOut(rec, cfg, now) ? 'Projected clock-out ' + hm(projectedOut(rec, cfg, now), off) : 'No fixed finishing time.' };
  }
  if (!open) fail(action === 'out' ? 'You are not clocked in.' : 'Clock in first.');
  const r = JSON.parse(JSON.stringify(open.r)); r.b = r.b || [];
  if (action === 'bstart') {
    if (r.b.some((x) => !x.e)) fail('You are already on a break.');
    const nb = { k: ['Breakfast', 'Lunch', 'Other'].includes(o.breakType) ? o.breakType : 'Lunch', s: now, e: 0, gs: g };
    if (nb.k === 'Other') {   // an absence from work: say where, and whether it is official duty or personal
      const w = String(o.where || '').replace(/[<>]/g, '').trim().slice(0, 80);
      if (w.length < 2) fail('Type where you are going.');
      if (o.purpose !== 'official' && o.purpose !== 'personal') fail('Choose official duty or personal.');
      nb.w = w; nb.p = o.purpose;
    }
    r.b.push(nb);
    return { ds: open.ds, rec: r, text: nb.k + ' break started at ' + hm(now, off), detail: nb.w ? (nb.p === 'official' ? 'Official duty' : 'Personal') + ': ' + nb.w + '. Press Break in when you are back.' : 'Press Break in when you are back.' };
  }
  if (action === 'bend') {
    const ob = r.b.filter((x) => !x.e)[0]; if (!ob) fail('You are not on a break.');
    ob.e = now; ob.ge = g;
    return { ds: open.ds, rec: r, text: 'Back from break at ' + hm(now, off), detail: ob.k + ' break: ' + dur((now - ob.s) / 60000) };
  }
  if (action === 'out') {
    r.b.forEach((x) => { if (!x.e) { x.e = now; x.ge = g; } });
    const proj = projectedOut(r, cfg, now); r.o = now; r.g = Object.assign({}, r.g || {}, { o: g });
    if (now < proj - 5 * 60000) r.note = 'Early clock-out (clock station)';
    const worked = (now - r.i) / 60000 - breakMin(r, now);
    return { ds: open.ds, rec: r, text: 'Clocked out at ' + hm(now, off), detail: 'Worked ' + dur(worked) + (r.note ? ' (before the projected time)' : '') };
  }
  fail('Unknown action.');
}
