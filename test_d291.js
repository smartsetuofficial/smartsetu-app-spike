/* app-spike / test_d291 v1.0.0 (D-291). Run: node test_d291.js
 * storemap.classify() now forgives one typo (iphon, galaxi, laptp, washin machine). A word is tried only when NO word of the search matches exactly, it has 5+ letters, the same first letter as the table word, and one edit (two for 9+ letters; a 5-letter word may not have a letter swapped for another). Words ending in ed, ing, ly or tion are never tried.
 * Offline only, no phone, no network. The app copy and the extension copy of storemap.js must stay byte-equal. */
'use strict';
var fs = require('fs'), path = require('path');
var APPF = path.join(__dirname, 'src', 'storemap.js'), EXTF = path.join(__dirname, '..', 'extension', 'storemap.js');
var SRC = fs.readFileSync(APPF, 'utf8');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + JSON.stringify(d === undefined ? null : d).slice(0, 300)); } }
function load(src) { var m = { exports: {} }; new Function('module', 'require', src)(m, require); return m.exports; }
function cls(M, q) { return M.classify(q).join('/'); }
function suite(M) {
  var out = [];
  var T = [['iphon 17 pro', 'mobile'], ['smartfone under 10000', 'mobile'], ['washin machine', 'appliance'], ['laptp', 'laptop'], ['samsung galaxi s24', 'mobile'], ['lakme lipstik', 'beauty'], ['shose for men', 'fashion'], ['sandels women', 'fashion'], ['memory cardd', 'laptop'], ['screen gaurd', 'gadget']];
  T.forEach(function (t) { if (cls(M, t[0]) !== t[1]) out.push('typo ' + t[0]); });
  var S = [['iphone 17 pro', 'mobile'], ['sofa', 'home'], ['study table', 'home'], ['nikee shoes', 'fashion'], ['boat airdopes 141', 'gadget'], ['jeans for men', 'fashion'], ['asdfgh qwerty', ''], ['', '']];
  S.forEach(function (t) { if (cls(M, t[0]) !== t[1]) out.push('same ' + t[0]); });
  if (cls(M, 'iphone lipstik') !== 'mobile') out.push('exact word wins over a typo');
  if (cls(M, 'charged') !== '') out.push('ed word is not a typo');
  if (cls(M, 'ophone') !== '') out.push('first letter must match');
  if (cls(M, 'books') !== '') out.push('5 letters: no swapped letter (books is not boots)');
  if (cls(M, 'lipstik 1234') !== 'beauty') out.push('number next to a typo');
  return out;
}
var A = load(SRC);
var base = suite(A);
ck('1 typo and unchanged cases', base.length === 0, base);
ck('2 app and extension copies are byte-equal', fs.readFileSync(EXTF, 'utf8') === SRC);
ck('3 the extension copy gives the same answers', suite(load(fs.readFileSync(EXTF, 'utf8'))).length === 0);
ck('4 classify still returns an array and choose() opens fewer than all stores for a typo', Array.isArray(A.classify('iphon')) && A.classify('iphon').length === 1);
// mutations: each broken copy must be caught by suite()
var MUT = [
  ['fuzzy tried even when an exact word matched', 'if (!Object.keys(score).length) {', 'if (true) {'],
  ['ed/ing guard removed', "|| /(ed|ing|ly|tion|ions)$/.test(w)", ''],
  ['first letter rule removed', "a.charAt(0) !== b.charAt(0) || ", ''],
  ['swapped letter allowed in 5-letter words', '(la < 6 ? 2 : 1)', '1'],
  ['typo pass removed', 'cats = fuzzyCats(w, ix) || fuzzyCats(w.replace(/s$/, \'\'), ix);', 'cats = null;'],
  ['phrase typo pass removed', 'ok = toks[i + k] === pw[k] || near(toks[i + k], pw[k]);', 'ok = toks[i + k] === pw[k];']
];
var caught = 0;
MUT.forEach(function (m) {
  var n = SRC.split(m[1]).length - 1, bad;
  if (n !== 1) { ck('5 mutation anchor found once: ' + m[0], false, n); return; }
  try { bad = suite(load(SRC.replace(m[1], function () { return m[2]; }))); } catch (e) { bad = ['threw']; }
  if (bad.length) caught++; else console.log('NOT CAUGHT: ' + m[0]);
});
ck('6 mutations caught ' + caught + ' of ' + MUT.length, caught === MUT.length);
console.log('test_d291: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
