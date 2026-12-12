/* R2 (D-217) test: store picker. Auto picks stores from the words of the search, chips and All stores override, a skipped store is offered with Also check,
 * the choice is kept, the extension copy of the shared files is byte equal, and the extension Also check run merges with the first run. Offline, Node only. */
'use strict';
var EC = require('../expect_chips.js'); // R6 (D-231)
var REGS = require('../store_registry.js').STORES;
var BSK = REGS.filter(function (s) { return !s.always && s.sells.indexOf('beauty') < 0; }), BSK_KEYS = BSK.map(function (s) { return s.key; }).join(), BSK_NAMES = BSK.map(function (s) { return s.name; }).join(', '); // the stores a beauty search skips, worked out from the registry
var fs = require('fs'), path = require('path'), vm = require('vm');
var CODE = path.join(__dirname, '..');
var SM = require('./src/storemap.js'), PUI = require('./src/pickerui.js'), R = require('./www/runner_core.js'), V = require('../extension/view.js');
var pass = 0, fail = 0;
function ok(c, name) { if (c) pass++; else { fail++; console.log('FAIL ' + name); } }
function rd(f) { return fs.readFileSync(path.join(CODE, f), 'utf8'); }
function keys(c) { return c.keys.join(','); }
var ST = R.STORES;

// 1. choose(): Auto, chips, All
var ph = SM.choose('iphone 15', ST, null), lip = SM.choose('lakme lipstick', ST, {}), unk = SM.choose('qwerty zxcv 77', ST, { all: false, chips: [] });
ok(ph.mode === 'auto' && ph.keys.indexOf('croma') >= 0 && ph.keys.indexOf('amazon') >= 0 && ph.keys.indexOf('flipkart') >= 0 && !!ph.skip.myntra && !!ph.skip.ajio && !!ph.skip.nykaa, 'Auto, a phone: electronics stores open, fashion and beauty stores skipped, Amazon and Flipkart always');
ok(lip.keys.indexOf('nykaa') >= 0 && lip.keys.indexOf('croma') < 0 && /does not usually sell/.test(lip.skip.croma), 'Auto, lipstick: beauty stores open, Croma skipped with a reason');
ok(unk.keys.length === ST.length && !Object.keys(unk.skip).length, 'Auto, words not understood: every store opens (as before)');
ok(keys(SM.choose('iphone 15', ST, { chips: ['beauty'] })) === lip.keys.join(',') && SM.choose('iphone 15', ST, { chips: ['beauty'] }).mode === 'chips', 'a chip overrides the words of the search');
var two = SM.choose('x', ST, { chips: ['fashion', 'electronics'] });
ok(two.keys.indexOf('croma') >= 0 && two.keys.indexOf('myntra') >= 0 && two.keys.indexOf('nykaa') >= 0, 'two chips open the stores of both categories (nykaa sells fashion too)');
ok(SM.choose('iphone 15', ST, { all: true }).keys.length === ST.length && SM.choose('iphone 15', ST, { all: true }).mode === 'all', 'All stores opens every store');
ok(SM.choose('iphone 15', ST, { chips: ['nope'] }).mode === 'auto' && SM.choose('iphone 15', ST, 'junk').mode === 'auto' && SM.choose('iphone 15', ST, { chips: 'x' }).mode === 'auto', 'unknown chip ids and junk choices fall back to Auto');
ok(SM.choose('anything', [], null).keys.length === 0 && SM.choose('iphone 15', [{ key: 'myntra', label: 'Myntra' }], null).keys.join() === 'myntra', 'never an empty search (only stores that skip: all of them open)');
ok(SM.choose('saree', ST, null).keys.indexOf('croma') < 0 && SM.choose('washing machine', ST, null).keys.indexOf('croma') >= 0, 'Auto follows the existing word table');

// 2. chips come from the registry tags
var ch = SM.chips(ST);
ok(ch.map(function (c) { return c.label; }).join() === EC.labels(ST).join() && ch.map(function (c) { return c.id; }).slice(0, 4).join() === 'electronics,fashion,beauty,home', 'chips from the registry: the 4 groups first, then one chip per other category (Baby)');
SM.SELLS.zzfake = ['baby', 'fashion']; var ch2 = SM.chips(ST.concat([{ key: 'zzfake', label: 'Fake' }]));
ok(ch2.some(function (c) { return c.id === 'baby' && c.label === 'Baby' && c.tags.join() === 'baby'; }) && SM.choose('x', ST.concat([{ key: 'zzfake', label: 'Fake' }]), { chips: ['baby'] }).keys.indexOf('zzfake') >= 0, 'a new tag in the registry gets its own chip and works without a code change');
delete SM.SELLS.zzfake;
ok(SM.chips(ST).length === EC.labels(ST).length, 'chip list is back to the registry chips after the fake store');

