import test from 'node:test';
import assert from 'node:assert/strict';
import {describeField,loadRule} from '../interpretation/registry.ts';
import {inspectReport} from '../interpretation/completeness.ts';
import {parsePayload} from '../interpretation/parser.ts';

async function field(id:number,key:string,value:unknown){
  const rule=await loadRule('v17-'+id);
  assert(rule);
  return describeField(rule,key.split('.'),value,'zh');
}
test('observed directions, timestamps and event text stay distinct and are not certified formulas',async()=>{
  const factor=await field(1,'latest_reversal.reason.cgo','bearish/weak');
  assert.equal(factor.display,'偏空 / weak');assert.equal(factor.verified,false);
  assert.equal((await field(2,'items.0.prev_reason.lfa','neutral/flat')).display,'中性 / flat');
  assert.match((await field(2,'items.9.confirmed_at','1700000000000')).display!,/UTC/);
  assert.equal((await field(1,'unexpected.reason.cgo','bearish')).display,undefined);
  assert.equal((await field(3,'data.9.displayKind','large_buy')).display,'大额买入');
  assert.equal((await field(4,'data.displayKind','new_kind')).display,undefined);
  assert.equal((await field(3,'data.*.addresses.*','demo')).label,'相关地址');
  assert.equal((await field(4,'data.symbols.0','BTC')).label,'交易代码');
  const body='段落\n'.repeat(1000),publishedAt='2025-05-01T01:01:01.123456Z';
  const event={body,publishedAt,extra:[{newField:false}]};
  const payload={data:[event],page:{page:1,pageSize:10,total:550,hasMore:true}};
  const report=inspectReport(payload,await loadRule('v17-3'));
  assert(report.completeness.accessible);assert.deepEqual(report.data,payload);
  assert.equal((await field(4,'data.publishedAt',publishedAt)).label,'发布时间');
});
test('NOFXOS overall population, group members, signed flows and zero prices remain independent',async()=>{
  assert.match((await field(12,'data.top_coins.0.start_time',1700000000)).display!,/UTC/);
  assert.match((await field(12,'data.bottom_coins.0.increase_percent',0)).description,/不再乘/);
  assert.match((await field(14,'data.statistics.total_spot_flow',0)).label,/现货/);
  assert.match((await field(14,'data.level_distribution.S',1)).label,/S 级/);
  for(const id of [25,26]){
    const text='{"data":{"netflows":[{"amount":-0.001234500,"price":0}]}}';
    const data=parsePayload(JSON.parse(text),{format:'json',text});
    assert.deepEqual(data,{data:{netflows:[{amount:'-0.001234500',price:'0'}]}});
    assert.equal((await field(id,'data.netflows.0.amount','-0.001234500')).unit,undefined);
    assert.match((await field(id,'data.netflows.0.price','0')).description,/0 是原值/);
  }
});
test('reference samples do not establish gateway units or transfer direct status meanings',async()=>{
  assert.equal((await field(1144,'code','-2')).display,undefined);
  assert.equal((await field(1144,'data.lastPrice',1)).verified,false);
  assert.match((await field(39,'calls.0.implied_volatility',0.1)).label,/隐含波动率/);
  for(const id of [159,1159])assert.match((await field(id,'data.0.preSize',300)).description,/单位未确认/);
  for(const id of [179,1179,1170])assert.equal((await loadRule('v17-'+id))?.evidence?.origin,'gap');
});
