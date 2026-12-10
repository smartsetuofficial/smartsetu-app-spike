/* smartsetu / pickerui v1 (R2, D-217). The store picker under the search box: Auto, one chip per category of the registry, All stores.
 * Used by the app (bundled) and by the extension page (plain script tag; extension/pickerui.js is a byte copy of this file, test_r2 checks it).
 * Draws with createElement and textContent only. The choice (category ids only, never search words) is kept in localStorage, or in the storage given in o.storage; when storage is missing or fails it lives in memory.
 * Choosing a chip never starts a search (D-010): the stores open only when the member presses Compare. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.SmartSetuPickerUI = api;
})(this, function () {
  'use strict';
  var KEY = 'ss_store_pick_v1';

  function load(storage, SM, stores) {
    var raw = null;
    try { raw = storage && storage.getItem(KEY); } catch (_) { raw = null; }
    var sel = null;
    try { sel = raw ? JSON.parse(raw) : null; } catch (_) { sel = null; }
    return SM.cleanSel(sel, stores);
  }
  function defaultStorage() { try { return typeof window !== 'undefined' ? window.localStorage : null; } catch (_) { return null; } } // this file holds the picker's only storage use (the setting: which categories were picked, no search words)
  function save(storage, sel) { try { if (storage) storage.setItem(KEY, JSON.stringify(sel)); } catch (_) { /* kept in memory only */ } }

  // o: { doc, box (container element), hint (element, optional), SM (storemap API), stores (runner STORES), storage, onChange(sel) }
  function attach(o) {
    var doc = o.doc, SM = o.SM, stores = o.stores, list = SM.chips(stores), btns = {};
    var storage = o.storage !== undefined ? o.storage : defaultStorage(), sel = load(storage, SM, stores);
    function mk(id, label, on) {
      var b = doc.createElement('button'); b.type = 'button'; b.className = 'pk'; b.textContent = label; b.setAttribute('data-pk', id);
      b.addEventListener('click', on); o.box.appendChild(b); btns[id] = b; return b;
    }
    function names() { return list.filter(function (c) { return sel.chips.indexOf(c.id) >= 0; }).map(function (c) { return c.label; }); }
    function paint() {
      var auto = !sel.all && !sel.chips.length;
      Object.keys(btns).forEach(function (id) {
        var on = id === 'auto' ? auto : id === 'all' ? sel.all : sel.chips.indexOf(id) >= 0;
        btns[id].setAttribute('aria-pressed', on ? 'true' : 'false'); btns[id].className = on ? 'pk on' : 'pk';
      });
      if (o.hint) o.hint.textContent = sel.all ? 'Checking every store.' : sel.chips.length ? 'Checking stores that sell: ' + names().join(', ') + '.' : 'Auto: SmartSetu opens the stores that sell what you search.';
    }
    function change(next) { sel = SM.cleanSel(next, stores); save(storage, sel); paint(); if (o.onChange) { try { o.onChange(sel); } catch (_) { /* the picker still works */ } } }
    o.box.textContent = '';
    mk('auto', 'Auto', function () { change({ all: false, chips: [] }); });
    list.forEach(function (c) {
      mk(c.id, c.label, function () {
        var cur = sel.all ? [] : sel.chips.slice(), i = cur.indexOf(c.id);
        if (i >= 0) cur.splice(i, 1); else cur.push(c.id);
        change({ all: false, chips: cur });
      });
    });
    mk('all', 'All stores', function () { change({ all: !sel.all, chips: [] }); });
    paint();
    return { get: function () { return { all: sel.all, chips: sel.chips.slice() }; }, set: change };
  }
  return { attach: attach, load: load, KEY: KEY };
});
