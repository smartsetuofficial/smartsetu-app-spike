/* C6e offline test (D-177): a reinstalled phone shows what was LEFT of its trial on the home chip BEFORE the first Compare, from a read-only Worker route /phone.
 * Real credits.js, real creditsui.js (fake page), REAL Worker handler on SQLite in memory. Run: node test_c6e.js (from code/app-spike, Node 22.13 or newer).
 * NOT proven here: the chip on a real phone after uninstall and install, Device.getId on the real APK, the live Worker route. */
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var CRE = require('./src/credits.js'), CUI = require('./src/creditsui.js');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + JSON.stringify(d === undefined ? '' : d)); } }
var rd = function (p) { return fs.readFileSync(path.join(__dirname, p), 'utf8'); };
var app = rd('src/app.js'), pkg = JSON.parse(rd('package.json')), lock = JSON.parse(rd('package-lock.json'));
var hsrc = rd('../credits-worker/handler.mjs'), schema = rd('../credits-worker/schema.sql'), crs = rd('src/credits.js'), cui = rd('src/creditsui.js');

// ---- source checks ----
ck('H1 version 0.10.42 in app.js, package.json and both places of the lock', /VERSION = '0\.10\.42'/.test(app) && pkg.version === '0.10.42' && lock.version === '0.10.42' && lock.packages[''].version === '0.10.42');
ck('H2 the Worker route /phone exists, is read only (no INSERT, UPDATE, DELETE inside doPhone) and keeps only keyed hashes', /path === '\/phone'/.test(hsrc) && (function () { var a = hsrc.indexOf('async function doPhone'), b = hsrc.indexOf('async function doLink'); var body = hsrc.slice(a, b); return a > 0 && b > a && !/INSERT|UPDATE|DELETE|\.run\(/i.test(body) && /hmacHex\(env\.TICKET_SECRET, 'aid:'/.test(body) && !/bind\([^)]*\bb\.aid\b/.test(body); })());
ck('H3 the app asks /phone only from refreshBalance when there is no account, and never stores the answer', /if \(on\(\) && !a\) return peek\(\);/.test(crs) && !/set\(KEY\.[a-z]+, String\(r\.data\.balance|set\(KEY\.bal, String\(peekBal/.test(crs) && /call\('\/phone', \{ aid: ah, v: ver \}\)/.test(crs));
ck('H4 no free-trial number is written in the app: the chip number comes from the Worker (D-214)', !/TRIAL_SHOWN/.test(cui) && !/\b\d+ free\b/.test(cui + crs + rd('www/index.html')));

// ---- chip texts with a fake page ----
function elf(id) { var e = { id: id, hidden: false, textContent: '', disabled: false, value: '', l: {}, attrs: {}, addEventListener: function (t, f) { e.l[t] = f; }, setAttribute: function (k, v) { e.attrs[k] = v; }, focus: function () {}, scrollIntoView: function () {}, click: function () { if (e.l.click) e.l.click(); } }; return e; }
var ids = ['credbtn', 'credtxt', 'credact', 'credpanel', 'credcode', 'credapply', 'credmsg', 'tsmodal', 'tswidget', 'tsmsg', 'tscancel', 'nocred', 'noctitle', 'noctext', 'nocgo', 'nocclose'], els = {};
ids.forEach(function (i) { els[i] = elf(i); }); els.credpanel.hidden = true; els.nocred.hidden = true; els.tsmodal.hidden = true;
var cb = null, cur = { on: true, has: false, kind: null, balance: null };
var ui = CUI.attach({ doc: { getElementById: function (i) { return els[i] || null; } }, win: {}, cr: { onChange: function (f) { cb = f; }, state: function () { return cur; }, MSG: CRE.MSG }, sitekey: 'x' });
function chip(s) { cb(s); return els.credtxt.textContent + ' | ' + els.credact.textContent; }
var base = { on: true, has: false, kind: null, balance: null };
ck('J1 brand new phone (no answer): Free searches | Get credits, no number', chip(Object.assign({}, base, { peek: null, trial: null })) === 'Free searches | Get credits');
ck('J1b brand new phone, Worker says 10: 10 free searches | Get credits', chip(Object.assign({}, base, { peek: null, trial: 10 })) === '10 free searches | Get credits');
ck('J1c Worker says 1 / 0', chip(Object.assign({}, base, { trial: 1 })) === '1 free search | Get credits' && chip(Object.assign({}, base, { trial: 0 })) === 'No free searches | Get credits');
ck('J1d a reinstall peek wins over the trial number', chip(Object.assign({}, base, { peek: 8, trial: 10 })) === '8 free searches left | Get credits');
ck('J2 reinstalled phone, 8 left: 8 free searches left | Get credits', chip(Object.assign({}, base, { peek: 8 })) === '8 free searches left | Get credits');
ck('J3 reinstalled phone, 1 left', chip(Object.assign({}, base, { peek: 1 })) === '1 free search left | Get credits');
ck('J4 reinstalled phone, 0 left: Free searches used', chip(Object.assign({}, base, { peek: 0 })) === 'Free searches used | Get credits');
ck('J5 an account on the phone always wins over a peek', chip({ on: true, has: true, kind: 'trial', balance: 19, peek: 3 }) === '19 free searches left | Get credits');

// ---- the real Worker ----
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
    var o = Object.assign({ url: URL0, post: w.post, storage: st, version: '0.10.42', rand: function (n) { return crypto.randomBytes(n).toString('hex'); }, sha256: async function (s) { return crypto.createHash('sha256').update(s).digest('hex'); } }, aid === null ? {} : { aid: async function () { return aid; } }, over || {});
    return { cr: CRE.make(o), mem: mem };
  }
  var tok = async function () { return 'tok'; };
  async function spend(w, p, n) { var g; for (var i = 0; i < (n || 1); i++) { w.tick(11000); g = await p.cr.gate('q' + i, tok); } return g; }
  var accts = function (w) { return w.db.raw.prepare('SELECT * FROM accounts ORDER BY created, code_hash').all(); };
  var AID1 = 'a1b2c3d4e5f60718', AID2 = '0f9e8d7c6b5a4938';  var snap = function (w) { return JSON.stringify(accts(w)) + JSON.stringify(w.db.raw.prepare('SELECT * FROM phones').all()) + JSON.stringify(w.db.raw.prepare('SELECT * FROM devices').all()); };
  { var w = world(); var p1 = phone(w, AID1);
    var r0 = await p1.cr.refreshBalance();
    ck('K1 brand new phone: the Worker does not know it, the chip gets the number the Worker reports (20 = default setting), nothing is created', r0.ok === false && p1.cr.state().peek === null && p1.cr.state().trial === 20 && accts(w).length === 0 && w.db.raw.prepare('SELECT COUNT(*) n FROM phones').get().n === 0, r0);
    var g = await spend(w, p1, 12);
    ck('K2 first install: 12 searches spent, 8 left', g.ok === true && g.balance === 8, g);
    var before = snap(w);
    var p2 = phone(w, AID1); var seen = []; p2.cr.onChange(function (s) { seen.push(s.peek); });
    var r1 = await p2.cr.refreshBalance();
    ck('K3 reinstall (same Android ID, new storage): before any Compare the app learns 8 and tells the chip', r1.ok === true && r1.balance === 8 && p2.cr.state().peek === 8 && p2.cr.state().has === false && seen[seen.length - 1] === 8, [r1, seen]);
    ck('K4 /phone is read only: no account, balance, phone row or device row changed', snap(w) === before);
    ck('K5 the answer is only shown: no trial key, balance or code is stored on the phone', !p2.mem.ss_trial && !p2.mem.ss_bal && !p2.mem.ss_code && !p2.mem.ss_aid);
    var g2 = await spend(w, p2, 1);
    ck('K6 Compare after the reinstall still goes through the check and the transfer: 7 left, NOT 20', g2.ok === true && g2.balance === 7, g2);
    ck('K7 after the transfer the real account is used and the peek is gone', p2.cr.state().has === true && p2.cr.state().peek === null && p2.cr.state().balance === 7, p2.cr.state());
    var p3 = phone(w, AID2); var r3 = await p3.cr.refreshBalance();
    ck('K8 another phone (other Android ID) is told nothing about this trial', r3.ok === false && p3.cr.state().peek === null, r3);
    var raw1 = await w.post('/phone', { aid: crypto.createHash('sha256').update('ss-aid-1:' + AID1).digest('hex') });
    ck('K9 the raw answer holds only ok, known, balance (no hash, no key, no id)', raw1.status === 200 && Object.keys(raw1.data).sort().join(',') === 'balance,known,ok' && raw1.data.balance === 7, raw1);
    var before10 = snap(w); var bad = await w.post('/phone', { aid: 'not-a-hash' }), none = await w.post('/phone', {});
    ck('K10 a bad or missing phone hash is a 400 and nothing changes', bad.status === 400 && none.status === 400 && snap(w) === before10);
    var offl = phone(w, AID1, { post: async function () { throw new Error('offline'); } }); var ro = await offl.cr.refreshBalance();
    ck('K11 no internet: the check fails quietly, no number is invented, nothing thrown', ro.ok === false && offl.cr.state().peek === null && offl.cr.state().trial === null, ro);
  }
  { // D-214: the chip number follows the admin panel setting and is the number the first search really gets
    var wm = world(); await wm.admin({ action: 'set_config', key: 'trial_credits', value: 10 });
    var pm = phone(wm, AID1); await pm.cr.refreshBalance();
    ck('M1 admin sets trial_credits 10: a new phone is shown 10, nothing stored or created', pm.cr.state().trial === 10 && pm.cr.state().peek === null && accts(wm).length === 0 && Object.keys(pm.mem).filter(function (k) { return /trial|bal/i.test(k) && pm.mem[k] === '10'; }).length === 0);
    var gm = await spend(wm, pm, 1);
    ck('M2 the first search really starts from 10 (shown 10, balance after one search 9)', gm.ok === true && gm.balance === 9, gm);
    var rawm = await wm.post('/phone', { aid: crypto.createHash('sha256').update('zzzz-other-phone').digest('hex') });
    ck('M3 raw answer for a new phone holds only ok, known, trial_credits', rawm.status === 200 && Object.keys(rawm.data).sort().join(',') === 'known,ok,trial_credits' && rawm.data.known === false && rawm.data.trial_credits === 10, rawm);
    await wm.admin({ action: 'set_config', key: 'trial_credits', value: 0 });
    var pz = phone(wm, AID2); await pz.cr.refreshBalance();
    ck('M4 admin sets 0: the new phone is shown 0 (No free searches)', pz.cr.state().trial === 0, pz.cr.state());
    var badw = phone(wm, '0a1b2c3d4e5f6071', { post: async function () { return { status: 200, data: { ok: true, known: false, trial_credits: '10' } }; } }); await badw.cr.refreshBalance();
    var badw2 = phone(wm, '0a1b2c3d4e5f6072', { post: async function () { return { status: 200, data: { ok: true, known: false, trial_credits: -3 } }; } }); await badw2.cr.refreshBalance();
    var badw3 = phone(wm, '0a1b2c3d4e5f6073', { post: async function () { return { status: 200, data: { ok: true, known: false, trial_credits: 2.5 } }; } }); await badw3.cr.refreshBalance();
    ck('M5 a text, negative, fractional or missing number from the Worker is ignored (no number shown)', badw.cr.state().trial === null && badw2.cr.state().trial === null && badw3.cr.state().trial === null);
  }
  { var w2 = world(); var q1 = phone(w2, AID1); await spend(w2, q1, 20);
    var q2 = phone(w2, AID1); var rr = await q2.cr.refreshBalance();
    ck('L1 a used-up phone shows 0 after a reinstall (the chip then says Free searches used)', rr.ok === true && rr.balance === 0 && q2.cr.state().peek === 0, rr);
    w2.db.raw.prepare('UPDATE accounts SET disabled = 1').run();
    var q3 = phone(w2, AID1); var rd2 = await q3.cr.refreshBalance();
    ck('L2 a disabled trial is not shown (known false)', rd2.ok === false && q3.cr.state().peek === null && q3.cr.state().trial === null, rd2);
    w2.db.raw.prepare('DELETE FROM accounts').run();
    var q4 = phone(w2, AID1); var rd3 = await q4.cr.refreshBalance();
    ck('L3 a phone row without an account behind it is not shown', rd3.ok === false && q4.cr.state().peek === null && q4.cr.state().trial === null, rd3);
  }
  { var w4 = world(); var u1 = phone(w4, AID1); await spend(w4, u1, 1);
    w4.db.raw.prepare("UPDATE accounts SET kind = 'paid'").run();
    var u2 = phone(w4, AID1); var rk = await u2.cr.refreshBalance();
    ck('L4 only a trial account is shown (a phone row never exposes a paid code balance)', rk.ok === false && u2.cr.state().peek === null, rk);
  }
  { var w3 = world(); var h3 = phone(w3, AID1); await spend(w3, h3, 1);
    var n0 = w3.calls.filter(function (c) { return c === '/phone'; }).length; var rz = await h3.cr.refreshBalance();
    ck('M1 a phone that already has an account never asks /phone (it asks /balance)', rz.ok === true && rz.balance === 19 && w3.calls.filter(function (c) { return c === '/phone'; }).length === n0 && w3.calls.indexOf('/balance') >= 0, w3.calls);
  }
}
main().then(function () { console.log('test_c6e: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }, function (e) { console.log('FAIL main ' + (e && e.stack || e)); process.exit(1); });
