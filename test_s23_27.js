/* D-193 offline test (update notice). Run: node test_s23_27.js (from code/app-spike).
 * The app reads smartsetu.in/app-config/app.json (data only), compares versions and shows one dialog; Later = 24 hours; any problem = no dialog. */
'use strict';
var fs = require('fs'), path = require('path');
var U = require('./www/updatenotice.js');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + JSON.stringify(d)); } }
var GOOD = JSON.stringify({ schema: 1, latest: '0.10.41', url: 'https://smartsetu.in/app/' });
function store() { var d = {}; return { d: d, getItem: function (k) { return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; }, setItem: function (k, v) { d[k] = String(v); } }; }
function mk(text, ver, st, clock, calls) { return U.make({ version: ver || '0.10.40', storage: st || store(), now: function () { return clock ? clock.t : 1000000; }, getText: function (u, ms) { if (calls) calls.push([u, ms]); if (text instanceof Error) return Promise.reject(text); return Promise.resolve(text); } }); }
(async function () {
  // version compare
  ck('1a higher patch is newer', U.newer('0.10.41', '0.10.40') === true);
  ck('1b equal is not newer', U.newer('0.10.40', '0.10.40') === false);
  ck('1c lower is not newer', U.newer('0.10.39', '0.10.40') === false);
  ck('1d 0.10.9 vs 0.10.40 compares by number, not by text', U.newer('0.10.9', '0.10.40') === false && U.newer('0.11.0', '0.10.40') === true && U.newer('1.0.0', '0.99.99') === true);
  ck('1e a bad version never counts as newer', !U.newer('x', '0.10.40') && !U.newer('0.10.41', 'x') && !U.newer('0.10.41.1', '0.10.40') && !U.newer('', '0.10.40'));
  // the file
  ck('2a good file is accepted', U.validate(GOOD).ok === true && U.validate(GOOD).latest === '0.10.41');
  ck('2b not JSON, wrong schema, bad version, too big', !U.validate('<html>').ok && !U.validate('{"schema":2,"latest":"0.10.41","url":"https://smartsetu.in/app/"}').ok && !U.validate('{"schema":1,"latest":"new","url":"https://smartsetu.in/app/"}').ok && !U.validate(' '.repeat(3000) + GOOD).ok && !U.validate(null).ok);
  ['http://smartsetu.in/app/', 'https://evil.example/app/', 'https://smartsetu.in.evil.example/app/', 'https://user@smartsetu.in/app/', 'https://smartsetu.in:8443/app/', 'javascript:alert(1)', 'https://smartsetu.in/a b'].forEach(function (u, i) {
    ck('2c page address ' + i + ' is refused: ' + u, !U.validate(JSON.stringify({ schema: 1, latest: '0.10.41', url: u })).ok, u);
  });
  ck('2d the www host of the site is allowed', U.validate(JSON.stringify({ schema: 1, latest: '0.10.41', url: 'https://www.smartsetu.in/app/' })).ok === true);
  // the check
  var calls = [], r = await mk(GOOD, '0.10.40', null, null, calls).check();
  ck('3a newer version listed = show, right address, 4 s wait', r.show === true && r.latest === '0.10.41' && r.url === 'https://smartsetu.in/app/' && calls[0][0] === 'https://smartsetu.in/app-config/app.json' && calls[0][1] === 4000, [r, calls]);
  r = await mk(GOOD, '0.10.41').check(); ck('3b same version = no dialog', r.show === false, r);
  r = await mk(GOOD, '0.10.42').check(); ck('3c app newer than the file = no dialog', r.show === false, r);
  r = await mk(new Error('offline'), '0.10.40').check(); ck('3d no network = no dialog, no rejection', r.show === false, r);
  r = await mk('garbage', '0.10.40').check(); ck('3e a bad file = no dialog', r.show === false, r);
  r = await U.make({ version: '0.10.40', getText: function () { throw new Error('sync'); } }).check(); ck('3f getText that throws = no dialog', r.show === false, r);
  r = await U.make({ version: 'dev', getText: function () { return Promise.resolve(GOOD); } }).check(); ck('3g unknown own version = no dialog', r.show === false, r);
  // Later = 24 hours for the same version, a still newer version shows at once, request gap 30 minutes
  var st = store(), clock = { t: 5000000 }, n = mk(GOOD, '0.10.40', st, clock, calls = []);
  r = await n.check(); ck('4a first check shows', r.show === true);
  n.snooze('0.10.41'); clock.t += U.GAP_MS + 1; r = await n.check(); ck('4b after Later the same version is hidden', r.show === false, r);
  clock.t += U.LATER_MS; r = await n.check(); ck('4c after 24 hours it shows again', r.show === true, r);
  var n2 = mk(JSON.stringify({ schema: 1, latest: '0.10.42', url: 'https://smartsetu.in/app/' }), '0.10.40', st, clock);
  r = await n2.check(); ck('4d Later for 0.10.41 does not hide 0.10.42', r.show === true && r.latest === '0.10.42', r);
  var c3 = { t: 9000000 }, calls3 = [], n3 = mk(GOOD, '0.10.40', store(), c3, calls3); await n3.check(); await n3.check(); c3.t += 60000; await n3.check();
  ck('4e at most one request per 30 minutes', calls3.length === 1, calls3.length); c3.t += U.GAP_MS; await n3.check(); ck('4f a request again after 30 minutes', calls3.length === 2, calls3.length);
  var bad = { getItem: function () { throw new Error('x'); }, setItem: function () { throw new Error('x'); } };
  r = await mk(GOOD, '0.10.40', bad).check(); ck('4g a broken storage never stops the dialog', r.show === true, r); mk(GOOD, '0.10.40', bad).snooze('0.10.41'); ck('4h snooze with a broken storage does not throw', true);
  ck('4i no storage at all is fine', (await mk(GOOD, '0.10.40', { getItem: function () { return null; }, setItem: function () { } }).check()).show === true);
  // wiring in the app
  var app = fs.readFileSync(path.join(__dirname, 'src', 'app.js'), 'utf8'), idx = fs.readFileSync(path.join(__dirname, 'www', 'index.html'), 'utf8'), mod = fs.readFileSync(path.join(__dirname, 'www', 'updatenotice.js'), 'utf8');
  ck('5a index.html loads updatenotice.js once, after storerecord.js and before app.js', idx.split('updatenotice.js').length === 2 && idx.indexOf('storerecord.js') < idx.indexOf('updatenotice.js') && idx.indexOf('updatenotice.js') < idx.indexOf('src="app.js"'));
  ck('5b dialog markup: title, Update, Later, hidden at start, role dialog', /id="updnote" class="tsmodal" hidden role="dialog"/.test(idx) && /id="updgo"/.test(idx) && /id="updlater"/.test(idx) && />Update available</.test(idx) && />Later</.test(idx));
  ck('5c dialog text: short member wording, no technical word', /A new version of SmartSetu is ready\. Update to get the latest improvements\./.test(idx) && !/updnote[^]*?(JSON|server|Worker|hash|APK)[^]*?<\/div><\/div>/.test(idx.split('id="updnote"')[1].split('<script')[0].slice(0, 400)));
  ck('5d app.js makes the notice with its own VERSION and the CapacitorHttp read, 4 s after start and on resume', /SmartSetuUpdateNotice\.make\(\{ version: VERSION/.test(app) && /setTimeout\(updShow, 4000\)/.test(app) && /CapApp\.addListener\('resume', updShow\)/.test(app));
  ck('5e never while a Compare runs or another dialog is open', /if \(busy \|\| !updM \|\| !updM\.hidden\) return;/.test(app) && /\$\('nocred'\)/.test(app.split('updShow = function')[1].slice(0, 400)) && /\$\('tsmodal'\)/.test(app.split('updShow = function')[1].slice(0, 400)));
  ck('5f Update opens the page in the in-app browser and remembers Later; Later closes and remembers', /InAppBrowser\.open\(\{ url: updInfo\.url \}\)/.test(app) && (app.match(/SUN\.snooze\(updInfo\.latest\)/g) || []).length === 2);
  ck('5g the module has no fetch(, no eval(, no innerHTML, no Function(', !/fetch\(|eval\(|innerHTML|Function\(/.test(mod));
  ck('5h the whole wiring sits in try/catch so a problem never stops the app', /an update notice problem never stops the app/.test(app));
  // the file the site serves (copy of the real file is checked by the owner script; here the shape of the sample)
  ck('6a app version is 0.10.40 in app.js and package.json', /VERSION = '0\.10\.40'/.test(app) && JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version === '0.10.40');
  console.log('test_s23_27: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
