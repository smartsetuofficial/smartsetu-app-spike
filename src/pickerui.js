/* smartsetu / pickerui v1 (R2, D-217). The store picker under the search box: Auto, one chip per category of the registry, All stores.
 * Used by the app (bundled) and by the extension page (plain script tag; extension/pickerui.js is a byte copy of this file, test_r2 checks it).
 * Draws with createElement and textContent only. The choice (category ids only, never search words) is kept in localStorage, or in the storage given in o.storage; when storage is missing or fails it lives in memory.
 * R4 (D-227): o.list (optional element) shows the stores of the chosen categories as ticked boxes; the member can turn single stores off (the choice is kept as sel.off, store keys). The last ticked store cannot be turned off.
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
    function drawList(focusKey) {
      var box = o.list; if (!box) return;
      var rows = SM.pool ? SM.pool(stores, sel) : [];
      box.textContent = ''; box.hidden = !rows.length;
      if (!rows.length) return;
      var on = rows.filter(function (r) { return r.on; }).length, head = doc.createElement('p'), ul = doc.createElement('ul'), again = null;
      head.className = 'pkhead'; head.textContent = 'Stores to check (' + on + ' of ' + rows.length + '). Untick any you want to skip.'; box.appendChild(head);
      ul.className = 'pklist';
      rows.forEach(function (r) {
        var li = doc.createElement('li'), lb = doc.createElement('label'), cb = doc.createElement('input'), tx = doc.createElement('span');
        cb.type = 'checkbox'; cb.checked = r.on; cb.disabled = r.on && on === 1; cb.setAttribute('data-store', r.key);
        lb.className = r.on ? 'pks' : 'pks off'; tx.textContent = r.label;
        cb.addEventListener('change', function () {
          var off = (sel.off || []).filter(function (k) { return k !== r.key; });
          if (!cb.checked) off.push(r.key);
          change({ all: false, chips: sel.chips, off: off }, r.key);
        });
        lb.appendChild(cb); lb.appendChild(tx); li.appendChild(lb); ul.appendChild(li);
        if (focusKey === r.key) again = cb;
      });
      box.appendChild(ul);
      if (again) { try { again.focus(); } catch (_) { /* optional */ } }
    }
    function names() { return list.filter(function (c) { return sel.chips.indexOf(c.id) >= 0; }).map(function (c) { return c.label; }); }
    function paint() {
      var auto = !sel.all && !sel.chips.length;
      Object.keys(btns).forEach(function (id) {
        var on = id === 'auto' ? auto : id === 'all' ? sel.all : sel.chips.indexOf(id) >= 0;
        btns[id].setAttribute('aria-pressed', on ? 'true' : 'false'); btns[id].className = on ? 'pk on' : 'pk';
      });
      if (o.hint) o.hint.textContent = sel.all ? 'Checking every store.' : sel.chips.length ? 'Checking stores that sell: ' + names().join(', ') + '.' : 'Auto: SmartSetu opens the stores that sell what you search.';
      drawList();
    }
    function change(next, focusKey) { sel = SM.cleanSel(next, stores); save(storage, sel); paint(); if (focusKey) drawList(focusKey); if (o.onChange) { try { o.onChange(sel); } catch (_) { /* the picker still works */ } } }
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
    return { get: function () { var g = { all: sel.all, chips: sel.chips.slice() }; if (sel.off && sel.off.length) g.off = sel.off.slice(); return g; }, set: change };
  }
  return { attach: attach, load: load, KEY: KEY };
});
