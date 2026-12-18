/* R6 (D-231): the shopping categories are DATA (code/category_registry.js), and baby is a category.
 * Run from smartsetu-handoff-v4:  node code\app-spike\test_r6.js
 * Proves (offline): every sells tag of every store is a category; the generator refuses an unknown tag with a clear message and accepts it once the category exists (a new category = one data record);
 * baby diapers / diapers / baby wipes are the baby category and no longer fashion; baby clothes are both; the picker opens only the stores that sell baby (plus Amazon and Flipkart) and its
 * sentence says baby products, not fashion; a Baby chip exists; every other word the old table knew still gives the same category (checked once against the old table, see 04 V-860).
 * Does NOT prove: which store really sells baby things (the sells tags are an AI guess, V-271); a phone run. */
'use strict';
var SM = require('./src/storemap.js'), R = require('./www/runner_core.js'), CR = require('../category_registry.js'), REG = require('../store_registry.js').STORES, BR = require('../build_registry.js');
var pass = 0, fail = 0;
function ck(n, c, d) { if (c) pass++; else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + JSON.stringify(d) : '')); } }
function j(x) { return JSON.stringify(x); }
var ids = CR.CATEGORIES.map(function (c) { return c.id; });
ck('1a the categories are valid and every store tag is one of them', BR.validateCats(CR, REG).length === 0, BR.validateCats(CR, REG));
ck('1b baby is a category and some store sells it', ids.indexOf('baby') >= 0 && REG.some(function (s) { return s.sells.indexOf('baby') >= 0; }));
var fake = [{ key: 'zz', sells: ['eyewear'] }];
var bad = BR.validateCats(CR, fake);
ck('2a an unknown tag is refused and the message says where to add it', bad.length === 1 && /eyewear/.test(bad[0]) && /category_registry\.js/.test(bad[0]), bad);
var more = { CATEGORIES: CR.CATEGORIES.concat([{ id: 'eyewear', word: 'eyewear items', terms: 'spectacles frames lenses', phrases: ['blue light'] }]), CHIPS: CR.CHIPS };
ck('2b the same store passes once the category record exists (new category = one data record)', BR.validateCats(more, fake).length === 0, BR.validateCats(more, fake));
ck('2c a category record with a capital letter or no terms is refused', BR.validateCats({ CATEGORIES: [{ id: 'x', word: 'w', terms: 'Rice' }], CHIPS: [] }, []).length === 1 && BR.validateCats({ CATEGORIES: [{ id: 'x', word: 'w', terms: '' }], CHIPS: [] }, []).length === 1);
// 3 words
ck('3a baby diapers = baby only', j(SM.classify('baby diapers')) === '["baby"]', SM.classify('baby diapers'));
ck('3b diapers and baby wipes = baby only; feeding bottle has baby (a phrase)', j(SM.classify('diapers')) === '["baby"]' && j(SM.classify('baby wipes')) === '["baby"]' && SM.classify('feeding bottle').indexOf('baby') >= 0, [SM.classify('diapers'), SM.classify('baby wipes'), SM.classify('feeding bottle')]);
ck('3c baby frock and toddler jeans = baby and fashion', j(SM.classify('baby frock')) === '["baby","fashion"]' && j(SM.classify('toddler jeans')) === '["baby","fashion"]', [SM.classify('baby frock'), SM.classify('toddler jeans')]);
ck('3d other words keep their category', j(SM.classify('lipstick')) === '["beauty"]' && j(SM.classify('iphone 15')) === '["mobile"]' && j(SM.classify('t shirt')) === '["fashion"]');
// 4 picker
var p = SM.pick('baby diapers', R.STORES), want = REG.filter(function (s) { return s.always || s.sells.indexOf('baby') >= 0; }).map(function (s) { return s.key; });
ck('4a baby diapers opens the baby stores and the always stores only', j(p.keys.slice().sort()) === j(want.slice().sort()) && p.keys.indexOf('firstcry') >= 0 && p.keys.indexOf('amazon') >= 0, p.keys);
ck('4b a skipped store says baby products, never fashion', Object.keys(p.skip).length > 0 && Object.keys(p.skip).every(function (k) { return p.skip[k] === 'does not usually sell baby products'; }), p.skip);
ck('4c Tira and Purplle (no diapers in their saved pages) are skipped in Auto, so Also check offers them', p.skip.tira !== undefined && p.skip.purplle !== undefined, Object.keys(p.skip));
// 5 chip
var ch = SM.chips(R.STORES), bc = ch.filter(function (c) { return c.id === 'baby'; })[0];
ck('5a a Baby chip exists after the 4 groups', !!bc && bc.label === 'Baby' && ch.length >= 5 && ch[3].id === 'home', ch.map(function (c) { return c.id; }));
var cs = SM.choose('', R.STORES, { all: false, chips: ['baby'] });
ck('5b the Baby chip opens the baby stores plus Amazon and Flipkart', j(cs.keys.slice().sort()) === j(want.slice().sort()), cs.keys);
console.log('test_r6: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
