/* smartsetu app / updatenotice v1 (D-193). The app reads a small DATA file (JSON, schema 1) from smartsetu.in/app-config/app.json: { schema, latest, url }.
 * When latest is higher than this app's own version, the app shows one dialog (Update, Later). Update opens the download page; nothing is installed by the app.
 * DATA only (Play rule, V-608): nothing in the file is ever run. The page address must be https on smartsetu.in, a bad or missing file means no dialog and no error.
 * Later hides the dialog for 24 hours (same version). Pure logic, no DOM. The caller gives: getText(url, ms) -> Promise<string>, storage (localStorage or null), version, now(). */
(function (root) {
  'use strict';
  var SCHEMA = 1, MAX_FILE = 2000, URL_DEFAULT = 'https://smartsetu.in/app-config/app.json', KEY = 'ss_upd_later_v1', WAIT_MS = 4000, LATER_MS = 24 * 3600 * 1000, GAP_MS = 30 * 60 * 1000;

  function parseVer(v) {
    if (typeof v !== 'string') return null;
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,4})$/.exec(v.trim());
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  function newer(a, b) { // true when version a is higher than version b
    var x = parseVer(a), y = parseVer(b); if (!x || !y) return false;
    for (var i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; }
    return false;
  }
  function okUrl(u) {
    if (typeof u !== 'string' || u.length > 200 || /[\s<>"'\\]/.test(u)) return false;
    var x; try { x = new URL(u); } catch (_) { return false; }
    return x.protocol === 'https:' && !x.username && !x.password && !x.port && (x.hostname === 'smartsetu.in' || x.hostname === 'www.smartsetu.in');
  }
  // Returns { ok: true, latest, url } or { ok: false, why }.
  function validate(text) {
    if (typeof text !== 'string' || !text || text.length > MAX_FILE) return { ok: false, why: 'size' };
    var j; try { j = JSON.parse(text); } catch (_) { return { ok: false, why: 'not JSON' }; }
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.schema !== SCHEMA) return { ok: false, why: 'schema' };
    if (!parseVer(j.latest)) return { ok: false, why: 'latest' };
    if (!okUrl(j.url)) return { ok: false, why: 'url' };
    return { ok: true, latest: j.latest.trim(), url: j.url };
  }

  function make(o) {
    o = o || {};
    var getText = o.getText, st = o.storage || null, ver = o.version, now = o.now || function () { return Date.now(); }, url = o.url || URL_DEFAULT, lastAt = 0, info = 'not checked';
    function later() { try { var r = JSON.parse(st.getItem(KEY)); return r && typeof r.v === 'string' && typeof r.at === 'number' ? r : null; } catch (_) { return null; } }
    function snooze(latest) { try { if (st) st.setItem(KEY, JSON.stringify({ v: latest, at: now() })); } catch (_) { /* optional */ } }
    // Resolves to { show: true, latest, url } or { show: false }. Never rejects. At most one request per 30 minutes.
    function check() {
      var t = now();
      if (typeof getText !== 'function' || !parseVer(ver)) { info = 'off'; return Promise.resolve({ show: false }); }
      if (lastAt && t - lastAt < GAP_MS) return Promise.resolve({ show: false });
      lastAt = t;
      var p; try { p = Promise.resolve(getText(url, WAIT_MS)); } catch (e) { info = 'net'; return Promise.resolve({ show: false }); }
      return p.then(function (text) {
        var v = validate(text);
        if (!v.ok) { info = 'ignored: ' + v.why; return { show: false }; }
        if (!newer(v.latest, ver)) { info = 'current'; return { show: false }; }
        var l = later();
        if (l && l.v === v.latest && t - l.at >= 0 && t - l.at < LATER_MS) { info = 'later'; return { show: false }; }
        info = 'new ' + v.latest;
        return { show: true, latest: v.latest, url: v.url };
      }, function () { info = 'net'; return { show: false }; });
    }
    return { check: check, snooze: snooze, diagLine: function () { return 'UPDATE ' + info; } };
  }

  var api = { SCHEMA: SCHEMA, URL_DEFAULT: URL_DEFAULT, validate: validate, newer: newer, parseVer: parseVer, make: make, LATER_MS: LATER_MS, GAP_MS: GAP_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SmartSetuUpdateNotice = api;
})(typeof window !== 'undefined' ? window : this);
