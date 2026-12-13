/* smartsetu app / retries (R5, D-230). One strong retry per failed store, started the moment its first read fails.
 * Why: the old app tried a failed store up to 3 more times, one stage after the other, each stage waiting for all stores, and skipped stores after 50 s (owner phone test 11 Dec 2026: results very late, "Took too long" and "Still checking" before the prices came).
 * Rules: (1) a store is never skipped; (2) its retry takes a free page at once (priority 2: after the first reads that are waiting) and runs beside the other stores; (3) ONE retry per store: a timeout gets the slow read (long wait + scroll), anything else
 * gets the card rescue read (R8, D-238: a read whose cards had no link, noLink, also gets the slow read on the desktop page, the one that gave 20 Snapdeal products in the saved 10 Dec page); (4) the retry is capped at retryMs, never starts when less than minMs of the search time (hardMs) is left, and never runs past hardMs; (5) if the retry does not give listings the first answer stays, marked as tried twice;
 * (6) Myntra and Croma have their own reads and are never retried here; a store that said "no results" (noResults) is never retried.
 * The values are NOT measured on a phone. Pure logic: the page reads, the page pool, the clock and the screen are passed in, so Node tests cover it. */
'use strict';
function wantsRetry(r, skip) {
  if (!r || (skip && skip.indexOf(r.store) >= 0)) return false;
  return r.state === 'timeout' || r.state === 'error' || r.state === 'no_data' || (r.state === 'no_cards' && !r.noResults);
}
// o: slots (makeSlots), now(), t0, hardMs, retryMs, minMs, skip [labels], storeOf(label), readSlow(store, capMs), readRescue(store, capMs), cancelled(), onWait(first), onFinal(final)
function makeRetries(o) {
  var jobs = [], active = {}, done = {};
  function hardLeft() { return o.t0 + o.hardMs - o.now(); }
  function schedule(first) {
    if (!wantsRetry(first, o.skip) || active[first.store] || done[first.store] || hardLeft() < o.minMs) return false;
    active[first.store] = 1;
    function finish(res) { delete active[first.store]; done[first.store] = res; if (!o.cancelled()) o.onFinal(res); return res; }
    var job = o.slots.run(2, function () {
      if (o.cancelled()) return null;
      var cap = Math.min(o.retryMs, hardLeft());
      if (cap < o.minMs) return finish(first); // the search has used its time while this store waited for a page: its first answer stays
      var st = o.storeOf(first.store);
      return Promise.resolve(first.state === 'timeout' || first.noLink ? o.readSlow(st, cap) : o.readRescue(st, cap)).then(function (rr) {
        if (o.cancelled()) return null;
        if (rr && rr.state === 'ok') return finish(Object.assign(rr, { reread: true }));
        return finish(Object.assign({}, first, { retried: true, reread: true }));
      });
    }).catch(function () { return finish(Object.assign({}, first, { retried: true, reread: true })); });
    jobs.push(job);
    if (o.onWait) o.onWait(first);
    return true;
  }
  // resolves when every scheduled retry has an answer (a retry can be scheduled while an earlier one runs)
  function drain() { var n = -1; return (function loop() { if (n === jobs.length) return Promise.resolve(); n = jobs.length; return Promise.all(jobs.slice()).then(loop); })(); }
  return { schedule: schedule, drain: drain, pending: function (label) { return !!active[label]; }, finals: function () { return Object.keys(done).map(function (k) { return done[k]; }); }, hardLeft: hardLeft };
}
module.exports = { makeRetries: makeRetries, wantsRetry: wantsRetry };
