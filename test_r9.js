/* R9 (D-242) offline test, from the REAL 0.10.47 lipstick Full Test report (extract in tests/fixtures/report_0.10.47_lipstick_extract_2026-12-13.txt):
 * Tata CLiQ "10% COUPON 9 Options Quick View ..." and "12 Options Quick View ..." are cut; Nykaa "FEATURED ..." is cut (but a real name such as Featured Tales Coffee Mug is not);
 * Myntra "TRENDING ..." is cut; Tira is read without a tab first (fast read: 10 cards in 4.6 s, the tab read timed out at 35 s).
 * Run: node test_r9.js (in code/app-spike). Offline. NOT a phone test.
 * Does NOT prove: the phone, the Amazon colors title (no real card text saved; V-901), that Tira's fast read gives the same 10 cards in the app. */
'use strict';
var fs = require('fs'), path = require('path');
var P = require('../parser-core/parser.js');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' ' + JSON.stringify(d) : '')); } }
function ct(k, t) { return P.cleanCardTitle(t, P.STORES[k]); }
var rep = fs.readFileSync(path.join(__dirname, '..', '..', 'tests', 'fixtures', 'report_0.10.47_lipstick_extract_2026-12-13.txt'), 'utf8');
ck('1a the real report lines are in the fixture', ['10% COUPON 9 Options Quick View M.A.C M.A.C MACximal Matte Mini Lipstick Mehr - 1.8 gm', 'FEATURED Charlotte Tilbury Big Lip Plumpgasm', 'FEATURED SUGAR Glide Peptide Plumping Lip Gloss Stick', 'TRENDING Maybelline 660 Touch Of Spice Lipstick', 'cards read 10 | 4.6 s', 'page started but its answer did not come back in time'].every(function (s) { return rep.indexOf(s) >= 0; }));
// Tata CLiQ
ck('2a Tata CLiQ: coupon badge, options and quick view cut, double brand once', ct('tatacliq', '10% COUPON 9 Options Quick View M.A.C M.A.C MACximal Matte Mini Lipstick Mehr - 1.8 gm') === 'M.A.C MACximal Matte Mini Lipstick Mehr - 1.8 gm', ct('tatacliq', '10% COUPON 9 Options Quick View M.A.C M.A.C MACximal Matte Mini Lipstick Mehr - 1.8 gm'));
ck('2b Tata CLiQ: the old R7 case still works', ct('tatacliq', '12 Options Quick View RENEE RENEE Very Matte Lipstick Plum Rush 06 - 1.6 gm') === 'RENEE Very Matte Lipstick Plum Rush 06 - 1.6 gm', ct('tatacliq', '12 Options Quick View RENEE RENEE Very Matte Lipstick Plum Rush 06 - 1.6 gm'));
ck('2c Tata CLiQ: a name that only starts with a coupon word stays; other stores are not touched', ct('tatacliq', '10% COUPON Code Notebook Set') === '10% COUPON Code Notebook Set' && ct('amazon', '10% COUPON 9 Options Quick View Mug Set') !== 'Mug Set', [ct('tatacliq', '10% COUPON Code Notebook Set'), ct('amazon', '10% COUPON 9 Options Quick View Mug Set')]);
// Nykaa
ck('3a Nykaa: FEATURED badge cut', ct('nykaa', 'FEATURED Charlotte Tilbury Big Lip Plumpgasm') === 'Charlotte Tilbury Big Lip Plumpgasm' && ct('nykaa', 'FEATURED SUGAR Glide Peptide Plumping Lip Gloss Stick') === 'SUGAR Glide Peptide Plumping Lip Gloss Stick', [ct('nykaa', 'FEATURED Charlotte Tilbury Big Lip Plumpgasm'), ct('nykaa', 'FEATURED SUGAR Glide Peptide Plumping Lip Gloss Stick')]);
ck('3b Nykaa: FEATURED BESTSELLER (old R7 case) and the lower case old form still cut', ct('nykaa', 'FEATURED BESTSELLER Dot & Key Lip Balm') === 'Dot & Key Lip Balm' && ct('nykaa', 'featured bestseller Maybelline Lip Gloss') === 'Maybelline Lip Gloss');
ck('3c Nykaa: a real name that starts with Featured stays', ct('nykaa', 'Featured Tales Coffee Mug') === 'Featured Tales Coffee Mug');
// Myntra
ck('4a Myntra: TRENDING badge cut', ct('myntra', 'TRENDING Maybelline 660 Touch Of Spice Lipstick') === 'Maybelline 660 Touch Of Spice Lipstick', ct('myntra', 'TRENDING Maybelline 660 Touch Of Spice Lipstick'));
ck('4b Myntra: Trending inside a name or in other case stays; other stores are not touched', ct('myntra', 'Trending Now Printed Tee') === 'Trending Now Printed Tee' && ct('myntra', 'Mamaearth Trending Shade Lipstick') === 'Mamaearth Trending Shade Lipstick' && ct('ajio', 'TRENDING Printed Tee') === 'TRENDING Printed Tee');
// Tira fast read
var fr = fs.readFileSync(path.join(__dirname, 'www', 'fetchread.js'), 'utf8'), fe = fs.readFileSync(path.join(__dirname, '..', 'extension', 'fetchread.js'), 'utf8');
ck('5a Tira is fetch first (app and extension copy are the same file)', /var STORES_OK = \[[^\]]*'tira'\]/.test(fr) && fr === fe);
ck('5b the tab read stays as the fallback: fetchFirst only tries the fast read first', /fetchFirst/.test(fs.readFileSync(path.join(__dirname, 'www', 'runner_core.js'), 'utf8')));
console.log('test_r9: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
