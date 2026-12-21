import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newsList,WireService} from '../../packages/news/service.ts';
const now=Date.now();
const item=(id:number)=>({id,time:new Date(now-10000+id).toISOString(),title:'Report '+id,ai:true,
  symbols:['BTCUSDT'],sentiment:'down',importance:2,category:'Policy',summary:'Summary',original_truncated:true});
test('live event revises both feeds and is visible to research before REST expires',async()=>{
  const wire=new WireService('',async input=>Response.json(String(input).includes('eqn.news')?{items:[]}:{data:[item(1)]}),()=>now);
  await wire.list('latest');
  assert.equal((await wire.page('latest','time')).data[0].key,'report-1');
  const rows=newsList({data:[{...item(2),event:{id:7,sources:2}}]},'latest',now);
  assert.equal(rows[0].sentiment,'down');assert.equal(rows[0].truncated,true);
  wire.ingest(rows);wire.revise('event-7',3,'New title');
  assert.equal((await wire.list('important')).data[0].eventTitle,'New title');
  assert.equal((await wire.around('BTC',now-20000,now))[0].key,'event-7');
  assert.equal((await wire.list('latest')).data[0].sources,3);
});
test('timeline crosses the cursor boundary without adding provider tags to Equation',async()=>{
  const wire=new WireService('',async input=>{
    const u=new URL(String(input));
    if(u.hostname==='api.eqn.news')return Response.json({items:[{...item(2),en:'Equation',no:5}],next_cursor:'older'});
    if(u.searchParams.get('before_id')==='2')return Response.json({data:[item(1)],has_more:false});
    if(u.searchParams.get('cursor')==='abc')return Response.json({data:[item(2)]});
    return Response.json({data:[item(3)],next_cursor:'abc'});
  },()=>now);
  const a=await wire.page('latest','time'),b=await wire.page('latest','time',a.next),c=await wire.page('latest','time',b.next);
  assert.deepEqual([a,b,c].map(v=>v.data[0].id),['3','2','1']);assert.equal(c.next,undefined);
  const eq=await wire.page('equation','time');assert.equal(eq.next,'older');assert.equal(eq.data[0].sentiment,undefined);
});
