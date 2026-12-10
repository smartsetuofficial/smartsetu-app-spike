/* D-215 offline test (the app installs its own update). Run: node test_d215.js (from code/app-spike).
 * Checks the JS flow with a fake native plugin, the Java source (static), both workflows, app.js wiring and version 0.10.44.
 * The Java itself is compiled only on GitHub; this test cannot prove it compiles or installs on a phone. */
'use strict';
var fs = require('fs'), path = require('path');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + JSON.stringify(d)); } }
function rd(p) { return fs.readFileSync(path.join(__dirname, p), 'utf8'); }
var INS = require('./src/installer.js');

function fake(o) {
  var calls = [], listeners = {};
  var p = {
    calls: calls, listeners: listeners,
    canInstall: function () { calls.push('canInstall'); return o.canInstall ? o.canInstall() : Promise.resolve({ allowed: true }); },
    openSettings: function () { calls.push('openSettings'); return o.openSettings ? o.openSettings() : Promise.resolve(); },
    install: function () { calls.push('install'); return o.install ? o.install() : Promise.resolve(); },
    addListener: function (n, f) { listeners[n] = f; return Promise.resolve({ remove: function () {} }); }
  };
  return p;
}
function flow(o, done) { var pages = 0, pl = fake(o || {}); var ins = INS.make({ plugin: pl, openPage: function () { pages++; } }); ins.run().then(function (r) { done(r, pages, pl, function () { return pages; }); }); }

var queue = [];
queue.push(function (next) { flow({}, function (r, pages, pl) { ck('allowed: install runs, result started, no page', r === 'started' && pages === 0 && pl.calls.join() === 'canInstall,install', [r, pages, pl.calls]); next(); }); });
queue.push(function (next) { flow({ canInstall: function () { return Promise.resolve({ allowed: false }); } }, function (r, pages, pl) { ck('not allowed: settings opens, no install, no page', r === 'settings' && pages === 0 && pl.calls.join() === 'canInstall,openSettings', [r, pages, pl.calls]); next(); }); });
queue.push(function (next) { var pages = 0; INS.make({ plugin: null, openPage: function () { pages++; } }).run().then(function (r) { ck('no native plugin: page opens once', r === 'page' && pages === 1, [r, pages]); next(); }); });
queue.push(function (next) { flow({ canInstall: function () { return Promise.reject(new Error('x')); } }, function (r, pages) { ck('canInstall fails: page opens once', r === 'page' && pages === 1, [r, pages]); next(); }); });
queue.push(function (next) { flow({ install: function () { return Promise.reject(new Error('failed')); } }, function (r, pages) { ck('install fails: page opens once', r === 'page' && pages === 1, [r, pages]); next(); }); });
queue.push(function (next) { flow({ install: function () { return Promise.reject(new Error('busy')); } }, function (r, pages) { ck('busy: nothing opens', r === 'busy' && pages === 0, [r, pages]); next(); }); });
queue.push(function (next) { flow({ canInstall: function () { return { allowed: false }; }, openSettings: function () { return Promise.reject(new Error('settings')); } }, function (r, pages) { ck('settings call fails: page opens once', r === 'page' && pages === 1, [r, pages]); next(); }); });
queue.push(function (next) { flow({}, function (r, pages, pl, live) { var f = pl.listeners.installState; ck('listener installed', typeof f === 'function'); f({ state: 'failed' }); f({ state: 'failed' }); ck('failed state: page opens once even if told twice', live() === 1, live()); next(); }); });
queue.push(function (next) { flow({}, function (r, pages, pl, live) { var f = pl.listeners.installState; f({ state: 'cancelled' }); f({ state: 'confirm' }); f({ state: 'done' }); f(null); ck('cancelled, confirm, done and junk: no page', live() === 0, live()); next(); }); });
queue.push(function (next) { var pl = fake({}); pl.addListener = function () { throw new Error('boom'); }; var pages = 0; INS.make({ plugin: pl, openPage: function () { pages++; } }).run().then(function (r) { ck('addListener throws: install still runs', r === 'started' && pages === 0, [r, pages]); next(); }); });
queue.push(function (next) { var pl = fake({}), pages = 0, ins = INS.make({ plugin: pl, openPage: function () { pages++; throw new Error('x'); } }); ins.run(); pl.listeners.installState({ state: 'failed' }); ck('openPage throwing does not escape', pages === 1); next(); });

