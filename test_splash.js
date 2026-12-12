/* R3 (D-219) test: opening screen + the Home & Living chip name. Offline, Node only. Does NOT prove how it looks or runs on a real phone. */
'use strict';
var EC = require('../expect_chips.js'); // R6 (D-231): the chip list is worked out from the category and store registries
var REG_ST = require('../store_registry.js').STORES, REG_N = REG_ST.length; // G1 (D-222): store counts and lists come from the registry, not from numbers typed here
var fs = require('fs'), path = require('path'), vm = require('vm');
var pass = 0, fail = 0;
function ok(c, name) { if (c) pass++; else { fail++; console.log('FAIL ' + name); } }
function rd(f) { return fs.readFileSync(path.join(__dirname, f), 'utf8'); }
var html = rd('www/index.html'), css = rd('www/app.css'), app = rd('src/app.js');
var SM = require('./src/storemap.js'), R = require('./www/runner_core.js');

// 1. markup
var body = html.slice(html.indexOf('<body>') + 6).replace(/^\s+/, '');
ok(/^<div id="splash" class="splash" aria-hidden="true">/.test(body), 'the splash is the first thing in the body and is hidden from screen readers');
var sp = body.slice(0, body.indexOf('<div class="herobox">'));
ok(sp.length > 200 && sp.indexOf('<div class="herobox">') < 0, 'the splash block ends before the home header');
var ids = (html.match(/ id="[^"]+"/g) || []), seen = {}, dup = 0; ids.forEach(function (i) { if (seen[i]) dup++; seen[i] = 1; });
ok(dup === 0, 'every id in index.html is unique (the splash logo uses its own gradient ids)');
ok(/id="sg1"/.test(sp) && /id="sg2"/.test(sp) && /url\(#sg1\)/.test(sp) && /url\(#sg2\)/.test(sp) && !/lg1|lg2/.test(sp), 'splash logo gradients are sg1 and sg2');
var logoSvg = html.slice(html.indexOf('<svg class="mark"'), html.indexOf('</svg>', html.indexOf('<svg class="mark"')) + 6).replace(/lg1/g, 'sg1').replace(/lg2/g, 'sg2').replace('class="mark" ', '').replace('width="48" height="48"', '');
var spSvg = sp.slice(sp.indexOf('<svg'), sp.indexOf('</svg>') + 6).replace('class="sp-mark" ', '').replace('width="96" height="96"', '');
ok(logoSvg === spSvg, 'the splash logo is the same drawing as the header logo');
ok(/<div class="sp-name">Smart<span class="sp-y">Setu<\/span><\/div>/.test(sp) && sp.indexOf('Compare &#8226; Save &#8226; Shop Smart') > 0 && sp.indexOf('Ek Click, Best Deal') > 0, 'name, motto and tagline texts');
ok(html.indexOf('Compare &#8226; Save &#8226; Shop Smart', html.indexOf('<div class="herobox">')) > 0 && html.indexOf('Ek Click, Best Deal', html.indexOf('<div class="herobox">')) > 0, 'the header still has the same motto and tagline (texts equal)');
ok(!/<(img|link|script)[^>]*(http:|https:)/.test(sp) && !/\son\w+=/.test(sp) && !/<script/.test(sp), 'no image, link, script, handler or network inside the splash');

// 2. css
var cs = css.slice(css.indexOf('R3 (D-219)'));
ok(cs.length > 500, 'splash css block exists at the end of app.css');
ok(/\.splash\{position:fixed;[^}]*z-index:100;[^}]*animation:spOut \.5s ease-in 2\.3s forwards\}/.test(cs), 'fixed full screen, above the dialogs (z 50), hides itself by css after 2.3 s with no script');
var z = +((css.match(/\.tsmodal\{[^}]*z-index:(\d+)/) || [])[1] || 0); ok(z > 0 && z < 100, 'dialogs are below the splash (z ' + z + ')');
var used = {}; (cs.match(/animation:[^;}]+/g) || []).forEach(function (a) { var m = a.match(/\b(sp[A-Z]\w*)\b/g) || []; m.forEach(function (n) { used[n] = 1; }); });
var defd = {}; (cs.match(/@keyframes (sp\w+)/g) || []).forEach(function (k) { defd[k.split(' ')[1]] = 1; });
ok(Object.keys(used).length >= 7 && Object.keys(used).every(function (n) { return defd[n]; }), 'every animation name used has a keyframes rule: ' + Object.keys(used).join(','));
ok(/@keyframes spOut\{to\{opacity:0;visibility:hidden\}\}/.test(cs), 'the end state is invisible (also blocks nothing: hidden things take no touches)');
ok(/prefers-reduced-motion:reduce\)\{\.splash\{animation:spOut \.3s ease-in 1\.4s forwards\}/.test(cs) && /\.sp-card,[^{]*\{animation:none\}/.test(cs), 'reduced motion: no moving parts, shorter');
ok(!/[\d.]rem\b/.test(cs), 'splash sizes use vmin, not rem (the home fit code changes rem)');
ok(!/url\(/.test(cs), 'no outside file in the splash css');
ok(/transform-style:preserve-3d/.test(cs) && /perspective:/.test(cs) && /translateZ/.test(cs) && /rotateY/.test(cs), 'real 3D layers: perspective, preserve-3d, depth, rotation');

// 3. the script part of app.js, run on a fake page
var m = app.match(/try \{ var sp = \$\('splash'\);[\s\S]*?\} catch \(_\) \{[^}]*\} \/\/ R3 \(D-219\)/);
ok(!!m, 'the splash block is in app.js');
function run(node) {
  var tm = [], sb = { $: function (id) { return id === 'splash' ? node : null; }, setTimeout: function (f, ms) { tm.push([f, ms]); } };
  vm.runInNewContext(m[0], sb); return tm;
}
function fake() {
  var n = { className: 'splash', parentNode: null, ls: {}, addEventListener: function (t, f) { n.ls[t] = f; } };
  var par = { kids: [n], removeChild: function (c) { par.kids = par.kids.filter(function (x) { return x !== c; }); } }; n.parentNode = par; n.par = par; return n;
}
var a = fake(), ta = run(a);
ok(ta.length === 1 && ta[0][1] === 4500, 'a 4.5 s safety timer is set');
a.ls.click(); ok(/sp-skip/.test(a.className) && a.par.kids.length === 1, 'tap: the skip class is added (css fades it out), node still there until the fade ends');
a.ls.animationend({ animationName: 'spFade' }); ok(a.par.kids.length === 1, 'animationend of another animation does not remove it');
a.ls.animationend({ animationName: 'spOut' }); ok(a.par.kids.length === 0, 'animationend of spOut removes the node');
var b = fake(), tb = run(b); tb[0][0](); ok(b.par.kids.length === 0, 'the safety timer removes it too');
tb[0][0](); ok(true, 'removing twice is harmless');
var c1 = false; try { run(null); c1 = true; } catch (e) { c1 = false; } ok(c1, 'no splash node: nothing happens, no error');
ok(app.indexOf('R3 (D-219)') < app.indexOf('initCards();', app.indexOf('R3 (D-219)')) && app.indexOf("document.addEventListener('DOMContentLoaded'") < app.indexOf('R3 (D-219)'), 'the block runs first in the DOM ready handler, before anything else can fail');

// 4. chip name
ok(SM.chips(R.STORES).map(function (c) { return c.label; }).join() === EC.labels(R.STORES).join() && SM.chips(R.STORES)[3].id === 'home', 'chip name is Home & Living and the saved id stays home');
ok(rd('src/storemap.js') === rd('../extension/storemap.js'), 'extension storemap.js is a byte copy');
var hs = SM.choose('x', R.STORES, { chips: ['home'] });
ok(hs.keys.join() === REG_ST.filter(function (s) { return s.sells.indexOf('home') >= 0; }).map(function (s) { return s.key; }).join() && Object.keys(hs.skip).sort().join() === REG_ST.filter(function (s) { return s.sells.indexOf('home') < 0; }).map(function (s) { return s.key; }).sort().join(), 'the Home & Living chip opens: ' + hs.keys.join(','));
console.log('test_splash: ' + pass + ' pass, ' + fail + ' fail'); process.exit(fail ? 1 : 0);
