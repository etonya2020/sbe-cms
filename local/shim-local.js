/* Small Business Enterprise and Chama Management System: stand-alone test mode.
   Keeps all data in this browser (localStorage) so the single HTML file works with no server and no internet.
   For trying the system out only: sign-in is checked inside the page, and data lives in this browser on this computer. */
(function () {
  'use strict';
  var KEY = 'stk.standalone.v1', mem = {}, listeners = [], saveT = 0;
  try { mem = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { mem = {}; }
  function persist() { clearTimeout(saveT); saveT = setTimeout(function () { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { window.__stkQuota = true; var t = document.getElementById('toast'); if (t) { t.textContent = 'Browser storage is full. Download a backup, then use the local server version for large data.'; t.hidden = false; } } }, 150); }
  window.addEventListener('storage', function (ev) { if (ev.key === KEY) { try { mem = JSON.parse(ev.newValue || '{}') || {}; } catch (e) {} fire(); } });
  var clone = function (o) { return o == null ? o : JSON.parse(JSON.stringify(o)); };
  function merge(a, b) { var o = Object.assign({}, a); Object.keys(b).forEach(function (k) { var v = b[k]; if (v && typeof v === 'object' && !Array.isArray(v) && o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) o[k] = merge(o[k], v); else o[k] = clone(v); }); return o; }
  function fire() { setTimeout(function () { listeners.slice().forEach(function (f) { f(); }); }, 0); }
  function inCol(col, path) { if (path.indexOf(col + '/') !== 0) return null; var r = path.slice(col.length + 1); return r.indexOf('/') < 0 ? r : null; }
  function snap(id, d) { return { id: id, exists: d !== undefined, data: function () { return clone(d); } }; }
  var seq = 0;
  function query(col, filters, ord, lim) {
    var q = {
      where: function (f, op, v) { return query(col, filters.concat([[f, op, v]]), ord, lim); },
      orderBy: function (f, d) { return query(col, filters, [f, d || 'asc'], lim); },
      limit: function (n) { return query(col, filters, ord, n); },
      run: function () {
        var out = [];
        Object.keys(mem).forEach(function (p) {
          var id = inCol(col, p); if (id === null) return; var d = mem[p];
          var ok = filters.every(function (f) { var x = d[f[0]], v = f[2]; switch (f[1]) { case '==': return x === v; case '!=': return x !== v; case '>=': return x >= v; case '<=': return x <= v; case '>': return x > v; case '<': return x < v; default: return true; } });
          if (ok) out.push([id, d]);
        });
        if (ord) out.sort(function (a, b) { var x = a[1][ord[0]], y = b[1][ord[0]]; return (x < y ? -1 : x > y ? 1 : 0) * (ord[1] === 'desc' ? -1 : 1); }); else out.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
        if (lim) out = out.slice(0, lim);
        return { docs: out.map(function (x) { return snap(x[0], x[1]); }), size: out.length, empty: !out.length };
      },
      get: function () { return Promise.resolve(q.run()); },
      onSnapshot: function (next) {
        var last = '';
        var f = function () { var r = q.run(), key = JSON.stringify(r.docs.map(function (d) { return [d.id, d.data()]; })); if (key !== last) { last = key; next(r); } };
        listeners.push(f); setTimeout(f, 0);
        return function () { var i = listeners.indexOf(f); if (i > -1) listeners.splice(i, 1); };
      },
      doc: function (id) { return docRef(col + '/' + (id || 'auto' + (++seq))); }
    };
    return q;
  }
  function docRef(path) {
    var r = {
      id: path.split('/').pop(), path: path,
      get: function () { return Promise.resolve(snap(r.id, mem[path])); },
      set: function (d) { mem[path] = clone(d); persist(); fire(); return Promise.resolve(); },
      update: function (d) { if (!(path in mem)) return Promise.reject({ code: 'invalid_argument', message: 'missing' }); mem[path] = merge(mem[path], d); persist(); fire(); return Promise.resolve(); },
      delete: function () { delete mem[path]; persist(); fire(); return Promise.resolve(); },
      onSnapshot: function (next) {
        var last = '__';
        var f = function () { var d = mem[path], key = JSON.stringify(d || null); if (key !== last) { last = key; next(snap(r.id, d)); } };
        listeners.push(f); setTimeout(f, 0);
        return function () { var i = listeners.indexOf(f); if (i > -1) listeners.splice(i, 1); };
      }
    };
    return r;
  }
  var db = { doc: docRef, collection: function (p) { return query(p, [], null, 0); } };

  var TYPES = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv;charset=utf-8', json: 'application/json', html: 'text/html;charset=utf-8' };
  var downloads = { save: function (r) {
    var ext = String(r.filename).split('.').pop().toLowerCase(), blob = new Blob([r.data], { type: TYPES[ext] || 'application/octet-stream' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = r.filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); return Promise.resolve({ status: 'saved' });
  } };
  var user = { canEdit: function () { return true; }, isOwner: function () { return true; }, can: function () { return true; }, id: function () { return Promise.resolve('local'); } };

  /* ---- clock station, test version: same rules as the server, checked inside the page ---- */
  /*__KIOSK_LOGIC__*/
  async function sha(s) { var b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
  function secretLocal() { if (!mem['meta/secret']) { mem['meta/secret'] = { v: Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('') }; persist(); } return mem['meta/secret'].v; }
  function kcfgLocal() { var c = mem['settings/main'] || {}; return { workHours: +c.workHours || 9, breakAllow: c.breakAllow == null ? 60 : +c.breakAllow, tzOffset: -new Date().getTimezoneOffset(), org: c.org || '', kiosk: Object.assign({ pin: true, qr: true, bio: false, photo: false, trusted: false, doneSecs: 5 }, c.kiosk || {}, { bio: false }) }; }
  function deepMerge(path, patch) { mem[path] = path in mem ? merge(mem[path], patch) : clone(patch); }
  var lockN = 0, lockUntil = 0;
  function err(m, code) { var e = { message: m, code: code || 'invalid_argument' }; throw e; }
  async function localKiosk(op, b) {
    var cfg = kcfgLocal(), k = cfg.kiosk, sec = secretLocal();
    if (op === 'status') return { registered: true, name: 'This browser', trusted: false, kiosk: k, org: cfg.org, now: Date.now() };
    if (op === 'me') { var d = mem['kiosk/' + b._me] || {}; return { hasPin: !!d.hasPin, bio: [], qrVer: d.qrVer || 1 }; }
    var target = b.staffId || b._me;
    if (op === 'setpin' || op === 'clearpin' || op === 'badge') {
      if (!target || !mem['staff/' + target]) err('Choose an employee.');
      if (target !== b._me && b._lvl < 3) err('You can only change your own clock methods.', 'permission_denied');
      var doc = mem['kiosk/' + target] || { qrVer: 1 };
      if (op === 'clearpin') { delete doc.pinKey; doc.hasPin = false; mem['kiosk/' + target] = doc; persist(); fire(); return { ok: true }; }
      if (op === 'badge') { if (b.rotate) doc.qrVer = (doc.qrVer || 1) + 1; mem['kiosk/' + target] = doc; persist(); fire(); return { code: 'STK1.' + target + '.' + (await sha('qr:' + target + ':' + (doc.qrVer || 1) + sec)).slice(0, 20) }; }
      var pin = String(b.pin || '');
      if (b.generate) pin = String(100000 + Math.floor(Math.random() * 900000));
      if (!/^\d{6}$/.test(pin)) err('The PIN must be 6 digits.');
      if (/^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321') err('That PIN is too easy to guess.');
      var pk = await sha('pin:' + pin + sec);
      for (var key in mem) if (key.indexOf('kiosk/') === 0 && key !== 'kiosk/' + target && mem[key].pinKey === pk) err('That PIN is already taken. Choose another.');
      doc.pinKey = pk; doc.hasPin = true; doc.pinAt = Date.now(); doc.bio = []; mem['kiosk/' + target] = doc; persist(); fire();
      return b.generate ? { ok: true, pin: pin } : { ok: true };
    }
    if (op === 'punch') {
      if (Date.now() < lockUntil) err('Too many wrong tries. Wait a few minutes.', 'resource_exhausted');
      var id = null, m = b.method;
      if (!['in', 'out', 'bstart', 'bend'].indexOf(b.action) < 0 && false) err('Choose what you want to do first.');
      if (m === 'pin') { if (!k.pin) err('PIN clocking is switched off.'); var pk2 = await sha('pin:' + String(b.cred) + sec); for (var kk in mem) if (kk.indexOf('kiosk/') === 0 && mem[kk].pinKey === pk2) id = kk.slice(6); }
      else if (m === 'qr') { if (!k.qr) err('Badge scanning is switched off.'); var p = String(b.cred || '').split('.'); if (p.length === 3 && p[0] === 'STK1' && mem['staff/' + p[1]]) { var dd = mem['kiosk/' + p[1]] || {}; if ((await sha('qr:' + p[1] + ':' + (dd.qrVer || 1) + sec)).slice(0, 20) === p[2]) id = p[1]; } }
      else err('That way of identifying is not available in the test version.');
      if (!id) { if (++lockN >= 8) { lockUntil = Date.now() + 300000; lockN = 0; } err('Not recognised. Try again.', 'permission_denied'); }
      lockN = 0;
      var s = mem['staff/' + id]; if (!s) err('Not recognised. Try again.', 'permission_denied'); if (s.active === false) err('This account is not active. See HR.', 'permission_denied');
      var now = Date.now(), off = cfg.tzOffset, docs = {};
      var recOf = function (ds) { var d = mem['attendance/' + ds.slice(0, 7) + '_' + id]; return (d && d.days && d.days[ds.slice(8)]) || null; };
      var res; try { res = applyPunch(recOf, b.action, now, { cfg: cfg, offsetMin: off, name: s.name, station: 'This browser', method: b.method, breakType: b.kind }); } catch (e) { err((e && e.message) || 'Could not clock.'); }
      var mo = res.ds.slice(0, 7), day = res.ds.slice(8), dayPatch = {}; dayPatch[day] = res.rec;
      deepMerge('attendance/' + mo + '_' + id, { month: mo, empId: id, n: s.name, days: dayPatch });
      var label = { 'in': 'Clock in', out: 'Clock out', bstart: 'Break out', bend: 'Break in' }[b.action], today = localDate(now, off), items = {}; items['t' + now + 'k'] = { at: now, by: 'Clock station: This browser', a: label, d: s.name + ' · ' + res.text + ' · ' + b.method };
      deepMerge('audit/' + today, { date: today, items: items });
      persist(); fire();
      return { ok: true, name: s.name, action: b.action, text: res.text, detail: res.detail, at: now };
    }
    err('That is not available in the test version.');
  }
  window.stkKioskLocal = localKiosk;

  window.claude = { use: function (n) { return Promise.resolve(n === 'db' ? db : n === 'user' ? user : n === 'downloads' ? downloads : null); } };
  window.__stkStandalone = true;
})();
