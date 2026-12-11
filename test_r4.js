/* R4 (D-227) test: (1) forced update: an app older than min in app.json must update (no Later, kept at the next start, also offline, lifted when the file has no min);
 * (2) the stores of the chosen categories are listed under the chips and single stores can be turned off. Offline, Node only. Mutations: 8 of 8 must be caught. */
'use strict';
var fs = require('fs'), path = require('path');
var CODE = path.join(__dirname, '..');
function rd(f) { return fs.readFileSync(path.join(CODE, f), 'utf8'); }
function load(src, g) { var m = { exports: {} }; new Function('module', 'window', src)(m, g); return m.exports; }
var SRC = { U: rd('app-spike/www/updatenotice.js'), SM: rd('app-spike/src/storemap.js'), PK: rd('app-spike/src/pickerui.js') };
var R = require('./www/runner_core.js'), ST = R.STORES;
var URL = 'https://smartsetu.in/app/';
function file(o) { return JSON.stringify(Object.assign({ schema: 1, latest: '0.10.45', url: URL }, o)); }
function store() { var d = {}; return { d: d, getItem: function (k) { return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; }, setItem: function (k, v) { d[k] = String(v); } }; }
function el(tag) { // a tiny fake DOM: enough for pickerui
  var e = { tag: tag, children: [], handlers: {}, attrs: {}, className: '', hidden: false, checked: false, disabled: false, _t: '' };
  Object.defineProperty(e, 'textContent', { get: function () { return e._t; }, set: function (v) { e._t = String(v); e.children = []; } });
  e.appendChild = function (c) { e.children.push(c); return c; };
  e.setAttribute = function (k, v) { e.attrs[k] = v; };
  e.addEventListener = function (n, f) { e.handlers[n] = f; };
  e.focus = function () { e.focused = true; };
  return e;
}
function all(e, out) { out = out || []; out.push(e); e.children.forEach(function (c) { all(c, out); }); return out; }
function boxes(root) { return all(root).filter(function (x) { return x.tag === 'input'; }); }
function btn(root, id) { return all(root).filter(function (x) { return x.attrs && x.attrs['data-pk'] === id; })[0]; }
function chk(root, key) { return boxes(root).filter(function (x) { return x.attrs['data-store'] === key; })[0]; }

