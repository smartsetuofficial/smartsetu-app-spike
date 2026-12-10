/* C6f offline test (D-180): a PAID code is tied to the phone (keyed hash of the Android ID) and to the device id it already uses. After a reinstall the phone gets its credits back
 * without typing the code, takes NO new device slot, and the device cap still stops a copied code. Real credits.js, REAL Worker handler on SQLite in memory.
 * Run: node test_c6f.js (from code/app-spike, Node 22.13 or newer). NOT proven here: a real phone, the live Worker, the live D1 migration. */
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var CRE = require('./src/credits.js');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + JSON.stringify(d === undefined ? '' : d)); } }
var rd = function (p) { return fs.readFileSync(path.join(__dirname, p), 'utf8'); };
var app = rd('src/app.js'), pkg = JSON.parse(rd('package.json')), lock = JSON.parse(rd('package-lock.json'));
var hsrc = rd('../credits-worker/handler.mjs'), schema = rd('../credits-worker/schema.sql'), crs = rd('src/credits.js'), mig = rd('../credits-worker/migrate_c6f.sql');

// ---- source checks ----
ck('S1 version 0.10.44 in app.js, package.json and both places of the lock', /VERSION = '0\.10\.44'/.test(app) && pkg.version === '0.10.44' && lock.version === '0.10.44' && lock.packages[''].version === '0.10.44');
ck('S2 table phone_codes is in schema and migration, the migration is safe to run twice and never drops or deletes', /CREATE TABLE IF NOT EXISTS phone_codes/.test(schema) && /CREATE TABLE IF NOT EXISTS phone_codes/.test(mig) && !/DROP|DELETE|ALTER/i.test(mig));
ck('S3 the Worker never binds the raw phone id and never stores the code (only hashes)', !/bind\([^)]*\bb\.aid\b/.test(hsrc) && !/INTO phone_codes\([^)]*\bcode\b[,)]/.test(hsrc) && /INSERT OR REPLACE INTO phone_codes\(aid_hash, code_hash, dev, first_seen\)/.test(hsrc));
ck('S4 doPhone stays read only', (function () { var a = hsrc.indexOf('async function doPhone'), b = hsrc.indexOf('async function doLink'); var s = hsrc.slice(a, b); return a > 0 && b > a && !/INSERT|UPDATE|DELETE/i.test(s); })());
ck('S5 the app never keeps the code in the restored mode and never starts a trial before it has asked /phone', /get\(KEY\.pp\) === '1'\) return \{ code: '', kind: 'paid', byPhone: true \}/.test(crs) && /\(account\(\) \? Promise\.resolve\(\) : peek\(\)/.test(crs));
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
  var tok = async function () { return 'tok'; };
  async function spend(w, p, n) { var g; for (var i = 0; i < (n || 1); i++) { w.tick(11000); g = await p.cr.gate('q' + i, tok); await new Promise(function (r) { setTimeout(r, 40); }); } return g; }
  var accts = function (w) { return w.db.raw.prepare('SELECT * FROM accounts ORDER BY created, code_hash').all(); };
  var AID1 = 'a1b2c3d4e5f60718', AID2 = '0f9e8d7c6b5a4938';  var snap = function (w) { return JSON.stringify(accts(w)) + JSON.stringify(w.db.raw.prepare('SELECT * FROM phones').all()) + JSON.stringify(w.db.raw.prepare('SELECT * FROM devices').all()); };

  var MINT = async function (w, over) { var m = await w.admin(Object.assign({ action: 'mint', n: 10, label: 'Ravi' }, over || {})); return m; };
  var devCount = function (w) { return w.db.raw.prepare('SELECT COUNT(*) n FROM devices').get().n; };
  var links = function (w) { return w.db.raw.prepare('SELECT * FROM phone_codes').all(); };
  var AID3 = '1122334455667788';
  // ---- the main story ----
  { var w = world(); var m = await MINT(w, { n: 100 }); var p1 = phone(w, AID1);
    var e = await p1.cr.enterCode(m.code);
    ck('A1 a paid code is accepted on phone 1 (100 credits)', e.ok === true && e.balance === 100, e);
    ck('A2 entering the code ties nothing yet (the device is not known to the Worker until the first search)', links(w).length === 0 && p1.mem.ss_pl === undefined, links(w));
    var g1 = await spend(w, p1, 1);
    ck('A3 first search: 99 left and the phone is now tied (one row, no code in it)', g1.ok === true && g1.balance === 99 && links(w).length === 1 && p1.mem.ss_pl === m.code && JSON.stringify(links(w)).indexOf(m.code) < 0, [g1, links(w)]);
    await new Promise(function (r) { setTimeout(r, 50); });
    ck('A3b the tie row holds the keyed hash of the phone and the SAME device id the code used', links(w)[0].dev === p1.mem.ss_dev && links(w)[0].code_hash.length === 64, links(w));
    var used = devCount(w);
    // reinstall: same Android ID, new storage
    var p2 = phone(w, AID1);
    ck('B1 before any restore the new install has no account', p2.cr.state().has === false);
    var r1 = await p2.cr.refreshBalance();
    ck('B2 the reinstalled phone gets its paid credits back by itself: 99, paid, no typing', r1.ok === true && r1.balance === 99 && r1.restored === true && p2.cr.state().has === true && p2.cr.state().kind === 'paid' && p2.cr.state().balance === 99, [r1, p2.cr.state()]);
    ck('B3 the restored phone holds NO code on the phone and uses its old device id', !p2.mem.ss_code && p2.mem.ss_dev === p1.mem.ss_dev && p2.mem.ss_pp === '1', p2.mem);
    var g2 = await spend(w, p2, 1);
    ck('B4 a search on the restored phone works and takes one credit (98 left)', g2.ok === true && g2.balance === 98 && typeof g2.ticket === 'string', g2);
    ck('B5 the reinstall took NO new device slot', devCount(w) === used, [used, devCount(w)]);
    var p3 = phone(w, AID1); var tc = 0;
    w.tick(11000); var g3 = await p3.cr.gate('first', async function () { tc++; return 'tok'; });
    ck('B6 a reinstalled paid phone whose first action is Compare restores BEFORE any trial: no quick check asked, no trial made', g3.ok === true && g3.balance === 97 && tc === 0 && accts(w).filter(function (a) { return a.kind === 'trial'; }).length === 0, [g3, tc]);
    ck('B7 the chip state of the restored phone shows paid with a number', p3.cr.state().kind === 'paid' && p3.cr.state().balance === 97);
  }
  // ---- the cap still stops copied codes ----
  { var w = world(); var m = await MINT(w); var pa = phone(w, AID1), pb = phone(w, AID2), pc = phone(w, AID3);
    await pa.cr.enterCode(m.code); await spend(w, pa, 1);
    await pb.cr.enterCode(m.code); var gb = await spend(w, pb, 1);
    ck('C1 a second phone types the code once and works (device 2 of max 2)', gb.ok === true, gb);
    await pc.cr.enterCode(m.code); var gc = await spend(w, pc, 1);
    ck('C2 a third phone is refused (device_limit): the code is not copyable without limit', gc.ok === false && gc.code === 'device_limit', gc);
    ck('C3 the refused third phone is not tied to the code', links(w).length === 2 && pc.mem.ss_pl === undefined, links(w));
    var pa2 = phone(w, AID1); var ra = await spend(w, pa2, 1);
    ck('C4 phone 1 reinstalled still works while phone 2 is on (no slot lost)', ra.ok === true, ra);
    var pc2 = phone(w, AID3); var rc = await pc2.cr.refreshBalance();
    ck('C5 the third phone cannot restore anything (it was never tied)', rc.ok === false && pc2.cr.state().has === false, rc);
  }
  // ---- direct attacks on the Worker ----
  { var w = world(); var m = await MINT(w); var pa = phone(w, AID1); await pa.cr.enterCode(m.code); await spend(w, pa, 1);
    var ah = await (async function () { return crypto.createHash('sha256').update('ss-aid-1:' + AID1).digest('hex'); })();
    var devA = pa.mem.ss_dev, rid = function () { return crypto.randomBytes(16).toString('hex'); }, qh = crypto.randomBytes(32).toString('hex');
    w.tick(11000);
    var s1 = await w.post(URL0 + '/spend', { aid: ah, dev: devA, rid: rid(), qh: qh, v: '0.10.44' });
    ck('D1 spend by phone with the right device id works', s1.status === 200 && s1.data.ok === true, s1);
    w.tick(11000);
    var s2 = await w.post(URL0 + '/spend', { aid: ah, dev: crypto.randomBytes(16).toString('hex'), rid: rid(), qh: qh, v: '0.10.44' });
    ck('D2 spend by phone with another device id is refused (403 device_limit)', s2.status === 403 && s2.data.reason === 'device_limit', s2);
    w.tick(11000);
    var s3 = await w.post(URL0 + '/spend', { aid: crypto.randomBytes(32).toString('hex'), dev: devA, rid: rid(), qh: qh, v: '0.10.44' });
    ck('D3 spend by an unknown phone is 401 bad_code', s3.status === 401 && s3.data.reason === 'bad_code', s3);
    var s4 = await w.post(URL0 + '/spend', { aid: 'NOTHEX', dev: devA, rid: rid(), qh: qh, v: '0.10.44' });
    ck('D4 spend by a malformed phone hash is 400 bad_request', s4.status === 400 && s4.data.reason === 'bad_request', s4);
    var lk1 = await w.post(URL0 + '/link', { key: 'SS-AAAA-BBBB-CCCC', aid: ah, dev: devA, v: '0.10.44' });
    ck('D5 /link with an unknown paid code is 404 bad_code', lk1.status === 404 && lk1.data.reason === 'bad_code', lk1);
    var lk2 = await w.post(URL0 + '/link', { key: m.code, aid: ah, dev: crypto.randomBytes(16).toString('hex'), v: '0.10.44' });
    ck('D6 /link with a device the code was never used on is refused (device_unknown) and adds no device', lk2.status === 403 && lk2.data.reason === 'device_unknown' && devCount(w) === 1, lk2);
    var lk3 = await w.post(URL0 + '/link', { key: m.code, aid: ah, v: '0.10.44' });
    ck('D7 /link without a device id is 400', lk3.status === 400, lk3);
    var ph = await w.post(URL0 + '/phone', { aid: ah, v: '0.10.44' });
    ck('D8 /phone of a tied phone answers only ok, known, kind, balance, dev', ph.status === 200 && JSON.stringify(Object.keys(ph.data).sort()) === JSON.stringify(['balance', 'dev', 'kind', 'known', 'ok']) && ph.data.kind === 'paid', ph);
    var ph2 = await w.post(URL0 + '/phone', { aid: crypto.randomBytes(32).toString('hex'), v: '0.10.44' });
    ck('D9 /phone of an unknown phone answers only ok, known false and trial_credits (D-214; before: ok and known)', ph2.status === 200 && JSON.stringify(Object.keys(ph2.data).sort()) === JSON.stringify(['known', 'ok', 'trial_credits']) && ph2.data.known === false && ph2.data.trial_credits === 20, ph2);
    // a tie row that points at a TRIAL account (never made by the app) must not spend
    var wt = world(); var pt = phone(wt, AID2); await spend(wt, pt, 1);
    var trh = accts(wt)[0].code_hash, ahT = crypto.createHash('sha256').update('ss-aid-1:' + 'ffeeddccbbaa9988').digest('hex');
    var hm = await (async function () { var k = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); var sg = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('aid:' + ahT)); return Buffer.from(sg).toString('hex'); })();
    wt.db.raw.prepare('INSERT INTO phone_codes(aid_hash, code_hash, dev, first_seen) VALUES(?, ?, ?, ?)').run(hm, trh, pt.mem.ss_dev, 1);
    wt.tick(11000); var s6 = await wt.post(URL0 + '/spend', { aid: ahT, dev: pt.mem.ss_dev, rid: crypto.randomBytes(16).toString('hex'), qh: qh, v: '0.10.44' });
    ck('D10 a tie row that points at a trial account is refused by /spend (401 bad_code)', s6.status === 401 && s6.data.reason === 'bad_code', s6);
    var ph4 = await wt.post(URL0 + '/phone', { aid: ahT, v: '0.10.44' });
    ck('D11 and /phone does not report it as paid', !(ph4.data.kind === 'paid'), ph4);
    // owner revokes the code
    await w.admin({ action: 'revoke', label: 'Ravi' });
    w.tick(11000);
    var s5 = await w.post(URL0 + '/spend', { aid: ah, dev: devA, rid: rid(), qh: qh, v: '0.10.44' });
    ck('E1 a revoked code stops the tied phone (403 disabled)', s5.status === 403 && s5.data.reason === 'disabled', s5);
    var ph3 = await w.post(URL0 + '/phone', { aid: ah, v: '0.10.44' });
    ck('E2 /phone of a revoked code does not restore (known false)', ph3.data.known === false, ph3);
    var lk4 = await w.post(URL0 + '/link', { key: m.code, aid: ah, dev: devA, v: '0.10.44' });
    ck('E3 /link of a revoked code is 403 disabled', lk4.status === 403 && lk4.data.reason === 'disabled', lk4);
    await w.admin({ action: 'set_user', label: 'Ravi', enable: true });
  }
  // ---- the phone is untied on the server: the app says so and falls back to typing ----
  { var w = world(); var m = await MINT(w); var pa = phone(w, AID1); await pa.cr.enterCode(m.code); await spend(w, pa, 1);
    var pr = phone(w, AID1); await pr.cr.refreshBalance(); ck('F0 restored', pr.cr.state().kind === 'paid');
    w.db.raw.exec('DELETE FROM phone_codes');
    var gu = await spend(w, pr, 1);
    ck('F1 if the server lost the tie, the restored phone gets a clear message (unlinked) and drops the tie', gu.ok === false && gu.code === 'unlinked' && /enter your code once more/.test(gu.msg) && pr.mem.ss_pp === undefined, gu);
    var rb = await pr.cr.refreshBalance();
    ck('F2 after that the phone is plain again (no account, no trial made by itself)', pr.cr.state().has === false && accts(w).filter(function (a) { return a.kind === 'trial'; }).length === 0, rb);
  }
  // ---- an old paid phone (code typed on an older build, no tie yet) gets tied after its next search ----
  { var w = world(); var m = await MINT(w); var po = phone(w, AID1, { aid: undefined });
    await po.cr.enterCode(m.code); await spend(w, po, 1);
    ck('G1 a build without an Android ID source never ties and never breaks', links(w).length === 0 && po.cr.state().balance === 9, links(w));
    var pn = phone(w, AID1); pn.mem.ss_code = m.code; pn.mem.ss_dev = po.mem.ss_dev; // the same phone after the update: code and device id already on it
    await spend(w, pn, 1); await new Promise(function (r) { setTimeout(r, 50); });
    ck('G2 after the update the next search ties the phone to the code with its existing device id', links(w).length === 1 && links(w)[0].dev === po.mem.ss_dev && pn.mem.ss_pl === m.code, links(w));
  }
  // ---- trial behaviour of C6d and C6e is untouched ----
  { var w = world(); var p1 = phone(w, AID1); await spend(w, p1, 12); var p2 = phone(w, AID1); var r = await p2.cr.refreshBalance();
    ck('H1 a trial phone after a reinstall still shows what was left (8), as in C6e', r.ok === true && r.balance === 8 && p2.cr.state().peek === 8 && p2.cr.state().has === false && !r.restored, r);
    var g = await spend(w, p2, 1);
    ck('H2 and its next Compare moves the rest of the trial (7 left), as in C6d', g.ok === true && g.balance === 7, g);
  }
  // ---- one phone, a new code replaces the tie ----
  { var w = world(); var m1 = await MINT(w, { label: 'A' }), m2 = await MINT(w, { label: 'B', n: 50 }); var pa = phone(w, AID1);
    await pa.cr.enterCode(m1.code); await spend(w, pa, 1); await pa.cr.enterCode(m2.code); await spend(w, pa, 1); await new Promise(function (r) { setTimeout(r, 50); });
    var pr = phone(w, AID1); var rr = await pr.cr.refreshBalance();
    ck('I1 a phone that switched to a second code is restored to the SECOND code (49 left)', rr.ok === true && rr.balance === 49 && links(w).length === 1, [rr, links(w)]);
  }
}
main().then(function () { console.log('test_c6f: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }, function (e) { console.log('FAIL main ' + (e && e.stack || e)); process.exit(1); });
