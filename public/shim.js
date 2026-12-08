/* Small Business Enterprise and Chama Management System: browser data layer.
   Gives the app the same small database API it was built against (doc/collection/where/onSnapshot),
   but talks to the Cloudflare Worker at /api/*. Live updates come from a light revision poll. */
(function () {
  'use strict';
  var POLL_MS = 6000;

  /* ---- which organisation is this? /c/<name>/ on a shared address, or the organisation's own address ---- */
  var TENANT = (location.pathname.match(/^\/c\/([a-z0-9][a-z0-9-]*)/) || [])[1] || '';
  window.STK_TENANT = TENANT;
  var nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (TENANT && url.charAt(0) === '/' && url.indexOf('/api/') === 0) {
      init = Object.assign({}, init); var h = new Headers(init.headers || (typeof input !== 'string' && input.headers) || {}); h.set('x-tenant', TENANT); init.headers = h;
    }
    return nativeFetch(input, init);
  };
  function notice(title, text) {
    document.body.innerHTML = '<div style="max-width:520px;margin:12vh auto;padding:0 16px;font:16px/1.5 system-ui,sans-serif;text-align:center;color:#0A0A0A"><div style="border-left:4px solid #B8860B;text-align:left;padding:2px 12px;margin-bottom:18px"><b style="font-size:20px;color:#0B2A5B">Small Business Enterprise and Chama Management System</b></div><h1 style="font-size:24px;margin:0 0 8px">' + title + '</h1><p style="color:#4A5468">' + text + '</p><p style="margin-top:36px;padding-top:10px;border-top:3px solid #B8860B;font-size:12px;color:#4A5468"><b>Developed by:</b> ettylinks.dev@gmail.com &nbsp;|&nbsp; <b>Contact:</b> +254786317916 / +254726960303</p></div>';
  }
  function brandIt(t) {
    var b = t.brand || {}, css = '';
    window.STK_BRAND = b; window.STK_MODS = Array.isArray(t.mods) ? t.mods : null;
    if (/^#[0-9a-f]{6}$/i.test(b.accent || '')) css += '--accent:' + b.accent + ';--face:' + b.accent + ';--lv:' + b.accent + ';';
    if (/^#[0-9a-f]{6}$/i.test(b.gold || '')) css += '--gold:' + b.gold + ';';
    var s = document.getElementById('brandcss'); if (!s) { s = document.createElement('style'); s.id = 'brandcss'; document.head.appendChild(s); } s.textContent = css ? ':root{' + css + '}' : '';
    if (window.stkApplyBrand) window.stkApplyBrand();
    if (t.name) { var vm = document.querySelector('meta[name=app-version]'); document.title = t.name + (vm ? ' V' + vm.content : ''); }
  }
  var tenantReady = null;
  function loadTenant() {
    return fetch('/api/tenant', { credentials: 'same-origin' }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); }).then(function (x) {
      if (!x.ok) { notice('Organisation not found', TENANT ? 'There is no organisation called &ldquo;' + TENANT.replace(/[^a-z0-9-]/g, '') + '&rdquo; here. Check the address you were given.' : 'Open the address your organisation gave you. It looks like <b>' + location.origin + '/c/your-organisation/</b><br><br><b>Are you the owner?</b> Your system is working. Open the <a href="/platform/" style="color:#0B2A5B;font-weight:700">owner panel</a>, add your first organisation, then open the address it shows (ending <b>/c/</b> and the short name you chose).'); return new Promise(function () {}); }
      if (x.j.status !== 'active') { notice('Access paused', 'Access for ' + String(x.j.name).replace(/[<>&]/g, '') + ' is paused' + (x.j.status === 'expired' ? ' because the subscription has ended' : '') + '. Please contact your provider.'); return new Promise(function () {}); }
      brandIt(x.j); return x.j;
    }).catch(function () { return {}; });
  }
  var subs = [], revs = {}, me = null, meLoaded = null, timer = 0, kickT = 0, polling = false;

  function ApiError(code, message) { var e = new Error(message || code); e.code = code; return e; }
  async function call(op, body) {
    var r, j;
    try {
      r = await fetch('/api/db', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ op: op }, body)) });
      j = await r.json().catch(function () { return {}; });
    } catch (e) { throw ApiError('unavailable', 'Could not reach the server. Check your connection.'); }
    if (!r.ok) { var x = j && j.error; throw ApiError((x && x.code) || 'internal', (x && x.message) || 'Request failed'); }
    return j;
  }
  function snapDoc(id, d) { return { id: id, exists: !!d, data: function () { return d ? JSON.parse(JSON.stringify(d)) : undefined; } }; }
  function snapQuery(docs) {
    var ds = docs.map(function (x) { return { id: x.id, data: function () { return JSON.parse(JSON.stringify(x.data)); } }; });
    return { docs: ds, size: ds.length, empty: !ds.length, forEach: function (f) { ds.forEach(f); } };
  }

  /* ---- subscriptions ---- */
  function addSub(col, fetcher, next, errCb) {
    var s = { col: col, fetch: fetcher, next: next, err: errCb, last: null, rev: -1, dirty: true };
    subs.push(s); schedule(); kick();
    return function () { var i = subs.indexOf(s); if (i > -1) subs.splice(i, 1); };
  }
  async function refresh(s) {
    try {
      var out = await s.fetch(), key = JSON.stringify(out.raw);
      s.rev = revs[s.col] === undefined ? 0 : revs[s.col]; s.dirty = false;
      if (key !== s.last) { s.last = key; s.next(out.snap); }
    } catch (e) { s.dirty = true; if (s.err) { try { s.err(e); } catch (_) {} } }
  }
  async function poll() {
    if (polling) return; polling = true;
    try {
      try { var r = await fetch('/api/rev', { credentials: 'same-origin' }); if (r.ok) revs = (await r.json()).revs || {}; } catch (e) {}
      var work = subs.filter(function (s) { return (me || s.col === 'settings') && (s.dirty || (revs[s.col] === undefined ? 0 : revs[s.col]) !== s.rev); });
      await Promise.all(work.map(refresh));
    } finally { polling = false; }
  }
  function schedule() { if (!timer) timer = setInterval(function () { if (!document.hidden) poll(); }, POLL_MS); }
  function kick() { clearTimeout(kickT); kickT = setTimeout(poll, 120); }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
  function markAllDirty() { subs.forEach(function (s) { s.dirty = true; }); kick(); }

  /* ---- query builder ---- */
  function query(col, where, order, limit) {
    var q = {
      where: function (f, op, v) { return query(col, where.concat([[f, op, v]]), order, limit); },
      orderBy: function (f, d) { return query(col, where, [f, d || 'asc'], limit); },
      limit: function (n) { return query(col, where, order, n); },
      _run: function () { return call('query', { col: col, where: where, order: order, limit: limit }); },
      get: async function () { var r = await q._run(); return snapQuery(r.docs); },
      onSnapshot: function (next, errCb) {
        return addSub(col, async function () { var r = await q._run(); return { raw: r.docs.map(function (d) { return [d.id, d.data]; }), snap: snapQuery(r.docs) }; }, next, errCb);
      },
      doc: function (id) { return docRef(col + '/' + id); }
    };
    return q;
  }
  function docRef(path) {
    var col = path.split('/')[0], id = path.split('/').pop();
    async function w(op, data) { var r = await call(op, { path: path, data: data }); kick(); return r; }
    return {
      id: id, path: path,
      get: async function () { var r = await call('get', { path: path }); return snapDoc(id, r.exists ? r.data : null); },
      set: function (d) { return w('set', d); },
      update: function (d) { return w('update', d); },
      delete: function () { return w('delete'); },
      onSnapshot: function (next, errCb) {
        return addSub(col, async function () { var r = await call('get', { path: path }); var d = r.exists ? r.data : null; return { raw: d, snap: snapDoc(id, d) }; }, next, errCb);
      }
    };
  }
  var db = {
    doc: docRef,
    collection: function (c) { return query(c, [], null, 0); },
    batchSet: async function (items) { var r = await call('batchSet', { items: items }); kick(); return r; }
  };

  /* ---- session bridge used by the app ---- */
  window.STK_SERVER = true;
  window.__stkMe = null;
  window.stkSetMe = function (s) { me = s || null; window.__stkMe = me; markAllDirty(); };
  async function loadMe() {
    try { var r = await fetch('/api/me', { credentials: 'same-origin' }); var j = await r.json(); me = j.sess || null; } catch (e) { me = null; }
    window.__stkMe = me;
  }

  /* ---- downloads: plain browser file save ---- */
  var TYPES = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv;charset=utf-8', json: 'application/json', html: 'text/html;charset=utf-8' };
  var downloads = {
    save: async function (r) {
      var ext = String(r.filename).split('.').pop().toLowerCase();
      var blob = new Blob([r.data], { type: TYPES[ext] || 'application/octet-stream' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = r.filename;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      return { status: 'saved' };
    }
  };
  var user = { canEdit: function () { return false; }, isOwner: function () { return false; }, can: function () { return null; }, id: async function () { return me && (me.id || 'developer'); } };

  window.claude = {
    use: async function (name) {
      if (name === 'db') { if (!tenantReady) tenantReady = loadTenant(); await tenantReady; if (!meLoaded) meLoaded = loadMe(); await meLoaded; return db; }
      if (name === 'user') return user;
      if (name === 'downloads') return downloads;
      return null;
    }
  };
})();
