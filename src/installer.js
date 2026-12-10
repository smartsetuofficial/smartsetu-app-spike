/* smartsetu app / installer v1 (D-215). The app installs its own update: Update asks the native installer (SmartSetuInstaller) to download the one fixed APK and hand it to Android.
 * Order: the installer is missing or anything goes wrong -> the download page opens, as before. "Install unknown apps" is off -> the Android settings page opens and the dialog stays.
 * Pure logic, no DOM. The caller gives: plugin (the native plugin or null), openPage(): opens the download page, onState(s): optional. */
(function (root) {
  'use strict';
  function make(o) {
    o = o || {};
    var plugin = o.plugin || null, openPage = typeof o.openPage === 'function' ? o.openPage : function () {}, onState = typeof o.onState === 'function' ? o.onState : function () {};
    var wired = false, pageDone = false;
    function page() { if (pageDone) return; pageDone = true; try { openPage(); } catch (_) { /* nothing more to try */ } }
    function wire() {
      if (wired || !plugin || typeof plugin.addListener !== 'function') return;
      wired = true;
      try {
        Promise.resolve(plugin.addListener('installState', function (e) {
          var s = e && e.state;
          if (s === 'failed') page();
          try { onState(s); } catch (_) { /* optional */ }
        })).then(function () {}, function () {});
      } catch (_) { /* the page fallback still works */ }
    }
    // Resolves to 'started', 'settings', 'busy' or 'page'. Never rejects.
    function run() {
      pageDone = false;
      if (!plugin || typeof plugin.canInstall !== 'function' || typeof plugin.install !== 'function') { page(); return Promise.resolve('page'); }
      wire();
      return Promise.resolve().then(function () { return plugin.canInstall(); }).then(function (r) {
        if (r && r.allowed === true) {
          return Promise.resolve(plugin.install()).then(function () { return 'started'; }, function (e) {
            if (e && e.message === 'busy') return 'busy';
            page(); return 'page';
          });
        }
        return Promise.resolve(plugin.openSettings()).then(function () { return 'settings'; });
      }).then(function (x) { return x; }, function () { page(); return 'page'; });
    }
    return { run: run };
  }
  var api = { make: make };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SmartSetuInstaller = api;
})(typeof window !== 'undefined' ? window : this);
