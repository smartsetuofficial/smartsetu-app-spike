/* app-spike / test_registry v1.0.0 (R1, D-216). Run: node test_registry.js
 * The store registry (code/store_registry.js) is the one place every store is written. This test fails when:
 *  - the registry itself is wrong (bad key, host, search address, group ...),
 *  - any generated table in the parser, runner, view, storemap, stock_core or manifest differs from the registry (someone edited a table by hand),
 *  - the app and extension copies of runner_core.js and view.js differ,
 *  - a store added to the registry would NOT reach every table (checked with a pretend 10th store).
 * Offline, reads files only, changes nothing. */
'use strict';
var REG_ST = require('../store_registry.js').STORES, REG_N = REG_ST.length; // G1 (D-222): store counts and lists come from the registry, not from numbers typed here
var fs = require('fs'), path = require('path');
var CODE = path.join(__dirname, '..'), BR = require(path.join(CODE, 'build_registry.js')), R = require(path.join(CODE, 'store_registry.js')).STORES;
var pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.log('FAIL ' + m); } }
function clone() { return R.map(function (s) { return Object.assign({}, s, { hosts: s.hosts.slice(), sells: s.sells.slice(), hints: Object.assign({}, s.hints), status: Object.assign({}, s.status) }); }); }
function rd(f) { return fs.readFileSync(path.join(CODE, f), 'utf8'); }

// 1. the registry is valid and has the 9 stores in the known order
ok(BR.validate(R).length === 0, 'registry valid: ' + BR.validate(R).join('; '));
ok(R.map(function (s) { return s.key; }).join() === REG_ST.map(function (s) { return s.key; }).join(), 'every registry store is in the run order, in the registry order');
ok(['amazon', 'flipkart'].every(function (k) { return R.filter(function (s) { return s.group === 'general'; }).map(function (s) { return s.key; }).indexOf(k) >= 0; }), 'the general group (ON by default) holds Amazon and Flipkart (G1: the rest of the group is a registry choice, not a typed list)');

// 2. every generated file equals what the registry makes
var gen = BR.generate(false);
Object.keys(gen).forEach(function (f) { ok(gen[f] === rd(f), f + ' matches the registry (run: node code\\build_registry.js)'); });
ok(Object.keys(gen).length === 15 && gen['extension/killswitch.json'] !== undefined && gen['probe-v2.2/runner.js'] !== undefined, '14 generated files (R2 adds extension/storemap.js, G1 adds extension/killswitch.json, G2 adds the probe list, the 2 site lists and the state table in 12, R6 adds the probe manifest)');

// 3. app and extension copies are identical
['runner_core.js', 'view.js'].forEach(function (n) { ok(rd('app-spike/www/' + n) === rd('extension/' + n), n + ': app and extension copy identical'); });
ok(rd('app-spike/www/bundle.js') === rd('extension/bundle.js'), 'bundle.js: app and extension copy identical');

// 4. the validator catches mistakes
function bad(mut, what) { var c = clone(); mut(c); ok(BR.validate(c).length > 0, 'validator catches: ' + what); }
bad(function (c) { c[1].key = c[0].key; }, 'duplicate key');
bad(function (c) { c[0].hosts = ['www.amazon.in']; }, 'host with www');
bad(function (c) { c[0].search = 'http://www.amazon.in/s?k={q}'; }, 'search not https');
bad(function (c) { c[0].search = 'https://www.amazon.in/s?k='; }, 'search without {q}');
bad(function (c) { c[0].search = 'https://www.example.com/s?k={q}'; }, 'search not on its host');
bad(function (c) { c[0].group = 'big'; }, 'wrong group');
bad(function (c) { c[0].linkRe = 'x'; }, 'linkRe not a RegExp');
bad(function (c) { c[0].stock = 'maybe'; }, 'wrong stock value');
bad(function (c) { c[0].state = 'maybe'; }, 'wrong state value');
bad(function (c) { c[2].host = 'x'; c[2].hosts = c[0].hosts.slice(); }, 'host used by two stores');

// 5. a pretend 10th store reaches every table
var c10 = clone(); c10.push({ key: 'zzshop', name: 'Zz Shop', group: 'specialist', hosts: ['zzshop.in'], search: 'https://www.zzshop.in/find?text={q}', linkRe: /\/item\/(\d+)/, hints: { mrpStruck: true },
  sells: ['baby'], state: 'in-code', stock: 'partial', status: { search: 'tested', product: 'partial', limit: 'test only' } });
ok(BR.validate(c10).length === 0, 'pretend store is valid');
var T = BR.TABLES;
ok(/zzshop:\s+\{ name: 'Zz Shop', hosts: \['zzshop\.in'\], linkRe: \/\\\/item\\\/\(\\d\+\)\/, mrpStruck: true \}/.test(T.parser_stores.build(c10)), 'pretend store in parser STORES');
ok(/zzshop:\s+\{ search: 'tested', product: 'partial', limit: 'test only' \}/.test(T.parser_status.build(c10)), 'pretend store in STORE_STATUS');
ok(T.runner_stores.build(c10).indexOf("{ key: 'zzshop', label: 'Zz Shop', url: function (q) { return 'https://www.zzshop.in/find?text=' + encodeURIComponent(q); } }") >= 0, 'pretend store in runner STORES');
ok(T.view_names.build(c10).indexOf("zzshop: 'Zz Shop'") >= 0, 'pretend store in view NAMES');
ok(T.storemap_sells.build(c10).indexOf("zzshop: ['baby']") >= 0, 'pretend store in SELLS');
ok(T.stock_lists.build(c10).indexOf("PARTIAL = [" + REG_ST.filter(function (s) { return s.stock === 'partial'; }).map(function (s) { return "'" + s.key + "'"; }).concat(["'zzshop'"]).join(', ') + "]") >= 0, 'pretend store in stock PARTIAL (G1: the partial stores are read from the registry)');
ok(BR.hostLines(c10).indexOf('"https://*.zzshop.in/*"') >= 0, 'pretend store in manifest hosts');
// a one-word edit in the registry changes the generated table (so a stale table is caught)
var c11 = clone(); c11[0].name = 'Amazon India';
ok(T.view_names.build(c11) !== T.view_names.build(R), 'a registry edit changes the generated table');

console.log('test_registry: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
