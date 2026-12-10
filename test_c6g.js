/* C6g offline test (D-181): every code or credit problem opens a dialog (no loose line under the form), the balance refreshes when the app comes back, and the admin can REPLACE a lost code
 * (a new code gets what is left, the old one stops) and DELETE a revoked paid code. Real creditsui.js with a fake page, REAL Worker handler on SQLite in memory, the shipped admin.html as text.
 * Run: node test_c6g.js (from code/app-spike, Node 22.13 or newer). NOT proven here: a real phone, the live Worker, how admin.html looks in the owner browser. */
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var CRE = require('./src/credits.js'), CUI = require('./src/creditsui.js');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + JSON.stringify(d === undefined ? '' : d)); } }
var rd = function (p) { return fs.readFileSync(path.join(__dirname, p), 'utf8'); };
var app = rd('src/app.js'), ui_src = rd('src/creditsui.js'), pkg = JSON.parse(rd('package.json')), lock = JSON.parse(rd('package-lock.json'));
var hsrc = rd('../credits-worker/handler.mjs'), schema = rd('../credits-worker/schema.sql'), panel = rd('../credits-worker/admin-panel/admin.html');

// ---- source checks ----
ck('S1 version 0.10.44 in app.js, package.json and both places of the lock', /VERSION = '0\.10\.44'/.test(app) && pkg.version === '0.10.44' && lock.version === '0.10.44' && lock.packages[''].version === '0.10.44');
ck('S2 a failed Compare opens the dialog for every code and keeps the loose line only when the dialog cannot open', /CUIx\.notice\(gr\.code, gr\.msg\) === true/.test(app) && /say\(shown \? '' : gr\.msg\)/.test(app) && /gr\.code === 'no_credit' && CUIx && CUIx\.noCredit/.test(app) && /else if \(CUIx && CUIx\.notice\)/.test(app));
ck('S3 the app asks the server for the balance again when it comes back (visibility and focus), at most every 3 seconds and never during a search', /addEventListener\('visibilitychange'/.test(app) && /addEventListener\('focus', refAgain\)/.test(app) && /t - lastRef < 3000 \|\| busy/.test(app));
ck('S4 the Worker delete and replace only act on paid codes, delete only on a revoked one, replace moves the balance with a guarded update', /act === 'delete_code' \|\| act === 'replace_code'/.test(hsrc) && /a\.kind === 'trial'\) return fail\(400, 'not_paid'\)/.test(hsrc) && /if \(!a\.disabled\) return fail\(409, 'not_revoked'\)/.test(hsrc) && /disabled = 0 AND balance = \?/.test(hsrc));
ck('S5 no schema change in this step', !/C6g/.test(schema));
ck('S6 admin panel: revoked rows hidden until Show revoked is ticked, Replace only on live codes, Delete only on revoked codes, both ask first, still plain ASCII and no innerHTML', /id="fr" type="checkbox"/.test(panel) && /a\.disabled && !\$\('fr'\)\.checked/.test(panel) && /if \(a\.kind !== 'trial' && !a\.disabled\) ac\.appendChild\(rep\)/.test(panel) && /if \(a\.kind !== 'trial' && a\.disabled\) ac\.appendChild\(del\)/.test(panel) && (panel.match(/window\.confirm\(/g) || []).length >= 5 && !/[^\x00-\x7F]/.test(panel) && !/innerHTML/.test(panel));

// ---- creditsui with a fake page: the dialog for code problems ----
function elf(id) { var e = { id: id, hidden: false, textContent: '', disabled: false, value: '', style: {}, l: {}, attrs: {}, addEventListener: function (t, f) { e.l[t] = f; }, setAttribute: function (k, v) { e.attrs[k] = v; }, focus: function () {}, scrollIntoView: function () {}, click: function () { if (e.l.click) e.l.click(); } }; return e; }
var ids = ['credbtn', 'credtxt', 'credact', 'credpanel', 'credcode', 'credapply', 'credmsg', 'tsmodal', 'tswidget', 'tsmsg', 'tscancel', 'nocred', 'noctitle', 'noctext', 'nocgo', 'nocclose'], els = {};
ids.forEach(function (i) { els[i] = elf(i); }); els.credpanel.hidden = true; els.nocred.hidden = true; els.tsmodal.hidden = true; els.nocgo.textContent = 'Get credits';
var refreshes = 0, nextEnter = null;
var cr = { onChange: function () {}, state: function () { return { on: true, has: false, kind: null, balance: null }; }, MSG: CRE.MSG, refreshBalance: function () { refreshes++; return Promise.resolve({ ok: true }); }, enterCode: function () { return Promise.resolve(nextEnter); } };
var ui = CUI.attach({ doc: { getElementById: function (i) { return els[i] || null; } }, win: {}, cr: cr, sitekey: 'x' });
ck('U1 notice for a revoked code: dialog shown, title Code not active, the exact text, the Get credits button visible', ui.notice('disabled', CRE.MSG.disabled) === true && els.nocred.hidden === false && els.noctitle.textContent === 'Code not active' && els.noctext.textContent === CRE.MSG.disabled && els.nocgo.textContent === 'Get credits' && els.nocgo.style.display === '', els.noctitle.textContent);
els.nocgo.click();
ck('U2 Get credits closes the dialog and opens the code panel', els.nocred.hidden === true && els.credpanel.hidden === false);
ck('U3 a problem the member cannot fix by typing (no internet) shows the dialog with Close only', ui.notice('net', CRE.MSG.net) === true && els.noctitle.textContent === 'No internet' && els.nocgo.style.display === 'none' && els.nocred.hidden === false);
els.nocclose.click();
ui.noCredit('paid');
ck('U4 the no-credit dialog gets its Get credits button back after a notice', els.noctitle.textContent === 'No searches left' && els.nocgo.textContent === 'Get credits' && els.nocgo.style.display === '' && els.nocred.hidden === false);
els.nocclose.click();
var titles = { device_limit: 'Code already in use', bad_code: 'Code not found', bad_format: 'Check your code', unlinked: 'Enter your code again', busy: 'Very busy right now', update_required: 'Update needed', service_off: 'Service paused', trial_limit: 'Free searches are full today', too_fast: 'Please wait a moment', whatever_new: 'Something went wrong' };
Object.keys(titles).forEach(function (k) { ui.notice(k, 'text ' + k); ck('U5 title for ' + k, els.noctitle.textContent === titles[k], els.noctitle.textContent); });
ck('U6 an empty text opens nothing and says so (the line under the form stays)', (els.nocred.hidden = true, ui.notice('disabled', '') === false) && els.nocred.hidden === true);
ck('U7 every message the credits code can return has a title (no code falls to the generic one by accident)', ['disabled', 'device_limit', 'bad_code', 'bad_format', 'unlinked', 'net', 'service_off', 'busy', 'trial_limit', 'update_required', 'too_fast', 'turnstile', 'no_token', 'no_device_id'].every(function (k) { return new RegExp("\\b" + k + ": \\[").test(ui_src); }));
ck('U8 opening the chip asks for the balance again', (function () { var b = refreshes; els.credbtn.click(); return refreshes === b + 1; })());

async function main() {
  var DatabaseSync;
  try { DatabaseSync = (await import('node:sqlite')).DatabaseSync; } catch (e) { ck('E0 node:sqlite is available', false, String(e && e.message)); return; }
  var wdir = path.join(__dirname, '..', 'credits-worker');
  var handle = (await import('file://' + path.join(wdir, 'handler.mjs').replace(/\\/g, '/'))).handle;
  var ADMIN = 'test-admin-secret-not-real', SECRET = 'test-ticket-secret-not-real', URL0 = 'https://c.test';
  function makeDb(sqlText) {
    var sql = new DatabaseSync(':memory:'); sql.exec(sqlText);
    var mk = function (q, a) { return {
      bind: function () { return mk(q, Array.prototype.slice.call(arguments)); },
      run: async function () { var st = sql.prepare(q); if (/^\s*select/i.test(q)) return { results: st.all.apply(st, a).map(function (r) { return Object.assign({}, r); }), meta: { changes: 0 }, success: true }; var r = st.run.apply(st, a); return { results: [], meta: { changes: Number(r.changes) }, success: true }; },
      all: async function () { var st = sql.prepare(q); return { results: st.all.apply(st, a).map(function (r) { return Object.assign({}, r); }), meta: { changes: 0 }, success: true }; },
      first: async function () { var st = sql.prepare(q), r = st.all.apply(st, a)[0]; return r ? Object.assign({}, r) : null; } }; };
    return { prepare: function (q) { return mk(q, []); }, raw: sql };
  }
  function world(sqlText) {
    var db = makeDb(sqlText || schema), clock = 1800000000000, env = { DB: db, TICKET_SECRET: SECRET, ADMIN_SECRET: ADMIN, TURNSTILE_SECRET: 'x' };
    var deps = { now: function () { return clock; }, fetch: async function () { return { json: async function () { return { success: true }; } }; } };
    var w = { db: db, calls: [], tick: function (ms) { clock += ms; }, now: function () { return clock; } };
    w.post = async function (u, body) { var p = u.replace(URL0, ''); var r = await handle(new Request(URL0 + p, { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.9', 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, deps); w.calls.push(p); return { status: r.status, data: await r.json() }; };
    w.admin = async function (body) { var r = await handle(new Request(URL0 + '/admin', { method: 'POST', headers: { authorization: 'Bearer ' + ADMIN }, body: JSON.stringify(body) }), env, deps); return r.json(); };
    return w;
  }
  // a "phone" = new storage. The same Android ID on a new storage = a reinstall.
  function phone(w, aid, over) {
    var mem = {}, st = { getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = String(v); }, removeItem: function (k) { delete mem[k]; } };
    var o = Object.assign({ url: URL0, post: w.post, storage: st, version: '0.10.44', rand: function (n) { return crypto.randomBytes(n).toString('hex'); }, sha256: async function (s) { return crypto.createHash('sha256').update(s).digest('hex'); } }, aid === null ? {} : { aid: async function () { return aid; } }, over || {});
    return { cr: CRE.make(o), mem: mem };
  }
  // typing a wrong code: dialog, and the panel line is the normal hint
  els.credpanel.hidden = false; els.nocred.hidden = true;
  els.credcode.value = 'SS-AAAA-BBBB-CCCC'; nextEnter = { ok: false, code: 'bad_code', msg: CRE.MSG.badCode };
  els.credapply.click(); await new Promise(function (r) { setTimeout(r, 20); });
  ck('V1 a code that is not found opens the dialog and the panel line is the normal hint', els.nocred.hidden === false && els.noctitle.textContent === 'Code not found' && els.credmsg.textContent === CUI.HINT && els.credapply.disabled === false, [els.noctitle.textContent, els.credmsg.textContent]);
  els.nocclose.click();
  els.credcode.value = 'SS-AAAA-BBBB-CCCC'; nextEnter = { ok: true, balance: 7 };
  els.credapply.click(); await new Promise(function (r) { setTimeout(r, 20); });
  ck('V2 a good code still says Code added with the number and opens no dialog', els.nocred.hidden === true && els.credmsg.textContent === 'Code added. 7 searches left.', els.credmsg.textContent);

  // ---- the Worker: replace and delete ----
  var tok = async function () { return 'tok'; };
  var bal = async function (w, code) { return (await w.post(URL0 + '/balance', { code: code })).data; };
  var spendCode = async function (w, code, dev) { w.tick(11000); return w.post(URL0 + '/spend', { code: code, dev: dev, rid: crypto.randomBytes(16).toString('hex'), qh: crypto.randomBytes(16).toString('hex'), v: '0.10.44' }); };
  var rowsOf = async function (w) { return (await w.admin({ action: 'list', limit: 200 })).accounts; };
  var sum = function (rows) { return rows.reduce(function (s, a) { return s + a.balance; }, 0); };
  var count = function (w, t) { return w.db.raw.prepare('SELECT COUNT(*) n FROM ' + t).get().n; };
  var DEV1 = crypto.randomBytes(16).toString('hex'), DEV2 = crypto.randomBytes(16).toString('hex'), AIDX = crypto.randomBytes(32).toString('hex');
  { var w = world();
    var m = await w.admin({ action: 'mint', n: 50, label: 'rahul' });
    var s1 = await spendCode(w, m.code, DEV1);
    ck('W1 a code with 50 credits spent once has 49', s1.status === 200 && s1.data.balance === 49, s1);
    var lk = await w.post(URL0 + '/link', { key: m.code, aid: AIDX, dev: DEV1, v: '0.10.44' });
    ck('W1b the phone is tied to the code', lk.status === 200 && count(w, 'phone_codes') === 1, lk);
    var before = sum(await rowsOf(w));
    var rp = await w.admin({ action: 'replace_code', sid: m.sid });
    ck('W2 replace gives a NEW code with the 49 credits left and names the old id', rp.ok === true && typeof rp.code === 'string' && rp.code !== m.code && /^SS-/.test(rp.code) && rp.balance === 49 && rp.old_sid === m.sid, rp);
    var rows = await rowsOf(w), oldr = rows.filter(function (a) { return a.sid === m.sid; })[0], newr = rows.filter(function (a) { return a.sid === rp.sid; })[0];
    ck('W3 the old code is revoked with 0 credits and labelled old, the new one is live with the same label, devices limit and speed', oldr && oldr.disabled === 1 && oldr.balance === 0 && oldr.label === 'rahul (old)' && newr && newr.disabled === 0 && newr.balance === 49 && newr.label === 'rahul' && newr.max_devices === oldr.max_devices && newr.rate_per_min === oldr.rate_per_min, [oldr, newr]);
    ck('W4 the total of credits did not change (nothing created, nothing lost)', sum(rows) === before, [before, sum(rows)]);
    var bo = await bal(w, m.code), bn = await bal(w, rp.code);
    ck('W5 the old code says disabled, the new code says 49', bo.disabled === true && bn.ok === true && bn.balance === 49 && !bn.disabled, [bo, bn]);
    var so = await spendCode(w, m.code, DEV1), sn = await spendCode(w, rp.code, DEV2);
    ck('W6 the old code cannot spend (403 disabled), the new code spends on a new phone (device 1 of 2) and takes one credit', so.status === 403 && so.data.reason === 'disabled' && sn.status === 200 && sn.data.balance === 48, [so, sn]);
    ck('W7 the new code has its own fresh device list (the old phone slot did not move)', w.db.raw.prepare('SELECT COUNT(*) n FROM devices WHERE code_hash LIKE ?').get(rp.sid + '%').n === 1);
    var ph = await w.post(URL0 + '/phone', { aid: AIDX, v: '0.10.44' });
    ck('W8 a phone tied to the old code is not restored from it (known false) after the replace', ph.status === 200 && ph.data.known === false, ph);
    var again = await w.admin({ action: 'replace_code', sid: m.sid });
    ck('W9 replacing a revoked code is refused (409 already_revoked)', again.ok === false && again.reason === 'already_revoked', again);
    var act1 = await w.admin({ action: 'delete_code', sid: rp.sid });
    ck('W10 deleting a LIVE code is refused (409 not_revoked), nothing is removed', act1.ok === false && act1.reason === 'not_revoked' && count(w, 'accounts') === 2, act1);
    var del = await w.admin({ action: 'delete_code', sid: m.sid });
    ck('W11 deleting the revoked old code works and removes its devices, phone tie and account', del.ok === true && del.deleted === m.sid && count(w, 'accounts') === 1 && count(w, 'phone_codes') === 0 && w.db.raw.prepare('SELECT COUNT(*) n FROM devices WHERE code_hash LIKE ?').get(m.sid + '%').n === 0, [del, count(w, 'accounts'), count(w, 'phone_codes')]);
    var gone = await w.admin({ action: 'delete_code', sid: m.sid });
    ck('W12 deleting it again is 404 not_found', gone.ok === false && gone.reason === 'not_found', gone);
    var still = await bal(w, rp.code);
    ck('W13 the new code is untouched by the delete (still 48)', still.ok === true && still.balance === 48, still);
    var tr = await w.post(URL0 + '/trial', { key: 'TR-' + crypto.randomBytes(16).toString('hex').toUpperCase(), dev: DEV1, aid: crypto.randomBytes(32).toString('hex'), token: 'tok', v: '0.10.44' });
    var trows = (await rowsOf(w)).filter(function (a) { return a.kind === 'trial'; });
    if (trows.length) {
      var rt = await w.admin({ action: 'replace_code', sid: trows[0].sid }), dt = await w.admin({ action: 'delete_code', sid: trows[0].sid });
      ck('W14 a trial account can be neither replaced nor deleted (400 not_paid)', rt.reason === 'not_paid' && dt.reason === 'not_paid' && count(w, 'accounts') === 2, [rt, dt]);
    } else ck('W14 trial helper made a trial', false, tr);
    var nf = await w.admin({ action: 'replace_code', sid: 'abcdef12' });
    ck('W15 an unknown id is 404, a missing id is 400', nf.reason === 'not_found' && (await w.admin({ action: 'delete_code' })).reason === 'bad_request', nf);
  }
  { var w2 = world(); var mu = await w2.admin({ action: 'mint', n: 5, label: 'vip', unlimited: 1, max_devices: 3 });
    var ru = await w2.admin({ action: 'replace_code', sid: mu.sid });
    var nr = (await rowsOf(w2)).filter(function (a) { return a.sid === ru.sid; })[0];
    ck('W16 replace keeps Unlimited and the device limit 3', ru.ok === true && nr.unlimited === 1 && nr.max_devices === 3, nr);
  }
  { var w3 = world(); var m3 = await w3.admin({ action: 'mint', n: 10 });
    var rawNoAuth = await handleNoAuth(w3, m3.sid);
    ck('W17 delete and replace need the admin secret like every admin action (401 without it)', rawNoAuth.status === 401, rawNoAuth);
  }
  async function handleNoAuth(w, sid) { var r = await handle(new Request(URL0 + '/admin', { method: 'POST', body: JSON.stringify({ action: 'delete_code', sid: sid }) }), { DB: w.db, TICKET_SECRET: SECRET, ADMIN_SECRET: ADMIN, TURNSTILE_SECRET: 'x' }, {}); return { status: r.status }; }
}
main().then(function () { console.log('test_c6g: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }, function (e) { console.log('FAIL main ' + (e && e.stack || e)); process.exit(1); });
