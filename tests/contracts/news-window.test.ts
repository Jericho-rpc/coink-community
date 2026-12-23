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

const equationStory = (no:number, hours:number) => ({
  no, time:new Date(start-hours*3600000).toISOString(), en:'BTC '+no,
});

test('Equation follows before through the 24h pre-event window and merges page overlap',async()=>{
  const requests:URL[]=[];
  const wire=new WireService('',async input=>{
    const url=new URL(String(input));
    if(url.hostname!=='api.eqn.news')return Response.json({data:[]});
    requests.push(url);
    return Response.json(requests.length===1
      ? {items:[equationStory(2,1)],next_cursor:'older'}
      : {items:[equationStory(2,1),equationStory(1,24)],next_cursor:'outside'});
  },()=>start);
  let partial=false;
  const rows=await wire.around('BTC',start,start+1,()=>{partial=true});
  assert.deepEqual(requests.map(u=>[u.searchParams.get('coin'),u.searchParams.get('before')]),
    [['BTC',null],['BTC','older']]);
  assert.deepEqual(rows.map(r=>r.key),['eq-2','eq-1']);
  assert.equal(partial,false);
});

for(const mode of ['repeat','cap','limited']) test('Equation retains earlier pages when paging stops: '+mode,async()=>{
  let calls=0,partial=false;
  const wire=new WireService('',async input=>{
    if(!String(input).includes('api.eqn.news'))return Response.json({data:[]});
    calls++;
    if(mode==='limited' && calls===2)return new Response(null,{status:429});
    return Response.json({items:[equationStory(calls,calls)],next_cursor:mode==='repeat'?'same':String(calls)});
  },()=>start);
  const rows=await wire.around('BTC',start,start+1,()=>{partial=true});
  assert.equal(calls,mode==='cap'?3:2);
  assert.equal(partial,true);
  assert.equal(rows.length,mode==='limited'?1:calls);
});

const fullPage = (oldestHours:number) =>
  Array.from({length:50},(_,i)=>equationStory(50-i,i===49?oldestHours:(i+1)/60));

for(const [label,payload,expectPartial] of [
  ['missing next_cursor before 24h bound', {items:fullPage(12)}, true],
  ['explicit null next_cursor before 24h bound', {items:fullPage(12), next_cursor:null}, false],
  ['missing next_cursor reaching 24h bound', {items:fullPage(24)}, false],
] as const) test('Equation full 50-item page handles '+label,async()=>{
  let calls=0, partial=false;
  const wire=new WireService('',async input=>{
    if(!String(input).includes('api.eqn.news'))return Response.json({data:[]});
    calls++;
    return Response.json(payload);
  },()=>start);
  const rows=await wire.around('BTC',start,start+1,()=>{partial=true});
  assert.equal(calls,1);
  assert.equal(rows.length,50);
  assert.equal(partial,expectPartial);
});
