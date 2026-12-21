import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePayload} from '../interpretation/parser.ts';
import {inspectReport} from '../interpretation/completeness.ts';
import {describeField,loadRule} from '../interpretation/registry.ts';
import {readJson} from '../data-market.ts';
import {readResult,fullCsv} from '../result-reader.ts';
import routes from '../interpretation/manifest.json' with {type:'json'};

test('all catalog routes resolve, including both independent payment channels', async()=>{
  for (const [id,[provider,path]] of Object.entries(routes)) {
    const rule=await loadRule(id);
    assert.equal(rule?.path,path,id);assert.equal(rule?.provider,provider);
  }
  assert.notEqual((await loadRule('v17-586'))?.url,(await loadRule('v17-601'))?.url);
  assert.equal(await loadRule('new-source'),undefined);
});
test('numeric lexemes, signs, empty values and provider text survive transport',()=>{
  const text='{"i":9223372036854775807,"p":0.0000123400,"n":-0,"e":1.00e-6,"v":false,"a":null,"b":"","note":"text 0.9000"}';
  const payload=parsePayload(JSON.parse(text),{format:'json',text});
  assert.deepEqual(payload,{i:'9223372036854775807',p:'0.0000123400',n:'-0',e:'1.00e-6',v:false,a:null,b:'',note:'text 0.9000'});
  const md='# Report\n\n'+('line\n'.repeat(2000));
  assert.equal(parsePayload({}, {format:'markdown',text:md}),md);
  assert.deepEqual(parsePayload({}, {format:'csv',text:'id,details\r\n001,"x,y"'}),[['id','details'],['001','x,y']]);
});
test('literal values remain accessible through wide, deep, heterogeneous and late rows',async()=>{
  const deep=Array.from({length:20}).reduce<object>(child=>({child}),{message:'end'});
  const items=Array.from({length:501},(_,i)=>({k:i,last:i===500?deep:false}));
  const payload={data:{items,notes:Array.from({length:31},(_,i)=>'note '+i)},extra:[{},[],null],...Object.fromEntries(Array.from({length:28},(_,i)=>['n'+i,i]))};
  const report=inspectReport(payload,await loadRule('v17-0'));
  assert(report.completeness.accessible);assert.equal(report.completeness.elements,535);
  assert.equal(report.completeness.leaves,501*2+31+1+28);
  assert.match(fullCsv(payload),/items\/500\/last\/child.*end/);
  assert.equal(readResult(payload).columns,30);
});
test('rules do not mistake a price for a score, or forex volume for units of crypto',async()=>{
  const volume=(route:string)=>loadRule(route).then(r=>describeField(r,['data','0','v'],1,'zh'));
  assert.match((await volume('v17-578')).description,/基础资产/);
  assert.match((await volume('v17-579')).description,/平均/);
  const rule=await loadRule('v17-233');
  assert.match(describeField(rule,['result','data','1','netflow_total'],0,'zh').description,/流入总量减去流出总量/);
  const payload={result:{data:[{netflow_total:{newCode:1},unfamiliar:'x'}]}};
  const audit=inspectReport(payload,rule);
  assert(audit.coverage.changed.includes('result.data.*.netflow_total'));
  assert(audit.coverage.unknown.includes('result.data.*.unfamiliar'));
  assert(audit.completeness.accessible);
});
test('short reads, invalid JSON and oversize responses cannot become a valid receipt',async()=>{
  await assert.rejects(readJson(new Response('{"data":')),/Incomplete/);
  await assert.rejects(readJson(new Response('{"data":[]}'),3),/Incomplete/);
  await assert.rejects(readJson(new Response('<html>error'),100,true),/Incomplete/);
  await assert.rejects(readJson(new Response('Service unavailable'),100,true),/Incomplete/);
  const csv='asset,amount\nABC,0.00100';
  assert.deepEqual(await readJson(new Response(csv,{headers:{'content-type':'text/csv'}}),100,true),{content:csv});
});

test('distribution columns follow route-specific definitions and suspend conflicting claims',async()=>{
  const field=async(id:number,name:string)=>describeField(await loadRule('v17-'+id),['result','data','0',name],1,'zh');
  assert.match((await field(289,'range_0d_1d')).label,/供应量/);
  assert.match((await field(291,'range_0d_1d')).label,/个数/);
  assert.match((await field(293,'range_0_001')).label,/0–0[.]01/);
  for(const id of [321,387,407])assert.equal((await field(id,'inflow_top10')).verified,false);
  for(const id of [434,435,436,437])assert.equal((await field(id,'range_100001_to_1000000')).verified,false);
});

test('official codes and filing dates apply to the documented channel only',async()=>{
  const direct=await loadRule('v17-139');
  assert.equal(describeField(direct,['code'],'-2','zh').display,'请求过于频繁');
  assert.equal(describeField(direct,['code'],'-999','zh').verified,false);
  for(const id of ['v17-570','v17-614']){
    const rule=await loadRule(id);
    assert.equal(describeField(rule,['data','0','filed_at'],'2020-01-02','zh').label,'申报日期');
    assert.equal(describeField(rule,['data','0','period_end'],'2019-12-31','zh').label,'报告期末');
  }
});
