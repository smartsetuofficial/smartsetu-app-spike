/* smartsetu app / test_r5 (R5, D-230): one strong retry per failed store, started at once, nobody skipped, 120 s hard stop.
 * Run from code\app-spike:  node test_r5.js
 * Proves (offline, fake clock and fake page reads, the REAL page pool of runner_core): the retry of a failed store starts while other stores are still reading;
 * a timeout gets the slow read, everything else the rescue read; the retry cap is min(45 s, time left) and never starts with less than 10 s left; an ok retry replaces the first answer;
 * a failed retry keeps the first answer; every scheduled store gets a final answer (none skipped); Myntra, Croma, no-results stores and ok stores are never retried; a cancelled search stops quietly;
 * app.js is wired to it (pins). Does NOT prove: any time on a real phone, whether 4 hidden pages are too many for a weak phone (V-870 to be measured). */
'use strict';
var fs = require('fs'), path = require('path');
var R = require('./www/runner_core.js'), RT = require('./src/retries.js');
var pass = 0, fail = 0, finished = false;
process.on('exit', function () { if (!finished) { console.log('FAIL the test stopped before its last line (a promise that never ended)'); process.exitCode = 1; } }); // a hang in Node ends the process quietly with code 0: never count that as a pass
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + JSON.stringify(d) : '')); } }
function tick() { return new Promise(function (r) { setImmediate(r); }); }
function ticks(n) { var p = Promise.resolve(); for (var i = 0; i < n; i++) p = p.then(tick); return p; }
function store(l) { return { label: l, key: l.toLowerCase() }; }
function mk(over) {
  var S = { now: 1000000, log: [], finals: [], waits: [], cancelled: false, readers: [] };
  var o = Object.assign({
    slots: R.makeSlots(4), now: function () { return S.now; }, t0: 1000000, hardMs: 120000, retryMs: 45000, minMs: 10000, skip: ['Myntra', 'Croma'],
    storeOf: store, cancelled: function () { return S.cancelled; },
    readSlow: function (st, cap) { S.log.push(['slow', st.label, cap]); return new Promise(function (res) { S.readers.push({ st: st.label, res: res }); }); },
    readRescue: function (st, cap) { S.log.push(['rescue', st.label, cap]); return new Promise(function (res) { S.readers.push({ st: st.label, res: res }); }); },
    onWait: function (f) { S.waits.push(f.store); }, onFinal: function (r) { S.finals.push(r); }
  }, over || {});
  S.r = RT.makeRetries(o); S.o = o; return S;
}
function answer(S, label, run) { var x = S.readers.filter(function (r) { return r.st === label; })[0]; x.res(run); }
var F = function (l, st, extra) { return Object.assign({ store: l, key: l.toLowerCase(), state: st }, extra || {}); };

