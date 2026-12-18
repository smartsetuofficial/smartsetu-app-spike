/* R7 (D-232): the junk the owner saw on the 0.10.45 phone (V-880), the bar under the Android buttons (V-882) and the FirstCry beauty tag. Run: node test_r7.js (from code\app-spike).
 * Proves (offline): every junk title line of the REAL owner report (tests/fixtures/report_0.10.45_titles_2026-12-11.txt) is now cut to a clean name by the real parser; the cut is scoped to the store that showed it
 * (the same text at another store, and real names that only look alike, are not touched); app.css has the bottom bar rule; FirstCry no longer sells beauty in the registry; the app bundle holds the new parser.
 * Does NOT prove: how it looks or behaves on a phone (V-881), that the Android bar height (--sab) is non-zero on the owner's phone, that FirstCry sells no beauty at all (V-271 guess), or other junk not seen yet. */
'use strict';
var fs = require('fs'), path = require('path');
var P = require('../parser-core/parser.js'), REG = require('../store_registry.js').STORES;
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + JSON.stringify(d) : '')); } }
var KEY = { 'Tata CLiQ': 'tatacliq', 'Purplle': 'purplle', 'Nykaa': 'nykaa' };
var JUNK = /Options? Quick View|^on \d[\d,]*\+|FEATURED|\sPrice$/i;
var lines = fs.readFileSync(path.join(__dirname, '..', '..', 'tests', 'fixtures', 'report_0.10.45_titles_2026-12-11.txt'), 'utf8').split('\n').filter(function (l) { return l && l[0] !== '#'; });
ck('1 the fixture has the 12 real junk lines', lines.length === 12, lines.length);
lines.forEach(function (l, i) {
  var a = l.split('\t'), st = P.STORES[KEY[a[0]]], out = P.cleanCardTitle(a[1], st);
  ck('2.' + i + ' ' + a[0] + ' junk line is cut: ' + a[1].slice(0, 40), !!out && out !== a[1] && !JUNK.test(out), out);
  ck('2.' + i + 'b the name itself is kept (' + a[0] + ')', !!out && out.length >= a[1].length - 60 && out.length > 15, out);
  ck('2.' + i + 'c no brand twice at the start', !!out && !/^((?:\S+\s+){0,4}\S+)\s+\1(?=\s|$)/i.test(out), out);
});
function t(k, s) { return P.cleanCardTitle(s, P.STORES[k]); }
ck('3a Tata CLiQ exact result', t('tatacliq', '12 Options Quick View RENEE RENEE Very Matte Lipstick Plum Rush 06 - 1.6 gm') === 'RENEE Very Matte Lipstick Plum Rush 06 - 1.6 gm');
ck('3b Tata CLiQ two word brand twice', t('tatacliq', "3 Options Quick View Maybelline New York Maybelline New York Serum Lipstick 104 Maybe It's Intense-3.4 Gm") === "Maybelline New York Serum Lipstick 104 Maybe It's Intense-3.4 Gm");
ck('3c Purplle exact result', /^FACES CANADA Comfy Matte Wow Liquid Lipstick/.test(t('purplle', 'on 899+ FACES CANADA Comfy Matte Wow Liquid Lipstick - Cocoa Crush 07, 3.8 ml')));
ck('3d Nykaa exact result', t('nykaa', 'FEATURED BESTSELLER MARS Creamy Matte Lipstick') === 'MARS Creamy Matte Lipstick');
ck('3e Nykaa trailing word', t('nykaa', 'Pampers Premium Care Taped Baby Diapers - Newborn Up to 5 kg... Price') === 'Pampers Premium Care Taped Baby Diapers - Newborn Up to 5 kg...');
// 4 scoped: other stores and real names are not changed
ck('4a the same text at another store is not cut', t('ajio', '12 Options Quick View RENEE Lipstick') === '12 Options Quick View RENEE Lipstick' && t('amazon', 'on 899+ FACES CANADA Lipstick').indexOf('899') >= 0 && t('flipkart', 'FEATURED BESTSELLER MARS Lipstick').indexOf('FEATURED') >= 0);
ck('4b real names that only look alike stay', t('nykaa', 'Featured Tales Coffee Mug') === 'Featured Tales Coffee Mug' && t('purplle', 'On Cloud Running Shoes') === 'On Cloud Running Shoes' && t('nykaa', 'Nykaa Price Glow Serum 30 ml') === 'Nykaa Price Glow Serum 30 ml');
ck('4c the older Purplle badges still cut', t('purplle', '2 offers Dove Soap 100 g') === 'Dove Soap 100 g' && t('purplle', 'Buy 2, FLAT 30% OFF Dove Soap 100 g') === 'Dove Soap 100 g');
// 5 the registry
var fc = REG.filter(function (s) { return s.key === 'firstcry'; })[0];
ck('5a FirstCry sells baby and fashion, not beauty', fc.sells.indexOf('baby') >= 0 && fc.sells.indexOf('beauty') < 0, fc.sells);
ck('5b the other stores keep their beauty tag', REG.filter(function (s) { return s.sells.indexOf('beauty') >= 0; }).length >= 8, REG.length);
// 6 the bar under the Android buttons
var css = fs.readFileSync(path.join(__dirname, 'www', 'app.css'), 'utf8');
var m = /body::after\{([^}]*)\}/.exec(css), r = m ? m[1] : '';
ck('6a app.css has the bottom bar rule', /position:fixed/.test(r) && /bottom:0/.test(r) && /left:0/.test(r) && /right:0/.test(r) && /height:var\(--sab\)/.test(r), r);
ck('6b the bar never blocks a tap and has a solid colour', /pointer-events:none/.test(r) && /background:#011A52/.test(r), r);
ck('6c the bar is under every dialog layer used in app.css', (function () { var z = +(/z-index:(\d+)/.exec(r) || [0, 0])[1], all = (css.match(/z-index:\d+/g) || []).map(function (x) { return +x.slice(8); }); return z > 3 && all.filter(function (x) { return x > z; }).length >= 2; })(), r);
// 7 the bundle in the app holds the same parser rules
var bun = fs.readFileSync(path.join(__dirname, 'www', 'bundle.js'), 'utf8');
ck('7 the app bundle has the trailNoise and the Tata CLiQ rule', bun.indexOf('cfg.trailNoise') >= 0 && bun.indexOf('quick\\s+view') >= 0 && bun.indexOf('sizes?|colou?rs?') >= 0);
console.log('test_r7: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
