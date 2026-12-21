import test from 'node:test';
import assert from 'node:assert/strict';
import {selectReading,choice,type Reading} from '../selection.ts';
import {projectMarketData} from '../coverage.ts';
const a:Reading={owner:'a',path:'r1',expires:100,...projectMarketData([{price:12,volume:0},{price:23,volume:4}])};
const b={...a,path:'r2',expires:50};
const lookup=(id:string)=>id==='a'?a:id==='b'?b:undefined;
test('select only authorized rows and fields; do not change original receipt',()=>{
  const r=selectReading({id:'a',from:1,to:1,fields:['volume'],question:'Check volume'},lookup)!;
  assert.deepEqual(JSON.parse(r.data),[{volume:0}]);assert.equal(r.coverage.omitted,true);
  assert.equal(a.coverage.rows,2);assert.equal(r.question,'Check volume');
  assert(!selectReading({id:'a',fields:['unauthorized']},lookup));
  assert(!selectReading({id:'a',from:2,to:1},lookup));
  assert(!choice.safeParse({id:'00000000-0000-4000-8000-000000000001',data:'client'}).success);
});
test('comparison expires at the earlier deadline and cannot mix owners or be chained',()=>{
  const r=selectReading({id:'a',compare:'b'},lookup)!;
  assert.equal(r.expires,50);assert.equal(JSON.parse(r.data)[1].route,'r2');
  assert(!selectReading({id:'a',compare:'b'},id=>id==='a'?a:{...b,owner:'other'}));
  assert(!selectReading({id:'a'},()=>r));
});
