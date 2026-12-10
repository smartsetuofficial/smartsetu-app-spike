/* smartsetu app / test_credits_app (C4b-1, D-167). Run: node test_credits_app.js (from code/app-spike, needs Node 22.13 or newer and the folder code/credits-worker next to it).
 * Part A: static checks of the wiring (app.js, creditsui.js, index.html, app.css). Part B: src/credits.js against the REAL credits Worker code (handler.mjs) on SQLite in memory
 * (stands in for D1) with a fake Turnstile. Nothing here touches the network, a phone or the live Worker. */
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var CRE = require('./src/credits.js');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + (d === undefined ? '' : ' ' + JSON.stringify(d))); } }
function rd(f) { return fs.readFileSync(path.join(__dirname, f), 'utf8'); }

// ---------- Part A: static wiring ----------
var app = rd('src/app.js'), crs = rd('src/credits.js'), cui = rd('src/creditsui.js'), html = rd('www/index.html'), css = rd('www/app.css'), pkg = JSON.parse(rd('package.json'));
ck('A1 version 0.10.42 in app.js and package.json', /VERSION = '0\.10\.42'/.test(app) && pkg.version === '0.10.42', pkg.version);
ck('A2 app.js wires credits: require, Worker address, site key (public), one CR object', /require\('\.\/credits\.js'\)/.test(app) && /require\('\.\/creditsui\.js'\)/.test(app) && app.indexOf("CREDITS_URL = 'https://smartsetu-credits.smartsetuofficial.workers.dev'") > 0 && app.indexOf("TS_SITEKEY = '0x4AAAAAAGW5742tT1-7NOaV'") > 0 && (app.match(/CRE\.make\(/g) || []).length === 1);
var iRun = app.indexOf('async function startRun'), iGate = app.indexOf('CR.gate(q, CUIx'), iLiveQ = app.indexOf('live.q = q; live.t0 = Date.now()');
ck('A3 the gate sits inside startRun, before the engine starts, and only for a new search (not the "other stores" run)', iRun > 0 && iGate > iRun && iGate < iLiveQ && /if \(!extra\) \{ \/\/ C4b-1/.test(app));
ck('A4 a failed gate returns without starting anything and shows the message', /if \(!gr\.ok\) \{ var shown = false;[^\n]*say\(shown \? '' : gr\.msg\);[^\n]*return; \}/.test(app));
ck('A5 refund happens in exactly three places (cancel before any store, 0 rows, engine could not run) plus a late ticket of a cancelled gate', (app.match(/refundTk\(curTk\)/g) || []).length === 3 && /CR\.refund\(gr\.ticket\)/.test(app));
ck('A6 0 result rows refunds, rows mark the ticket done', /W\.rowsOf\(finView\)\.length\) curTk\.done = true; else refundTk\(curTk\)/.test(app));
ck('A7 /redeem is NOT used in the app (it belongs to the AI Worker, C5), no raw search text sent', !/['"]\/redeem['"]/.test(app + crs + cui) && /sha\(n\)/.test(crs) && !/body = \{[^}]*q:/.test(crs));
ck('A8 no innerHTML, eval or fetch( in the new files; the check script loads only from challenges.cloudflare.com', !/innerHTML|eval\(|fetch\(/.test(crs + cui) && /^https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js\?render=explicit$/.test(require('./src/creditsui.js').TS_SRC));
var ids = (cui.match(/\$\('([a-z]+)'\)/g) || []).map(function (s) { return s.slice(3, -2); });
ck('A9 every id creditsui.js reads exists in index.html (' + ids.length + ' ids)', ids.length >= 10 && ids.every(function (i) { return html.indexOf('id="' + i + '"') > 0; }), ids.filter(function (i) { return html.indexOf('id="' + i + '"') < 0; }));
ck('A10 chip and panel wording: number shown, Get credits, contact address, hint equals the page text', /s\.trial \+ \(s\.trial === 1 \? ' free search' : ' free searches'\)/.test(cui) && /'Get credits'/.test(cui) && /'Add credits'/.test(cui) && require('./src/creditsui.js').TRIAL_SHOWN === undefined && html.indexOf('>Free searches</span>') > 0 && html.indexOf('>20 free searches</span>') < 0 && html.indexOf('>Get credits</span>') > 0 && html.indexOf(require('./src/creditsui.js').HINT + '</p>') > 0 && /Get credits/.test(CRE.MSG.noCredit) && !/'Enter code'|'Free searches included'|>Enter code<|>Free searches included</.test(cui + html));
ck('A10 the credit chip and panel are between the search form and the card row; the check dialog is outside the layout (before the scripts)', html.indexOf('</form>') < html.indexOf('id="credbtn"') && html.indexOf('id="credpanel"') < html.indexOf('id="cardsbtn"') && html.indexOf('id="tsmodal"') > html.indexOf('</footer>') && html.indexOf('id="tsmodal"') < html.indexOf('bundle.js'));
ck('A11 css defines every new class', ['.credchip', '.credpanel', '.tsmodal', '.tsbox', '#tswidget'].every(function (c) { return css.indexOf(c) >= 0; }));
ck('A12 the chip starts hidden; no free-trial number is written in the app (D-214): the chip number comes from the Worker', /id="credbtn"[^>]*hidden/.test(html) && !/TRIAL_SHOWN/.test(cui) && !/\b\d+ free\b/.test(cui + crs + html));
ck('A13 member messages name the official contact and every message is a string or a function', crs.indexOf('contact@smartsetu.in') > 0 && Object.keys(CRE.MSG).every(function (k) { return typeof CRE.MSG[k] === 'string' || typeof CRE.MSG[k] === 'function'; }));
ck('A14 no secret-looking literal in the new files', !/(sk_|whsec|BEGIN [A-Z ]*PRIVATE|AKIA[0-9A-Z]{8}|ADMIN_SECRET|TURNSTILE_SECRET|TICKET_SECRET)/.test(crs + cui + app));

// ---------- Part B: credits.js against the real Worker code ----------
async function main() {
  var DatabaseSync;
  try { DatabaseSync = (await import('node:sqlite')).DatabaseSync; } catch (e) { ck('B0 node:sqlite is available (Node 22.13 or newer)', false, String(e && e.message)); return; }
  var wdir = path.join(__dirname, '..', 'credits-worker');
  if (!fs.existsSync(path.join(wdir, 'handler.mjs'))) { ck('B0 code/credits-worker is next to app-spike', false); return; }
  var handle = (await import('file://' + path.join(wdir, 'handler.mjs').replace(/\\/g, '/'))).handle;
  var schema = fs.readFileSync(path.join(wdir, 'schema.sql'), 'utf8');
  var ADMIN = 'test-admin-secret-not-real', SECRET = 'test-ticket-secret-not-real', URL0 = 'https://c.test';
  function makeDb() {
    var sql = new DatabaseSync(':memory:'); sql.exec(schema);
    var mk = function (q, a) { return {
      bind: function () { return mk(q, Array.prototype.slice.call(arguments)); },
      run: async function () { if (/^\s*select/i.test(q)) return { results: sql.prepare(q).all.apply(sql.prepare(q), a).map(function (r) { return Object.assign({}, r); }), meta: { changes: 0 }, success: true }; var r = sql.prepare(q).run.apply(sql.prepare(q), a); return { results: [], meta: { changes: Number(r.changes) }, success: true }; },
      all: async function () { var st = sql.prepare(q); return { results: st.all.apply(st, a).map(function (r) { return Object.assign({}, r); }), meta: { changes: 0 }, success: true }; },
      first: async function () { var st = sql.prepare(q), r = st.all.apply(st, a)[0]; return r ? Object.assign({}, r) : null; } }; };
    return { prepare: function (q) { return mk(q, []); }, raw: sql };
  }
  function world() {
    var db = makeDb(), clock = 1800000000000, tsOk = true, env = { DB: db, TICKET_SECRET: SECRET, ADMIN_SECRET: ADMIN, TURNSTILE_SECRET: 'x' };
    var deps = { now: function () { return clock; }, fetch: async function () { return { json: async function () { return { success: tsOk }; } }; } };
    var w = { db: db, calls: [], dropReply: 0, down: false, tick: function (ms) { clock += ms; }, setTs: function (v) { tsOk = v; } };
    w.post = async function (u, body) {
      if (w.down) throw new Error('network');
      var p = u.replace(URL0, '');
      var r = await handle(new Request(URL0 + p, { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.9', 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, deps);
      w.calls.push(p);
      if (w.dropReply > 0) { w.dropReply--; throw new Error('reply lost'); } // the Worker did the work, the phone never heard
      return { status: r.status, data: await r.json() };
    };
    w.admin = async function (body) { var r = await handle(new Request(URL0 + '/admin', { method: 'POST', headers: { authorization: 'Bearer ' + ADMIN }, body: JSON.stringify(body) }), env, deps); return r.json(); };
    return w;
  }
  function phone(w, over) {
    var mem = {}, st = { getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = String(v); }, removeItem: function (k) { delete mem[k]; } };
    var cr = CRE.make(Object.assign({ url: URL0, post: w.post, storage: st, version: '0.10.42', aid: async function () { return crypto.randomBytes(8).toString('hex'); }, rand: function (n) { return crypto.randomBytes(n).toString('hex'); }, sha256: async function (s) { return crypto.createHash('sha256').update(s).digest('hex'); } }, over || {}));
    return { cr: cr, mem: mem };
  }
  var accts = function (w) { return w.db.raw.prepare('SELECT * FROM accounts').all(); };
  var noAsk = function () { throw new Error('asked for a token when there was no need'); };

  // off: no address = old behaviour (tests of the old app rely on it)
  { var ph0 = CRE.make({ url: '', post: null }); var g0 = await ph0.gate('x', null); ck('B1 no credit address = the gate lets the search through, no ticket', g0.ok === true && g0.off === true && g0.ticket === null && ph0.on() === false); }

  // first Compare: Turnstile -> trial -> spend
  var w = world(), p1 = phone(w), t1;
  var g = await p1.cr.gate('boAt Airdopes 141', async function () { return null; });
  ck('B2 no quick check token = no search, no account made', g.ok === false && g.code === 'no_token' && g.msg === CRE.MSG.noCheck && accts(w).length === 0, g);
  g = await p1.cr.gate('boAt Airdopes 141', async function () { return 'tok'; });
  t1 = g.ticket;
  ck('B3 token -> trial account from the Worker, one credit taken, ticket back', g.ok === true && typeof t1 === 'string' && t1.indexOf('.') > 0 && g.balance === 19 && p1.cr.state().kind === 'trial' && p1.cr.state().balance === 19, g);
  ck('B4 the phone keeps only a device id, the trial key, the balance and a done flag of the phone link', Object.keys(p1.mem).sort().join() === 'ss_aid,ss_bal,ss_dev,ss_trial' && /^TR-[A-F0-9]{32}$/.test(p1.mem.ss_trial) && /^[a-f0-9]{32}$/.test(p1.mem.ss_dev), Object.keys(p1.mem));
  var dump = JSON.stringify(['accounts', 'devices', 'tickets', 'trials_ip', 'daily', 'config'].map(function (t) { return w.db.raw.prepare('SELECT * FROM ' + t).all(); }));
  ck('B5 the Worker never stores the search text, the raw trial key or the raw IP', dump.toLowerCase().indexOf('airdopes') < 0 && dump.indexOf(p1.mem.ss_trial) < 0 && dump.indexOf('203.0.113.9') < 0);
  w.tick(11000);
  g = await p1.cr.gate('boat   AIRDOPES 141', noAsk);
  var tq = w.db.raw.prepare('SELECT qhash FROM tickets').all().map(function (r) { return r.qhash; });
  ck('B6 second Compare does not ask for the check again; same words in other spacing or case give the same hash', g.ok === true && g.balance === 18 && tq.length === 2 && tq[0] === tq[1], { g: g.ok, tq: tq.length });
  // refund once
  var rf = await p1.cr.refund(t1);
  ck('B7 refund gives the credit back once', rf.ok === true && rf.refunded === true && p1.cr.state().balance === 19, rf);
  rf = await p1.cr.refund(t1);
  ck('B8 a second refund of the same ticket gives nothing', rf.ok === true && rf.refunded === false && accts(w)[0].balance === 19, rf);
  rf = await p1.cr.refund(t1.slice(0, -3) + 'AAA');
  ck('B9 a changed ticket is refused', rf.ok === false, rf);
  // too fast
  g = await p1.cr.gate('another phone', noAsk);
  ck('B10 two Compares inside the minimum gap: no ticket, no credit taken, a clear wait message', g.ok === false && g.code === 'too_fast' && /wait \d+ seconds/.test(g.msg) && accts(w)[0].balance === 19, g);
  // zero balance
  w.tick(11000); w.db.raw.prepare('UPDATE accounts SET balance = 0').run();
  g = await p1.cr.gate('x phone', noAsk);
  ck('B11 balance 0 = no search, message with the contact, nothing debited below 0', g.ok === false && g.code === 'no_credit' && g.msg === CRE.MSG.noCredit && accts(w)[0].balance === 0 && p1.cr.state().balance === 0, g);

  // paid code
  var mint = await w.admin({ action: 'mint', n: 5, label: 'c4b test' }); var CODE = mint.code;
  var e = await p1.cr.enterCode('  ' + CODE.toLowerCase() + ' ');
  ck('B12 entering a code (lower case, spaces) is accepted by the Worker and the balance shows', e.ok === true && e.balance === 5 && p1.cr.state().kind === 'paid' && p1.cr.state().balance === 5, e);
  w.tick(11000); g = await p1.cr.gate('paid search', noAsk);
  ck('B13 with a paid code the paid account is charged, the old trial is untouched', g.ok === true && g.balance === 4 && accts(w).filter(function (a) { return a.kind === 'trial'; })[0].balance === 0, g);
  var p2 = phone(w); e = await p2.cr.enterCode('SS-AAAA-BBBB-CCCC');
  ck('B14 an unknown code is refused and not kept', e.ok === false && e.msg === CRE.MSG.badCode && !p2.mem.ss_code, e);
  e = await p2.cr.enterCode('abc'); ck('B15 a wrong shape is refused without asking the Worker', e.ok === false && e.code === 'bad_format', e);
  e = await p2.cr.enterCode('TR-' + 'A'.repeat(32)); ck('B16 a trial-style key typed as a code is refused', e.ok === false && e.code === 'bad_format', e);
  // device limit: 2 phones allowed
  await p2.cr.enterCode(CODE); w.tick(11000); g = await p2.cr.gate('phone two', noAsk);
  var p3 = phone(w); await p3.cr.enterCode(CODE); w.tick(11000); var g3 = await p3.cr.gate('phone three', noAsk);
  ck('B17 a code works on 2 phones, the 3rd phone is refused with a clear message and no credit is taken', g.ok === true && g3.ok === false && g3.msg === CRE.MSG.deviceLimit && accts(w).filter(function (a) { return a.kind === 'paid'; })[0].balance === 3, { g: g.ok, g3: g3 });
  // revoke
  await w.admin({ action: 'revoke', code: CODE }); w.tick(11000); g = await p1.cr.gate('after revoke', noAsk);
  ck('B18 a revoked code stops', g.ok === false && g.msg === CRE.MSG.disabled, g);
  var p4 = phone(w); e = await p4.cr.enterCode(CODE); ck('B19 a revoked code cannot be entered on a new phone', e.ok === false && e.msg === CRE.MSG.disabled && !p4.mem.ss_code, e);

  // owner test code (Full Test): unlimited
  var om = await w.admin({ action: 'mint', n: 0, label: 'owner test', unlimited: true }); var p5 = phone(w); e = await p5.cr.enterCode(om.code);
  var okAll = true; for (var i = 0; i < 12; i++) { w.tick(11000); var gi = await p5.cr.gate('full test search ' + i, noAsk); if (!gi.ok) okAll = false; }
  ck('B20 owner test code (unlimited, balance 0) passes 12 searches in a row and never costs a credit', e.ok === true && okAll && accts(w).filter(function (a) { return a.label === 'owner test'; })[0].balance === 0);

  // network trouble
  var p6 = phone(w); await p6.cr.enterCode((await w.admin({ action: 'mint', n: 3 })).code); w.down = true; w.tick(11000);
  g = await p6.cr.gate('offline', noAsk); w.down = false;
  ck('B21 Worker not reachable = no search, a clear message, nothing debited', g.ok === false && g.code === 'net' && g.msg === CRE.MSG.net && p6.cr.state().balance === 3, g);
  w.dropReply = 1; w.tick(11000); var before = w.db.raw.prepare('SELECT balance FROM accounts WHERE kind = \'paid\' ORDER BY created DESC LIMIT 1').get().balance;
  g = await p6.cr.gate('lost reply', noAsk); var after = w.db.raw.prepare('SELECT balance FROM accounts WHERE kind = \'paid\' ORDER BY created DESC LIMIT 1').get().balance;
  ck('B22 the Worker answered but the phone did not hear: the repeat uses the same request id, ONE credit is taken, a ticket arrives', g.ok === true && before - after === 1 && w.calls.filter(function (c) { return c === '/spend'; }).length >= 2, { before: before, after: after });
  // kill switch and old app
  await w.admin({ action: 'set_config', key: 'kill_switch', value: 1 }); w.tick(11000); g = await p6.cr.gate('killed', noAsk);
  ck('B23 kill switch on = no search and the "off for now" message', g.ok === false && g.msg === CRE.MSG.off, g);
  await w.admin({ action: 'set_config', key: 'kill_switch', value: 0 }); await w.admin({ action: 'set_config', key: 'min_app_version', value: '0.10.43' }); w.tick(11000); g = await p6.cr.gate('old app', noAsk);
  ck('B24 an app older than the minimum version is told to update, no credit taken', g.ok === false && g.msg === CRE.MSG.update, g);
  await w.admin({ action: 'set_config', key: 'min_app_version', value: '0.0.0' });
  // trial row missing on the server (reset): the phone forgets it and asks for the check again
  var w2 = world(), q1 = phone(w2); await q1.cr.gate('first', async function () { return 'tok'; }); w2.db.raw.exec('DELETE FROM accounts'); w2.tick(11000);
  g = await q1.cr.gate('after reset', noAsk);
  ck('B25 a trial the server no longer knows is dropped on the phone (next Compare asks for the check once more)', g.ok === false && g.code === 'trial_gone' && !q1.mem.ss_trial, g);
  // trial refused
  var w3 = world(), q3 = phone(w3); w3.setTs(false); g = await q3.cr.gate('x', async function () { return 'bad'; });
  ck('B26 a failed quick check gives no trial', g.ok === false && g.code === 'turnstile' && g.msg === CRE.MSG.turnstile && accts(w3).length === 0, g);
  // display: listeners get the state
  var seen = []; var w4 = world(), q4 = phone(w4); q4.cr.onChange(function (s) { seen.push(s.balance); }); await q4.cr.gate('x', async function () { return 'tok'; });
  ck('B27 the screen is told the new balance after the trial and the spend', seen.length >= 2 && seen[seen.length - 1] === 19, seen);
  // storage broken (private mode): memory only, still works
  var q5 = phone(w4, { storage: { getItem: function () { throw new Error('no'); }, setItem: function () { throw new Error('no'); }, removeItem: function () { throw new Error('no'); } } });
  g = await q5.cr.gate('x', async function () { return 'tok'; }); ck('B28 a phone whose storage throws still works for this run (memory only)', g.ok === true, g);
}
main().then(function () { console.log('test_credits_app: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }, function (e) { console.log('FAIL main ' + (e && e.stack || e)); process.exit(1); });