// 3. pickerui on a fake DOM
function fakeDoc() {
  function mk(tag) { var e = { tag: tag, children: [], _t: '', className: '', attrs: {}, listeners: {} }; Object.defineProperty(e, 'textContent', { get: function () { return e._t; }, set: function (v) { e._t = String(v); if (v === '') e.children = []; } }); e.appendChild = function (c) { e.children.push(c); return c; }; e.setAttribute = function (k, v) { e.attrs[k] = v; }; e.addEventListener = function (t, f) { e.listeners[t] = f; }; return e; }
  return { createElement: mk, mk: mk };
}
function memStore(fail) { var m = {}; return { getItem: function (k) { if (fail) throw new Error('x'); return k in m ? m[k] : null; }, setItem: function (k, v) { if (fail) throw new Error('x'); m[k] = v; }, m: m }; }
var d = fakeDoc(), box = d.mk('div'), hint = d.mk('p'), st = memStore(), seen = [];
var pk = PUI.attach({ doc: d, box: box, hint: hint, SM: SM, stores: ST, storage: st, onChange: function (s) { seen.push(JSON.stringify(s)); } });
var by = {}; box.children.forEach(function (b) { by[b.attrs['data-pk']] = b; });
ok(box.children.map(function (b) { return b.textContent; }).join() === 'Auto,' + EC.labels(ST).join() + ',All stores' && by.auto.attrs['aria-pressed'] === 'true' && /^Auto:/.test(hint.textContent), 'picker draws Auto, the registry chips, All stores; Auto is on; hint says Auto');
ok(box.children.every(function (b) { return b.tag === 'button' && b.type === 'button'; }), 'every picker control is a plain button (never submits the form, never starts a search)');
by.fashion.listeners.click(); by.beauty.listeners.click();
ok(JSON.stringify(pk.get()) === '{"all":false,"chips":["fashion","beauty"]}' && by.auto.attrs['aria-pressed'] === 'false' && by.fashion.attrs['aria-pressed'] === 'true' && /Fashion, Beauty/.test(hint.textContent), 'two chips on: state, aria-pressed and hint');
by.fashion.listeners.click(); ok(JSON.stringify(pk.get()) === '{"all":false,"chips":["beauty"]}', 'tapping a chip again turns it off');
by.all.listeners.click(); ok(pk.get().all === true && pk.get().chips.length === 0 && /every store/.test(hint.textContent), 'All stores clears the chips');
by.home.listeners.click(); ok(pk.get().all === false && JSON.stringify(pk.get().chips) === '["home"]', 'a chip after All stores turns All off');
by.auto.listeners.click(); ok(!pk.get().all && !pk.get().chips.length && by.auto.attrs['aria-pressed'] === 'true', 'Auto clears everything');
ok(seen.length === 6, 'onChange fires once per tap');
by.beauty.listeners.click(); var d2 = fakeDoc(), box2 = d2.mk('div'), pk2 = PUI.attach({ doc: d2, box: box2, SM: SM, stores: ST, storage: st });
ok(JSON.stringify(pk2.get()) === '{"all":false,"chips":["beauty"]}', 'the choice is kept and loaded again');
st.m[PUI.KEY] = '{"all":false,"chips":["bogus","fashion","fashion"]}'; var pk3 = PUI.attach({ doc: d2, box: d2.mk('div'), SM: SM, stores: ST, storage: st });
ok(JSON.stringify(pk3.get()) === '{"all":false,"chips":["fashion"]}', 'old or edited storage: unknown ids and duplicates dropped');
st.m[PUI.KEY] = '{not json'; ok(PUI.attach({ doc: d2, box: d2.mk('div'), SM: SM, stores: ST, storage: st }).get().chips.length === 0, 'broken storage text = Auto');
var pk4 = PUI.attach({ doc: d2, box: d2.mk('div'), SM: SM, stores: ST, storage: memStore(true) }); var b4 = d2.mk('div');
var threw = false; try { pk4.set({ chips: ['home'] }); } catch (_) { threw = true; }
ok(!threw && JSON.stringify(pk4.get()) === '{"all":false,"chips":["home"]}', 'storage that throws: the choice still works in memory');
var pk5 = PUI.attach({ doc: d2, box: d2.mk('div'), SM: SM, stores: ST, storage: null }); pk5.set({ all: true }); ok(pk5.get().all === true, 'no storage: works in memory');

