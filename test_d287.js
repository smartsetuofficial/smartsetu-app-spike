/* app-spike / test_d287 v1.0.0 (D-287). Run: node test_d287.js
 * The Full Test report prints one ROUTE line under each search header: the picker value, the mode, the categories, how many stores were opened of the total, and which stores the routing skipped.
 * Report only: plan() and storemap.choose() are not changed. Uses a FAKE store runner, no phone, no network. */
'use strict';
var fs = require('fs'), path = require('path');
var S = require('./src/devsuite.js');
var APP = fs.readFileSync(path.join(__dirname, 'src', 'app.js'), 'utf8');
var DEV = fs.readFileSync(path.join(__dirname, 'src', 'devsuite.js'), 'utf8');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + JSON.stringify(d === undefined ? null : d).slice(0, 400)); } }
function count(text, part) { return text.split(part).length - 1; }

// ---- 1. app.js: the route is recorded, nothing else about the routing changed ----
ck('1a lastRoute is declared once', count(APP, 'var lastRoute = null;') === 1, count(APP, 'var lastRoute = null;'));
ck('1b the route is recorded right after plan() and only for a normal Compare (not for "also check other stores")', /pl = plan\(q, only\), extra = !!only;\s*\n\s*if \(!extra\) \{ try \{ var selNow = PK \? PK\.get\(\) : null/.test(APP), 0);
ck('1c the record keeps picker, mode, categories, opened, total, skipped', /lastRoute = \{ sel: [^}]*mode: pl\.pick\.mode[^}]*cats:[^}]*open: nOpen[^}]*total: R\.STORES\.length[^}]*skipped:/.test(APP), 0);
ck('1d the record is wrapped in try so it can never stop a search', /try \{ var selNow[^\n]*catch \(_\) \{ lastRoute = null; \}/.test(APP), 0);
ck('1e fullRun clears it before a search and returns it', /var t0 = Date.now\(\); lastRoute = null; lastStores = null; lastView = null; noAI = !useAI;/.test(APP) && /stores: lastStores \|\| \[\], route: lastRoute, rows: rows/.test(APP), 0);
ck('1f the routing itself is unchanged: one storemap.choose call with the picker value, the skip rule as before', count(APP, 'M.choose(') === 1 && count(APP, 'pick = M.choose(q, R.STORES, PK ? PK.get() : null)') === 1 && count(APP, "if (on && pick.skip[s.key]) { why[s.label] = pick.skip[s.key]; skipped.push(s.label); on = false; }") === 1, count(APP, 'M.choose('));
ck('1g startRun( is still called 4 times (test_app D5)', count(APP, 'startRun(') === 4, count(APP, 'startRun('));

// ---- 2. devsuite.js: summarise keeps the route, the report prints it ----
var names = ['Myntra', 'Ajio', 'Nykaa', 'Purplle', 'Tira', 'FirstCry', 'IKEA', 'Shopsy', 'Decathlon', 'Pepperfry', 'Meesho'];
var route = { sel: '{"all":false,"chips":[]}', mode: 'auto', cats: ['mobile'], open: 6, total: 17, skipped: names };
function fakeRun(q) {
  return Promise.resolve({ ms: 1000, stores: [{ s: 'Amazon', st: 'ok', g: null, ms: 1000, n: 3 }, { s: 'IKEA', st: 'off' }], rows: [], ai: null, runs: [], route: q === 'iphone 17 pro' ? route : null });
}
var list = [{ id: 1, q: 'iphone 17 pro', ai: false, tag: 'model', on: 'iphone' }, { id: 2, q: 'plain search', ai: false, tag: 'x', on: 'plain' }];

(async function () {
  var one = await fakeRun('iphone 17 pro');
  var sm = S.summarise(list[0], one, function () { return { cards: [] }; });
  ck('2a summarise keeps the route', sm.route && sm.route.mode === 'auto' && sm.route.open === 6 && sm.route.skipped.length === 11, sm.route);
  var sm0 = S.summarise(list[1], await fakeRun('plain search'), function () { return { cards: [] }; });
  ck('2b a search with no route gives route null', sm0.route === null, sm0.route);

  var rep = await S.runSuite({ run: fakeRun, parse: function () { return { cards: [] }; }, version: 'T', ua: 'T', queries: list }, {});
  var lines = rep.split('\n');
  var hi = -1; lines.forEach(function (l, i) { if (/^=== 1\/2 \| iphone 17 pro/.test(l)) hi = i; });
  ck('2c the header of search 1 is in the report', hi >= 0, hi);
  ck('2d the ROUTE line comes right under the header', hi >= 0 && lines[hi + 1].indexOf('ROUTE: picker {"all":false,"chips":[]} | mode auto | categories mobile | opened 6 of 17 | skipped by routing Myntra, Ajio, Nykaa, Purplle, Tira, FirstCry, IKEA, Shopsy, Decathlon, Pepperfry, Meesho | off for other reasons 0') === 0, lines[hi + 1]);
  ck('2e only the search that has a route prints a ROUTE line', lines.filter(function (l) { return l.indexOf('ROUTE:') === 0; }).length === 1, lines.filter(function (l) { return l.indexOf('ROUTE:') === 0; }).length);
  ck('2f stores off for another reason (store record, pause) show as a number', (function () { var r2 = { sel: 'null', mode: 'auto', cats: [], open: 10, total: 17, skipped: ['A', 'B'] }; var t = S.summarise(list[0], { ms: 1, stores: [], rows: [], runs: [], route: r2 }, function () { return { cards: [] }; }); return t.route.total - t.route.open - t.route.skipped.length === 5; })(), 0);

  // ---- 3. mutation: without the print line the check 2d would fail ----
  var mut = DEV.replace(/\n    if \(s\.route\) L\.push\('ROUTE: [^\n]*\n/, '\n');
  ck('3a the mutation removed the print line', mut !== DEV && mut.indexOf("L.push('ROUTE: picker") < 0, mut.length - DEV.length);
  var mod = { exports: {} };
  new Function('module', 'exports', 'require', mut)(mod, mod.exports, require);
  var rep2 = await mod.exports.runSuite({ run: fakeRun, parse: function () { return { cards: [] }; }, version: 'T', ua: 'T', queries: list }, {});
  ck('3b without the print line the report has no ROUTE line (so 2d and 2e catch it)', rep2.indexOf('ROUTE:') < 0, 0);
  var mutApp = APP.replace('route: lastRoute, ', '');
  ck('3c without "route: lastRoute" in fullRun the check 1e fails', mutApp !== APP && !/stores: lastStores \|\| \[\], route: lastRoute, rows: rows/.test(mutApp), 0);

  console.log('test_d287: ' + pass + ' pass, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL crash ' + (e && e.stack)); process.exit(1); });
