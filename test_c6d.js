/* C6d offline test (D-176): one phone = one trial (Android ID hash), the no-credit dialog, the free chip texts. Real credits.js, real creditsui.js (fake page), REAL Worker handler on SQLite in memory.
 * Run: node test_c6d.js (from code/app-spike, Node 22.13 or newer). NOT proven here: Device.getId on a real phone, the APK build with the new plugin, the dialog on a real screen. */
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var CRE = require('./src/credits.js'), CUI = require('./src/creditsui.js');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + JSON.stringify(d === undefined ? '' : d)); } }
var rd = function (p) { return fs.readFileSync(path.join(__dirname, p), 'utf8'); };
var app = rd('src/app.js'), html = rd('www/index.html'), css = rd('www/app.css'), pkg = JSON.parse(rd('package.json')), lock = JSON.parse(rd('package-lock.json'));
var hsrc = rd('../credits-worker/handler.mjs'), schema = rd('../credits-worker/schema.sql'), mig = rd('../credits-worker/migrate_c6d.sql');

// ---- source checks ----
ck('C1 version 0.10.42 in app.js, package.json and both places of the lock', /VERSION = '0\.10\.42'/.test(app) && pkg.version === '0.10.42' && lock.version === '0.10.42' && lock.packages[''].version === '0.10.42');
ck('C2 the Device plugin is a pinned dependency and in the lock', pkg.dependencies['@capacitor/device'] === '8.0.3' && lock.packages['node_modules/@capacitor/device'].version === '8.0.3' && lock.packages[''].dependencies['@capacitor/device'] === '8.0.3');
ck('C3 app.js reads the id with Device.getId and hands it to the credits glue', /import \{ Device \} from '@capacitor\/device'/.test(app) && /Device\.getId\(\)/.test(app) && /aid: function \(\)/.test(app));
ck('C4 app.js opens the dialog when no credit is left', /gr\.code === 'no_credit' && CUIx && CUIx\.noCredit\(?/.test(app) || /gr\.code === 'no_credit' && CUIx && CUIx\.noCredit/.test(app));
ck('C5 the dialog markup: title, text, Get credits, Close, hidden at start, outside the layout', /id="nocred"[^>]*hidden/.test(html) && /id="noctitle"/.test(html) && /id="noctext"/.test(html) && /id="nocgo"/.test(html) && /id="nocclose"/.test(html) && html.indexOf('id="nocred"') > html.indexOf('id="tsmodal"') && /\.tsbox \.ts-go\{/.test(css));
ck('C6 the Worker never stores or binds the raw phone id, only keyed hashes; table phones is in schema and migration', !/bind\([^)]*\bb\.aid\b/.test(hsrc) && /hmacHex\(env\.TICKET_SECRET, 'aid:'/.test(hsrc) && /CREATE TABLE IF NOT EXISTS phones/.test(schema) && /CREATE TABLE IF NOT EXISTS phones/.test(mig) && !/DROP|DELETE/i.test(mig));
ck('C7 the app sends a SHA-256 of the id with a fixed prefix, never the id', /sha\('ss-aid-1:' \+ id\)/.test(rd('src/credits.js')));

// ---- creditsui with a fake page: chip texts and the dialog ----
function elf(id) { var e = { id: id, hidden: false, textContent: '', disabled: false, value: '', l: {}, attrs: {}, addEventListener: function (t, f) { e.l[t] = f; }, setAttribute: function (k, v) { e.attrs[k] = v; }, focus: function () {}, scrollIntoView: function () {}, click: function () { if (e.l.click) e.l.click(); } }; return e; }
var ids = ['credbtn', 'credtxt', 'credact', 'credpanel', 'credcode', 'credapply', 'credmsg', 'tsmodal', 'tswidget', 'tsmsg', 'tscancel', 'nocred', 'noctitle', 'noctext', 'nocgo', 'nocclose'], els = {};
ids.forEach(function (i) { els[i] = elf(i); }); els.credpanel.hidden = true; els.nocred.hidden = true; els.tsmodal.hidden = true;
var cb = null, cur = { on: true, has: false, kind: null, balance: null };
var ui = CUI.attach({ doc: { getElementById: function (i) { return els[i] || null; } }, win: {}, cr: { onChange: function (f) { cb = f; }, state: function () { return cur; }, MSG: CRE.MSG }, sitekey: 'x' });
function chip(s) { cb(s); return els.credtxt.textContent + ' | ' + els.credact.textContent; }
ck('D1 before the first search and no answer from the Worker: Free searches, Get credits (no number invented)', chip({ on: true, has: false, kind: null, balance: null }) === 'Free searches | Get credits');
ck('D2 trial 19 left: free is said', chip({ on: true, has: true, kind: 'trial', balance: 19 }) === '19 free searches left | Get credits');
ck('D3 trial 1 left', chip({ on: true, has: true, kind: 'trial', balance: 1 }) === '1 free search left | Get credits');
ck('D4 trial 0 left: Free searches used', chip({ on: true, has: true, kind: 'trial', balance: 0 }) === 'Free searches used | Get credits');
ck('D5 trial balance unknown', chip({ on: true, has: true, kind: 'trial', balance: null }) === 'Free searches | Get credits');
ck('D6 paid code: no word free, Add credits', chip({ on: true, has: true, kind: 'paid', balance: 5 }) === '5 searches left | Add credits' && chip({ on: true, has: true, kind: 'paid', balance: 1 }) === '1 search left | Add credits' && chip({ on: true, has: true, kind: 'paid', balance: 0 }) === '0 searches left | Add credits');
ui.noCredit('trial');
ck('D7 dialog for a used-up trial: title, text with the address and Get credits, shown', els.nocred.hidden === false && els.noctitle.textContent === 'Free searches used' && /^Your free searches are used\. To continue, get credits: write to contact@smartsetu\.in, then enter your code under Get credits\.$/.test(els.noctext.textContent), els.noctext.textContent);
els.nocgo.click();
ck('D8 Get credits closes the dialog and opens the code panel', els.nocred.hidden === true && els.credpanel.hidden === false && els.credmsg.textContent.length > 10);
ui.noCredit('paid');
ck('D9 dialog for a paid code at zero', els.nocred.hidden === false && els.noctitle.textContent === 'No searches left' && /^You have no searches left\./.test(els.noctext.textContent));
els.nocclose.click();
ck('D10 Close closes the dialog and leaves the panel alone', els.nocred.hidden === true);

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
  var AID1 = 'a1b2c3d4e5f60718', AID2 = '0f9e8d7c6b5a4938';

  { var w = world(); var p1 = phone(w, AID1);
    var g = await spend(w, p1, 3);
    ck('E1 first install: trial made, 3 searches spent, 17 left', g.ok === true && g.balance === 17 && p1.mem.ss_aid === '1', g);
    var p2 = phone(w, AID1); g = await spend(w, p2, 1);
    ck('E2 reinstall (same Android ID, new storage): the 17 that were left come back, one is spent now = 16, NOT a new 20', g.ok === true && g.balance === 16, g);
    var rows = accts(w);
    ck('E3 the old trial account is emptied, the new one holds 16, one phone row points to the new one', rows.length === 2 && rows.filter(function (r) { return r.balance === 0; }).length === 1 && rows.filter(function (r) { return r.balance === 16; }).length === 1 && w.db.raw.prepare('SELECT COUNT(*) c FROM phones').get().c === 1, rows.map(function (r) { return r.balance; }));
    var p3 = phone(w, AID1); g = await spend(w, p3, 1);
    ck('E4 a second reinstall: 15 left', g.ok === true && g.balance === 15, g);
    var p4 = phone(w, AID2); g = await spend(w, p4, 1);
    ck('E5 a different phone (another Android ID) still gets its own 20 (19 after one search)', g.ok === true && g.balance === 19, g);
    var many = null; for (var i = 0; i < 12; i++) { many = phone(w, AID1); w.tick(11000); many.g = await many.cr.gate('r' + i, tok); if (!many.g.ok) break; }
    ck('E6 twelve more reinstalls of the same phone never hit the network sign-up limit (a reinstall does not use it up) and the balance only goes down by the searches', many.g.ok === true && many.g.balance === 15 - 12 - 0, many.g);
    var raw = JSON.stringify(w.db.raw.prepare('SELECT * FROM phones').all()) + JSON.stringify(w.db.raw.prepare('SELECT * FROM accounts').all()) + JSON.stringify(w.db.raw.prepare('SELECT * FROM devices').all());
    var h1 = crypto.createHash('sha256').update('ss-aid-1:' + AID1).digest('hex');
    ck('E7 the database holds neither the Android ID nor the hash the app sent', raw.indexOf(AID1) < 0 && raw.indexOf(h1) < 0 && /^[a-f0-9]{64}$/.test(w.db.raw.prepare('SELECT aid_hash h FROM phones').get().h));
  }
  { var w2 = world(); var q1 = phone(w2, AID1); var g2 = await spend(w2, q1, 20);
    ck('F1 all 20 free searches can be used, balance 0', g2.ok === true && g2.balance === 0, g2);
    g2 = await spend(w2, q1, 1);
    ck('F2 the 21st search: no credit, and the answer says it was a trial (so the screen shows the free-searches dialog)', g2.ok === false && g2.code === 'no_credit' && g2.kind === 'trial', g2);
    var q2 = phone(w2, AID1); g2 = await spend(w2, q2, 1);
    ck('F3 after a reinstall the used-up phone is still at zero (no new 20)', g2.ok === false && g2.code === 'no_credit' && g2.kind === 'trial', g2);
    ck('F4 the old app never sees a new trial either: its key is gone but the phone id is known', accts(w2).reduce(function (s, r) { return s + r.balance; }, 0) === 0);
  }
  { var w3 = world(); var old = phone(w3, null); var rr = await old.cr.gate('x', tok);
    ck('G1 an old build (no phone id) gets no new trial: update_required, nothing created', rr.ok === false && rr.code === 'update_required' && rr.msg === CRE.MSG.update && accts(w3).length === 0, rr);
    var adm = await w3.admin({ action: 'set_config', key: 'require_aid', value: 0 });
    ck('G2 the owner can switch the rule off with set_config require_aid 0', adm.ok === true);
    rr = await spend(w3, old, 4);
    ck('G3 with the rule off an old build gets its trial (legacy account, 16 left after 4)', rr.ok === true && rr.balance === 16 && !old.mem.ss_aid, rr);
    await w3.admin({ action: 'set_config', key: 'require_aid', value: 1 });
    var nw = phone(w3, AID1); nw.mem.ss_dev = old.mem.ss_dev; nw.mem.ss_trial = old.mem.ss_trial; nw.mem.ss_bal = old.mem.ss_bal; // the same install updated to the new build: storage stays
    rr = await spend(w3, nw, 1); await new Promise(function (r) { setTimeout(r, 50); });
    ck('G4 the updated app ties its old trial to the phone once (the /link call), balance 15', rr.ok === true && rr.balance === 15 && nw.mem.ss_aid === '1' && w3.calls.indexOf('/link') >= 0, [rr, nw.mem]);
    var again = phone(w3, AID1); rr = await spend(w3, again, 1);
    ck('G5 then a reinstall gets the 15 that were left, minus this search = 14, not 20', rr.ok === true && rr.balance === 14, rr);
    var calls = w3.calls.length; await spend(w3, nw, 1);
    ck('G6 the link call is not repeated once it worked', w3.calls.slice(calls).indexOf('/link') < 0);
    var lk = await w3.post(URL0 + '/link', { key: 'TR-' + 'A'.repeat(32), aid: crypto.createHash('sha256').update('z').digest('hex') });
    ck('G7 /link with an unknown key = 404 bad_code, a bad body = 400', lk.status === 404 && lk.data.reason === 'bad_code' && (await w3.post(URL0 + '/link', { key: 'x', aid: 'y' })).status === 400, lk);
  }
  { var w4 = world(); var d1 = phone(w4, AID1); await spend(w4, d1, 2);
    w4.db.raw.prepare("UPDATE accounts SET disabled = 1 WHERE kind = 'trial'").run();
    var d2 = phone(w4, AID1); var gg = await spend(w4, d2, 1);
    ck('H1 a trial the owner switched off stays off after a reinstall (disabled message)', gg.ok === false && gg.code === 'disabled' && gg.msg === CRE.MSG.disabled, gg);
  }
  { var w5 = world(); var bad = phone(w5, null, { aid: async function () { throw new Error('plugin missing'); } });
    var gb = await bad.cr.gate('x', tok);
    ck('I1 the phone id cannot be read: clear message, nothing sent to /trial', gb.ok === false && gb.code === 'no_device_id' && gb.msg === CRE.MSG.noDeviceId && w5.calls.indexOf('/trial') < 0 && /contact@smartsetu\.in/.test(gb.msg), gb);
    var empty = phone(w5, '', {}); gb = await empty.cr.gate('x', tok);
    ck('I2 an empty id is the same: no trial', gb.ok === false && gb.code === 'no_device_id' && accts(w5).length === 0, gb);
  }
  { var w6 = world(); var ahx = crypto.createHash('sha256').update('ss-aid-1:' + AID2).digest('hex');
    var tr = await w6.post(URL0 + '/trial', { key: 'TR-' + 'B'.repeat(32), dev: 'd'.repeat(32), token: 't', v: '0.10.42', aid: ahx });
    ck('J1 direct call with a valid id hash: trial created, not transferred', tr.status === 200 && tr.data.created === true && tr.data.transferred === false && tr.data.balance === 20, tr);
    var tr2 = await w6.post(URL0 + '/trial', { key: 'TR-' + 'C'.repeat(32), dev: 'd'.repeat(32), token: 't', v: '0.10.42', aid: ahx });
    ck('J2 same id, new key: transferred, 20 (nothing spent)', tr2.status === 200 && tr2.data.transferred === true && tr2.data.balance === 20, tr2);
    var tr3 = await w6.post(URL0 + '/trial', { key: 'TR-' + 'D'.repeat(32), dev: 'd'.repeat(32), token: 't', v: '0.10.42', aid: 'NOTHEX' });
    ck('J3 a malformed id counts as no id: update_required', tr3.status === 503 && tr3.data.reason === 'update_required', tr3);
    w6.db.raw.prepare('INSERT INTO phones(aid_hash, trial_hash, first_seen) VALUES(?, ?, ?)').run('9'.repeat(64), 'f'.repeat(64), 0);
    var ah9 = null; // a half-finished first request of a phone (row, no account) blocks a parallel second one for 30 s only
    var w7 = world(); var ahy = crypto.createHash('sha256').update('ss-aid-1:y').digest('hex');
    var keyH = await (async function () { var ac = await w7.post(URL0 + '/trial', { key: 'TR-' + 'E'.repeat(32), dev: 'd'.repeat(32), token: 't', v: '0.10.42', aid: ahy }); return ac; })();
    w7.db.raw.prepare("DELETE FROM accounts").run(); w7.db.raw.prepare("UPDATE phones SET first_seen = ?").run(w7.now());
    var bz = await w7.post(URL0 + '/trial', { key: 'TR-' + 'F'.repeat(32), dev: 'd'.repeat(32), token: 't', v: '0.10.42', aid: ahy });
    ck('J4 a phone row whose account is not there yet (first request still running) = busy', bz.status === 503 && bz.data.reason === 'busy', bz);
    w7.tick(31000); bz = await w7.post(URL0 + '/trial', { key: 'TR-' + 'F'.repeat(32), dev: 'd'.repeat(32), token: 't', v: '0.10.42', aid: ahy });
    ck('J5 after 30 s the stale row no longer blocks (a failed first try is not a ban)', bz.status === 200 && bz.data.created === true && bz.data.balance === 20, bz);
  }
  { var dbm = makeDb('CREATE TABLE accounts(code_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT, balance INTEGER NOT NULL DEFAULT 0, max_devices INTEGER NOT NULL DEFAULT 2, rate_per_min INTEGER NOT NULL DEFAULT 6, disabled INTEGER NOT NULL DEFAULT 0, unlimited INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, last_used INTEGER NOT NULL DEFAULT 0, spent_total INTEGER NOT NULL DEFAULT 0, refund_day TEXT NOT NULL DEFAULT \'\', refund_n INTEGER NOT NULL DEFAULT 0);');
    dbm.raw.prepare("INSERT INTO accounts(code_hash, kind, balance, created) VALUES('x', 'trial', 7, 1)").run();
    dbm.raw.exec(mig); dbm.raw.exec(mig);
    ck('K1 migrate_c6d.sql adds the table, can run twice, keeps old rows', dbm.raw.prepare('SELECT COUNT(*) c FROM phones').get().c === 0 && dbm.raw.prepare('SELECT balance b FROM accounts').get().b === 7);
  }
}
main().then(function () { console.log('test_c6d: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }, function (e) { console.log('FAIL main ' + (e && e.stack || e)); process.exit(1); });