async function suite(M) { try { return await suiteRaw(M); } catch (e) { if (!M.quiet) console.log('CRASH ' + (e && e.stack || e)); return { pass: 0, fail: 1 }; } }
async function suiteRaw(M) {
  var pass = 0, fail = 0, U = M.U, SM = M.SM, PUI = M.PK;
  function ok(c, n) { if (c) pass++; else { fail++; if (!M.quiet) console.log('FAIL ' + n); } }
  function mk(text, ver, st, clock) { return U.make({ version: ver, storage: st, now: function () { return clock ? clock.t : 1000000; }, getText: function () { if (text instanceof Error) return Promise.reject(text); return Promise.resolve(text); } }); }
  var r, st;
  // 1. file
  ok(U.validate(file({ min: '0.10.45' })).ok && U.validate(file({ min: '0.10.45' })).min === '0.10.45' && U.validate(file()).min === null, '1a min is optional and read');
  ok(!U.validate(file({ min: 'abc' })).ok && !U.validate(file({ min: 7 })).ok && !U.validate(file({ min: '1.2' })).ok, '1b a bad min makes the file ignored');
  // 2. force
  st = store(); r = await mk(file({ min: '0.10.45' }), '0.10.44', st).check();
  ok(r.show === true && r.force === true && r.url === URL && r.latest === '0.10.45', '2a older than min = forced');
  st = store(); r = await mk(file({ min: '0.10.45' }), '0.10.45', st).check(); ok(r.show === false, '2b equal to min = no dialog (latest is not newer)');
  st = store(); r = await mk(file({ min: '0.10.44', latest: '0.10.46' }), '0.10.45', st).check(); ok(r.show === true && !r.force, '2c above min but below latest = the normal dialog, not forced');
  st = store(); st.setItem('ss_upd_later_v1', JSON.stringify({ v: '0.10.45', at: 1000000 })); r = await mk(file({ min: '0.10.45' }), '0.10.44', st).check();
  ok(r.show === true && r.force === true, '2d Later (24 h) does not help against force');
  var clock = { t: 1000000 }, one = mk(file({ min: '0.10.45' }), '0.10.44', store(), clock); await one.check(); clock.t += 1000; r = await one.check();
  ok(r.show === true && r.force === true, '2e a second check inside 30 minutes is still forced');
  st = store(); await mk(file({ min: '0.10.45' }), '0.10.44', st).check();
  var off = mk(new Error('offline'), '0.10.44', st); ok(off.forced().show === true && off.forced().force === true, '2f the block is known at the next start before any network');
  r = await off.check(); ok(r.show === true && r.force === true, '2g offline at the next start: still forced');
  r = await mk('<html>captive portal</html>', '0.10.44', st).check(); ok(r.show === true && r.force === true, '2h an unreadable file does not lift the block');
  ok(mk(new Error('x'), '0.10.45', st).forced().show === false, '2i after the update (version = min) the old finding no longer blocks');
  r = await mk(file(), '0.10.44', st).check(); ok(r.show === true && !r.force, '2j a file without min lifts the block (still the normal dialog: latest is newer)');
  ok(mk(new Error('x'), '0.10.44', st).forced().show === false, '2k and it stays lifted at the next start');
  st = store(); st.setItem('ss_upd_force_v1', JSON.stringify({ min: '9.9.9', url: 'https://evil.example/app' })); ok(mk(new Error('x'), '0.10.44', st).forced().show === false, '2l a stored finding with a foreign address is ignored');
  st = store(); r = await mk(file({ min: '0.10.45' }), 'dev', st).check(); ok(r.show === false && mk(new Error('x'), 'dev', st).forced().show === false, '2m unknown own version = no block');
  // 3. the app, the page, the extension (text checks)
  var app = rd('app-spike/src/app.js'), html = rd('app-spike/www/index.html'), css = rd('app-spike/www/app.css'), xh = rd('extension/compare.html'), xj = rd('extension/compare.js'), xc = rd('extension/credits_ext.css');
  ok(/async function startRun\(q, only\) \{\n  if \(updLock\) return;/.test(app), '3a a search does nothing while the Update required screen is up');
  ok(/Update required/.test(app) && /\$\('updlater'\)\.hidden = true/.test(app) && /if \(updForce\) \{ updBusy\(false\); return; \}/.test(app) && /if \(updForce\) return; updM\.hidden = true/.test(app), '3b forced screen: own title, no Later, stays after Update');
  ok(/SUN\.forced\(\)/.test(app) && /r\.show && r\.force/.test(app), '3c the stored block shows at start and the network block shows when found');
  ok(/\.tsmodal\.tsforce\{z-index:90\}/.test(css) && /\.tsbox \[hidden\]\{display:none\}/.test(css), '3d forced screen sits on top and the hidden Later button is really hidden');
  ok(/id="pklist"/.test(html) && /list: \$\('pklist'\)/.test(app) && /\.pkbox\{/.test(css) && /\.pklist input\{/.test(css), '3e app: list element, wiring, styles');
  ok(/id="pklist"/.test(xh) && /list: \$\('pklist'\)/.test(xj) && /\.pkbox\{/.test(xc) && /\.pklist input\{/.test(xc), '3f extension: list element, wiring, styles');
  ok(rd('app-spike/src/storemap.js') === rd('extension/storemap.js') && rd('app-spike/src/pickerui.js') === rd('extension/pickerui.js'), '3g the extension copies are byte equal');
  ok((rd('app-spike/src/pickerui.js').match(/localStorage|sessionStorage/g) || []).length === 2, '3h pickerui still holds its single storage use (setting only)');
  // 4. storemap
  var base = { all: false, chips: ['beauty'] }, pl = SM.pool(ST, base), keys = pl.map(function (x) { return x.key; });
  ok(keys.indexOf('amazon') >= 0 && keys.indexOf('nykaa') >= 0 && keys.indexOf('purplle') >= 0 && keys.indexOf('croma') < 0 && pl.every(function (x) { return x.on; }), '4a pool of Beauty: the stores that sell it plus the always stores, all on');
  ok(SM.pool(ST, { all: false, chips: [] }).length === 0 && SM.pool(ST, { all: true, chips: ['beauty'] }).length === 0 && SM.pool(ST, null).length === 0, '4b no pool for Auto or All stores');
  var c1 = SM.choose('lakme lipstick', ST, { all: false, chips: ['beauty'], off: ['nykaa', 'zzz', 'nykaa'] });
  ok(c1.keys.indexOf('nykaa') < 0 && c1.keys.indexOf('purplle') >= 0 && c1.skip.nykaa === 'you turned it off', '4c a store turned off is not opened and is offered with Also check');
  ok(JSON.stringify(SM.cleanSel({ all: false, chips: ['beauty'], off: ['nykaa', 'zzz', 'nykaa', 7] }, ST)) === JSON.stringify({ all: false, chips: ['beauty'], off: ['nykaa'] }), '4d off keeps only real store keys, once each');
  ok(!('off' in SM.cleanSel({ all: false, chips: ['beauty'], off: [] }, ST)) && !('off' in SM.cleanSel({ all: false, chips: [], off: ['nykaa'] }, ST)) && !('off' in SM.cleanSel({ all: true, chips: ['beauty'], off: ['nykaa'] }, ST)), '4e no off without a chosen category, or with All stores, or when empty');
  var allOff = SM.choose('x', ST, { all: false, chips: ['beauty'], off: keys }); ok(allOff.keys.length === keys.length, '4f turning every store off falls back to the chosen stores (never an empty search)');
  ok(SM.choose('lipstick', ST, { all: true, chips: [], off: ['nykaa'] }).keys.indexOf('nykaa') >= 0 && SM.choose('lipstick', ST, null).keys.indexOf('nykaa') >= 0, '4g off never touches Auto or All stores');
  ok((SM.pool(ST, { all: false, chips: ['beauty'], off: ['nykaa'] }).filter(function (x) { return x.key === 'nykaa'; })[0] || {}).on === false, '4h pool shows a turned-off store as off');
  // 5. the picker
  var ids = new Set(), s2 = store(), root = el('div'), list = el('div'), hint = el('p'), seen = [];
  var PK = PUI.attach({ doc: { createElement: el }, box: root, list: list, hint: hint, SM: SM, stores: ST, storage: s2, onChange: function (x) { seen.push(JSON.stringify(x)); } });
  ok(list.hidden === true && list.children.length === 0, '5a Auto: no list');
  btn(root, 'beauty').handlers.click();
  var bx = boxes(list); ok(list.hidden === false && bx.length === keys.length && bx.every(function (b) { return b.checked && b.attrs['data-store']; }), '5b a chip opens the list of its stores, all ticked');
  ok(/Stores to check \(\d+ of \d+\)/.test(all(list).filter(function (x) { return x.tag === 'p'; })[0].textContent), '5c the list says how many stores are ticked');
  var nk = chk(list, 'nykaa'); nk.checked = false; nk.handlers.change();
  ok(JSON.stringify(PK.get()) === JSON.stringify({ all: false, chips: ['beauty'], off: ['nykaa'] }), '5d unticking a store is the choice');
  ok(chk(list, 'nykaa').checked === false && chk(list, 'nykaa').focused === true && chk(list, 'purplle').checked === true, '5e the list is redrawn, Nykaa off and focused, the others on');
  ok(/"off":\["nykaa"\]/.test(s2.d.ss_store_pick_v1 || ''), '5f the choice is kept on the device');
  var PK2 = PUI.attach({ doc: { createElement: el }, box: el('div'), list: el('div'), SM: SM, stores: ST, storage: s2 }); ok(JSON.stringify(PK2.get()) === JSON.stringify({ all: false, chips: ['beauty'], off: ['nykaa'] }), '5g it is read back at the next start');
  chk(list, 'nykaa').checked = true; chk(list, 'nykaa').handlers.change(); ok(!('off' in PK.get()), '5h ticking it again clears the choice');
  PK.set({ all: false, chips: ['beauty'], off: keys.filter(function (k) { return k !== 'purplle'; }) });
  ok(chk(list, 'purplle').disabled === true && chk(list, 'purplle').checked === true && boxes(list).filter(function (b) { return !b.disabled; }).length === keys.length - 1, '5i the last ticked store cannot be turned off');
  PK.set({ all: false, chips: ['beauty'], off: ['nykaa'] }); btn(root, 'auto').handlers.click(); ok(list.hidden === true && !('off' in PK.get()), '5j Auto hides the list and drops the off choice');
  btn(root, 'fashion').handlers.click(); btn(root, 'all').handlers.click(); ok(list.hidden === true && PK.get().all === true, '5k All stores hides the list');
  ok(seen.length >= 5 && !/search|query/i.test(s2.d.ss_store_pick_v1), '5l choices are announced and the saved choice holds no search words');
  PUI.attach({ doc: { createElement: el }, box: el('div'), SM: SM, stores: ST, storage: store() }); pass++; // 5m no list element = works as before
  return { pass: pass, fail: fail };
}
function mut(name, key, a, b) { var s = SRC[key]; if (s.split(a).length !== 2) throw new Error('mutation anchor not found once: ' + name); var o = Object.assign({}, SRC); o[key] = s.replace(a, b); return { name: name, src: o }; }
function mods(src) { var SM = load(src.SM), U = load(src.U); var PK = load(src.PK); return { U: U, SM: SM, PK: PK, quiet: true }; }
(async function () {
  var good = await suite({ U: load(SRC.U), SM: load(SRC.SM), PK: load(SRC.PK) });
  var muts = [
    mut('force never shown', 'U', 'if (v.min && newer(v.min, ver))', 'if (false && v.min && newer(v.min, ver))'),
    mut('finding not kept', 'U', "st.setItem(KEY2, JSON.stringify", "st.setItem(KEY2 + 'x', JSON.stringify"),
    mut('gap hides the block', 'U', 'if (lastAt && t - lastAt < GAP_MS) return Promise.resolve(forced());', 'if (lastAt && t - lastAt < GAP_MS) return Promise.resolve({ show: false });'),
    mut('no min never lifts', 'U', '        forcedClear();\n', ''),
    mut('off store still opened', 'SM', 'cs.off.indexOf(k) < 0', 'true'),
    mut('off kept with All stores', 'SM', 'if (!out.all && list.length && sel', 'if (list.length && sel'),
    mut('last store can be turned off', 'PK', 'cb.disabled = r.on && on === 1;', 'cb.disabled = false;'),
    mut('pool lists nothing', 'SM', 'if (cs.all || !cs.chips.length) return [];', 'return [];')
  ], caught = 0;
  for (var i = 0; i < muts.length; i++) { var mm = muts[i], res = await suite(mods(mm.src)); if (res.fail > 0) caught++; else console.log('NOT CAUGHT: ' + mm.name); }
  var bad = good.fail > 0 || caught !== muts.length;
  console.log('test_r4: ' + good.pass + ' pass, ' + good.fail + ' fail; mutations caught ' + caught + ' of ' + muts.length);
  process.exit(bad ? 1 : 0);
})().catch(function (e) { console.log('test_r4 crashed: ' + (e && e.stack || e)); process.exit(1); });
