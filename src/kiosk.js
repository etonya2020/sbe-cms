// Clock stations: PIN, QR badge, trusted terminals and passkeys (fingerprint / face on a phone or security key).
import { needMod, hasMod, J, Err, fail, hex, rnd, same, hmac, b64, unb64, getDoc, putStmt, bump, readSess, levelOf, cookieFor, throttle, clearThrottle, enc } from './lib.js';
import { applyPunch, localDate } from './kiosk-logic.js';
import { wsPattern, wsEff, wsProj, wsMonday, wsDow } from './wsched.js';

const DEFAULTS = { workHours: 9, breakAllow: 60, tzOffset: 180, kiosk: { pin: true, qr: true, bio: true, face: false, faceTol: 0.5, photo: false, trusted: false, doneSecs: 5 } };
export async function cfgOf(env) {
  const c = (await getDoc(env, 'settings/main')) || {};
  const kio = Object.assign({}, DEFAULTS.kiosk, c.kiosk || {}); if (!hasMod(env, 'face')) kio.face = false;
  return { workHours: +c.workHours || 9, breakAllow: c.breakAllow == null ? 60 : +c.breakAllow, tzOffset: c.tzOffset == null ? 180 : +c.tzOffset, org: c.org || '', kiosk: kio };
}
const tag = async (env, text, n = 32) => (await hmac(env, env.T + '|' + text)).slice(0, n);   // bound to the organisation
const lc = (v) => String(v || '').trim().toLowerCase();
const ipOf = (req) => req.headers.get('cf-connecting-ip') || 'local';
const patchOrInsert = async (env, col, id, data, patch) => {
  const r = await env.DB.prepare('UPDATE docs SET data=json_patch(data,?), ver=ver+1, upd=? WHERE tn=? AND path=?').bind(JSON.stringify(patch || data), Date.now(), env.T, col + '/' + id).run();
  if (!(r.meta && r.meta.changes)) await putStmt(env, col, id, data).run();
};

/* ---------- face templates ----------
   The browser turns a face into 128 numbers (never a picture). They are stored as 128 small integers per sample and compared here. */
const FSCALE = 250, FACE_MARGIN = 0.06;
const validDesc = (a) => Array.isArray(a) && a.length === 128 && a.every((x) => typeof x === 'number' && isFinite(x) && Math.abs(x) <= 2);
const packDesc = (a) => { const u = new Int8Array(128); for (let i = 0; i < 128; i++) u[i] = Math.max(-127, Math.min(127, Math.round(a[i] * FSCALE))); return btoa(String.fromCharCode(...new Uint8Array(u.buffer))); };
const unpackDesc = (s) => { const bin = atob(s), f = new Float32Array(128); for (let i = 0; i < 128; i++) f[i] = ((bin.charCodeAt(i) << 24) >> 24) / FSCALE; return f; };
const dist = (a, b) => { let s = 0; for (let i = 0; i < 128; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s); };
async function faceRows(env) {
  const r = await env.DB.prepare("SELECT id, json_extract(data,'$.face.t') t FROM docs WHERE tn=? AND col='kiosk' AND json_type(data,'$.face.t') IS NOT NULL").bind(env.T).all();
  return r.results.map((x) => ({ id: x.id, t: JSON.parse(x.t).map(unpackDesc) }));
}
/* nearest enrolled person; null if nobody is close enough or two people are too alike to tell apart */
async function matchFace(env, d, tol, skipId) {
  let best = { id: null, d: 9 }, second = 9;
  for (const row of await faceRows(env)) {
    if (row.id === skipId) continue;
    let md = 9; for (const t of row.t) { const x = dist(d, t); if (x < md) md = x; }
    if (md < best.d) { second = best.d; best = { id: row.id, d: md }; } else if (md < second) second = md;
  }
  return { id: best.id, d: best.d, ok: best.d <= tol && second - best.d >= FACE_MARGIN };
}

