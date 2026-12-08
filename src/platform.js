// Platform control: the owner of the deployment creates and manages organisations (tenants).
import { wsClean } from './wsched.js';
// Everything here sits behind the platform password, which is created once with the deployment's SETUP_KEY.
import { MODULES, MODULE_IDS, SBE_MODS, modList, normMods, TENANT_SQL, J, Err, STATUS, fail, rnd, same, makeCred, checkCred, pwFp, cookieFor, clearCookie, readCookie, throttle, clearThrottle, putStmt, getDoc, bump, tenantState } from './lib.js';

const PCOOKIE = 'stkp', PMS = 8 * 3600 * 1000;
const RESERVED = ['platform', 'api', 'c', 'admin', 'www', 'app', 'static', 'assets', 'main-site'];
const penv = (env) => ({ ...env, T: '~platform' });                 // the platform has its own cookie and rate-limit space
const KEYCHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newKey = () => { const a = crypto.getRandomValues(new Uint8Array(12)); return [0, 4, 8].map((i) => [...a.slice(i, i + 4)].map((b) => KEYCHARS[b % KEYCHARS.length]).join('')).join('-'); };
const clampInt = (v) => (v === '' || v == null ? null : Math.max(1, Math.min(100000, parseInt(v, 10) || 0)) || null);
const dateMs = (d) => (d ? Date.parse(d + 'T23:59:59+03:00') || null : null);
const cleanHost = (h) => { h = String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); return h && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ? h : null; };
const cleanColour = (c, d) => (/^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? c : d);
const brandOf = (b, old) => { let o = {}; try { o = old ? JSON.parse(old) : {}; } catch {} return JSON.stringify({ ...o, accent: cleanColour(b && b.accent, o.accent || '#0B2A5B'), gold: cleanColour(b && b.gold, o.gold || '#B8860B') }); };

async function platformCred(env) { const r = await env.DB.prepare("SELECT v FROM meta WHERE k='platform'").first(); return r ? JSON.parse(r.v) : null }
async function authed(req, env) {
  const p = await readCookie(req, penv(env), PCOOKIE);
  if (!(p && p.pl && p.t === '~platform')) return false;
  const c = await platformCred(env);                                  // a sign-in made before the password was last changed is void
  return !!c && !(c.at && p.exp - PMS < c.at);
}
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('');
const maskMail = (m) => String(m || '').replace(/^(.).*(@.*)$/, (_, a, d) => a + '*****' + d);
const mailReady = (env) => !!(env.SEND_EMAIL && env.OWNER_EMAIL && env.MAIL_FROM);
async function sendMail(env, to, subject, text) {                    // Cloudflare Email Routing "send_email" binding; only addresses verified in Email Routing can receive
  let EM; try { EM = (await import('cloudflare:email')).EmailMessage } catch { EM = class { constructor(f, t, r) { this.from = f; this.to = t; this.raw = r } } }
  const from = String(env.MAIL_FROM), dom = from.split('@')[1] || 'localhost';
  const raw = ['From: EttyLinks <' + from + '>', 'To: ' + to, 'Subject: ' + subject, 'Date: ' + new Date().toUTCString(), 'Message-ID: <' + crypto.randomUUID() + '@' + dom + '>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', text].join('\r\n');
  await env.SEND_EMAIL.send(new EM(from, to, raw));
}
async function need(req, env) { if (!(await authed(req, env))) fail('unauthenticated', 'Sign in to the platform first.') }

