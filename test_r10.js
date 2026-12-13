/* R10 (D-244): a real Amazon card (owner probe, 13 Dec 2026): 'Amazon's Choice ... colors Maybelline ...' */
var fs=require('fs'),path=require('path'),P=require('../parser-core/parser.js');
var s=JSON.parse(fs.readFileSync(path.join(__dirname,'..','..','tests','fixtures','card_amz_colors_2026-12-13.json'),'utf8'));
var c=P.parseSearch(s).cards[0],bad=0;
function ck(n,ok){if(!ok){bad++;console.log('FAIL '+n);}}
ck('1 title starts with the brand',c&&c.title.indexOf('Maybelline New York Color Sensational')===0);
ck('2 price kept',c&&c.priceNow===181);
console.log('test_r10: '+(2-bad)+' passed, '+bad+' failed');process.exit(bad?1:0);
