/* smartsetu app / credits v1 (C4b-1, D-167). Glue between the app and the credits Worker (code/credits-worker). Pure: network, storage, clock, randomness and hashing come in
 * through deps, so the Node tests use a FAKE Worker. 1 Compare = 1 credit. Rules: no credit service address = the app runs as before (tests only); a credit service that is
 * down, a zero balance or any doubt = NO search and NO credit taken (fail closed). Only a random device id, a code and a balance live on the phone; the search text is never
 * sent, only its hash. HONEST LIMIT (11_CREDITS_PLAN section 4): until C5 the AI Worker and the store record are still public, so this gate alone does not stop a modified app.
 * The ticket is NOT redeemed here: /redeem belongs to the AI Worker (C5); the app keeps the ticket only to ask for the one refund. */
'use strict';
var MSG = {
  off: 'The credit service is off for now. Please try again later.',
  net: 'Could not reach the credit service. Check your internet and try again. No credit was used.',
  busy: 'SmartSetu is very busy right now. Please try again in a little while. No credit was used.',
  update: 'This app is too old. Please install the latest SmartSetu app, then press Compare.',
  noCredit: 'You have no searches left. To get credits, write to contact@smartsetu.in, then tap Get credits and enter your code.',
  disabled: 'This code is not active. Please write to contact@smartsetu.in.',
  deviceLimit: 'This code is already used on the most phones it allows. Please write to contact@smartsetu.in.',
  unlinked: 'This phone is no longer tied to your code. Please tap Get credits and enter your code once more.',
  badCode: 'This code was not found. Please check it and try again.',
  badFormat: 'Please type the code exactly as you got it, for example SS-ABCD-EFGH-JKLM.',
  turnstile: 'The quick check did not pass. Please press Compare and try again.',
  noCheck: 'The quick check is needed once to start your free searches. Press Compare to try again.',
  trialLimit: 'Free searches are full for this network today. Please try again tomorrow, or write to contact@smartsetu.in for a code.',
  noDeviceId: 'This phone could not be identified for the free searches. Please update the app, or write to contact@smartsetu.in.',
  generic: 'Something went wrong with the credit check. No credit was used. Please try again.',
  tooFast: function (ms) { return 'Please wait ' + Math.max(1, Math.ceil((ms || 10000) / 1000)) + ' seconds, then press Compare again. No credit was used.'; }
};
var KEY = { dev: 'ss_dev', code: 'ss_code', trial: 'ss_trial', bal: 'ss_bal', aid: 'ss_aid', pl: 'ss_pl', pp: 'ss_pp' };
var CODE_RE = /^[A-Z0-9-]{8,64}$/, HEX_RE = /^[a-f0-9]{32}$/, TRIAL_RE = /^TR-[A-F0-9]{32}$/;

function normCode(c) { return typeof c === 'string' ? c.trim().toUpperCase() : ''; }
function normQ(q) { return typeof q === 'string' ? q.replace(/\s+/g, ' ').trim().toLowerCase() : ''; }
function withTimeout(p, ms) {
  return new Promise(function (resolve, reject) {
    var done = false, t = setTimeout(function () { if (!done) { done = true; reject(new Error('timeout')); } }, ms);
    Promise.resolve(p).then(function (v) { if (!done) { done = true; clearTimeout(t); resolve(v); } }, function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });
  });
}