/* ---------- stations ---------- */
const stationToken = async (env, id) => id + '.' + (await tag(env, 'st:' + id, 40));
async function stationFrom(req, env) {
  const t = String(req.headers.get('x-station') || ''), [id, sig] = t.split('.');
  if (!id || !sig || !/^[a-z0-9]{3,20}$/.test(id) || !same(await tag(env, 'st:' + id, 40), sig)) return null;
  const d = await getDoc(env, 'stations/' + id);
  return d ? { id, ...d } : null;
}

/* ---------- WebAuthn ---------- */
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64u = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function newChallenge(env, req) {
  env.DB.prepare('DELETE FROM throttle WHERE until>0 AND until<?').bind(Date.now()).run().catch(() => {});
  const r = rnd(16), exp = Date.now() + 120000, sig = await tag(env, 'ch:' + r + '.' + exp, 24);
  return { challenge: r + '.' + exp + '.' + sig, rpId: new URL(req.url).hostname };
}
async function useChallenge(env, text) {
  const [r, exp, sig] = String(text || '').split('.');
  if (!r || !exp || !sig || !same(await tag(env, 'ch:' + r + '.' + exp, 24), sig) || +exp < Date.now()) fail('invalid_argument', 'The sign-in check expired. Try again.');
  const res = await env.DB.prepare('INSERT OR IGNORE INTO throttle(k,n,until) VALUES(?,?,?)').bind('ch:' + r, 1, +exp).run();
  if (!(res.meta && res.meta.changes)) fail('invalid_argument', 'That check was already used.');
}
function clientData(a, type, req) {
  let cd; try { cd = JSON.parse(new TextDecoder().decode(bytes(a.clientDataJSON))); } catch { fail('invalid_argument', 'Bad biometric response'); }
  if (cd.type !== type || cd.origin !== new URL(req.url).origin) fail('invalid_argument', 'The biometric check did not come from this site.');
  return cd;
}
const derToRaw = (der) => {
  const d = new Uint8Array(der); let p = 2; if (d[1] & 0x80) p += d[1] & 0x7f;
  const rd = (n) => { p++; let l = d[p++]; let v = d.slice(p, p + l); p += l; v = v[0] === 0 && v.length > 32 ? v.slice(1) : v; const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; };
  const r = rd(), s = rd(); const out = new Uint8Array(64); out.set(r, 0); out.set(s, 32); return out;
};
async function verifyAssertion(req, env, a) {
  if (!a || !/^[A-Za-z0-9_-]{16,1400}$/.test(a.id || '')) fail('invalid_argument', 'Bad biometric response');
  const cd = clientData(a, 'webauthn.get', req);
  await useChallenge(env, new TextDecoder().decode(bytes(cd.challenge)));
  const ad = bytes(a.authenticatorData), host = new URL(req.url).hostname;
  if (ad.length < 37 || hex(ad.slice(0, 32)) !== hex(await crypto.subtle.digest('SHA-256', enc.encode(host)))) fail('invalid_argument', 'Wrong site.');
  if (!(ad[32] & 1) || !(ad[32] & 4)) fail('permission_denied', 'Fingerprint or face check was not completed.');
  const row = await env.DB.prepare("SELECT id,data FROM docs WHERE tn=? AND col='kiosk' AND data LIKE ?").bind(env.T, '%"id":"' + a.id + '"%').first();
  if (!row) fail('permission_denied', 'This fingerprint or face is not registered.');
  const doc = JSON.parse(row.data), cred = (doc.creds || []).find((c) => c.id === a.id);
  if (!cred) fail('permission_denied', 'This fingerprint or face is not registered.');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(a.clientDataJSON)));
  const msg = new Uint8Array(ad.length + 32); msg.set(ad); msg.set(hash, ad.length);
  const sig = bytes(a.signature); let ok = false;
  try {
    if (cred.alg === -7) { const k = await crypto.subtle.importKey('spki', bytes(cred.pk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, derToRaw(sig), msg); }
    else if (cred.alg === -257) { const k = await crypto.subtle.importKey('spki', bytes(cred.pk), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']); ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, sig, msg); }
  } catch { ok = false; }
  if (!ok) fail('permission_denied', 'The biometric check failed.');
  const ctr = (ad[33] << 24 | ad[34] << 16 | ad[35] << 8 | ad[36]) >>> 0;
  if (ctr && cred.ctr && ctr <= cred.ctr) fail('permission_denied', 'This credential looks copied.');
  if (ctr) { cred.ctr = ctr; await env.DB.prepare('UPDATE docs SET data=? WHERE tn=? AND path=?').bind(JSON.stringify(doc), env.T, 'kiosk/' + row.id).run(); }
  return row.id;
}
export async function passkeyLogin(req, env, body) {
  needMod(env, 'station');
  const key = ipOf(req) + '|pk'; await throttle(env, key, false);
  let id; try { id = await verifyAssertion(req, env, body.assertion); } catch (e) { await throttle(env, key, true); throw e; }
  const s = await getDoc(env, 'staff/' + id);
  if (!s || s.active === false) fail('permission_denied', 'This account is not active.');
  await clearThrottle(env, key);
  return J({ sess: { id } }, 200, { 'set-cookie': await cookieFor(env, { id }) });
}

/* ---------- identification ---------- */
async function identify(req, env, st, cfg, b) {
  const k = cfg.kiosk, m = b.method, key = (m === 'face' ? 'kf|' : 'kp|') + ipOf(req) + '|' + st.id;
  await throttle(env, key, false);
  const bad = async (msg) => { await throttle(env, key, true); fail('permission_denied', msg || 'Not recognised. Try again.'); };
  let id = null;
  if (m === 'pin') {
    if (!k.pin) fail('invalid_argument', 'PIN clocking is switched off.');
    if (!/^\d{6}$/.test(String(b.cred || ''))) return bad('Enter your 6 digit PIN.');
    const r = await env.DB.prepare("SELECT id FROM docs WHERE tn=? AND col='kiosk' AND json_extract(data,'$.pinKey')=?").bind(env.T, await tag(env, 'pin:' + b.cred)).first();
    id = r && r.id;
  } else if (m === 'qr') {
    if (!k.qr) fail('invalid_argument', 'Badge scanning is switched off.');
    const p = String(b.cred || '').trim().split('.');
    if (p.length === 3 && p[0] === 'STK1' && /^[A-Za-z0-9_-]{1,100}$/.test(p[1])) {
      const d = await getDoc(env, 'kiosk/' + p[1]);
      if (same(await tag(env, 'qr:' + p[1] + ':' + ((d && d.qrVer) || 1), 20), p[2])) id = p[1];
    }
  } else if (m === 'code') {
    if (!st.trusted) fail('permission_denied', 'This station does not accept staff numbers.');
    const r = await env.DB.prepare("SELECT id FROM docs WHERE tn=? AND col='staff' AND lower(json_extract(data,'$.code'))=?").bind(env.T, lc(b.cred)).first();
    id = r && r.id;
  } else if (m === 'bio') {
    if (!k.bio) fail('invalid_argument', 'Fingerprint and face clocking is switched off.');
    try { id = await verifyAssertion(req, env, b.cred); } catch (e) { if (e instanceof Err && e.code !== 'resource_exhausted') await throttle(env, key, true); throw e; }
  } else if (m === 'face') {
    if (!k.face) fail('invalid_argument', 'Face clocking is switched off.');
    if (!validDesc(b.descriptor)) return bad('The camera did not catch your face. Look straight at it.');
    const tol = Math.max(0.35, Math.min(0.6, +k.faceTol || 0.5)), mt = await matchFace(env, Float32Array.from(b.descriptor), tol);
    id = mt.ok ? mt.id : null;
    if (!id) return bad('Face not recognised. Try again, or use your PIN.');
  } else fail('invalid_argument', 'Unknown way to identify.');
  if (!id) return bad();
  const s = await getDoc(env, 'staff/' + id);
  if (!s) return bad();
  if (s.active === false) fail('permission_denied', 'This account is not active. See HR.');
  await clearThrottle(env, key);
  return { id, staff: s };
}

/* ---------- the punch ---------- */
async function punch(req, env, b) {
  const st = await stationFrom(req, env);
  if (!st) fail('permission_denied', 'This device is not set up as a clock station.');
  const cfg = await cfgOf(env);
  if (!['in', 'out', 'bstart', 'bend'].includes(b.action)) fail('invalid_argument', 'Choose what you want to do first.');
  const who = await identify(req, env, st, cfg, b), now = Date.now(), off = cfg.tzOffset;
  const ws = await getDoc(env, 'settings/wsch'), sdept = who.staff && who.staff.deptId ? await getDoc(env, 'departments/' + who.staff.deptId) : null;
  const td0 = localDate(now, off), rdoc = who.staff.deptId ? await getDoc(env, 'roster/' + who.staff.deptId + '_' + wsMonday(td0)) : null, rid = rdoc && rdoc.rows && rdoc.rows[who.id] ? rdoc.rows[who.id][wsDow(td0)] : '';
  const eff = wsEff(cfg, wsPattern(ws, who.staff, sdept, rid)); cfg.workHours = eff.workHours; cfg.breakAllow = eff.breakAllow; cfg.fixedOut = (r, bm) => wsProj(eff, r.i, bm, off);
  const today = localDate(now, off), months = [...new Set([today.slice(0, 7), localDate(now - 86400000, off).slice(0, 7)])], docs = {};
  for (const m of months) docs[m] = await getDoc(env, 'attendance/' + m + '_' + who.id);
  const recOf = (ds) => { const d = docs[ds.slice(0, 7)]; return (d && d.days && d.days[ds.slice(8)]) || null; };
  let res;
  try { res = applyPunch(recOf, b.action, now, { cfg, offsetMin: off, name: who.staff.name, station: st.name, method: b.method, breakType: b.kind, where: b.where, purpose: b.purpose }); }
  catch (e) { if (e && e.message) fail('invalid_argument', e.message); throw e; }
  const m = res.ds.slice(0, 7), dd = res.ds.slice(8), patch = { month: m, empId: who.id, n: who.staff.name, days: { [dd]: res.rec } };
  await patchOrInsert(env, 'attendance', m + '_' + who.id, patch, patch);
  const label = { in: 'Clock in', out: 'Clock out', bstart: 'Break out', bend: 'Break in' }[b.action];
  const ak = 't' + now + rnd(2), entry = { at: now, by: 'Clock station: ' + st.name, a: label, d: who.staff.name + ' · ' + res.text + ' · ' + b.method };
  await patchOrInsert(env, 'audit', today, { date: today, items: { [ak]: entry } }, { date: today, items: { [ak]: entry } });
  const stmts = [bump(env, 'attendance'), bump(env, 'audit')];
  if (cfg.kiosk.photo && typeof b.photo === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.photo) && b.photo.length < 70000) {
    stmts.push(putStmt(env, 'photos', who.id + '_' + now, { empId: who.id, n: who.staff.name, at: now, a: label, st: st.name, m: b.method, jpg: b.photo }), bump(env, 'photos'));
  }
  await env.DB.batch(stmts);
  env.DB.prepare('UPDATE docs SET data=json_patch(data,?) WHERE tn=? AND path=?').bind(JSON.stringify({ last: now }), env.T, 'stations/' + st.id).run().catch(() => {});
  return J({ ok: true, name: who.staff.name, action: b.action, text: res.text, detail: res.detail, at: now });
}

/* ---------- router for /api/kiosk/* ---------- */
async function requireSess(req, env, min = 1) {
  const who = await levelOf(env, await readSess(req, env));
  if (who.lvl < 1) fail('unauthenticated', 'Sign in first.');
  if (who.lvl < min) fail('permission_denied', 'Your role does not allow this.');
  return who;
}
const targetOf = (who, b) => { const t = b.staffId || who.id; if (!t) fail('invalid_argument', 'Choose an employee.'); if (t !== who.id && who.lvl < 3) fail('permission_denied', 'You can only change your own clock methods.'); return t; };
const meDoc = (d) => ({ hasFace: !!(d && d.face && d.face.t && d.face.t.length), faceAt: (d && d.face && d.face.at) || 0, hasPin: !!(d && d.pinKey), pinAt: (d && d.pinAt) || 0, qrVer: (d && d.qrVer) || 1, bio: ((d && d.creds) || []).map((c) => ({ id: c.id.slice(0, 10), n: c.n || '', at: c.at || 0 })) });

export async function kioskRoute(req, env, path, b) {
  const op = path.slice('/api/kiosk/'.length);
  if (op !== 'status') needMod(env, 'station');
  if (op.startsWith('face/')) needMod(env, 'face');
  if (op === 'status') {
    const st = await stationFrom(req, env), cfg = await cfgOf(env);
    return J({ off: !hasMod(env, 'station'), registered: !!st && hasMod(env, 'station'), name: st ? st.name : '', trusted: !!(st && st.trusted), kiosk: cfg.kiosk, org: cfg.org, now: Date.now() });
  }
  if (op === 'punch') return punch(req, env, b);
  if (op === 'bio/challenge') return J(await newChallenge(env, req));
  if (op === 'register') {
    const who = await requireSess(req, env, 3), name = String(b.name || '').trim().slice(0, 60) || 'Clock station', id = 's' + rnd(5);
    await env.DB.batch([putStmt(env, 'stations', id, { name, trusted: !!b.trusted, at: Date.now(), by: who.dev ? 'Developer' : (who.staff || {}).name || '' }), bump(env, 'stations')]);
    return J({ token: await stationToken(env, id), id, name });
  }
  if (op === 'unregister') {
    await requireSess(req, env, 3);
    if (!/^[a-z0-9]{3,20}$/.test(String(b.id || ''))) fail('invalid_argument', 'Bad station');
    await env.DB.batch([env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'stations/' + b.id), bump(env, 'stations')]); return J({ ok: true });
  }
  if (op === 'me') { const who = await requireSess(req, env); if (!who.id) return J({ hasPin: false, hasFace: false, bio: [], qrVer: 1 }); return J(meDoc(await getDoc(env, 'kiosk/' + who.id))); }
  if (op === 'setpin') {
    const who = await requireSess(req, env), id = targetOf(who, b);
    if (!(await getDoc(env, 'staff/' + id))) fail('invalid_argument', 'Unknown employee.');
    let pin = String(b.pin || '');
    if (b.generate) { for (let i = 0; i < 20; i++) { pin = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000)); const dupe = await env.DB.prepare("SELECT id FROM docs WHERE tn=? AND col='kiosk' AND json_extract(data,'$.pinKey')=?").bind(env.T, await tag(env, 'pin:' + pin)).first(); if (!dupe) break; } }
    if (!/^\d{6}$/.test(pin)) fail('invalid_argument', 'The PIN must be 6 digits.');
    if (/^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321') fail('invalid_argument', 'That PIN is too easy to guess.');
    const pinKey = await tag(env, 'pin:' + pin), dupe = await env.DB.prepare("SELECT id FROM docs WHERE tn=? AND col='kiosk' AND json_extract(data,'$.pinKey')=? AND id<>?").bind(env.T, pinKey, id).first();
    if (dupe) fail('invalid_argument', 'That PIN is already taken. Choose another.');
    await patchOrInsert(env, 'kiosk', id, { pinKey, pinAt: Date.now(), qrVer: 1 }, { pinKey, pinAt: Date.now() });
    await bump(env, 'kiosk').run();
    return J(b.generate ? { ok: true, pin } : { ok: true });
  }
  if (op === 'clearpin') {
    const who = await requireSess(req, env), id = targetOf(who, b);
    await env.DB.prepare('UPDATE docs SET data=json_remove(data,\'$.pinKey\',\'$.pinAt\') WHERE tn=? AND path=?').bind(env.T, 'kiosk/' + id).run(); await bump(env, 'kiosk').run(); return J({ ok: true });
  }
  if (op === 'badge') {
    const who = await requireSess(req, env), id = targetOf(who, b);
    if (!(await getDoc(env, 'staff/' + id))) fail('invalid_argument', 'Unknown employee.');
    let d = await getDoc(env, 'kiosk/' + id), ver = (d && d.qrVer) || 1;
    if (b.rotate) { ver++; await patchOrInsert(env, 'kiosk', id, { qrVer: ver }, { qrVer: ver }); await bump(env, 'kiosk').run(); }
    return J({ code: 'STK1.' + id + '.' + (await tag(env, 'qr:' + id + ':' + ver, 20)) });
  }
  if (op === 'face/enrol') {
    const who = await requireSess(req, env), id = targetOf(who, b), cfg = await cfgOf(env);
    if (!cfg.kiosk.face) fail('invalid_argument', 'Face clocking is switched off. An administrator turns it on under Clock stations.');
    if (b.consent !== true) fail('invalid_argument', 'Consent is needed before a face can be enrolled.');
    const s = await getDoc(env, 'staff/' + id); if (!s) fail('invalid_argument', 'Unknown employee.');
    const ds = b.descriptors;
    if (!Array.isArray(ds) || ds.length < 1 || ds.length > 5 || !ds.every(validDesc)) fail('invalid_argument', 'The face samples were not usable. Try again in good light.');
    const fs = ds.map((a) => Float32Array.from(a));
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) if (dist(fs[i], fs[j]) > 0.5) fail('invalid_argument', 'The samples do not look like the same person. Make sure only one face is in view, then try again.');
    for (const f of fs) { const o = await matchFace(env, f, 0.45, id); if (o.id && o.d <= 0.45) fail('invalid_argument', 'This face is already enrolled for another employee. Check the person and try again.'); }
    const face = { t: ds.map(packDesc), at: Date.now(), by: who.dev ? 'Developer' : (who.staff || {}).name || '', consent: true };
    await patchOrInsert(env, 'kiosk', id, { qrVer: 1, face }, { face });
    await bump(env, 'kiosk').run();
    return J({ ok: true });
  }
  if (op === 'face/remove') {
    const who = await requireSess(req, env), id = targetOf(who, b);
    await env.DB.prepare("UPDATE docs SET data=json_remove(data,'$.face'), ver=ver+1 WHERE tn=? AND path=?").bind(env.T, 'kiosk/' + id).run();
    await bump(env, 'kiosk').run(); return J({ ok: true });
  }
  if (op === 'bio/register-begin') {
    const who = await requireSess(req, env); if (!who.id) fail('invalid_argument', 'Sign in as an employee to add a fingerprint or face.');
    const d = await getDoc(env, 'kiosk/' + who.id); if (((d && d.creds) || []).length >= 5) fail('invalid_argument', 'You already have 5 devices. Remove one first.');
    return J({ ...(await newChallenge(env, req)), user: { id: b64u(enc.encode(who.id)), name: who.staff.username || who.staff.code || who.id, displayName: who.staff.name }, exclude: ((d && d.creds) || []).map((c) => c.id) });
  }
  if (op === 'bio/register-finish') {
    const who = await requireSess(req, env); if (!who.id) fail('invalid_argument', 'Sign in as an employee.');
    const a = b.attestation || {}, cd = clientData(a, 'webauthn.create', req);
    await useChallenge(env, new TextDecoder().decode(bytes(cd.challenge)));
    if (!/^[A-Za-z0-9_-]{16,1400}$/.test(a.id || '') || !a.publicKey || ![-7, -257].includes(a.alg)) fail('invalid_argument', 'This device does not support fingerprint or face sign-in here.');
    await crypto.subtle.importKey('spki', bytes(a.publicKey), a.alg === -7 ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']).catch(() => fail('invalid_argument', 'Unsupported key.'));
    const d = (await getDoc(env, 'kiosk/' + who.id)) || { qrVer: 1 }; d.creds = (d.creds || []).filter((c) => c.id !== a.id);
    d.creds.push({ id: a.id, pk: a.publicKey, alg: a.alg, n: String(b.label || 'This device').slice(0, 40), at: Date.now(), ctr: 0 });
    await env.DB.batch([putStmt(env, 'kiosk', who.id, d), bump(env, 'kiosk')]); return J({ ok: true });
  }
  if (op === 'bio/remove') {
    const who = await requireSess(req, env), id = targetOf(who, b), d = await getDoc(env, 'kiosk/' + id);
    if (d) { d.creds = (d.creds || []).filter((c) => c.id.slice(0, 10) !== b.credId && b.credId !== 'all' ? true : false); await env.DB.batch([putStmt(env, 'kiosk', id, d), bump(env, 'kiosk')]); }
    return J({ ok: true });
  }
  fail('not_found', 'Unknown request');
}