/* ---------- packages ---------- */
const DEFAULT_PLANS = [
  { id: 'basic', name: 'Basic', modules: ['clock', 'station'], price: 0, per: 'flat', cycle: 'month', note: 'Clocking only' },
  { id: 'standard', name: 'Standard', modules: ['clock', 'station', 'attendance', 'leave', 'approvals'], price: 0, per: 'flat', cycle: 'month', note: 'Clocking, attendance and leave' },
  { id: 'business', name: 'Business', modules: ['clock', 'station', 'attendance', 'leave', 'approvals', 'reports', 'audit', 'payroll'], price: 0, per: 'flat', cycle: 'month', note: 'Adds reports, audit log and payroll' },
  { id: 'biz', name: 'Farm, projects and household', modules: ['biz', 'sms', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Projects (farming, poultry, rental, trading), household and education accounts, labour, assets, statements. Only business reports are shown.' },
  { id: 'hotel', name: 'Hospitality (hotel, lodge)', modules: ['clock', 'attendance', 'payroll', 'hotel', 'accounts', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Hotel: rooms, bookings, check-in and out, guest bills, housekeeping, accounts' },
  { id: 'rental', name: 'Rental / Property management', modules: ['clock', 'attendance', 'payroll', 'rental', 'accounts', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Rental: blocks and units, applications, agreements, rent and utility billing, receipts, exits, notices, group chat, accounts' },
  { id: 'fuel', name: 'Petrol station', modules: ['clock', 'attendance', 'payroll', 'fuel', 'accounts', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Petrol station: pumps, shifts, tanks, deliveries, credit customers, staff attendance and payroll, accounts' },
  { id: 'market', name: 'Supermarket', modules: ['clock', 'attendance', 'payroll', 'market', 'accounts', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Supermarket or shop: till, stock, suppliers, VAT receipts, loyalty, staff attendance and payroll, accounts' },
  { id: 'chama', name: 'Chama / Savings group', modules: ['clock', 'chama', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Chama, SACCO or welfare savings group: members, contributions, loans, M-Pesa' },
  { id: 'premium', name: 'Premium', modules: MODULE_IDS, price: 0, per: 'flat', cycle: 'month', note: 'Everything, including face recognition' },
];
const SBE_PLANS = [
  { id: 'sbe-chama', name: 'Chama / Savings group', modules: ['clock', 'attendance', 'chama', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Members, contributions, loans, fines, meetings with attendance, quorum and minutes' },
  { id: 'sbe-business', name: 'Small business and projects', modules: ['clock', 'attendance', 'payroll', 'biz', 'accounts', 'procure', 'assets', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Projects, casual-worker day sheets, expenses, petty cash, procurement, assets, income, accounts' },
  { id: 'sbe-landlord', name: 'Landlord / rental', modules: ['clock', 'attendance', 'rental', 'biz', 'accounts', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Rental income linked to projects and household accounts' },
  { id: 'sbe-household', name: 'Farm and household', modules: ['biz', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Farm and other projects, household accounts and budget planner' },
  { id: 'sbe-shop', name: 'Grocery, shop and M-Pesa agency', modules: ['clock', 'attendance', 'payroll', 'market', 'biz', 'accounts', 'procure', 'assets', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Supermarket till and stock, M-Pesa agency and cyber cafe projects, with owners and directors register' },
  { id: 'sbe-hotel', name: 'Hotel, lodge and restaurant', modules: ['clock', 'attendance', 'payroll', 'hotel', 'biz', 'accounts', 'procure', 'assets', 'sms', 'reports', 'audit'], price: 0, per: 'flat', cycle: 'month', note: 'Rooms, bookings and folios with the books, staff and owners register' },
  { id: 'sbe-complete', name: 'Complete (chama + business + rental)', modules: SBE_MODS, price: 0, per: 'flat', cycle: 'month', note: 'Everything in the Small Business Enterprise and Chama Management System' },
];
const num = (v, max = 100000000) => { const n = Number(v); return isFinite(n) ? Math.max(0, Math.min(max, Math.round(n * 100) / 100)) : 0; };
async function getPlans(env) {
  const r = await env.DB.prepare("SELECT data FROM docs WHERE tn='~platform' AND path='plans/main'").first();
  const d = r ? JSON.parse(r.data) : {};
  return { plans: Array.isArray(d.plans) && d.plans.length ? d.plans : env.EDITION === 'sbe' ? SBE_PLANS : DEFAULT_PLANS, pay: d.pay || '', saved: !!r };
}
const pkgOf = (r) => { try { return r.pkg ? JSON.parse(r.pkg) : null; } catch { return null; } };
const putPkg = (env, slug, p) => putStmt({ ...env, T: '~platform' }, 'pkg', slug, p);
/* work out the package of one organisation from its settings and the catalogue */
function buildPkg(catalog, prev, b) {
  const p = { ...(prev || {}) };
  if ('plan' in b) p.plan = String(b.plan || '');
  if ('modules' in b) { p.custom = Array.isArray(b.modules); p.cmods = p.custom ? normMods(b.modules) : undefined; }
  if ('price' in b) p.price = b.price === null || b.price === '' ? null : num(b.price);
  if ('per' in b) { if (b.per === 'employee' || b.per === 'flat') p.per = b.per; else delete p.per; }
  if ('cycle' in b) { if (b.cycle === 'year' || b.cycle === 'month') p.cycle = b.cycle; else delete p.cycle; }
  const plan = catalog.plans.find((x) => x.id === p.plan);
  if (p.plan && !plan && !p.custom) p.plan = '';
  p.mods = p.custom ? p.cmods : plan ? normMods(plan.modules) : null;
  return p;
}
const eff = (catalog, p) => {
  const plan = p && catalog.plans.find((x) => x.id === p.plan);
  return { plan: (p && p.plan) || '', planName: plan ? plan.name : '', mods: p && p.mods ? p.mods : null, custom: !!(p && p.custom), price: p && p.price != null ? p.price : plan ? plan.price : 0, per: (p && p.per) || (plan && plan.per) || 'flat', cycle: (p && p.cycle) || (plan && plan.cycle) || 'month', priceSet: !!(p && p.price != null), perSet: !!(p && p.per), cycleSet: !!(p && p.cycle), history: ((p && p.history) || []).slice(0, 5) };
};

async function listTenants(env) {
  const catalog = await getPlans(env);
  const t = (await env.DB.prepare(TENANT_SQL + ' ORDER BY t.name').all()).results;
  const hasDev = new Set((await env.DB.prepare("SELECT tn FROM docs WHERE col='settings' AND id='dev'").all()).results.map((x) => x.tn));
  const s = (await env.DB.prepare('SELECT tn, col, COUNT(*) n, MAX(upd) last FROM docs GROUP BY tn, col').all()).results;
  const by = {};
  s.forEach((x) => { const o = by[x.tn] || (by[x.tn] = { staff: 0, docs: 0, last: 0, stations: 0 }); o.docs += x.n; if (x.col === 'staff') o.staff = x.n; if (x.col === 'stations') o.stations = x.n; if (x.last > o.last) o.last = x.last; });
  return t.map((r) => ({ slug: r.slug, name: r.name, status: r.status, state: tenantState(r), host: r.host, brand: r.brand ? JSON.parse(r.brand) : {}, max_staff: r.max_staff, expires: r.expires, note: r.note, created: r.created, hasDev: hasDev.has(r.slug), pkg: eff(catalog, pkgOf(r)), stats: by[r.slug] || { staff: 0, docs: 0, last: 0, stations: 0 } }));
}

export async function platformRoute(req, env, path) {
  const p = path.slice('/api/platform/'.length);
  try {
    const pe = penv(env), ip = req.headers.get('cf-connecting-ip') || 'local';
    if (req.method === 'GET' && p === 'status') return J({ configured: !!(await platformCred(env)), authed: await authed(req, env), mail: mailReady(env) ? maskMail(env.OWNER_EMAIL) : '' });
    if (req.method === 'GET' && p === 'tenants') { await need(req, env); return J({ tenants: await listTenants(env), origin: new URL(req.url).origin }); }
    if (req.method === 'GET' && p === 'plans') { await need(req, env); const c = await getPlans(env); return J({ modules: modList(), plans: c.plans, pay: c.pay }); }
    if (req.method === 'GET' && p === 'export') {
      await need(req, env);
      const slug = new URL(req.url).searchParams.get('slug') || '';
      const r = await env.DB.prepare('SELECT col,id,data FROM docs WHERE tn=?').bind(slug).all(), collections = {};
      r.results.forEach((x) => { if ((x.col === 'settings' && x.id === 'dev') || ['kiosk', 'stations', 'photos'].includes(x.col)) return; (collections[x.col] = collections[x.col] || {})[x.id] = JSON.parse(x.data); });
      return J({ collections });
    }
    if (req.method !== 'POST') return J({ error: { code: 'invalid_argument', message: 'Method not allowed' } }, 405);
    const b = await req.json().catch(() => ({}));

    if (p === 'setup') {
      const key = ip + '|setup'; await throttle(pe, key, false);
      if (!env.SETUP_KEY) fail('invalid_argument', 'SETUP_KEY has not been set on this deployment. Run: npx wrangler secret put SETUP_KEY');
      if (!same(String(b.key || ''), env.SETUP_KEY)) { await throttle(pe, key, true); fail('permission_denied', 'The setup key is not right.'); }
      if (String(b.pw || '').length < 10) fail('invalid_argument', 'Use at least 10 characters for the platform password.');
      await env.DB.prepare("INSERT INTO meta(k,v) VALUES('platform',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify({ ...(await makeCred(String(b.pw))), at: Date.now() })).run();
      await env.DB.prepare("DELETE FROM meta WHERE k='platform_reset'").run();
      await clearThrottle(pe, key);
      return J({ ok: true }, 200, { 'set-cookie': await cookieFor(pe, { pl: 1 }, PCOOKIE, PMS) });
    }
    if (p === 'login') {
      const key = ip + '|login'; await throttle(pe, key, false);
      const c = await platformCred(env);
      if (!c) fail('invalid_argument', 'The platform has not been set up yet.');
      if (!(await checkCred(c, String(b.pw || '')))) { await throttle(pe, key, true); fail('permission_denied', 'Wrong password.'); }
      await clearThrottle(pe, key);
      return J({ ok: true }, 200, { 'set-cookie': await cookieFor(pe, { pl: 1 }, PCOOKIE, PMS) });
    }
    if (p === 'forgot') {   // emails a one-time link to the developer's own address (OWNER_EMAIL); nothing the visitor types decides where it goes
      const key = ip + '|pforgot'; await throttle(pe, key, false); await throttle(pe, key, true);
      if (!(await platformCred(env))) fail('invalid_argument', 'The platform has not been set up yet.');
      if (!mailReady(env)) fail('failed_precondition', 'Email is not switched on for this deployment yet. Use the setup key below instead, or follow the email steps in the README.');
      const old = await env.DB.prepare("SELECT v FROM meta WHERE k='platform_reset'").first(), prev = old ? JSON.parse(old.v) : null;
      if (prev && Date.now() - prev.at < 120000) return J({ ok: true, to: maskMail(env.OWNER_EMAIL), wait: true });
      const raw = [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, '0')).join('');
      await env.DB.prepare("INSERT INTO meta(k,v) VALUES('platform_reset',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify({ h: await sha(raw), exp: Date.now() + 30 * 60000, at: Date.now() })).run();
      try {
        await sendMail(env, env.OWNER_EMAIL, 'Reset your platform password', 'Someone asked to reset the platform password for Small Business Enterprise and Chama Management System.\r\n\r\nOpen this link within 30 minutes to choose a new password:\r\n' + new URL(req.url).origin + '/platform/#reset=' + raw + '\r\n\r\nIf you did not ask for this, ignore this email. Nothing changes until the link is used.\r\n\r\nDeveloped by: ettylinks.dev@gmail.com | Contact: +254786317916 / +254726960303');
      } catch (e) { await env.DB.prepare("DELETE FROM meta WHERE k='platform_reset'").run(); fail('unavailable', 'The email could not be sent. Check that Email Routing is on for the domain and that ' + maskMail(env.OWNER_EMAIL) + ' is a verified destination address.'); }
      return J({ ok: true, to: maskMail(env.OWNER_EMAIL) });
    }
    if (p === 'reset') {
      const key = ip + '|preset'; await throttle(pe, key, false);
      const row = await env.DB.prepare("SELECT v FROM meta WHERE k='platform_reset'").first(), r = row ? JSON.parse(row.v) : null;
      if (!r || r.exp < Date.now() || !same(await sha(String(b.token || '')), r.h)) { await throttle(pe, key, true); fail('permission_denied', 'This reset link is not valid any more. Ask for a new one.'); }
      if (String(b.pw || '').length < 10) fail('invalid_argument', 'Use at least 10 characters for the platform password.');
      await env.DB.prepare("INSERT INTO meta(k,v) VALUES('platform',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify({ ...(await makeCred(String(b.pw))), at: Date.now() })).run();
      await env.DB.prepare("DELETE FROM meta WHERE k='platform_reset'").run();
      await clearThrottle(pe, key);
      return J({ ok: true }, 200, { 'set-cookie': await cookieFor(pe, { pl: 1 }, PCOOKIE, PMS) });
    }
    if (p === 'logout') return J({ ok: true }, 200, { 'set-cookie': clearCookie(pe, PCOOKIE) });

    await need(req, env);

    if (p === 'plans/save') {
      const list = Array.isArray(b.plans) ? b.plans.slice(0, 20) : fail('invalid_argument', 'Send the list of packages.');
      const seen = new Set(), plans = list.map((x) => {
        const name = String(x.name || '').trim().slice(0, 40); if (!name) fail('invalid_argument', 'Every package needs a name.');
        let id = String(x.id || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'plan'; while (seen.has(id)) id += '2'; seen.add(id);
        return { id, name, modules: normMods(x.modules), price: num(x.price), per: x.per === 'employee' ? 'employee' : 'flat', cycle: x.cycle === 'year' ? 'year' : 'month', note: String(x.note || '').slice(0, 120) };
      });
      if (!plans.length) fail('invalid_argument', 'Keep at least one package.');
      const rows = (await env.DB.prepare(TENANT_SQL).all()).results, used = {};
      rows.forEach((r) => { const k = pkgOf(r); if (k && k.plan && !k.custom) used[k.plan] = (used[k.plan] || 0) + 1; });
      for (const id of Object.keys(used)) if (!plans.some((x) => x.id === id)) fail('invalid_argument', 'The package "' + id + '" is still used by ' + used[id] + ' organisation(s). Move them to another package first.');
      const cat = { plans, pay: String(b.pay || '').slice(0, 600) };
      const stmts = [putStmt({ ...env, T: '~platform' }, 'plans', 'main', cat)];
      rows.forEach((r) => { const k = pkgOf(r); if (k && k.plan && !k.custom) stmts.push(putPkg(env, r.slug, buildPkg({ plans }, k, {}))); });
      await env.DB.batch(stmts);
      return J({ ok: true, plans });
    }
    if (p === 'tenants/pay') {
      const t = await env.DB.prepare(TENANT_SQL + ' WHERE t.slug=?').bind(b.slug).first();
      if (!t) fail('not_found', 'No such organisation.');
      const catalog = await getPlans(env), k = pkgOf(t) || {}, e = eff(catalog, k);
      const periods = Math.max(1, Math.min(24, parseInt(b.periods, 10) || 1)), amount = num(b.amount);
      const from = new Date(Math.max(Date.now(), t.expires || 0)); const months = (e.cycle === 'year' ? 12 : 1) * periods;
      from.setUTCMonth(from.getUTCMonth() + months);
      const until = from.getTime();
      const hist = [{ at: Date.now(), amount, periods, cycle: e.cycle, until, note: String(b.note || '').slice(0, 120) }, ...((k.history) || [])].slice(0, 30);
      await env.DB.batch([env.DB.prepare('UPDATE tenants SET expires=?, updated=? WHERE slug=?').bind(until, Date.now(), t.slug), putPkg(env, t.slug, { ...k, mods: k.mods === undefined ? null : k.mods, history: hist })]);
      return J({ ok: true, until });
    }
    if (p === 'tenants/create') {
      const name = String(b.name || '').trim().slice(0, 80);
      let slug = String(b.slug || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
      if (!name) fail('invalid_argument', 'Enter the organisation name.');
      if (!/^[a-z0-9][a-z0-9-]{1,29}$/.test(slug) || RESERVED.includes(slug)) fail('invalid_argument', 'Choose a short name of letters, numbers and dashes (2 to 30), not a reserved word.');
      if (await env.DB.prepare('SELECT 1 x FROM tenants WHERE slug=?').bind(slug).first()) fail('invalid_argument', 'That short name is already used.');
      const host = b.host ? cleanHost(b.host) : null;
      if (b.host && !host) fail('invalid_argument', 'That address is not valid. Use a form like attendance.client.co.ke.');
      if (host && (await env.DB.prepare('SELECT 1 x FROM tenants WHERE host=?').bind(host).first())) fail('invalid_argument', 'That address is already attached to another organisation.');
      const given = String(b.devpw || ''); if (given && given.length < 8) fail('invalid_argument', 'The developer password needs at least 8 characters.');
      const dp = given || newKey(), now = Date.now();
      await env.DB.prepare('INSERT INTO tenants(slug,name,status,host,brand,max_staff,expires,note,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .bind(slug, name, 'active', host, brandOf(b.brand), clampInt(b.max_staff), dateMs(b.expires), String(b.note || '').slice(0, 300), now, now).run();
      const te = { ...env, T: slug }, catalog = await getPlans(env), stmts = [putStmt(te, 'settings', 'main', { org: name }), putStmt(te, 'settings', 'dev', { ...(await makeCred(dp)), fp: await pwFp(te, dp), at: now }), bump(te, 'settings')];
      if (['plan', 'modules', 'price', 'per', 'cycle'].some((k) => k in b)) stmts.push(putPkg(env, slug, buildPkg(catalog, null, b)));
      await env.DB.batch(stmts);
      return J({ ok: true, slug, devPassword: given ? undefined : dp });
    }
    if (p === 'tenants/update') {
      const t = await env.DB.prepare(TENANT_SQL + ' WHERE t.slug=?').bind(b.slug).first();
      if (!t) fail('not_found', 'No such organisation.');
      const name = b.name != null ? String(b.name).trim().slice(0, 80) || t.name : t.name;
      let host = t.host;
      if ('host' in b) { host = b.host ? cleanHost(b.host) : null; if (b.host && !host) fail('invalid_argument', 'That address is not valid.'); if (host && (await env.DB.prepare('SELECT 1 x FROM tenants WHERE host=? AND slug<>?').bind(host, t.slug).first())) fail('invalid_argument', 'That address is already attached to another organisation.'); }
      const status = b.status ? (b.status === 'suspended' ? 'suspended' : 'active') : t.status;
      await env.DB.prepare('UPDATE tenants SET name=?, host=?, status=?, brand=?, max_staff=?, expires=?, note=?, updated=? WHERE slug=?')
        .bind(name, host, status, 'brand' in b ? brandOf(b.brand, t.brand) : t.brand, 'max_staff' in b ? clampInt(b.max_staff) : t.max_staff, 'expires' in b ? dateMs(b.expires) : t.expires, 'note' in b ? String(b.note || '').slice(0, 300) : t.note, Date.now(), t.slug).run();
      if (['plan', 'modules', 'price', 'per', 'cycle'].some((k) => k in b)) await putPkg(env, t.slug, buildPkg(await getPlans(env), pkgOf(t), b)).run();
      return J({ ok: true });
    }
    if (p === 'tenants/devpw') {   // the developer password of a client is set and reset here, never inside the client's own system
      const t = await env.DB.prepare('SELECT slug FROM tenants WHERE slug=?').bind(b.slug).first();
      if (!t) fail('not_found', 'No such organisation.');
      const given = String(b.pw || ''); if (given && given.length < 8) fail('invalid_argument', 'The developer password needs at least 8 characters.');
      const dp = given || newKey(), te = { ...env, T: t.slug };
      await env.DB.batch([putStmt(te, 'settings', 'dev', { ...(await makeCred(dp)), fp: await pwFp(te, dp), at: Date.now() }), bump(te, 'settings'), env.DB.prepare('DELETE FROM throttle WHERE k LIKE ?').bind(t.slug + '|%|developer'), env.DB.prepare('UPDATE tenants SET updated=? WHERE slug=?').bind(Date.now(), t.slug)]);
      return J({ ok: true, devPassword: given ? undefined : dp });
    }
    if (p === 'tenants/wsch') {   // work schedules of a client: set here by the owner, read (never changed) by the client's own system
      const t = await env.DB.prepare('SELECT slug FROM tenants WHERE slug=?').bind(b.slug).first();
      if (!t) fail('not_found', 'No such organisation.');
      const te = { ...env, T: t.slug };
      if (b.work) {
        const w = wsClean(b.work);
        await env.DB.batch([putStmt(te, 'settings', 'wsch', { ...w, at: Date.now() }), bump(te, 'settings')]);
        return J({ ok: true, work: w });
      }
      return J({ work: (await getDoc(te, 'settings/wsch')) || { patterns: [], def: '' } });
    }
    if (p === 'tenants/delete') {
      if (!b.slug || b.confirm !== b.slug) fail('invalid_argument', 'Type the short name to confirm.');
      await env.DB.batch([env.DB.prepare('DELETE FROM docs WHERE tn=?').bind(b.slug), env.DB.prepare('DELETE FROM revs WHERE tn=?').bind(b.slug), env.DB.prepare('DELETE FROM tomb WHERE tn=?').bind(b.slug), env.DB.prepare('DELETE FROM conf WHERE tn=?').bind(b.slug), env.DB.prepare('DELETE FROM meta WHERE k IN (?,?)').bind('synctok|' + b.slug, 'syncseen|' + b.slug), env.DB.prepare("DELETE FROM docs WHERE tn='~platform' AND path=?").bind('pkg/' + b.slug), env.DB.prepare('DELETE FROM throttle WHERE k LIKE ?').bind(b.slug + '|%'), env.DB.prepare('DELETE FROM tenants WHERE slug=?').bind(b.slug)]);
      return J({ ok: true });
    }
    return J({ error: { code: 'not_found', message: 'Unknown request' } }, 404);
  } catch (e) {
    if (e instanceof Err) return J({ error: { code: e.code, message: e.message } }, STATUS[e.code] || 400);
    console.error(e); return J({ error: { code: 'internal', message: 'Server error' } }, 500);
  }
}