function make(deps) {
  deps = deps || {};
  var url = typeof deps.url === 'string' && /^https:\/\/[^\s]+$/.test(deps.url) ? deps.url.replace(/\/+$/, '') : '';
  var post = typeof deps.post === 'function' ? deps.post : null; // post(url, body, ms) -> Promise<{ status, data }>, it never throws on a non-200 status
  var store = deps.storage || null, rand = typeof deps.rand === 'function' ? deps.rand : null, sha = typeof deps.sha256 === 'function' ? deps.sha256 : null;
  var ver = typeof deps.version === 'string' ? deps.version : '0.0.0', ms = deps.ms > 0 ? deps.ms : 12000, mem = {}, lastBal = null, peekBal = null, trialBal = null, listeners = [];

  function get(k) { try { if (store) { var v = store.getItem(k); return v == null ? '' : String(v); } } catch (_) { /* memory only */ } return mem[k] || ''; }
  function set(k, v) { mem[k] = v; try { if (store) store.setItem(k, v); } catch (_) { /* memory only */ } }
  function del(k) { delete mem[k]; try { if (store) store.removeItem(k); } catch (_) { /* nothing to remove */ } }
  function on() { return !!(url && post && rand); }
  function hex32() { var h = String(rand(16) || '').toLowerCase(); return HEX_RE.test(h) ? h : ''; }
  function device() { var d = get(KEY.dev); if (!HEX_RE.test(d)) { d = hex32(); if (d) set(KEY.dev, d); } return d; }
  function account() { var c = normCode(get(KEY.code)); if (CODE_RE.test(c)) return { code: c, kind: 'paid' }; if (get(KEY.pp) === '1') return { code: '', kind: 'paid', byPhone: true }; var t = normCode(get(KEY.trial)); if (TRIAL_RE.test(t)) return { code: t, kind: 'trial' }; return null; }
  function say(b) { lastBal = b; if (typeof b === 'number') set(KEY.bal, String(b)); listeners.forEach(function (f) { try { f(state()); } catch (_) { /* a display problem never stops a search */ } }); }
  function state() { var a = account(), b = lastBal; if (b == null) { var s = get(KEY.bal); b = s !== '' && isFinite(Number(s)) ? Number(s) : null; } return { on: on(), has: !!a, kind: a ? a.kind : null, balance: a ? b : null, peek: a ? null : peekBal, trial: a ? null : trialBal }; }
  function onChange(f) { if (typeof f === 'function') listeners.push(f); }
  function call(path, body) { return withTimeout(post(url + path, body, ms), ms + 1000).then(function (r) { return { status: r && r.status, data: r && r.data && typeof r.data === 'object' ? r.data : {} }; }); }
  function map(r) { // a non-200 answer of the Worker -> { ok:false, code, msg }
    var d = r.data || {}, why = d.reason, s = r.status, m;
    if (why === 'no_credit') m = MSG.noCredit; else if (why === 'bad_code') m = MSG.badCode; else if (why === 'disabled') m = MSG.disabled; else if (why === 'device_limit') m = MSG.deviceLimit;
    else if (why === 'update_required') m = MSG.update; else if (why === 'service_off' || why === 'no_db') m = MSG.off; else if (why === 'busy') m = MSG.busy; else if (why === 'turnstile') m = MSG.turnstile;
    else if (why === 'trial_limit') m = MSG.trialLimit; else if (why === 'too_fast') m = MSG.tooFast(d.retry_ms); else m = MSG.generic;
    if (s === 402 && typeof d.balance === 'number') say(d.balance);
    return { ok: false, code: why || ('http_' + s), msg: m };
  }
  function netFail() { return { ok: false, code: 'net', msg: MSG.net }; }

  // enter a paid code: asks /balance, keeps the code only if the Worker knows it
  function enterCode(raw) {
    var c = normCode(raw);
    if (!on()) return Promise.resolve({ ok: false, code: 'off', msg: MSG.off });
    if (!CODE_RE.test(c) || TRIAL_RE.test(c)) return Promise.resolve({ ok: false, code: 'bad_format', msg: MSG.badFormat });
    return call('/balance', { code: c }).then(function (r) {
      if (r.status !== 200 || !r.data.ok) return map(r);
      if (r.data.disabled) return { ok: false, code: 'disabled', msg: MSG.disabled };
      set(KEY.code, c); del(KEY.pp); say(typeof r.data.balance === 'number' ? r.data.balance : null);
      return { ok: true, balance: r.data.balance, kind: r.data.kind };
    }, netFail);
  }
  // C6e (D-177): a phone with no account (new install or reinstall) asks the Worker what is left of its trial. Read only: it only SHOWS the number on the chip, nothing is stored or created here.
  function peek() {
    if (!on() || account() || typeof deps.aid !== 'function') return Promise.resolve({ ok: false, code: 'none' });
    return aidHash().then(function (ah) {
      if (!ah) return { ok: false, code: 'none' };
      return call('/phone', { aid: ah, v: ver }).then(function (r) {
        if (r.status === 200 && r.data.ok === true && r.data.known === true && r.data.kind === 'paid' && typeof r.data.balance === 'number' && r.data.balance >= 0 && HEX_RE.test(String(r.data.dev || '')) && !account()) {
          set(KEY.dev, r.data.dev); set(KEY.pp, '1'); say(r.data.balance); // C6f (D-180): the phone gets its paid code back (as a tie, not as the code) and keeps its old device slot
          return { ok: true, balance: r.data.balance, restored: true };
        }
        if (r.status === 200 && r.data.ok === true && r.data.known === true && typeof r.data.balance === 'number' && r.data.balance >= 0 && !account()) {
          peekBal = r.data.balance; listeners.forEach(function (f) { try { f(state()); } catch (_) { /* a display problem never stops a search */ } });
          return { ok: true, balance: r.data.balance };
        }
        if (r.status === 200 && r.data.ok === true && r.data.known === false && typeof r.data.trial_credits === 'number' && isFinite(r.data.trial_credits) && r.data.trial_credits >= 0 && Math.floor(r.data.trial_credits) === r.data.trial_credits && !account()) {
          trialBal = r.data.trial_credits; listeners.forEach(function (f) { try { f(state()); } catch (_) { /* a display problem never stops a search */ } }); // D-214: only SHOWN on the chip, never stored
          return { ok: false, code: 'none', trial: trialBal };
        }
        return { ok: false, code: 'none' };
      }, function () { return { ok: false, code: 'net' }; });
    });
  }
  function refreshBalance() {
    var a = account(); if (on() && !a) return peek();
    if (!on() || !a) return Promise.resolve({ ok: false, code: 'none' });
    if (a.byPhone) return aidHash().then(function (ah) { // C6f: a tied phone asks /phone for its balance
      if (!ah) return { ok: false, code: 'none' };
      return call('/phone', { aid: ah, v: ver }).then(function (r) {
        if (r.status === 200 && r.data.ok === true && r.data.known === true && r.data.kind === 'paid' && typeof r.data.balance === 'number') { say(r.data.balance); return { ok: true, balance: r.data.balance }; }
        if (r.status === 200 && r.data.ok === true) { del(KEY.pp); say(null); return { ok: false, code: 'unlinked', msg: MSG.unlinked }; }
        return map(r);
      }, netFail);
    });
    return call('/balance', { code: a.code }).then(function (r) {
      if (r.status === 200 && r.data.ok && !r.data.disabled) { say(r.data.balance); return { ok: true, balance: r.data.balance }; }
      return r.status === 200 ? { ok: false, code: 'disabled', msg: MSG.disabled } : map(r);
    }, netFail);
  }
  // first Compare on a phone without any code: Turnstile token -> /trial -> a trial account on the server
  function startTrial(token) {
    if (typeof token !== 'string' || !token) return Promise.resolve({ ok: false, code: 'no_token', msg: MSG.noCheck });
    var d = device(); if (!d) return Promise.resolve({ ok: false, code: 'no_random', msg: MSG.generic });
    var key = get(KEY.trial); key = TRIAL_RE.test(normCode(key)) ? normCode(key) : 'TR-' + hex32().toUpperCase();
    if (!TRIAL_RE.test(key)) return Promise.resolve({ ok: false, code: 'no_random', msg: MSG.generic });
    return aidHash().then(function (ah) {
      if (ah === '') return { ok: false, code: 'no_device_id', msg: MSG.noDeviceId };
      var body = { key: key, dev: d, token: token, v: ver }; if (ah) body.aid = ah;
      return call('/trial', body).then(function (r) {
        if (r.status !== 200 || !r.data.ok) return map(r);
        set(KEY.trial, key); if (ah) set(KEY.aid, '1'); say(typeof r.data.balance === 'number' ? r.data.balance : null);
        return { ok: true, balance: r.data.balance };
      }, netFail);
    });
  }
  // C6d (D-176): a one-way hash of the Android ID (Capacitor Device getId) so free searches are given once per phone, also after a reinstall. null = this build has no id source (tests only); '' = it failed.
  var aidP = null;
  function aidHash() {
    if (typeof deps.aid !== 'function') return Promise.resolve(null);
    if (aidP) return aidP;
    aidP = withTimeout(Promise.resolve().then(function () { return deps.aid(); }), 4000).then(function (id) {
      id = typeof id === 'string' ? id.trim().toLowerCase() : '';
      if (!/^[a-z0-9]{8,64}$/.test(id) || !sha) return '';
      return Promise.resolve(sha('ss-aid-1:' + id)).then(function (h) { return /^[a-f0-9]{64}$/.test(h) ? h : ''; });
    }).then(function (h) { if (!h) aidP = null; return h; }, function () { aidP = null; return ''; });
    return aidP;
  }
  function linkOnce(a) { // a trial made by an older build is tied to this phone once (the Worker keeps only a hash)
    if (a && a.kind === 'paid' && !a.byPhone && get(KEY.pl) !== a.code && typeof deps.aid === 'function') { // C6f (D-180): a paid code is tied to this phone with its device id
      var dv = device(); if (!dv) return;
      aidHash().then(function (ah) { if (!ah) return null; return call('/link', { key: a.code, aid: ah, dev: dv, v: ver }).then(function (r) { if (r.status === 200 && r.data.ok) set(KEY.pl, a.code); }); }).then(function () {}, function () {});
      return;
    }
    if (!a || a.kind !== 'trial' || get(KEY.aid) === '1' || typeof deps.aid !== 'function') return;
    aidHash().then(function (ah) { if (!ah) return null; return call('/link', { key: a.code, aid: ah, v: ver }).then(function (r) { if (r.status === 200 && r.data.ok) set(KEY.aid, '1'); }); }).then(function () {}, function () {});
  }
  function qhash(q) {
    var n = normQ(q), fb = function () { return rand(32); };
    if (!sha) return Promise.resolve(fb());
    return Promise.resolve(sha(n)).then(function (h) { return /^[a-f0-9]{64}$/.test(h) ? h : fb(); }, fb);
  }
  // one press of Compare. askToken() = () => Promise<string|null>, called only when this phone has no account yet.
  // -> { ok:true, ticket, balance } | { ok:false, code, msg }
  function gate(q, askToken) {
    if (!on()) return Promise.resolve({ ok: true, off: true, ticket: null });
    var d = device(); if (!d) return Promise.resolve({ ok: false, code: 'no_random', msg: MSG.generic });
    var step = (account() ? Promise.resolve() : peek().then(function () {}, function () {})).then(function () { // C6f: a phone tied to a paid code is restored BEFORE any free trial is considered
      if (account()) return { ok: true };
      return Promise.resolve(typeof askToken === 'function' ? askToken() : null).then(function (tk) { return tk ? startTrial(tk) : { ok: false, code: 'no_token', msg: MSG.noCheck }; });
    });
    return step.then(function (t) {
      if (!t.ok) return t;
      var a = account(); if (!a) return { ok: false, code: 'no_account', msg: MSG.generic };
      if (a.kind === 'trial') linkOnce(a);
      return (a.byPhone ? aidHash() : Promise.resolve('x')).then(function (ah) { if (!ah) return null; return qhash(q).then(function (qh) { return { ah: ah, qh: qh }; }); }).then(function (pq) {
        if (!pq) return { ok: false, code: 'no_device_id', msg: MSG.noDeviceId };
        var qh = pq.qh, ah = pq.ah;
        var rid = hex32(); if (!rid) return { ok: false, code: 'no_random', msg: MSG.generic };
        d = device(); // C6f: a restored phone adopted its old device id
        var body = a.byPhone ? { aid: ah, dev: d, rid: rid, qh: qh, v: ver } : { code: a.code, dev: d, rid: rid, qh: qh, v: ver };
        function once() { return call('/spend', body); }
        function done(r) {
          if (r.status === 200 && r.data.ok && typeof r.data.ticket === 'string') { say(r.data.balance); if (a.kind === 'paid') linkOnce(a); /* C6f: after a first spend the device is known, so the phone can be tied to the code */ return { ok: true, ticket: r.data.ticket, balance: r.data.balance, ai: r.data.ai !== false }; }
          if (r.data && r.data.reason === 'bad_code' && a.byPhone) { del(KEY.pp); return { ok: false, code: 'unlinked', msg: MSG.unlinked }; } // the tie is gone on the server: the member types the code once
          if (r.data && r.data.reason === 'bad_code' && a.kind === 'trial') { del(KEY.trial); return { ok: false, code: 'trial_gone', msg: MSG.noCheck }; } // the trial row is not on the server (reset): next Compare makes a new check
          var mm = map(r); if (mm.code === 'no_credit') mm.kind = a.kind; return mm; // the screen shows the no-credit dialog and needs to know free or paid
        }
        // the same request id is safe to repeat: the Worker answers with the same ticket and takes ONE credit only (smoke test checked live)
        return once().then(done, function () { return once().then(done, netFail); });
      });
    });
  }
  // one refund per ticket; never throws; the Worker refuses a second one
  function refund(ticket) {
    if (!on() || typeof ticket !== 'string' || !ticket) return Promise.resolve({ ok: false, code: 'none' });
    var d = device();
    return call('/refund', { ticket: ticket, dev: d }).then(function (r) {
      if (r.status === 200 && r.data.ok) { if (r.data.refunded && typeof r.data.balance === 'number') say(r.data.balance); return { ok: true, refunded: !!r.data.refunded }; }
      return { ok: false, code: (r.data && r.data.reason) || ('http_' + r.status) };
    }, function () { return { ok: false, code: 'net' }; });
  }
  return { on: on, deviceId: device, state: state, onChange: onChange, enterCode: enterCode, refreshBalance: refreshBalance, startTrial: startTrial, gate: gate, refund: refund, MSG: MSG };
}

module.exports = { make: make, normCode: normCode, normQ: normQ, MSG: MSG, KEY: KEY, version: '1' };
