// Bulk SMS to parents, staff or any list. Two ways to send:
//  1. Africa's Talking (a bulk SMS service with a Kenyan sender name; billed per message by them)
//  2. An Android phone with a SIM card running an SMS gateway app (your own GSM line, billed by the phone's network)
// The keys and passwords are entered once on the SMS Setup page and kept on the server only; they are never sent back to the browser.
import { J, fail, hasRight, putStmt, bump, getDoc } from './lib.js';

const bad = (m) => fail('invalid_argument', m);
const MAXITEMS = 40, MAXMSG = 480, DEFCAP = 1000;
const GSM7 = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;
export const partsOf = (m) => { const n = [...m].length; return GSM7.test(m) ? (n <= 160 ? 1 : Math.ceil(n / 153)) : (n <= 70 ? 1 : Math.ceil(n / 67)); };

export function normPhone(p, cc = '254') {
  let s = String(p || '').replace(/[\s\-().]/g, '');
  if (/^\+\d{8,15}$/.test(s)) return s;
  if (/^00\d{8,15}$/.test(s)) return '+' + s.slice(2);
  if (cc === '254') {
    if (/^254\d{9}$/.test(s)) return '+' + s;
    if (/^0[17]\d{8}$/.test(s)) return '+254' + s.slice(1);
    if (/^[17]\d{8}$/.test(s)) return '+254' + s;
  } else if (/^0\d{7,12}$/.test(s)) return '+' + cc + s.slice(1);
  return '';
}

const cfgKey = (env) => 'sms|' + env.T;
async function loadCfg(env) {
  const r = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind(cfgKey(env)).first();
  try { return r ? JSON.parse(r.v) : {}; } catch { return {}; }
}
const saveCfg = (env, c) => env.DB.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(cfgKey(env), JSON.stringify(c)).run();
const mask = (c) => ({
  provider: c.provider || 'none', cc: c.cc || '254', cap: c.cap || DEFCAP,
  at: { username: (c.at && c.at.username) || '', from: (c.at && c.at.from) || '', sandbox: !!(c.at && c.at.sandbox), hasKey: !!(c.at && c.at.apiKey) },
  phone: { url: (c.phone && c.phone.url) || '', user: (c.phone && c.phone.user) || '', hasPass: !!(c.phone && c.phone.pass) },
});
const cut = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const httpUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.toString() : ''; } catch { return ''; } };

async function viaAT(c, nums, msg) {
  const a = c.at || {};
  if (!a.username || !a.apiKey) fail('failed_precondition', 'Africa\'s Talking is not set up. Open SMS, Setup.');
  const out = {};
  for (let i = 0; i < nums.length; i += 100) {
    const chunk = nums.slice(i, i + 100), form = new URLSearchParams({ username: a.username, to: chunk.join(','), message: msg });
    if (a.from) form.set('from', a.from);
    let r, j;
    try {
      r = await fetch(a.sandbox ? 'https://api.sandbox.africastalking.com/version1/messaging' : 'https://api.africastalking.com/version1/messaging', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', apiKey: a.apiKey }, body: form, signal: AbortSignal.timeout(20000) });
      j = await r.json().catch(() => null);
    } catch { chunk.forEach((n) => (out[n] = { ok: false, err: 'Could not reach the SMS service. Check the internet.' })); continue; }
    const rec = j && j.SMSMessageData && j.SMSMessageData.Recipients;
    if (!r.ok || !Array.isArray(rec)) { chunk.forEach((n) => (out[n] = { ok: false, err: r.status === 401 ? 'The SMS service refused the username or key.' : 'The SMS service did not accept the batch (' + r.status + ').' })); continue; }
    rec.forEach((x) => { out[String(x.number)] = { ok: [100, 101, 102].includes(Number(x.statusCode)), err: [100, 101, 102].includes(Number(x.statusCode)) ? '' : cut(x.status || 'Failed', 80), id: x.messageId }; });
    chunk.forEach((n) => { if (!out[n]) out[n] = { ok: false, err: 'No answer for this number.' }; });
  }
  return out;
}

async function viaPhone(c, nums, msg) {
  const p = c.phone || {}, url = httpUrl(p.url);
  if (!url || !p.user || !p.pass) fail('failed_precondition', 'The phone gateway is not set up. Open SMS, Setup.');
  const out = {}, plural = /\/messages\/?$/.test(url);
  for (let i = 0; i < nums.length; i += 50) {
    const chunk = nums.slice(i, i + 50), body = plural ? { textMessage: { text: msg }, phoneNumbers: chunk } : { message: msg, phoneNumbers: chunk };
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(p.user + ':' + p.pass) }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
      const ok = r.status >= 200 && r.status < 300;
      chunk.forEach((n) => (out[n] = { ok, queued: ok, err: ok ? '' : r.status === 401 ? 'The phone refused the username or password.' : 'The phone did not accept it (' + r.status + ').' }));
    } catch { chunk.forEach((n) => (out[n] = { ok: false, err: 'Could not reach the phone. Is it on, online and running the gateway app?' })); }
  }
  return out;
}

