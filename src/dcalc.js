// Data import helpers shared by the browser (Data centre) and the tests. Pure functions, no imports.
// parseCsv: RFC-4180 style, handles quotes, embedded commas and new lines, a BOM, and ; or tab separators.
export function parseCsv(text) {
  text = String(text == null ? '' : text).replace(/^﻿/, '');
  var first = text.split(/\r?\n/, 1)[0] || '', sep = ',';
  if ((first.match(/\t/g) || []).length > (first.match(/,/g) || []).length) sep = '\t';
  else if ((first.match(/;/g) || []).length > (first.match(/,/g) || []).length) sep = ';';
  var rows = [], row = [], f = '', q = false, i = 0, n = text.length, c;
  for (; i < n; i++) {
    c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c; continue }
    if (c === '"' && f === '') { q = true; continue }
    if (c === sep) { row.push(f); f = ''; continue }
    if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; continue }
    f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row) }
  return rows;
}
export function normHead(h) { return String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]+/g, '') }
// Turn a grid (array of arrays, first non-empty row = headings) into objects keyed by the spec's field names.
// spec = [{k:'name', h:['name','fullname'], req:true}, ...]. Returns {rows:[{n:<sheet row>, v:{k:value}}], missing:[required fields with no column], unknown:[unrecognised headings]}.
export function mapGrid(grid, spec) {
  grid = (grid || []).map(function (r) { return (r || []).map(function (v) { return v == null ? '' : String(v).trim() }) });
  var hi = 0;
  while (hi < grid.length && !grid[hi].some(function (v) { return v !== '' })) hi++;
  if (hi >= grid.length) return { rows: [], missing: spec.filter(function (s) { return s.req }).map(function (s) { return s.k }), unknown: [] };
  var heads = grid[hi].map(normHead), col = {}, used = {};
  spec.forEach(function (s) {
    var names = [normHead(s.k), normHead(s.l || '')].concat((s.h || []).map(normHead));
    for (var i = 0; i < heads.length; i++) if (!used[i] && names.indexOf(heads[i]) > -1) { col[s.k] = i; used[i] = 1; break }
  });
  var unknown = grid[hi].filter(function (h, i) { return h !== '' && !used[i] });
  var missing = spec.filter(function (s) { return s.req && col[s.k] == null }).map(function (s) { return s.k });
  var rows = [];
  for (var r = hi + 1; r < grid.length; r++) {
    var g = grid[r];
    if (!g.some(function (v) { return v !== '' })) continue;
    // trailing footer lines written by our own exports ("© ...", "Developed by: ...") are not data
    if (/^(©|developed by:)/i.test(g[0]) || (g[0] === '' && /^(©|developed by:)/i.test(g.find(function (v) { return v !== '' }) || ''))) continue;
    var v = {};
    spec.forEach(function (s) { v[s.k] = col[s.k] == null ? '' : (g[col[s.k]] || '') });
    rows.push({ n: r + 1, v: v });
  }
  return { rows: rows, missing: missing, unknown: unknown };
}
// Phone: returns {ok, v} - v is a tidy local-looking number (kept as typed digits, +254 form when it is Kenyan)
export function tidyPhone(p, cc) {
  cc = cc || '254';
  var raw = String(p == null ? '' : p).trim();
  if (!raw) return { ok: true, v: '' };
  // Excel drops the leading zero and may write 7.12E+8: rebuild plain digits
  var s = /^\d+(\.\d+)?e\+?\d+$/i.test(raw) ? String(Math.round(Number(raw))) : raw.replace(/[\s\-().]/g, '');
  if (/^\+\d{8,15}$/.test(s)) return { ok: true, v: s };
  if (/^00\d{8,15}$/.test(s)) return { ok: true, v: '+' + s.slice(2) };
  if (cc === '254') {
    if (/^254\d{9}$/.test(s)) return { ok: true, v: '+' + s };
    if (/^0[17]\d{8}$/.test(s)) return { ok: true, v: '+254' + s.slice(1) };
    if (/^[17]\d{8}$/.test(s)) return { ok: true, v: '+254' + s };
  } else if (/^0\d{7,12}$/.test(s)) return { ok: true, v: '+' + cc + s.slice(1) };
  return { ok: false, v: raw };
}
export function parseDate(v) {
  v = String(v == null ? '' : v).trim();
  if (!v) return { ok: true, v: '' };
  var m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/.exec(v);
  var d, mo, y;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3] }
  else if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})$/.exec(v))) { d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += y > 50 ? 1900 : 2000 }
  else if (/^\d{5}$/.test(v)) { var t = new Date(Math.round((+v - 25569) * 86400000)); y = t.getUTCFullYear(); mo = t.getUTCMonth() + 1; d = t.getUTCDate() }  // Excel serial date
  else return { ok: false, v: v };
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return { ok: false, v: v };
  var dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return { ok: false, v: v };
  return { ok: true, v: y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0') };
}
export function parseMoney(v) {
  var s = String(v == null ? '' : v).trim().replace(/[, ]/g, '').replace(/^(kes|ksh|kshs)\.?/i, '');
  if (s === '') return { ok: true, v: null };
  var neg = /^\(.*\)$/.test(s); if (neg) s = s.slice(1, -1);
  if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, v: null };
  var n = Number(s); if (neg) n = -n;
  return { ok: isFinite(n) && Math.abs(n) <= 1e8, v: Math.round(n * 100) / 100 };
}
// Username suggestion from a name: first.last, lower case, letters and digits only; adds a number when taken.
export function userFrom(name, taken) {
  var w = String(name || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean);
  var base = w.length > 1 ? w[0] + '.' + w[w.length - 1] : (w[0] || 'user');
  var u = base, i = 1;
  while (taken[u] || u === 'developer') { i++; u = base + i }
  return u;
}
export function sameName(a, b) { return String(a || '').trim().toLowerCase().replace(/\s+/g, ' ') === String(b || '').trim().toLowerCase().replace(/\s+/g, ' ') }