// 4. shared files are byte copies in the extension; app wiring
ok(rd('extension/storemap.js') === rd('app-spike/src/storemap.js'), 'extension/storemap.js is a byte copy of app-spike/src/storemap.js (build_registry writes its table, the rest is copied)');
ok(rd('extension/pickerui.js') === rd('app-spike/src/pickerui.js'), 'extension/pickerui.js is a byte copy of app-spike/src/pickerui.js');
var app = rd('app-spike/src/app.js'), html = rd('app-spike/www/index.html'), css = rd('app-spike/www/app.css');
ok(/PUI\.attach\(\{ doc: document, box: \$\('pkrow'\), hint: \$\('pkhint'\)/.test(app) && /id="pkrow"/.test(html) && /id="pkhint"/.test(html) && /\.pkrow \.pk\.on\{/.test(css) && html.indexOf('id="pkrow"') > html.indexOf('</form>') && html.indexOf('id="pkrow"') < html.indexOf('id="credbtn"'), 'app: picker attached to #pkrow, placed under the search form, styled');
ok(!/\.pk\b[^{]*\{[^}]*display:none/.test(css) && !/class="chip"[^>]*pkrow/.test(html), 'app: picker classes do not collide with the card-bank chips');
ok(/if \(on && pick\.skip\[s\.key\]\) \{ why\[s\.label\] = pick\.skip\[s\.key\]; skipped\.push\(s\.label\);/.test(app) && /startRun\(live\.q, live\.skipped\.slice\(\)\)/.test(app), 'app: skipped stores feed live.skipped and the existing Also check button (no credit, same search)');
var pui = rd('app-spike/src/pickerui.js');
ok(!/startRun|runAll|fetch\(|innerHTML|eval\(/.test(pui) && (pui.match(/localStorage/g) || []).length === 2, 'pickerui: no search start, no network, no innerHTML; its only storage use is its own setting');

// 5. extension wiring
var eh = rd('extension/compare.html'), ej = rd('extension/compare.js'), ec = rd('extension/credits_ext.css');
ok(eh.indexOf('storemap.js') > eh.indexOf('runner_core.js') && eh.indexOf('pickerui.js') > eh.indexOf('storemap.js') && eh.indexOf('pickerui.js') < eh.indexOf('compare.js"') && /id="pkrow"/.test(eh) && /id="morebtn"/.test(eh) && /\.pkrow \.pk\.on\{/.test(ec), 'extension: html loads storemap.js and pickerui.js before compare.js, has the picker and the Also check button, css present');
ok((ej.match(/runAll\(/g) || []).length === 1 && !/localStorage|sessionStorage|chrome\.storage/.test(ej) && /function startRun/.test(ej) && /addEventListener\('submit', onSubmit\)/.test(ej), 'extension: still one runAll, no storage in compare.js');

// 6. extension run, behaviour: first run skips by words, Also check runs only the skipped stores and merges (no second credit)
async function pageRun() {
  var ids = {};
  function mk(tag) {
    var e = { tag: tag, children: [], _t: '', className: '', hidden: false, listeners: {}, parent: null };
    Object.defineProperty(e, 'textContent', { get: function () { return e._t + e.children.map(function (c) { return c.textContent; }).join(''); }, set: function (v) { e._t = String(v); e.children = []; } });
    Object.defineProperty(e, 'id', { get: function () { return e._id; }, set: function (v) { e._id = v; ids[v] = e; } });
    e.appendChild = function (c) { e.children.push(c); c.parent = e; return c; }; e.addEventListener = function (t, f) { e.listeners[t] = f; };
    e.remove = function () { if (e._id && ids[e._id] === e) delete ids[e._id]; };
    return e;
  }
  ['msg', 'go', 'plist', 'progress', 'results', 'empty', 'footnote', 'stockbar', 'stockline', 'stopstock', 'form', 'q', 'fg', 'morebox', 'morebtn', 'pkrow', 'pkhint'].forEach(function (i) { var e = mk('x'); e.id = i; });
  ids.q.value = 'ponds cream'; ids.fg.checked = false; ids.morebox.hidden = true;
  var doc = { getElementById: function (i) { return ids[i] || null; }, addEventListener: function () {}, visibilityState: 'visible', createElement: mk, createTextNode: function (s) { var n = mk('#t'); n._t = s; return n; } };
  var calls = [], gates = 0, searches = [], sel = { all: false, chips: [] };
  var sb = {
    document: doc, window: { addEventListener: function () {} }, chrome: { runtime: { getURL: function (x) { return x; } } }, URL: URL, Promise: Promise, Date: Date, Math: Math, RegExp: RegExp, Array: Array, Object: Object, String: String, JSON: JSON,
    SmartSetuView: V, smartsetuCollect: function () {}, SmartSetuStoreMap: SM, SmartSetuPickerUI: { attach: function () { return { get: function () { return sel; } }; } },
    SmartSetuCredits: {}, SmartSetuCreditsUI: { MSG: { checking: 'x' }, makeCredits: function () { return { refund: function () { return Promise.resolve(); } }; }, attach: function () { return { refresh: function () {} }; }, gate: function () { gates++; return Promise.resolve({ ok: true, ticket: null }); } },
    SmartSetuRunner: { STORES: ST, waitLoad: R.waitLoad, runAll: function (api, o) { calls.push(Object.assign({}, o.enabled)); var runs = ST.map(function (s) { return o.enabled[s.label] === false ? { store: s.label, key: s.key, state: 'off', ms: 0 } : { store: s.label, key: s.key, state: 'ok', cards: 1, snapshot: { store: s.key }, ms: 1 }; }); return Promise.resolve({ seenAt: 'T', totalMs: 10, firstRoundMs: 5, runs: runs, snapshots: runs.filter(function (r) { return r.snapshot; }).map(function (r) { return r.snapshot; }) }); } },
    SmartSetu: { compareAny: function (a) { searches.push(a.searches.map(function (s) { return s.store; }).join(',')); return { query: {}, similar: { stores: [] } }; }, parseProduct: function () {} },
    SmartSetuStock: { MAX_TABS: 3, PER_STORE: 2, pickCandidates: function () { return []; } }
  };
  vm.runInNewContext(rd('extension/compare.js'), sb);
  await ids.form.listeners.submit({ preventDefault: function () {} });
  return { ids: ids, calls: calls, gates: function () { return gates; }, searches: searches, sel: function (s) { sel = s; }, submit: function () { return ids.form.listeners.submit({ preventDefault: function () {} }); }, more: function () { return ids.morebtn.listeners.click(); } };
}
(async function () {
  var p = await pageRun(), c0 = p.calls[0], off0 = ST.filter(function (s) { return c0[s.label] === false; }).map(function (s) { return s.key; }).join();
  ok(p.calls.length === 1 && off0 === BSK_KEYS, 'extension Auto, "ponds cream": the stores that do not sell beauty are not opened, the others are');
  ok(p.ids.morebox.hidden === false && new RegExp('Also check ' + BSK.length + ' other stores \\(' + BSK_NAMES + '\\)').test(p.ids.morebtn.textContent), 'extension: the Also check button names the skipped stores');
  ok(/Skipped: does not usually sell beauty products/.test(p.ids.plist.textContent), 'extension: the progress list says why a store was skipped');
  await p.more();
  var c1 = p.calls[1], on1 = ST.filter(function (s) { return c1[s.label] !== false; }).map(function (s) { return s.key; }).join();
  ok(p.calls.length === 2 && on1 === BSK_KEYS && p.gates() === 1, 'extension Also check: only the skipped stores run, the credit gate is not called again');
  var last = p.searches[p.searches.length - 1].split(',');
  ok(last.length === ST.length && ST.every(function (s) { return last.indexOf(s.key) >= 0; }) && p.ids.morebox.hidden === true, 'extension Also check: the new list holds the snapshots of all stores, the button goes away');
  p.sel({ all: true, chips: [] }); await p.submit();
  ok(p.calls.length === 3 && ST.every(function (s) { return p.calls[2][s.label] !== false; }) && p.ids.morebox.hidden === true, 'extension All stores: every store opens, no Also check button');
  p.sel({ all: false, chips: ['electronics'] }); await p.submit();
  ok(p.calls[3].Croma === true || p.calls[3].Croma === undefined ? p.calls[3].Nykaa === false && p.calls[3].Croma !== false : false, 'extension chip Electronics: Nykaa skipped, Croma opens, even for a beauty search');
  console.log('test_r2: ' + pass + ' pass, ' + fail + ' fail'); process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('test_r2 crashed: ' + (e && e.stack || e)); process.exit(1); });