// Used by the chama (receipts, reminders): sends one message to a list of numbers. Never throws; says plainly when SMS is not set up.
export async function sendSms(env, phones, msg) {
  try {
    const c = await loadCfg(env); if (!c.provider || c.provider === 'none') return { ok: false, sent: 0, err: 'SMS is not set up. An administrator must open SMS, Setup.' };
    const nums = [...new Set(phones.map((p) => normPhone(p, c.cc || '254')).filter(Boolean))]; if (!nums.length) return { ok: false, sent: 0, err: 'No valid phone numbers.' };
    const out = c.provider === 'at' ? await viaAT(c, nums, msg) : await viaPhone(c, nums, msg), good = Object.values(out).filter((x) => x.ok).length; return { ok: good > 0, sent: good, failed: nums.length - good };
  } catch (e) { return { ok: false, sent: 0, err: (e && e.message) || 'Could not send.' }; }
}

export async function smsRoute(req, env, path, body, who, ten) {
  const mods = ten && ten.pkg ? (() => { try { return JSON.parse(ten.pkg).mods; } catch { return null; } })() : null;
  if (Array.isArray(mods) && !mods.includes('sms')) fail('permission_denied', 'The Bulk SMS package is not switched on for this organisation.');
  if (!who || !who.lvl) fail('unauthenticated', 'Sign in first.');
  const act = path.slice('/api/sms/'.length), c = await loadCfg(env);

  if (act === 'config') {
    if (who.lvl < 3) fail('permission_denied', 'Only the system administrator sets up SMS.');
    if (body.action === 'save') {
      const n = { ...c };
      if (!['none', 'at', 'phone'].includes(body.provider)) bad('Choose how messages are sent.');
      n.provider = body.provider;
      n.cc = /^\d{1,4}$/.test(String(body.cc || '')) ? String(body.cc) : '254';
      n.cap = Math.min(20000, Math.max(10, parseInt(body.cap, 10) || DEFCAP));
      const a = body.at || {}, p = body.phone || {};
      n.at = { ...(c.at || {}), username: cut(a.username, 60), from: cut(a.from, 11).replace(/[^A-Za-z0-9 ]/g, ''), sandbox: !!a.sandbox };
      if (String(a.apiKey || '').trim()) n.at.apiKey = cut(a.apiKey, 200);
      n.phone = { ...(c.phone || {}), url: p.url ? httpUrl(cut(p.url, 300)) || bad('The phone address must start with http:// or https://') : '', user: cut(p.user, 80) };
      if (String(p.pass || '').trim()) n.phone.pass = cut(p.pass, 120);
      await saveCfg(env, n);
      return J({ ok: true, cfg: mask(n) });
    }
    return J({ cfg: mask(c) });
  }

  if (act === 'balance') {
    if (who.lvl < 3) fail('permission_denied', 'Only the system administrator can do this.');
    if (c.provider !== 'at' || !c.at || !c.at.apiKey) fail('failed_precondition', 'Balance is shown for Africa\'s Talking only.');
    try {
      const r = await fetch((c.at.sandbox ? 'https://api.sandbox.africastalking.com' : 'https://api.africastalking.com') + '/version1/user?username=' + encodeURIComponent(c.at.username), { headers: { Accept: 'application/json', apiKey: c.at.apiKey }, signal: AbortSignal.timeout(15000) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.UserData) fail('failed_precondition', 'The SMS service did not accept the username or key.');
      return J({ balance: String(j.UserData.balance || '') });
    } catch (e) { if (e && e.code) throw e; fail('unavailable', 'Could not reach the SMS service.'); }
  }

  if (act === 'send') {
    if (!hasRight(who, 'sms')) fail('permission_denied', 'You do not have the right to send SMS.');
    if (!c.provider || c.provider === 'none') fail('failed_precondition', 'SMS is not set up yet. The administrator must open SMS, Setup.');
    const items = Array.isArray(body.items) ? body.items : bad('Nothing to send.');
    if (!items.length || items.length > MAXITEMS) bad('Send at most ' + MAXITEMS + ' messages at a time.');
    const cc = c.cc || '254', day = new Date().toISOString().slice(0, 10), dk = 'smsday|' + env.T;
    const dr = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind(dk).first();
    let used = 0; try { const o = dr ? JSON.parse(dr.v) : null; if (o && o.d === day) used = o.n; } catch { /* new day */ }
    const cap = c.cap || DEFCAP, rows = [], todo = new Map();
    const batch = cut(body.batch, 40).replace(/[^A-Za-z0-9_\-]/g, '') || 'b' + Date.now().toString(36);
    for (const it of items) {
      const to = normPhone(it && it.to, cc), msg = cut(it && it.msg, MAXMSG + 1).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
      const r = { to: to || cut(it && it.to, 30), name: cut(it && it.name, 60), msg: msg.slice(0, MAXMSG), ref: cut(it && it.ref, 60), parts: msg ? partsOf(msg) : 0 };
      if (!to) { r.status = 'invalid'; r.err = 'The phone number is not valid.'; }
      else if (!msg) { r.status = 'invalid'; r.err = 'The message is empty.'; }
      else if (msg.length > MAXMSG) { r.status = 'invalid'; r.err = 'The message is longer than ' + MAXMSG + ' characters.'; }
      rows.push(r);
    }
    const ok = rows.filter((r) => !r.status);
    if (used + ok.reduce((a, r) => a + r.parts, 0) > cap) fail('resource_exhausted', 'This would pass today\'s limit of ' + cap + ' messages. Send fewer, or ask the administrator to raise the limit in SMS, Setup.');
    ok.forEach((r) => { const g = todo.get(r.msg) || new Set(); g.add(r.to); todo.set(r.msg, g); });
    const res = new Map();
    for (const [msg, set] of todo) { const o = await (c.provider === 'at' ? viaAT(c, [...set], msg) : viaPhone(c, [...set], msg)); res.set(msg, o); }
    let sent = 0, parts = 0;
    for (const r of ok) {
      const x = (res.get(r.msg) || {})[r.to] || { ok: false, err: 'No answer.' };
      r.status = x.ok ? (x.queued ? 'queued' : 'sent') : 'failed'; r.err = x.err || '';
      if (x.ok) { sent++; parts += r.parts; }
    }
    const now = Date.now(), stmts = [];
    rows.forEach((r, i) => {
      const id = 'sm_' + now.toString(36) + i.toString(36) + Math.random().toString(36).slice(2, 7);
      stmts.push(putStmt(env, 'smslog', id, { id, t: 'sm', to: r.to, name: r.name, msg: r.msg, status: r.status, err: r.err, parts: r.parts, batch, prov: c.provider, by: who.id || 'developer', at: now, ref: r.ref }));
    });
    stmts.push(bump(env, 'smslog'));
    stmts.push(env.DB.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(dk, JSON.stringify({ d: day, n: used + parts })));
    await env.DB.batch(stmts);
    return J({ batch, sent, failed: rows.length - sent, usedToday: used + parts, cap, results: rows.map((r) => ({ to: r.to, ref: r.ref, status: r.status, err: r.err })) });
  }
  if (act === 'usage') {
    if (!hasRight(who, 'sms')) fail('permission_denied', 'You do not have the right to send SMS.');
    const dr = await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind('smsday|' + env.T).first(), day = new Date().toISOString().slice(0, 10);
    let n = 0; try { const o = dr ? JSON.parse(dr.v) : null; if (o && o.d === day) n = o.n; } catch { /* none */ }
    return J({ provider: c.provider || 'none', usedToday: n, cap: c.cap || DEFCAP });
  }
  return J({ error: 'Not found' }, 404);
}