(async function () {
  // 1 which results want a retry
  ck('1a timeout, error, no_data and an empty no_cards want a retry', ['timeout', 'error', 'no_data', 'no_cards'].every(function (s) { return RT.wantsRetry(F('A', s)); }));
  ck('1b ok, off, skipped, retrying and a no-results store do not', ['ok', 'off', 'skipped', 'retrying'].every(function (s) { return !RT.wantsRetry(F('A', s)); }) && !RT.wantsRetry(F('A', 'no_cards', { noResults: true })) && !RT.wantsRetry(null));
  ck('1c Myntra and Croma are in the skip list', !RT.wantsRetry(F('Myntra', 'timeout'), ['Myntra', 'Croma']) && !RT.wantsRetry(F('Croma', 'no_cards'), ['Myntra', 'Croma']) && RT.wantsRetry(F('Ajio', 'timeout'), ['Myntra', 'Croma']));

  // 2 the retry starts at once, beside stores that are still reading
  var S = mk({ slots: R.makeSlots(2) });
  var held = S.o.slots.run(1, function () { return new Promise(function (res) { S.releaseB = res; }); }); // store B still reading: one of two pages is busy
  await tick();
  ck('2a schedule returns true and the row is told (Trying once more)', S.r.schedule(F('Ajio', 'timeout')) === true && S.waits.join() === 'Ajio');
  await ticks(3);
  ck('2b the retry started while B is still reading (one free page)', S.log.length === 1 && S.log[0][0] === 'slow' && S.log[0][1] === 'Ajio');
  ck('2c a second failed store waits for a page: both pages are busy', S.r.schedule(F('Nykaa', 'no_cards')) === true); await ticks(3);
  ck('2d ...and has not started yet', S.log.length === 1);
  S.releaseB(); await held; await ticks(3);
  ck('2e when B is done the waiting retry starts, with the rescue read (it was not a timeout)', S.log.length === 2 && S.log[1][0] === 'rescue' && S.log[1][1] === 'Nykaa');
  answer(S, 'Ajio', F('Ajio', 'ok', { cards: 3, snapshot: {} })); answer(S, 'Nykaa', F('Nykaa', 'no_cards'));
  await S.r.drain();
  ck('2f both stores have a final answer', S.finals.length === 2);

  // 3 which read, which cap
  S = mk(); S.r.schedule(F('A', 'timeout')); S.r.schedule(F('B', 'error')); S.r.schedule(F('C', 'no_data')); S.r.schedule(F('D', 'no_cards')); await ticks(4);
  ck('3a timeout -> slow read, the others -> rescue read', JSON.stringify(S.log.map(function (x) { return x[0] + ':' + x[1]; })) === JSON.stringify(['slow:A', 'rescue:B', 'rescue:C', 'rescue:D']), S.log);
  ck('3b cap is the retry cap (45 s) when plenty of time is left', S.log.every(function (x) { return x[2] === 45000; }), S.log);
  ['A', 'B', 'C', 'D'].forEach(function (l) { answer(S, l, F(l, 'ok', { snapshot: {} })); }); await S.r.drain();
  S = mk(); S.now = 1000000 + 100000; S.r.schedule(F('A', 'timeout')); await ticks(3);
  ck('3c with 20 s left the cap is 20 s, not 45 s', S.log.length === 1 && S.log[0][2] === 20000, S.log);
  answer(S, 'A', F('A', 'ok', { snapshot: {} })); await S.r.drain();

  // 4 what the retry returns
  S = mk(); S.r.schedule(F('A', 'timeout')); await ticks(3); var okRun = F('A', 'ok', { cards: 5, snapshot: { v: 1 } }); answer(S, 'A', okRun); await S.r.drain();
  ck('4a an ok retry replaces the first answer and is marked as re-read', S.finals.length === 1 && S.finals[0].state === 'ok' && S.finals[0].reread === true && S.finals[0].cards === 5);
  S = mk(); S.r.schedule(F('A', 'timeout', { ms: 20000 })); await ticks(3); answer(S, 'A', F('A', 'timeout', { slow: true })); await S.r.drain();
  ck('4b a failed retry keeps the first answer (state and time), marked as tried twice', S.finals[0].state === 'timeout' && S.finals[0].ms === 20000 && S.finals[0].retried === true && S.finals[0].reread === true && !S.finals[0].slow);
  S = mk({ readRescue: function () { return Promise.reject(new Error('boom')); } }); S.r.schedule(F('A', 'no_cards')); await S.r.drain();
  ck('4c a read that throws also ends with the first answer, nothing hangs', S.finals.length === 1 && S.finals[0].state === 'no_cards' && S.finals[0].reread === true);

  // 5 nobody is skipped: five failed stores, ONE page
  S = mk({ slots: R.makeSlots(1) }); ['A', 'B', 'C', 'D', 'E'].forEach(function (l) { S.r.schedule(F(l, 'timeout')); });
  for (var i = 0; i < 5; i++) { await ticks(3); var next = S.readers[S.readers.length - 1]; next.res(F(next.st, 'timeout')); }
  await S.r.drain();
  ck('5a all five got their read, one after the other on one page', S.log.length === 5 && S.finals.length === 5 && S.finals.every(function (f) { return f.state !== 'skipped'; }), S.log.length);
  ck('5b finals() lists every store once', S.r.finals().length === 5 && new Set(S.r.finals().map(function (f) { return f.store; })).size === 5);

  // 6 the hard stop
  S = mk(); S.now = 1000000 + 110001; var sch = S.r.schedule(F('A', 'timeout'));
  ck('6a with less than 10 s of the 120 s left no retry is scheduled (the store keeps its first answer, drawn at once by the caller)', sch === false && S.waits.length === 0 && S.log.length === 0);
  S = mk({ slots: R.makeSlots(1) }); S.o.slots.run(1, function () { return new Promise(function (res) { S.rel = res; }); }); await tick();
  S.r.schedule(F('A', 'timeout', { ms: 20000 })); await ticks(2); S.now = 1000000 + 115000; S.rel(); await S.r.drain();
  ck('6b a retry that waited for a page until the time was up is not read; the first answer stands, NOT marked as tried twice', S.log.length === 0 && S.finals.length === 1 && S.finals[0].state === 'timeout' && !S.finals[0].reread && !S.finals[0].retried);

  // 7 who is never retried, and only once
  S = mk();
  ck('7a Myntra, Croma, no-results and ok are not scheduled', !S.r.schedule(F('Myntra', 'timeout')) && !S.r.schedule(F('Croma', 'no_cards')) && !S.r.schedule(F('X', 'no_cards', { noResults: true })) && !S.r.schedule(F('Y', 'ok')) && S.waits.length === 0);
  ck('7b a store is scheduled once only', S.r.schedule(F('A', 'timeout')) === true && S.r.schedule(F('A', 'timeout')) === false && S.r.pending('A') === true);
  await ticks(3); answer(S, 'A', F('A', 'ok', { snapshot: {} })); await S.r.drain();
  ck('7c after its final answer a store is not scheduled again', S.r.schedule(F('A', 'timeout')) === false && S.r.pending('A') === false && S.log.length === 1);

  // 8 cancel
  S = mk(); S.r.schedule(F('A', 'timeout')); await ticks(3); S.cancelled = true; answer(S, 'A', F('A', 'ok', { snapshot: {} })); await S.r.drain();
  ck('8a a cancelled search draws nothing (no final callback) and drain still ends', S.finals.length === 0);
  S = mk({ slots: R.makeSlots(1) }); S.o.slots.run(1, function () { return new Promise(function (res) { S.rel = res; }); }); await tick(); S.r.schedule(F('A', 'timeout')); S.cancelled = true; S.rel(); await S.r.drain();
  ck('8b a retry still waiting for a page when the search is cancelled never reads', S.log.length === 0 && S.finals.length === 0);

  S = mk({ readRescue: function () { return new Promise(function (res, rej) { S.rej = rej; }); } }); S.r.schedule(F('A', 'no_cards')); await ticks(3); S.cancelled = true; S.rej(new Error('late')); await S.r.drain();
  ck('8c a read that fails after the search was cancelled draws nothing either', S.finals.length === 0);

  // 9 a retry scheduled while drain is already waiting is also waited for
  S = mk(); S.r.schedule(F('A', 'timeout')); await ticks(3);
  var drained = false, dp = S.r.drain().then(function () { drained = true; });
  S.r.schedule(F('B', 'no_cards')); await ticks(3); answer(S, 'A', F('A', 'ok', { snapshot: {} })); await ticks(3);
  ck('9a drain has not ended while the second retry is open', drained === false);
  answer(S, 'B', F('B', 'ok', { snapshot: {} })); await dp;
  ck('9b drain ends after the last retry', drained === true && S.finals.length === 2);

  // 9b priority: a first read that is still waiting for a page goes before a retry
  S = mk({ slots: R.makeSlots(1) }); var order = []; S.o.slots.run(1, function () { return new Promise(function (res) { S.rel = res; }); }); await tick();
  S.r.schedule(F('A', 'timeout')); S.o.slots.run(1, function () { order.push('first-read'); return Promise.resolve(); }).then(function () { order.push('first-read-done'); }); await ticks(2); S.rel(); await ticks(4);
  ck('9c the waiting first read runs before the retry (priority 2 is behind priority 1)', order[0] === 'first-read' && S.log.length === 1 && order.indexOf('first-read-done') >= 0);
  answer(S, 'A', F('A', 'ok', { snapshot: {} })); await S.r.drain();

  // 10 wiring in app.js (text pins, the page reads cannot run in Node)
  var app = fs.readFileSync(path.join(__dirname, 'src', 'app.js'), 'utf8');
  ck('10a app.js requires retries.js and builds the retries object with the hard-stop values', /var RT = require\('\.\/retries\.js'\)/.test(app) && /RT\.makeRetries\(\{ slots: slots, now: Date\.now, t0: live\.t0, hardMs: HARD_MS, retryMs: RETRY_MS, minMs: MIN_RETRY_MS, skip: \['Myntra', 'Croma'\]/.test(app), 0);
  ck('10b a first answer goes to the retries before it is drawn', /onUpdate: function \(r\) \{ if \(gen !== runGen\) return; if \(retries\.schedule\(r\)\) return; updateProgress\(r\);/.test(app), 0);
  ck('10c the waiting row says Trying once more (state retrying), a store that waits is not adopted as failed', /state: 'retrying'/.test(app) && /function adoptSettled/.test(app) && /!retries\.pending\(r\.store\)/.test(app), 0);
  ck('10d order: Myntra and Croma done, then every retry, then the final merge, then the result is built', app.indexOf('await hiDone;') > 0 && app.indexOf('await retries.drain();') > app.indexOf('await hiDone;') && app.indexOf('retries.finals()') > app.indexOf('await retries.drain();') && app.indexOf('var fin = buildNow(') > app.indexOf('retries.finals()'), 0);
  ck('10e a store that was never re-read does not keep the tried-twice label', /f\.retried = !!f\.reread/.test(app), 0);
  ck('10f no clock gate, no skipped state is created in app.js', !/late\(\)|GATE_MS|deadlineAt|skipRun|state: 'skipped'/.test(app), 0);
  finished = true;
  console.log('test_r5: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
