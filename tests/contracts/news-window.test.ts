import assert from 'node:assert/strict';
import test from 'node:test';
import { WireService } from '../../packages/news/service.ts';
const start = Date.UTC(2026, 1, 1);
const story = (id:number, age:number, importance=2) => ({id, time:new Date(start-age).toISOString(), title:'BTC '+id, importance});
for(const minutes of [59,60,61]) test(`pre-event coverage continues at ${minutes} min`,async()=>{
  let pages=0;
  const wire=new WireService('', async()=>Response.json(++pages===1
    ? {data:[story(1,minutes*60_000)],next_cursor:'second'}
    : {data:[story(2,120*60_000)]}),()=>start);
  assert.deepEqual((await wire.around('BTC',start,start+1)).map(r=>r.id),['1','2']);
});
test('event coverage signals unfinished paging',async()=>{
  let calls=0, partial=false;
  const wire=new WireService('',async input=>String(input).includes('api.eqn.news') ? Response.json({items:[]}) : Response.json({data:[story(++calls,100)],next_cursor:String(calls)}),()=>start);
  await wire.around('BTC',start,start+1,()=>{partial=true});
  assert.equal(calls,3);assert.equal(partial,true);
});
test('ranking refills expired leaders from cached and revalidated candidates',async()=>{
  let now=start, calls=0;
  const data=Array.from({length:48},(_,i)=>i<24?story(i+1,86_390_000,4):story(i+1,500));
  const wire=new WireService('',async()=>++calls===1?Response.json({data},{headers:{etag:'fixture'}}):new Response(null,{status:304}),()=>now);
  assert.ok((await wire.list('important')).data.every(r=>r.importance===4));
  for(const delta of [15_000,31_000]){
    now=start+delta;const result=await wire.list('important');
    assert.equal(result.data.length,24);assert.ok(result.data.every(r=>r.importance===2));
  }
  assert.equal(calls,2);
});
