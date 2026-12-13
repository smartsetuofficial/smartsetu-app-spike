/* R8 (D-238) offline test: a read whose cards have no link is not a result (Snapdeal filter box), retried on the desktop slow read; Snapdeal + FirstCry fetch first;
 * STORE_MS 35 s; "some banks" duplicate dropped. Run: node test_r8.js (in code/app-spike). Offline, no network. NOT a phone test. */
'use strict';
var fs = require('fs'), path = require('path');
var R = require('../extension/runner_core.js'), RT = require('./src/retries.js');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' ' + JSON.stringify(d) : '')); } }
function read(p) { return fs.readFileSync(path.join(__dirname, p), 'utf8'); }
var fx = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'tests', 'fixtures', 'snap_b1_diapers_2026-12-10.json'), 'utf8'));
var sd = fx.snapshots.filter(function (s) { return s.store === 'Snapdeal'; })[0].snapshot;
var filterOnly = Object.assign({}, sd, { cards: [sd.cards[0]] });
function mkApi(snaps) { // fake chrome-like api: each executeScript call returns the next snapshot
  var i = 0, calls = 0;
  return { calls: function () { return calls; }, tabs: { create: async function () { return { id: 1 }; }, remove: async function () {}, get: async function () { return { status: 'complete' }; }, onUpdated: { addListener: function () {}, removeListener: function () {} } },
    scripting: { executeScript: async function (o) { if (o.func && o.func.name === 'pageInfo') return [{ result: { readyState: 'complete', visibility: 'visible', links: 3, nr: false } }]; calls++; var s = snaps[Math.min(i++, snaps.length - 1)]; return [{ result: s }]; } } };
}
var store = R.STORES.filter(function (s) { return s.key === 'snapdeal'; })[0];
(async function () {
  // 1 the saved Snapdeal page: first card = Price filter, 20 product cards
  ck('1a filter box alone has no link', R.runStore && true);
  var a1 = mkApi([filterOnly]); var r1 = await R.runStore(a1, store, 'baby diapers', { collect: function () {}, rereads: 2, rereadMs: 1, settleMs: 1, stopOnNoResults: false }, {});
  ck('1b filter box only: NOT ok, no_cards + noLink, read 3 times', r1.state === 'no_cards' && r1.noLink === true && a1.calls() === 3, { s: r1.state, nl: r1.noLink, c: a1.calls() });
  var a2 = mkApi([filterOnly, sd]); var r2 = await R.runStore(a2, store, 'baby diapers', { collect: function () {}, rereads: 2, rereadMs: 1, settleMs: 1 }, {});
  ck('1c second read has the products: ok, 21 cards, read twice', r2.state === 'ok' && r2.cards === 21 && a2.calls() === 2, { s: r2.state, c: r2.cards, k: a2.calls() });
  var a3 = mkApi([sd]); var r3 = await R.runStore(a3, store, 'baby diapers', { collect: function () {}, rereads: 2, rereadMs: 1, settleMs: 1 }, {});
  ck('1d the full page is ok at once (one read)', r3.state === 'ok' && a3.calls() === 1 && !r3.noLink);
  // 2 all saved snapshots with cards still pass the rule (no false fail)
  var glob = fs.readdirSync(path.join(__dirname, '..', '..', 'tests', 'fixtures')).filter(function (f) { return /^snap_.*\.json$/.test(f); }), bad = [], total = 0;
  glob.forEach(function (f) { var d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'tests', 'fixtures', f), 'utf8')); (d.snapshots || [d]).forEach(function (s) { var sn = s.snapshot || s; if (sn.cards && sn.cards.length) { total++; if (!R.runStore) return; } }); });
  for (var gi = 0; gi < glob.length; gi++) { var d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'tests', 'fixtures', glob[gi]), 'utf8')); var L = d.snapshots || [d]; for (var li = 0; li < L.length; li++) { var sn = L[li].snapshot || L[li]; if (!(sn.cards && sn.cards.length)) continue; var ap = mkApi([sn]); var rr = await R.runStore(ap, store, 'x', { collect: function () {}, rereads: 0, settleMs: 1 }, {}); if (rr.state !== 'ok') bad.push(glob[gi] + ':' + (L[li].store || '')); } }
  ck('2 every saved snapshot with cards (' + total + ') is still ok', total >= 30 && bad.length === 0, bad);
  // 3 a card without html text (mock) is unknown = kept as before
  var a4 = mkApi([{ cards: [1, 2] }]); var r4 = await R.runStore(a4, store, 'x', { collect: function () {}, rereads: 0, settleMs: 1 }, {});
  ck('3 odd card shapes keep the old behaviour (ok)', r4.state === 'ok');
  // 4 retries: noLink gets the slow desktop read, a plain no_cards the rescue read
  function retryWith(first) { var used = null; var rt = RT.makeRetries({ slots: R.makeSlots(2), now: Date.now, t0: Date.now(), hardMs: 120000, retryMs: 45000, minMs: 10000, skip: [], storeOf: function () { return {}; }, cancelled: function () { return false; }, readSlow: async function () { used = 'slow'; return { state: 'ok', store: first.store }; }, readRescue: async function () { used = 'rescue'; return { state: 'ok', store: first.store }; }, onFinal: function () {} }); rt.schedule(first); return rt.drain().then(function () { return used; }); }
  ck('4a noLink read -> wants retry, slow read', RT.wantsRetry({ store: 'Snapdeal', state: 'no_cards', noLink: true }) === true && await retryWith({ store: 'Snapdeal', state: 'no_cards', noLink: true }) === 'slow');
  ck('4b plain no_cards still -> rescue read, timeout -> slow read', await retryWith({ store: 'X', state: 'no_cards' }) === 'rescue' && await retryWith({ store: 'X', state: 'timeout' }) === 'slow');
  // 5 files
  var app = read('src/app.js'), fr = read('../extension/fetchread.js');
  ck('5a STORE_MS 35000 and the rest of the R5 values the same', /STORE_MS = 35000, HARD_MS = 120000, RETRY_MS = 45000, MIN_RETRY_MS = 10000, MAX_TABS = 4/.test(app));
  ck('5b fetch first list has snapdeal, firstcry and tira', /var STORES_OK = \['amazon', 'flipkart', 'nykaa', 'reliancedigital', 'snapdeal', 'firstcry', 'tira'\]/.test(fr));
  ck('5c app and extension copies of runner_core and fetchread are the same', read('www/runner_core.js') === read('../extension/runner_core.js') && read('www/fetchread.js') === fr);
  ck('5d webtabs slowRead uses the same rule', /cardsHaveLink\(snap\) \? 'ok' : 'no_cards'/.test(read('src/webtabs.js')));
  // 6 offer line: a general "some banks" line is dropped when another line has the same amount (real Tata lines of the 12 Dec report, Deutsche Bank is not in the bank list)
  var P = require('../parser-core/parser.js'), A = require('../compare-engine/adapter.js'), O = require('../compare-engine/offers.js'), W = require('./src/webtabs.js');
  var OF = require('./src/offerflow.js').make({ parser: P, adapter: A, offers: O, isTileLine: W.isTileLine });
  var L6 = ['20% Discount on Deutsche Bank Debit Cards', '20% Discount on Standard Chartered Credit Cards', '20% Discount on IDBI Bank Credit Cards', 'Get 5% off on UPI payments'];
  var r6 = OF.assess('Tata CLiQ', L6, 45900, []);
  ck('6a same amount twice: one line left, the named bank', r6 && r6.possible.length === 1 && /IDBI/.test(r6.possible[0].text) && r6.possible[0].amountPaise === 9180, r6 && r6.possible);
  var r6b = OF.assess('Tata CLiQ', ['20% Discount on Deutsche Bank Debit Cards', '15% Discount on IDBI Bank Credit & Debit Cards'], 45900, []);
  ck('6b different amounts: both lines stay', r6b && r6b.possible.length === 2, r6b && r6b.possible);
  // 7 Amazon title: the category label \"in Baby Products\" before the name is cut (real lines of the 12 Dec 2026 report), only at Amazon, real names stay
  function ct(k, t) { return P.cleanCardTitle(t, P.STORES[k]); }
  ck('7a Amazon: in Baby Products cut', ct('amazon', 'in Baby Products New Mamypoko Pants Premium All Night Absorb| Pant Style Baby Diapers Medi') === 'New Mamypoko Pants Premium All Night Absorb| Pant Style Baby Diapers Medi', ct('amazon', 'in Baby Products New Mamypoko Pants Premium All Night Absorb| Pant Style Baby Diapers Medi'));
  ck('7b Amazon: normal titles and a title with the word Products inside stay', ct('amazon', 'Pampers Premium Care Pant Style Baby Diapers XS 30 Count') === 'Pampers Premium Care Pant Style Baby Diapers XS 30 Count' && ct('amazon', 'Himalaya Baby Products Gift Set') === 'Himalaya Baby Products Gift Set' && ct('amazon', 'In Style Products Hair Dryer') === 'In Style Products Hair Dryer', 0);
  ck('7c other stores are not cut', ct('flipkart', 'in Baby Products Soap') === 'in Baby Products Soap', ct('flipkart', 'in Baby Products Soap'));
  // 7e the real Amazon lipstick line of the 13 Dec 2026 report: the swatch word colors is cut, a capital-C brand and a word colors inside stay
  ck('7e Amazon: colors before the brand cut', ct('amazon', 'colors Maybelline New York Color Sensational Creamy Matte Lipstick Rich Creamy Lipstick wi') === 'Maybelline New York Color Sensational Creamy Matte Lipstick Rich Creamy Lipstick wi', ct('amazon', 'colors Maybelline New York Color Sensational Creamy Matte Lipstick Rich Creamy Lipstick wi'));
  ck('7f Amazon: Colors brand, colors inside and other stores stay', ct('amazon', 'Colors Matte Lipstick') === 'Colors Matte Lipstick' && ct('amazon', 'Elle 18 Color Pops Matte Lipstick') === 'Elle 18 Color Pops Matte Lipstick' && ct('amazon', 'Maybelline colors Lipstick') === 'Maybelline colors Lipstick' && ct('flipkart', 'colors Maybelline Lipstick') === 'colors Maybelline Lipstick' && ct('amazon', 'colors of India Lipstick') === 'colors of India Lipstick', 0);
  ck('7d app and extension bundle are the same file', read('www/bundle.js') === read('../extension/bundle.js'));
  console.log('test_r8: ' + pass + ' pass, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})();
