/* C6h offline test (D-182): the balance on the home chip is asked again on the real Android resume event (@capacitor/app), with the same 3 second limit, never during a search, and a missing or failing plugin never stops the page. The real refresh block of src/app.js is cut out of the file and run with fake page, fake plugin and fake clock.
 * Run: node test_c6h.js (from code/app-spike, Node 22 or newer). NOT proven here: a real phone, the real Android WebView. */
'use strict';
var fs = require('fs'), path = require('path');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + JSON.stringify(d === undefined ? '' : d)); } }
var rd = function (p) { return fs.readFileSync(path.join(__dirname, p), 'utf8'); };
var app = rd('src/app.js'), pkg = JSON.parse(rd('package.json')), lock = JSON.parse(rd('package-lock.json'));
var V = '0.10.44';

// ---- source checks ----
ck('S1 version 0.10.44 in app.js, package.json and both places of the lock', app.indexOf("VERSION = '" + V + "'") >= 0 && pkg.version === V && lock.version === V && lock.packages[''].version === V);
var pv = pkg.dependencies['@capacitor/app'], le = lock.packages['node_modules/@capacitor/app'];
ck('S2 the App plugin is a pinned 8.x dependency, the same in the lock, with an integrity hash and in the root of the lock', /^8\.\d+\.\d+/.test(String(pv)) && String(pv).split('.').length === 3 && le && le.version === pv && /^sha512-/.test(String(le.integrity)) && lock.packages[''].dependencies['@capacitor/app'] === pv, [pv, le && le.version]);
ck('S3 app.js imports the App plugin', app.indexOf("import { App as CapApp } from '@capacitor/app';") >= 0);
var start = app.indexOf('try { var lastRef = 0'), end = app.indexOf('// C6g (D-181): coming back', start);
ck('S4 the refresh block is found in app.js', start > 0 && end > start, [start, end]);
var block = start > 0 && end > start ? app.slice(start, end) : '';
ck('S5 the web events stay and the plugin is registered after them', block.indexOf("addEventListener('visibilitychange'") >= 0 && block.indexOf("window.addEventListener('focus', refAgain)") >= 0 && block.indexOf("window.addEventListener('focus', refAgain)") < block.indexOf('CapApp.addListener') && block.indexOf("'resume'") > 0 && block.indexOf("'appStateChange'") > 0);

// ---- run the real block with fakes ----
function run(capApp) {
  var out = { doc: { hidden: false, l: {}, addEventListener: function (t, f) { out.doc.l[t] = f; } }, win: { l: {}, addEventListener: function (t, f) { out.win.l[t] = f; } }, calls: 0, now: 100000 };
  var CR = { refreshBalance: function () { out.calls++; return Promise.resolve({ ok: true }); } };
  var Dt = { now: function () { return out.now; } };
  var fn = new Function('document', 'window', 'CR', 'CapApp', 'Date', 'var busy = false; ' + block + '\nreturn { setBusy: function (v) { busy = v; } };');
  out.api = fn(out.doc, out.win, CR, capApp, Dt);
  return out;
}
var cap1 = { regs: {}, addListener: function (n, f) { cap1.regs[n] = f; return Promise.resolve({ remove: function () {} }); } };
var r1 = block ? run(cap1) : null;
if (r1) {
  ck('B1 resume, appStateChange, visibilitychange and focus are all registered', typeof cap1.regs.resume === 'function' && typeof cap1.regs.appStateChange === 'function' && typeof r1.doc.l.visibilitychange === 'function' && typeof r1.win.l.focus === 'function');
  cap1.regs.resume();
  ck('B2 the resume event asks the server for the balance once', r1.calls === 1, r1.calls);
  cap1.regs.appStateChange({ isActive: true });
  ck('B3 a second event within 3 seconds does not ask again', r1.calls === 1, r1.calls);
  r1.now += 4000; cap1.regs.appStateChange({ isActive: false });
  ck('B4 going to the background (isActive false) does not ask', r1.calls === 1, r1.calls);
  cap1.regs.appStateChange({ isActive: true });
  ck('B5 coming back after 3 seconds asks again', r1.calls === 2, r1.calls);
  r1.api.setBusy(true); r1.now += 5000; cap1.regs.resume();
  ck('B6 never during a search (busy)', r1.calls === 2, r1.calls);
  r1.api.setBusy(false); cap1.regs.resume();
  ck('B7 right after the search it asks again', r1.calls === 3, r1.calls);
  r1.now += 4000; var threw = false; try { cap1.regs.appStateChange(); } catch (e) { threw = true; }
  ck('B8 an event without data does not throw and does not ask', !threw && r1.calls === 3, [threw, r1.calls]);
  r1.doc.hidden = true; r1.doc.l.visibilitychange();
  ck('B9 the web event while hidden does not ask', r1.calls === 3, r1.calls);
  r1.doc.hidden = false; r1.doc.l.visibilitychange();
  ck('B10 the web event when visible still asks (browser build)', r1.calls === 4, r1.calls);
  r1.now += 4000; r1.win.l.focus();
  ck('B11 the focus event still asks', r1.calls === 5, r1.calls);
}
var okThrow = true, r2 = null;
try { r2 = block ? run({ addListener: function () { throw new Error('no plugin'); } }) : null; } catch (e) { okThrow = false; }
ck('B12 a plugin that throws does not stop the page and the web listeners stay', okThrow && r2 && typeof r2.win.l.focus === 'function' && typeof r2.doc.l.visibilitychange === 'function');
var unhandled = 0; process.on('unhandledRejection', function () { unhandled++; });
if (block) run({ addListener: function () { return Promise.reject(new Error('not implemented')); } });
setTimeout(function () {
  ck('B13 a plugin that rejects leaves no unhandled rejection', unhandled === 0, unhandled);
  console.log('test_c6h: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}, 80);