// ---- Java source (static) ----
var j = rd('android-src/InstallerPlugin.java');
ck('java: placeholder package line first', /^package PKGPLACEHOLDER;\n/.test(j));
ck('java: plugin name matches the JS name', /@CapacitorPlugin\(name = "SmartSetuInstaller"\)/.test(j) && /registerPlugin\('SmartSetuInstaller'\)/.test(rd('src/app.js')));
var urls = j.match(/https?:\/\/[^"\s]+/g) || [];
ck('java: exactly one web address, the fixed release APK', urls.length === 1 && urls[0] === 'https://github.com/smartsetuofficial/smartsetu-releases/releases/latest/download/SmartSetu.apk', urls);
ck('java: install takes no address from the caller', !/call\.getString/.test(j));
ck('java: only github.com and githubusercontent.com hosts, https only, redirects checked', /h\.equals\("github\.com"\) \|\| h\.endsWith\("\.githubusercontent\.com"\)/.test(j) && /"https"\.equals\(url\.getProtocol\(\)\)/.test(j) && /setInstanceFollowRedirects\(false\)/.test(j));
ck('java: size limits and PK check', /MAX_BYTES/.test(j) && /MIN_BYTES/.test(j) && /head\[0\] != 'P' \|\| head\[1\] != 'K'/.test(j));
ck('java: session install, no-prompt request on Android 12+, mutable pending intent', /MODE_FULL_INSTALL/.test(j) && /SDK_INT >= 31\) p\.setRequireUserAction\(PackageInstaller\.SessionParams\.USER_ACTION_NOT_REQUIRED\)/.test(j) && /FLAG_MUTABLE/.test(j));
ck('java: confirm screen handled (STATUS_PENDING_USER_ACTION, EXTRA_INTENT, new task)', /STATUS_PENDING_USER_ACTION/.test(j) && /Intent\.EXTRA_INTENT/.test(j) && /FLAG_ACTIVITY_NEW_TASK/.test(j));
ck('java: receiver registered not-exported on Android 13+ and unregistered', /RECEIVER_NOT_EXPORTED/.test(j) && /unregisterReceiver/.test(j));
ck('java: states confirm, done, cancelled, failed', ['confirm', 'done', 'cancelled', 'failed'].every(function (s) { return j.indexOf('event("' + s + '")') > 0; }));
ck('java: unknown-apps check and settings page', /canRequestPackageInstalls\(\)/.test(j) && /ACTION_MANAGE_UNKNOWN_APP_SOURCES/.test(j));
ck('java: apk file removed after use', /deleteApk\(\)/.test(j) && /getCacheDir\(\)/.test(j));
ck('java: no reflection, no dex loading, nothing run from data', !/Class\.forName|DexClassLoader|getMethod|Runtime\.getRuntime|ProcessBuilder/.test(j));

// ---- workflows ----
['apk.yml', 'release-apk.yml'].forEach(function (f) {
  var s = rd('.github/workflows/' + f);
  var iMain = s.indexOf('- name: Keep WebView text at 100 percent (S23-26, D-170)'), iIns = s.indexOf('- name: Add the in-app update installer (D-215)'), iIcon = s.indexOf('- name: Apply SmartSetu icon and splash');
  ck(f + ' installer step once, after the MainActivity step, before the icon step', iIns > 0 && s.split('Add the in-app update installer (D-215)').length === 2 && iMain < iIns && iIns < iIcon, [iMain, iIns, iIcon]);
  var a = s.indexOf('registerPlugin(InstallerPlugin.class);'), b = s.indexOf('super.onCreate(savedInstanceState);');
  ck(f + ' registers the plugin before super.onCreate', a > 0 && b > a && s.split('registerPlugin(InstallerPlugin.class);').length === 3, [a, b]); // 2 = the heredoc line and the grep check
  ck(f + ' adds both permissions with exact names', /android\.permission\.REQUEST_INSTALL_PACKAGES/.test(s) && /android\.permission\.UPDATE_PACKAGES_WITHOUT_USER_ACTION/.test(s));
  ck(f + ' stops loudly when something is missing', /MainActivity\.java not found"; exit 1/.test(s) && /package line not replaced, stop"; exit 1/.test(s) && /grep -q 'android\.permission\.REQUEST_INSTALL_PACKAGES' "\$M"/.test(s));
});

// ---- app wiring and version ----
var app = rd('src/app.js'), idx = rd('www/index.html'), pkg = JSON.parse(rd('package.json')), lock = JSON.parse(rd('package-lock.json'));
ck('version 0.10.44 in app, package, lock (both places)', /VERSION = '0\.10\.44'/.test(app) && pkg.version === '0.10.44' && lock.version === '0.10.44' && lock.packages[''].version === '0.10.44');
ck('app: registerPlugin imported and installer module required', /import \{ CapacitorHttp, registerPlugin \} from '@capacitor\/core'/.test(app) && /require\('\.\/installer\.js'\)/.test(app));
ck('app: Update click goes through the installer, page fallback uses the data page address', /INS\.run\(\)/.test(app) && /InAppBrowser\.open\(\{ url: updInfo\.url \}\)/.test(app));
ck('app: no APK address in app code (it lives only in the native file)', !/SmartSetu\.apk/.test(app) && !/releases\/latest/.test(app));
ck('app: settings state keeps the dialog open with a clear line', /Allow installs from SmartSetu, then tap Update again\./.test(app) && /if \(r === 'settings'\) \{ updBusy\(false\);[^}]*return; \}/.test(app));
ck('index: update text has an id, dialog markup unchanged otherwise', /<p id="updtext">A new version of SmartSetu is ready\./.test(idx) && /id="updgo"/.test(idx) && /id="updlater"/.test(idx));
ck('installer.js has no DOM and no network', !/document\.|window\.|fetch\(|XMLHttpRequest/.test(rd('src/installer.js').replace(/typeof window[^;]*;/g, '')));

(function go() { var q = queue.shift(); if (!q) { console.log('test_d215: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); } q(go); })();
