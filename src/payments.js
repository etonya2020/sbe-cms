// Money in and out through Safaricom Daraja and the banks (KCB, Co-operative Bank, any bank that can send a notification or a statement).
// What is automatic and what is not:
//  - Paybill/till money IN: Safaricom calls our confirmation link; matched by account number or phone, otherwise queued for the treasurer (chama.js).
//  - Bank money IN: a bank may call /api/chama/bank/<tenant>/<key>. Each notice is kept as it came. By default it is queued for the treasurer; the owner may switch on automatic crediting, and
//    such credits stay marked "unverified" until the bank statement is imported and shows the same reference. The statement import is the authority: it never credits twice.
//  - Money OUT (B2C): only for a payout the treasurer already has waiting, within a per-payment and a per-day limit, one attempt at a time. An attempt whose answer is lost is "unknown" and
//    is never retried automatically: the treasurer checks the M-Pesa statement and then records it as paid or failed.
// Secrets live only in Cloudflare secrets: MPESA_CONSUMER_KEY/SECRET, MPESA_ENV, MPESA_INITIATOR, MPESA_INITIATOR_PASSWORD, MPESA_CERT_PEM (or MPESA_SECURITY_CREDENTIAL), MPESA_B2C_SHORTCODE, MPESA_SHORTCODE.
import { J, fail, hasMod, bump } from './lib.js';
import { CM, chamaSync } from './chama.js';
import { sendSms } from './sms.js';
import { getDoc } from './lib.js';
import { standing, r2 as cr2 } from './chcalc.js';
const darajaToken = (e) => CM.darajaToken(e);

const bad = (m) => fail('invalid_argument', m);
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
const r2 = (x) => Math.round(x * 100) / 100;
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const phone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1); else if (/^[17]\d{8}$/.test(d)) d = '254' + d; return /^254[17]\d{8}$/.test(d) ? d : ''; };
const PC = 'pcfg';
export const PDEF = { b2cMax: 0, b2cDay: 0, bankAuto: false, bankIps: [] };

/* ---------- RSA PKCS#1 v1.5 (Safaricom wants the initiator password encrypted with their certificate; WebCrypto cannot do that padding) ---------- */
function derAt(b, p) { let t = b[p], l = b[p + 1], s = p + 2; if (l & 0x80) { const n = l & 0x7f; l = 0; for (let i = 0; i < n; i++) l = l * 256 + b[s + i]; s += n; } return { tag: t, s, e: s + l }; }
function kids(b, p) { const o = derAt(b, p), out = []; let q = o.s; while (q < o.e) { const k = derAt(b, q); out.push({ p: q, ...k }); q = k.e; } return out; }
export function pubFromPem(pem) {
  const m = String(pem || '').match(/-----BEGIN ([A-Z ]+)-----([\s\S]+?)-----END/); if (!m) throw new Error('The certificate is not in PEM form.');
  const b = Uint8Array.from(atob(m[2].replace(/\s+/g, '')), (c) => c.charCodeAt(0)); let spki;
  const top = kids(b, 0);
  if (/CERTIFICATE/.test(m[1])) { const tbs = kids(b, top[0].p); let i = tbs[0].tag === 0xa0 ? 1 : 0; spki = tbs[i + 5]; } // serial, sigalg, issuer, validity, subject, then the key
  else spki = { p: 0 };
  const parts = kids(b, spki.p), bits = parts[1], inner = bits.s + 1, rsa = kids(b, inner), big = (k) => { let v = 0n; for (let i = k.s; i < k.e; i++) v = (v << 8n) | BigInt(b[i]); return v; };
  const n = big(rsa[0]), e = big(rsa[1]); if (n < 1n << 1000n) throw new Error('That is not an RSA key.'); return { n, e, k: Math.ceil(n.toString(16).length / 2) };
}
const modPow = (b, e, m) => { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; };
export function rsaEncrypt(pem, text) {
  const { n, e, k } = pubFromPem(pem), msg = new TextEncoder().encode(text); if (msg.length > k - 11) throw new Error('The password is too long.');
  const em = new Uint8Array(k); em[1] = 2; const ps = crypto.getRandomValues(new Uint8Array(k - 3 - msg.length)); for (let i = 0; i < ps.length; i++) { while (ps[i] === 0) ps[i] = crypto.getRandomValues(new Uint8Array(1))[0]; em[2 + i] = ps[i]; }
  em[2 + ps.length] = 0; em.set(msg, 3 + ps.length); let v = 0n; for (const x of em) v = (v << 8n) | BigInt(x);
  let c = modPow(v, e, n).toString(16); c = c.padStart(k * 2, '0'); const out = new Uint8Array(k); for (let i = 0; i < k; i++) out[i] = parseInt(c.substr(i * 2, 2), 16);
  let s = ''; out.forEach((x) => (s += String.fromCharCode(x))); return btoa(s);
}
const secCred = (env) => { if (env.MPESA_SECURITY_CREDENTIAL) return env.MPESA_SECURITY_CREDENTIAL; if (!env.MPESA_CERT_PEM || !env.MPESA_INITIATOR_PASSWORD) bad('Payouts are not set up: the provider must add MPESA_INITIATOR_PASSWORD and MPESA_CERT_PEM (or MPESA_SECURITY_CREDENTIAL) as Cloudflare secrets.'); try { return rsaEncrypt(env.MPESA_CERT_PEM, env.MPESA_INITIATOR_PASSWORD); } catch (e) { bad('The M-Pesa certificate could not be read: ' + e.message); } };
const ready = (env) => !!(env.MPESA_CONSUMER_KEY && env.MPESA_CONSUMER_SECRET && env.MPESA_INITIATOR && (env.MPESA_SECURITY_CREDENTIAL || (env.MPESA_CERT_PEM && env.MPESA_INITIATOR_PASSWORD)));
const pcfg = async (env) => ({ ...PDEF, ...((await CM.get(env, PC)) || {}) });
const need = (ok, m) => { if (!ok) fail('permission_denied', m); };

