import {test} from 'node:test';
import assert from 'node:assert/strict';
import rows from '../../../shared/finance17.json' with {type:'json'};
import {matchesPlan,freePlan,coinLevel,resolutions} from '../provider-plans.ts';
const get=(n:number)=>rows.find(r=>r.id==='v17-'+n)!;

test('billing modes separate wallet quotes from API access including free tiers',()=>{
  assert.equal(rows.filter(r=>matchesPlan(r,'x402')).length,235);
  assert.equal(rows.filter(r=>matchesPlan(r,'api')).length,500);
  assert.equal(rows.filter(freePlan).length,67);
  assert(rows.filter(freePlan).every(r=>r.method==='api' && r.source!=='CoinAnk'));
  assert(freePlan(get(601)));assert(!freePlan(get(621)));
  assert(!freePlan(get(586)));
});
test('CoinAnk tier filters exclude mismatched documents and x402 peers',()=>{
  assert(!matchesPlan(get(159),'api','1'));assert(matchesPlan(get(159),'api','2'));
  assert.equal(coinLevel(get(179)),4);assert.equal(coinLevel(get(1179)),undefined);
  assert.deepEqual(rows.filter(r=>r.source==='CoinAnk'&&r.method==='api'&&!coinLevel(r)).map(r=>r.id),['v17-148','v17-157']);
});
test('Basic eligibility depends on exact CryptoQuant API version and path',()=>{
  assert(freePlan(get(264)));assert(!freePlan({...get(264),version:'V2'}));
  assert.equal(rows.filter(r=>resolutions(r)).length,260);
  assert.equal(rows.filter(r=>matchesPlan(r,'api','Basic')).length,58);
  const reserve=rows.find(r=>r.path==='/btc/exchange-flows/reserve')!;
  assert(!freePlan(reserve));assert(matchesPlan(reserve,'api','Professional'));
  assert(!matchesPlan(get(474),'api','Professional'));assert(matchesPlan(get(474),'api','Premium'));
});
