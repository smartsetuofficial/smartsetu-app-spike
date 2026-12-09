/* smartsetu app / creditsui v1 (C4b-1, D-167). The small credit screen: a chip with the balance, an "Enter code" panel, and the one-time Turnstile check before the first free
 * search. Draws with textContent only. The Turnstile script is loaded only when a phone without any account presses Compare (explicit rendering, Cloudflare docs, V-642).
 * Whether the widget runs inside the Android WebView is NOT verified until the real APK (V-640). */
'use strict';
var TS_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
var HINT = 'One search uses one credit. Have a code? Enter it above. Need credits? Write to contact@smartsetu.in.';

function attach(o) {
  var doc = o.doc, win = o.win, cr = o.cr, sitekey = o.sitekey, $ = function (id) { return doc.getElementById(id); };
  var chip = $('credbtn'), txt = $('credtxt'), act = $('credact'), panel = $('credpanel'), inp = $('credcode'), apply = $('credapply'), msg = $('credmsg');
  var modal = $('tsmodal'), wbox = $('tswidget'), tmsg = $('tsmsg'), tcancel = $('tscancel'), pending = null, wid = null;

  function show(s) {
    if (!chip) return;
    chip.hidden = !s.on;
    if (!s.on) { panel.hidden = true; return; }
    var t;
    var free = s.has && s.kind === 'trial'; // C6d: a free trial says so, a paid code does not
    if (!s.has) t = typeof s.peek === 'number' ? (s.peek === 0 ? 'Free searches used' : s.peek + (s.peek === 1 ? ' free search left' : ' free searches left')) : typeof s.trial === 'number' ? (s.trial === 0 ? 'No free searches' : s.trial + (s.trial === 1 ? ' free search' : ' free searches')) : 'Free searches'; // C6e: a reinstalled phone shows what was left; D-214: a new phone shows the number the Worker reports (the admin panel setting trial_credits), never a number written in the app; no answer (offline) = no number
    else if (s.balance == null) t = free ? 'Free searches' : 'Credits';
    else if (free && s.balance === 0) t = 'Free searches used';
    else t = s.balance + (free ? ' free ' : ' ') + (s.balance === 1 ? 'search left' : 'searches left');
    txt.textContent = t; act.textContent = s.has && s.kind === 'paid' ? 'Add credits' : 'Get credits';
  }
  function setOpen(open) { panel.hidden = !open; chip.setAttribute('aria-expanded', open ? 'true' : 'false'); if (open) { msg.textContent = HINT; try { inp.focus(); } catch (_) { /* focus is optional */ } } }
  function onApply() {
    var v = inp.value; if (!v.trim()) { msg.textContent = 'Type your code first.'; return; }
    apply.disabled = true; msg.textContent = 'Checking the code...';
    cr.enterCode(v).then(function (r) {
      apply.disabled = false;
      if (r.ok) { inp.value = ''; msg.textContent = typeof r.balance === 'number' ? 'Code added. ' + r.balance + (r.balance === 1 ? ' search left.' : ' searches left.') : 'Code added.'; }
      else { msg.textContent = HINT; if (!notice(r.code, r.msg)) msg.textContent = r.msg; } // C6g: the problem opens a dialog, the panel keeps its normal hint
    }, function () { apply.disabled = false; msg.textContent = cr.MSG.generic; });
  }

  function loadScript() {
    return new Promise(function (resolve, reject) {
      if (win.turnstile && typeof win.turnstile.render === 'function') { resolve(); return; }
      var s = doc.createElement('script'); s.src = TS_SRC; s.async = true; s.defer = true;
      s.onload = function () { resolve(); }; s.onerror = function () { reject(new Error('script')); };
      doc.head.appendChild(s);
    });
  }
  function closeModal() {
    if (wid != null) { try { win.turnstile.remove(wid); } catch (_) { /* already gone */ } wid = null; }
    wbox.textContent = ''; tmsg.textContent = ''; modal.hidden = true;
  }
  // -> Promise<string|null>: a Turnstile token, or null when the member cancels or the check cannot load
  function askToken() {
    if (pending) return pending;
    pending = new Promise(function (resolve) {
      var done = false;
      function finish(tok) { if (done) return; done = true; closeModal(); pending = null; resolve(tok || null); }
      tcancel.onclick = function () { finish(null); };
      modal.hidden = false; tmsg.textContent = 'Loading the quick check...';
      loadScript().then(function () {
        if (done) return;
        tmsg.textContent = '';
        try {
          wid = win.turnstile.render(wbox, {
            sitekey: sitekey, theme: 'light', size: 'flexible',
            callback: function (token) { finish(token); },
            'error-callback': function () { if (!done) tmsg.textContent = 'The quick check could not finish. Check your internet, then try Cancel and Compare again.'; },
            'expired-callback': function () { if (!done) tmsg.textContent = 'The quick check expired. Please tap Cancel and press Compare again.'; }
          });
          if (wid == null) finish(null);
        } catch (_) { finish(null); }
      }, function () { finish(null); });
    });
    return pending;
  }

  // C6d (D-176): the dialog when a Compare finds no credit left. Get credits opens the code panel, Close closes.
  var nm = $('nocred'), ntitle = $('noctitle'), ntext = $('noctext'), ngo = $('nocgo'), nclose = $('nocclose');
  // C6g (D-181): every code or credit problem opens this same dialog (title, clear text, Close). Codes that the member can fix by typing the code again get an Enter code button.
  var NOTICE = { disabled: ['Code not active', 1], device_limit: ['Code already in use', 1], bad_code: ['Code not found', 1], bad_format: ['Check your code', 1], unlinked: ['Enter your code again', 1], net: ['No internet', 0], service_off: ['Service paused', 0], off: ['Service paused', 0], no_db: ['Service paused', 0], busy: ['Very busy right now', 0], trial_limit: ['Free searches are full today', 0], update_required: ['Update needed', 0], too_fast: ['Please wait a moment', 0], turnstile: ['Quick check not passed', 0], no_token: ['Quick check needed', 0], trial_gone: ['Quick check needed', 0], no_device_id: ['Phone not identified', 0] };
  function notice(code, text) {
    if (!nm || typeof text !== 'string' || !text) return false;
    var n = NOTICE[code] || ['Something went wrong', 0];
    ntitle.textContent = n[0]; ntext.textContent = text;
    if (ngo.style) ngo.style.display = n[1] ? '' : 'none';
    nm.hidden = false; try { (n[1] ? ngo : nclose).focus(); } catch (_) { /* focus is optional */ }
    return true;
  }
  function noCredit(kind) {
    if (!nm) return;
    var free = kind === 'trial';
    if (ngo.style) ngo.style.display = '';
    ntitle.textContent = free ? 'Free searches used' : 'No searches left';
    ntext.textContent = (free ? 'Your free searches are used.' : 'You have no searches left.') + ' To continue, get credits: write to contact@smartsetu.in, then enter your code under Get credits.';
    nm.hidden = false; try { ngo.focus(); } catch (_) { /* focus is optional */ }
  }
  function noClose() { if (nm) nm.hidden = true; }
  if (nm && ngo && nclose) {
    ngo.addEventListener('click', function () { noClose(); setOpen(true); try { panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) { /* older webview */ } });
    nclose.addEventListener('click', noClose);
  }
  if (chip) {
    chip.addEventListener('click', function () { setOpen(panel.hidden); try { cr.refreshBalance().then(function () {}, function () {}); } catch (_) { /* the number is only a display */ } }); // C6g: opening the chip shows the real balance
    apply.addEventListener('click', onApply);
    inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); onApply(); } });
    cr.onChange(show); show(cr.state());
  }
  return { askToken: askToken, show: show, noCredit: noCredit, notice: notice };
}

module.exports = { attach: attach, TS_SRC: TS_SRC, HINT: HINT, version: '1' };