/* ---------- reading what a bank sends ---------- */
const flat = (o, out = {}, d = 0) => { if (o && typeof o === 'object' && d < 4) for (const [k, v] of Object.entries(o)) { if (v && typeof v === 'object') flat(v, out, d + 1); else if (!(k.toLowerCase().replace(/[^a-z0-9]/g, '') in out)) out[k.toLowerCase().replace(/[^a-z0-9]/g, '')] = v; } return out; };
const pick = (f, names) => { for (const n of names) if (f[n] != null && f[n] !== '') return f[n]; return ''; };
export function parseBank(body) {
  const f = flat(body), kcb = 'transactionreference' in f || 'customerreference' in f;
  const ref = norm(pick(f, ['transactionreference', 'transactionid', 'transid', 'txnid', 'reference', 'referenceno', 'refno', 'bankreference', 'receiptno', 'requestid', 'messageid']));
  const amt = r2(Number(String(pick(f, ['transactionamount', 'amount', 'creditamount', 'amt', 'paidamount', 'transamount'])).replace(/,/g, '')));
  const dir = String(pick(f, ['creditdebit', 'crdr', 'drcr', 'transactiontype', 'type', 'direction'])).toLowerCase(), debit = /^(dr|debit|d)$|debit|withdraw/.test(dir) && !/credit/.test(dir);
  const acct = str(pick(f, ['customerreference', 'billrefnumber', 'accountreference', 'accountnumber', 'accountno', 'account', 'payerreference', 'depositorreference']), 40);
  return { kcb, ref, amt, debit, acct, name: str(pick(f, ['customername', 'sendername', 'payername', 'depositorname', 'name']), 60), phone: phone(pick(f, ['customermobilenumber', 'msisdn', 'phone', 'phonenumber', 'mobile'])), narr: str(pick(f, ['narration', 'description', 'remarks', 'details', 'narrative']), 120), day: String(pick(f, ['timestamp', 'transactiondate', 'valuedate', 'date', 'postingdate'])).slice(0, 10) };
}
function findMember(c, o) { // account reference first, then a member number inside the narration, then the phone
  const act = (c.mem || []).filter((x) => x.status === 'active'), tries = [o.acct, ...String(o.narr || '').split(/[\s,;:/]+/)].map(norm).filter((x) => x.length >= 2);
  for (const t of tries) { const m = act.filter((x) => norm(x.no) === t || (/^\d{1,6}$/.test(t) && (norm(x.no) === 'M' + t.padStart(3, '0') || norm(x.no).replace(/^[A-Z]+/, '').replace(/^0+/, '') === t.replace(/^0+/, '') && norm(x.no).replace(/\d+$/, '') !== ''))); if (m.length === 1) return m[0]; }
  if (o.phone) { const m = act.filter((x) => x.phone === o.phone); if (m.length === 1) return m[0]; } return null;
}
const dayOf = (d, asat) => (CM.DAY.test(d) && d <= asat ? d : asat);
async function creditBank(env, o, src, auto) { // one bank credit: returns 'posted' | 'queued' | 'dup'
  const cfg = await CM.cfgOf(env), c = await CM.load(env), asat = await CM.today(env), day = dayOf(o.day, asat), code = o.ref;
  if (await env.DB.prepare('SELECT 1 x FROM docs WHERE tn=? AND path=?').bind(env.T, 'cm/rf_bank_' + code).first()) return 'dup';
  const m = auto ? findMember(c, o) : null, bk = { t: 'bk', ref: code, amt: o.amt, day, src, status: src === 'stmt' ? 'verified' : 'unverified', acct: o.acct, name: o.name, narr: o.narr, at: Date.now() };
  if (m) { try { await CM.receive(env, c, cfg, { mem: m.id, amt: o.amt, via: 'bank', ref: code, day, src: 'bank', byName: src === 'stmt' ? 'Bank statement' : 'Bank notice', note: str(o.narr || o.acct, 100), after: [CM.insStmt(env, 'bk_' + code, { ...bk, mem: m.id })] }, { id: '', staff: { name: 'Bank' } }); return 'posted'; } catch (e) { /* queue it instead */ } }
  try { await env.DB.batch([CM.insStmt(env, 'rf_bank_' + code, { t: 'rf', u: 1 }), CM.insStmt(env, 'u_' + code, { t: 'u', via: 'bank', code, amt: o.amt, name: o.name, acct: o.acct, phone: o.phone || '', day, at: Date.now(), status: 'open', note: o.narr }), CM.insStmt(env, 'bk_' + code, { ...bk, queued: 1 }), bump(env, 'cm')]); } catch (e) { return 'dup'; } return 'queued';
}
/* ---------- bank statement (CSV text) ---------- */
function csv(text) { const rows = []; let row = [], cur = '', q = false; text = String(text || '').replace(/^﻿/, ''); for (let i = 0; i < text.length; i++) { const ch = text[i]; if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (ch !== '\r') cur += ch; } if (cur || row.length) { row.push(cur); rows.push(row); } return rows.filter((r) => r.some((x) => String(x).trim())); }
const toDay = (s) => { s = String(s || '').trim(); let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/); if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'); m = s.match(/^(\d{1,2})[-/ ](\d{1,2})[-/ ](\d{4})/); if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); return ''; };
export function parseStatement(text) {
  const rows = csv(text), H = (r) => r.map((x) => String(x).toLowerCase().replace(/[^a-z]/g, '')); let hi = rows.findIndex((r) => { const h = H(r); return h.some((x) => /^(date|transactiondate|postingdate|valuedate|txndate)$/.test(x)) && h.some((x) => /credit|amount|deposit|paidin|moneyin/.test(x)); });
  if (hi < 0) bad('Could not find the heading row. The statement needs at least a date column and a credit or amount column.');
  const h = H(rows[hi]), col = (re) => h.findIndex((x) => re.test(x)), cd = col(/^(date|transactiondate|postingdate|valuedate|txndate)$/), cc = col(/^(credit|credits|creditamount|deposit|deposits|paidin|moneyin)$/), cdb = col(/^(debit|debits|debitamount|withdrawal|withdrawals|paidout|moneyout)$/), ca = col(/^(amount|transactionamount)$/), cr = col(/(reference|ref|receipt|txnid|transactionid|chequeno)/), cn = col(/(narration|description|details|particulars|remarks)/), cdr = col(/^(drcr|crdr|creditdebit|type)$/);
  const out = []; let debits = 0; const num = (v) => r2(Number(String(v == null ? '' : v).replace(/[,\s]/g, '')) || 0);
  rows.slice(hi + 1).forEach((r, i) => { const day = toDay(r[cd]); if (!day) return; let amt = 0, deb = 0; if (cc >= 0) { amt = num(r[cc]); deb = cdb >= 0 ? num(r[cdb]) : 0; } else { const a = num(r[ca]), t = cdr >= 0 ? String(r[cdr]).toLowerCase() : ''; if (/dr|debit/.test(t) || a < 0) deb = Math.abs(a); else amt = a; }
    if (deb > 0 && !(amt > 0)) { debits++; return; } if (!(amt > 0)) return; const narr = str(r[cn], 120); let ref = norm(r[cr]); if (ref.length < 6) ref = 'S' + norm(day + '-' + amt + '-' + narr).slice(0, 24) + 'N' + i;
    out.push({ ref, amt, day, narr, acct: '', phone: '', name: '' }); });
  return { rows: out, debits };
}
async function stmtImport(env, b, w) {
  need(CM.isOfficer(w), 'Only the treasurer imports the bank statement.'); const p = parseStatement(b.csv), cap = 2000; if (p.rows.length > cap) bad('At most ' + cap + ' lines at a time. Split the statement by month.'); if (!p.rows.length) bad('No money-in lines were found in the file.');
  const res = { posted: 0, queued: 0, verified: 0, already: 0, debits: p.debits, lines: p.rows.length }, mkt = await CM.all(env, 'bk');
  for (const o of p.rows) {
    const old = mkt.find((x) => x.ref === o.ref);
    if (old) { if (old.status !== 'verified') { await env.DB.batch([CM.put(env, old.id, { ...old, status: 'verified', verifiedAt: Date.now(), verifiedBy: CM.nameOf(w) }), bump(env, 'cm')]); res.verified++; } else res.already++; continue; }
    const r = await creditBank(env, o, 'stmt', true); if (r === 'dup') res.already++; else res[r]++;
  }
  await chamaSync(env); return { ok: true, ...res };
}
/* ---------- webhooks ---------- */
export async function payHook(env, kind, token, sub, body, req) {
  if (!hasMod(env, 'chama')) return J({ ResultCode: 1, ResultDesc: 'Not available' }, 403);
  const cfg = await CM.cfgOf(env), a = String(cfg.c2bToken || ''), t = String(token || ''); let diff = a.length !== t.length || !a; for (let i = 0; i < t.length && i < a.length; i++) diff = diff || a.charCodeAt(i) !== t.charCodeAt(i); if (diff) return J({ ResultCode: 1, ResultDesc: 'Denied' }, 403);
  const pc = await pcfg(env);
  if (kind === 'bank') {
    const ip = req && req.headers ? req.headers.get('cf-connecting-ip') || '' : ''; if (pc.bankIps.length && !pc.bankIps.includes(ip)) return J({ status: 'denied' }, 403);
    const o = parseBank(body || {}); await env.DB.batch([CM.insStmt(env, 'bkl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), { t: 'bkl', at: Date.now(), ip, raw: JSON.stringify(body || {}).slice(0, 3000) })]).catch(() => 0);
    const ack = o.kcb ? { transactionID: o.ref, statusCode: 0, statusMessage: 'Notification received' } : { status: 'received', reference: o.ref };
    if (o.debit || !(o.amt > 0) || o.ref.length < 6) return J(o.kcb ? { ...ack, statusMessage: 'Ignored' } : { ...ack, status: 'ignored' }); await creditBank(env, o, 'hook', pc.bankAuto === true); await chamaSync(env); return J(ack);
  }
  const R = (body && body.Result) || {};
  if (kind === 'b2c') { await b2cResult(env, sub, R); return J({ ResultCode: 0, ResultDesc: 'Accepted' }); }
  if (kind === 'bal') { await balResult(env, sub, R); return J({ ResultCode: 0, ResultDesc: 'Accepted' }); }
  return J({ ResultCode: 1, ResultDesc: 'Unknown' }, 404);
}
/* ---------- payouts (B2C) ---------- */
async function b2cStart(env, b, w, origin) {
  need(CM.isOfficer(w), 'Only the treasurer sends payouts.'); if (!ready(env)) bad('Payouts by M-Pesa are not set up. The provider must add the initiator name, password and certificate as Cloudflare secrets.');
  const shortcode = env.MPESA_B2C_SHORTCODE || env.MPESA_SHORTCODE; if (!shortcode) bad('The payout shortcode is not set (MPESA_B2C_SHORTCODE).');
  const x = await CM.get(env, str(b.id, 40)); if (!x || x.t !== 'w' || x.status !== 'pending') bad('This payout is not waiting.'); if (x.mp && x.mp.st && x.mp.st !== 'fail') bad('A payment was already sent for this payout (' + x.mp.st + '). Do not send it again; check its status.');
  const pc = await pcfg(env); if (!(pc.b2cMax > 0)) bad('Set the largest single M-Pesa payout in Payments setup first.'); if (x.amt > pc.b2cMax + 0.004) bad('This payout is above your limit of KES ' + pc.b2cMax + ' for one M-Pesa payment. Pay it another way or raise the limit.');
  const asat = await CM.today(env), day = (await CM.all(env, 'w')).filter((y) => y.mp && ['sent', 'ok', 'unknown'].includes(y.mp.st) && y.mp.day === asat).reduce((s, y) => s + y.amt, 0); if (pc.b2cDay > 0 && day + x.amt > pc.b2cDay + 0.004) bad('Today’s M-Pesa payouts would pass your daily limit of KES ' + pc.b2cDay + ' (already sent ' + r2(day) + ').');
  const m = await CM.get(env, x.mem), ph = phone(b.phone || (m && m.phone) || (x.to && x.to.phone)); if (!ph) bad('The member has no valid M-Pesa phone number.'); const cfg = await CM.cfgOf(env); if (!cfg.c2bToken) bad('Create the payment link key in Setup first.');
  const oc = 'SBE' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase(), cred = secCred(env), amt = Math.round(x.amt);
  if (Math.abs(amt - x.amt) > 0.004) bad('M-Pesa pays whole shillings. Adjust the payout amount first.');
  try { await env.DB.batch([CM.insStmt(env, 'mpb_' + x.id + '_' + (x.mp ? 'r' + x.mp.n : '0'), { t: 'mpb' }), CM.put(env, x.id, { ...x, mp: { st: 'sending', oc, day: asat, at: Date.now(), by: CM.nameOf(w), ph, n: ((x.mp && x.mp.n) || 0) + 1 } })]); } catch (e) { bad('A payment for this payout is already being sent.'); }
  const base = origin + '/api/chama/b2c/' + env.T + '/' + cfg.c2bToken; let st = 'unknown', note = '';
  try {
    const { base: api, token } = await darajaToken(env), r = await fetch(api + '/mpesa/b2c/v1/paymentrequest', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ OriginatorConversationID: oc, InitiatorName: env.MPESA_INITIATOR, SecurityCredential: cred, CommandID: 'BusinessPayment', Amount: amt, PartyA: shortcode, PartyB: ph, Remarks: str(x.label || 'Payout', 90), QueueTimeOutURL: base + '/timeout', ResultURL: base + '/result', Occasion: x.memNo || '' }) });
    const j = await r.json().catch(() => ({})); if (r.ok && String(j.ResponseCode) === '0') st = 'sent'; else if (r.status >= 400 && r.status < 500) { st = 'fail'; note = str(j.errorMessage || j.ResponseDescription || r.status, 160); }
  } catch (e) { st = 'unknown'; }
  const cur = await CM.get(env, x.id), nx = { ...cur, mp: { ...cur.mp, st, why: note } }, stm = [CM.put(env, x.id, nx)]; if (st === 'fail') stm.push(env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'cm/mpb_' + x.id + '_' + (x.mp ? 'r' + x.mp.n : '0')));
  await env.DB.batch(stm); if (st === 'fail') bad('M-Pesa refused the payment: ' + note); if (st === 'unknown') return { ok: true, status: 'unknown', note: 'We could not confirm that M-Pesa received it. Do not send it again. Check the M-Pesa statement, then use “Mark as paid” or “It failed”.' };
  return { ok: true, status: 'sent', note: 'Sent to M-Pesa. It is recorded as paid automatically when Safaricom confirms.' };
}
async function b2cResult(env, sub, R) {
  const oc = str(R.OriginatorConversationID, 80), list = (await CM.all(env, 'w')).filter((y) => y.mp && y.mp.oc === oc), x = list[0]; if (!x || ['ok'].includes(x.mp.st)) return;
  if (sub === 'timeout') { await env.DB.batch([CM.put(env, x.id, { ...x, mp: { ...x.mp, st: 'unknown', why: 'Safaricom timed out' } })]); return; }
  const params = (R.ResultParameters && R.ResultParameters.ResultParameter) || [], val = (k) => (params.find((p) => p.Key === k) || {}).Value, code = norm(R.TransactionID || val('TransactionID'));
  if (Number(R.ResultCode) === 0 && code.length >= 6) { try { await env.DB.batch([CM.insStmt(env, 'rf_out_mpesa_' + code, { t: 'rf', w: x.id }), CM.put(env, x.id, { ...x, status: 'paid', via: 'mpesa', ref: code, paidDay: await CM.today(env), paidBy: 'M-Pesa (automatic)', mp: { ...x.mp, st: 'ok', code, at2: Date.now() } }), bump(env, 'cm')]); } catch (e) { await env.DB.batch([CM.put(env, x.id, { ...x, mp: { ...x.mp, st: 'unknown', why: 'Paid with code ' + code + ' but could not be recorded' } })]); } await chamaSync(env); return; }
  await env.DB.batch([CM.put(env, x.id, { ...x, mp: { ...x.mp, st: 'fail', why: str(R.ResultDesc, 160) } }), env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'cm/mpb_' + x.id + '_' + (x.mp.n > 1 ? 'r' + (x.mp.n - 1) : '0'))]);
}
async function b2cResolve(env, b, w) {
  need(CM.isOfficer(w), 'Only the treasurer does this.'); const x = await CM.get(env, str(b.id, 40)); if (!x || x.t !== 'w' || !x.mp || !['unknown', 'sent'].includes(x.mp.st)) bad('Nothing to settle for this payout.');
  if (b.outcome === 'failed') { await env.DB.batch([CM.put(env, x.id, { ...x, mp: { ...x.mp, st: 'fail', why: 'Marked as failed by ' + CM.nameOf(w) + ' after checking the statement' } }), env.DB.prepare('DELETE FROM docs WHERE tn=? AND path=?').bind(env.T, 'cm/mpb_' + x.id + '_' + (x.mp.n > 1 ? 'r' + (x.mp.n - 1) : '0'))]); return { ok: true }; }
  const ref = norm(b.ref); if (ref.length < 6) bad('Type the M-Pesa transaction code from the statement.');
  try { await env.DB.batch([CM.insStmt(env, 'rf_out_mpesa_' + ref, { t: 'rf', w: x.id }), CM.put(env, x.id, { ...x, status: 'paid', via: 'mpesa', ref, paidDay: await CM.today(env), paidBy: CM.nameOf(w), mp: { ...x.mp, st: 'ok', code: ref } })]); } catch (e) { bad('That code is already used for another payout.'); } await chamaSync(env); return { ok: true };
}
/* ---------- registering the paybill/till link, and the balance ---------- */
async function c2bRegister(env, b, w, origin) {
  need(CM.isOfficer(w), 'Only the treasurer does this.'); if (!(env.MPESA_CONSUMER_KEY && env.MPESA_CONSUMER_SECRET)) bad('The M-Pesa keys are not set. The provider must add them as Cloudflare secrets.'); const sc = str(env.MPESA_SHORTCODE || b.shortcode, 10); if (!/^\d{5,7}$/.test(sc)) bad('The paybill or till number is not set (MPESA_SHORTCODE).');
  const cfg = await CM.cfgOf(env); if (!cfg.c2bToken) bad('Create the payment link key in Setup first.'); const u = origin + '/api/chama/c2b/' + env.T + '/' + cfg.c2bToken;
  const { base, token } = await darajaToken(env), r = await fetch(base + '/mpesa/c2b/v2/registerurl', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ ShortCode: sc, ResponseType: 'Completed', ConfirmationURL: u + '/confirmation', ValidationURL: u + '/validation' }) });
  const j = await r.json().catch(() => ({})); if (!r.ok || (j.ResponseCode != null && String(j.ResponseCode) !== '0' && !/success/i.test(String(j.ResponseDescription || '')))) bad('Safaricom did not register the link: ' + str(j.errorMessage || j.ResponseDescription || r.status, 160)); return { ok: true, note: 'The link is registered. Payments to ' + sc + ' now arrive here. A paybill matches by account number; a till matches by the phone number.' };
}
async function balStart(env, w, origin) {
  need(CM.isOfficer(w), 'Only the treasurer does this.'); if (!ready(env)) bad('Not set up: the initiator name, password and certificate are needed.'); const sc = env.MPESA_B2C_SHORTCODE || env.MPESA_SHORTCODE; if (!sc) bad('No shortcode is set.'); const cfg = await CM.cfgOf(env); if (!cfg.c2bToken) bad('Create the payment link key in Setup first.');
  const base0 = origin + '/api/chama/bal/' + env.T + '/' + cfg.c2bToken, { base, token } = await darajaToken(env), id = 'balq';
  const r = await fetch(base + '/mpesa/accountbalance/v1/query', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ Initiator: env.MPESA_INITIATOR, SecurityCredential: secCred(env), CommandID: 'AccountBalance', PartyA: sc, IdentifierType: '4', Remarks: 'Balance', QueueTimeOutURL: base0 + '/timeout', ResultURL: base0 + '/result' }) });
  const j = await r.json().catch(() => ({})); if (!r.ok || String(j.ResponseCode) !== '0') bad('Safaricom did not accept the request: ' + str(j.errorMessage || j.ResponseDescription || r.status, 160));
  await env.DB.batch([CM.put(env, id, { ...((await CM.get(env, id)) || {}), t: 'balq', asked: Date.now(), askedBy: CM.nameOf(w) })]); return { ok: true, note: 'Asked. The answer arrives in a few seconds. Open this screen again.' };
}
async function balResult(env, sub, R) {
  if (sub === 'timeout') return; const params = (R.ResultParameters && R.ResultParameters.ResultParameter) || [], raw = String((params.find((p) => p.Key === 'AccountBalance') || {}).Value || ''); if (!raw) return;
  const accts = raw.split('&').map((s) => s.split('|')).filter((a) => a.length >= 3).map((a) => ({ name: a[0], cur: a[1], bal: r2(Number(a[2]) || 0), avail: r2(Number(a[3]) || 0) }));
  await env.DB.batch([CM.put(env, 'balq', { t: 'balq', ...((await CM.get(env, 'balq')) || {}), accts, at: Date.now() })]);
}
/* ---------- reminders, receipts by SMS, and the backup warning ---------- */
const kes = (n) => 'KES ' + Number(n).toLocaleString('en-KE', { maximumFractionDigits: 2 });
async function remind(env, b, w) { // overdue loan instalments; b.send === true sends, otherwise it only lists who would get one
  need(CM.isOfficer(w), 'Only the treasurer sends reminders.'); const cfg = await CM.cfgOf(env), c = await CM.load(env), asat = await CM.today(env), org = (await getDoc(env, 'settings/main') || {}).orgName || cfg.name || 'Your chama';
  const rows = []; for (const l of c.loans.filter(CM.isOpen)) { const s = CM.loanStand(c, l, asat, cfg); if (!s || !(s.dueNow > 0.004)) continue; const m = c.by[l.mem]; if (!m || m.status !== 'active') continue; rows.push({ mem: m.id, no: m.no, name: m.name, phone: phone(m.phone), owe: s.dueNow, days: s.daysLate }); }
  const pc = rows.reduce((a, r) => { const x = a.find((y) => y.mem === r.mem); if (x) x.owe = cr2(x.owe + r.owe); else a.push({ ...r }); return a; }, []), msg = (r) => 'Dear ' + r.name.split(' ')[0] + ', your loan payment of ' + kes(r.owe) + ' with ' + org + ' is overdue by ' + r.days + ' days. Please pay' + (cfg.shortcode ? ' to paybill ' + cfg.shortcode + ' account ' + r.no : '') + '. Thank you.';
  if (b.send !== true) return { ok: true, list: pc.map((r) => ({ ...r, text: msg(r) })), note: 'Nobody has been sent a message yet.' };
  const sentKey = 'rmd_' + asat; const done = (await CM.get(env, sentKey)) || { t: 'rmd', mems: [] }, todo = pc.filter((r) => r.phone && !done.mems.includes(r.mem)); let sent = 0, failed = 0, err = '';
  for (const r of todo) { const x = await sendSms(env, [r.phone], msg(r)); if (x.ok) { sent++; done.mems.push(r.mem); } else { failed++; err = x.err || err; if (/not set up/.test(err)) break; } }
  await env.DB.batch([CM.put(env, sentKey, { ...done, t: 'rmd' }), bump(env, 'cm')]); return { ok: true, sent, failed, skipped: pc.length - todo.length, err, note: 'A member is sent at most one reminder a day.' };
}
async function receiptSms(env, b, w) {
  need(CM.isOfficer(w), 'Only the treasurer sends receipts.'); const p = await CM.get(env, str(b.id, 40)); if (!p || p.t !== 'p') fail('not_found', 'Receipt not found.'); const m = await CM.get(env, p.mem), ph = phone(m && m.phone); if (!ph) bad('This member has no valid phone number.');
  const cfg = await CM.cfgOf(env), org = (await getDoc(env, 'settings/main') || {}).orgName || cfg.name || 'Your chama', x = await sendSms(env, [ph], 'Received ' + kes(p.amt) + ' from ' + p.memName + ' on ' + p.day + '. Receipt ' + p.no + '. Thank you. ' + org); if (!x.ok) bad(x.err || 'The message was not sent.'); return { ok: true };
}
async function health(env) { // lets the screen warn when no backup has been taken for a while
  const d = (await getDoc(env, 'settings/datalog')) || { list: [] }, last = (d.list || []).find((x) => x.what === 'backup'); return { lastBackup: last ? last.at : 0, days: last ? Math.floor((Date.now() - last.at) / 86400000) : null };
}
/* ---------- route ---------- */
export async function payRoute(req, env, path, b, who) {
  if (!who || who.lvl < 1) fail('unauthenticated', 'Sign in first.'); const act = path.replace(/^\/api\/pay\//, ''), origin = new URL(req.url).origin;
  if (act === 'health') need(who.lvl >= 3 || CM.isOfficer(who), 'Not allowed.'); else if (!['cfg-get', 'bank-list', 'bal-last', 'out-list', 'wait'].includes(act)) need(CM.isOfficer(who), 'Only the treasurer does this.'); else need(CM.isOfficer(who) || CM.isCommittee(who) || who.lvl >= 3, 'Not allowed.');
  switch (act) {
    case 'cfg-get': { const pc = await pcfg(env); return J({ cfg: pc, ready: { out: ready(env), cert: !!(env.MPESA_CERT_PEM || env.MPESA_SECURITY_CREDENTIAL), keys: !!(env.MPESA_CONSUMER_KEY && env.MPESA_CONSUMER_SECRET), shortcode: !!(env.MPESA_B2C_SHORTCODE || env.MPESA_SHORTCODE), env: env.MPESA_ENV === 'production' ? 'live' : 'sandbox' }, bankUrl: (await CM.cfgOf(env)).c2bToken ? origin + '/api/chama/bank/' + env.T + '/' + (await CM.cfgOf(env)).c2bToken : '' }); }
    case 'cfg-save': { const d = b.data || {}, n = { b2cMax: Math.max(0, Math.min(250000, Math.floor(Number(d.b2cMax) || 0))), b2cDay: Math.max(0, Math.min(5000000, Math.floor(Number(d.b2cDay) || 0))), bankAuto: d.bankAuto === true, bankIps: (Array.isArray(d.bankIps) ? d.bankIps : String(d.bankIps || '').split(/[\s,]+/)).map((x) => str(x, 45)).filter((x) => /^[0-9a-fA-F:.]+$/.test(x)).slice(0, 20) }; await env.DB.batch([CM.put(env, PC, { t: 'pcfg', ...n })]); return J({ ok: true }); }
    case 'b2c': return J(await b2cStart(env, b, who, origin));
    case 'b2c-resolve': return J(await b2cResolve(env, b, who));
    case 'c2b-register': return J(await c2bRegister(env, b, who, origin));
    case 'bal': return J(await balStart(env, who, origin));
    case 'bal-last': return J({ bal: (await CM.get(env, 'balq')) || null });
    case 'bank-list': { const l = (await CM.all(env, 'bk')).sort((a, x) => (x.at || 0) - (a.at || 0)).slice(0, 300); return J({ list: l, unverified: l.filter((x) => x.status === 'unverified').length }); }
    case 'out-list': { const l = (await CM.all(env, 'w')).filter((y) => y.mp).sort((a, x) => (x.at || 0) - (a.at || 0)).slice(0, 200); return J({ list: l }); }
    case 'wait': { const l = (await CM.all(env, 'w')).filter((y) => y.status === 'pending' && (!y.mp || y.mp.st === 'fail')).sort((a, x) => (x.at || 0) - (a.at || 0)).slice(0, 200); return J({ list: l }); }
    case 'remind': return J(await remind(env, b, who));
    case 'receipt-sms': return J(await receiptSms(env, b, who));
    case 'health': return J(await health(env));
    case 'stmt-import': return J(await stmtImport(env, b, who));
    default: fail('not_found', 'Unknown action.');
  }
}
