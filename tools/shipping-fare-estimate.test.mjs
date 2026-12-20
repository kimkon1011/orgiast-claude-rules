import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateShipping, formatResult, main } from './shipping-fare-estimate.mjs';

const tao = { packages:[{name:'大',l:1070,w:1280,h:90,kg:10,count:2},{name:'小',l:680,w:1080,h:90,kg:10,count:2}], unit:'mm', from:'埼玉県', to:'広島県', roundTrip:true, estimateCost:11000 };
const carrier = (r,key) => r.carriers.find(x=>x.key===key);

test('1 TAOの過去事故を再現し不足額で停止する', () => {
  const r=estimateShipping(tao), s=carrier(r,'sagawa'), y=carrier(r,'yamato');
  assert.equal(s.total,57240); assert.equal(s.items[0].size,260); assert.equal(s.items[2].size,200);
  assert.match(y.items[0].reason,/3辺244cm>200cm/); assert.equal(r.exitCode,2); assert.equal(r.shortage,46240);
});
test('2 TAOのまとめ梱包は同型2個ずつが最安', () => {
  const r=estimateShipping(tao); assert.equal(r.suggestion.total,28620);
  assert.deepEqual(r.suggestion.packages.map(p=>p.l+p.w+p.h).sort((a,b)=>a-b),[194,253]);
  const all={name:'全部',l:128,w:107,h:36,kg:40};
  assert.ok(['sagawa','yamato','japanPost'].every(k=>!carrier(estimateShipping({packages:[all],from:'埼玉県',to:'広島県'}),k).available));
});
test('3 小物は佐川100サイズが最安',()=>{ const r=estimateShipping({packages:[{name:'小物',l:30,w:30,h:30,kg:8}],from:'埼玉県',to:'大阪府'}); assert.equal(carrier(r,'sagawa').total,1630); assert.equal(carrier(r,'yamato').total,1650); assert.equal(r.cheapest.total,1630); });
test('4 寸法より重さで140サイズへ上がる',()=>{ const r=estimateShipping({packages:[{name:'荷物',l:40,w:30,h:30,kg:18}],from:'埼玉県',to:'広島県'}); assert.deepEqual(r.carriers.map(x=>x.total),[2440,2930,2930]); assert.ok(r.carriers.every(x=>x.items[0].size===140)); });
test('5 35kgは佐川ラージだけが扱える',()=>{ const r=estimateShipping({packages:[{name:'重量物',l:60,w:50,h:40,kg:35}],from:'埼玉県',to:'広島県'}); assert.equal(carrier(r,'sagawa').total,3660); assert.equal(carrier(r,'sagawa').items[0].size,170); assert.match(carrier(r,'yamato').items[0].reason,/重さ/); assert.match(carrier(r,'japanPost').items[0].reason,/重さ/); });
test('6 270cmは全社不可で路線便を案内し最安を出さない',()=>{ const r=estimateShipping({packages:[{name:'超大型',l:150,w:100,h:20,kg:20}],from:'埼玉県',to:'広島県'}); assert.equal(r.exitCode,3); assert.equal(r.cheapest,null); assert.match(formatResult(r),/路線便（西濃・福山）・チャーター/); assert.doesNotMatch(formatResult(r),/^最安:/m); });
test('7 ヤマトは1辺170cm上限',()=>{ const r=estimateShipping({packages:[{name:'長尺',l:175,w:15,h:10,kg:10}],from:'埼玉県',to:'広島県'}); assert.match(carrier(r,'yamato').items[0].reason,/1辺175cm>170cm/); assert.equal(carrier(r,'sagawa').total,4890); });
test('8 個数と往復を合計する',()=>{ const r=estimateShipping({packages:[{name:'箱',l:50,w:40,h:30,kg:12,count:3}],from:'埼玉県',to:'福岡県',roundTrip:true}); assert.equal(carrier(r,'sagawa').total,16260); assert.equal(carrier(r,'yamato').total,15660); assert.equal(r.cheapest.total,15660); });
test('9 mmとcmは同額、重量欠けは終了3',async()=>{ const base={from:'埼玉県',to:'大阪府'}; const a=estimateShipping({...base,packages:[{name:'箱',l:300,w:300,h:300,kg:8}],unit:'mm'}), b=estimateShipping({...base,packages:[{name:'箱',l:30,w:30,h:30,kg:8}],unit:'cm'}); assert.equal(a.cheapest.total,b.cheapest.total); const errors=[]; assert.equal(await main({args:['--packages','[{"name":"箱","l":30,"w":30,"h":30}]','--from','埼玉県','--to','大阪府'],log:()=>{},error:x=>errors.push(x)}),3); assert.match(errors[0],/重さ（kg）が無い/); });
test('10 見積が最安以上なら通し、不足なら止める',()=>{ const input={packages:[{name:'小物',l:30,w:30,h:30,kg:8}],from:'埼玉県',to:'大阪府'}; assert.equal(estimateShipping({...input,estimateCost:2000}).exitCode,0); const low=estimateShipping({...input,estimateCost:1500}); assert.equal(low.exitCode,2); assert.equal(low.shortage,130); });
