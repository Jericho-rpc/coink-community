import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createModelGovernance,modelTokenUsage,modelGovernanceStateSchema} from '../../server/model-governance.ts';
import {withPlatformStorage,type PlatformFiles} from '../../server/platform-storage.ts';

const uid=(n:number)=>createHash('sha256').update('sample-'+n).digest('hex');
const input=(n:number)=>({runId:randomUUID(),tenant:uid(n),operation:'analysis' as const,protocol:'responses' as const,inputBytes:4096,maxOutputTokens:8192});
const clock=()=>Date.UTC(2026,0,4);
const sample=(total_tokens?:number)=>modelTokenUsage({usage:{input_tokens:1000,output_tokens:100,output_tokens_details:{reasoning_tokens:80},total_tokens}},'responses');
function fixture(){
 const data=new Map<string,string>();let bytes=0;
 const files={
   mkdirSync(){},rmSync(p:string){data.delete(p)},
   readFileSync(p:string){if(data.has(p))return data.get(p);throw Object.assign(Error('missing'),{code:'ENOENT'})},
   writeFileSync(p:string,v:string){bytes+=Buffer.byteLength(v);data.set(p,v)},
   renameSync(from:string,to:string){data.set(to,data.get(from)!);data.delete(from)},
 } as unknown as PlatformFiles;
 return {storage:{files,openDatabase(){throw Error('unused')}},bytes:()=>bytes,data};
}

test('reported usage handles omitted, matching and conflicting totals, without counting reasoning twice',async()=>{
 const f=fixture();
 await withPlatformStorage(f.storage,async()=>{
   const meter=createModelGovernance({now:clock});
   for(const [index,total] of [1100,undefined,9999].entries()){
     await meter.call(input(index),async lease=>lease.finish('completed',sample(total)));
     assert.equal(meter.snapshot(uid(index)).tenant.dailyOutputTokens,index===2?8192:100);
   }
   assert.equal(meter.snapshot().site.dailyOutputTokens,8392);
 });
});

test('model receipts are compact, survive replay and retain only the latest 500',async t=>{
 const f=fixture();
 await withPlatformStorage(f.storage,async()=>{
   const options={path:'/sample/model-usage.json',now:clock};
   let meter=createModelGovernance(options);
   const ids:string[]=[];
   for(let i=0;i<501;i++){
     await meter.call(input(i%20),async lease=>{ids.push(lease.receipt.id);lease.finish('completed',sample())});
     if(i===200)meter=createModelGovernance(options);
   }
   const active=modelGovernanceStateSchema.parse(JSON.parse(f.data.get(options.path)!));
   assert.equal(active.site.dailyOutputTokens,50100);
   assert.ok(active.receipts.length<=8);
   const restarted=createModelGovernance(options);
   for(let i=0;i<20;i++){
     const actual=restarted.snapshot(uid(i));
     assert.equal(actual.site.dailyCalls,501);
     assert.equal(actual.tenant.monthlyOutputTokens,(i===0?26:25)*100);
     assert.deepEqual(actual.receipts.map(r=>r.id),ids.filter((_,j)=>j>0&&j%20===i).reverse());
   }
   t.diagnostic('logical bytes written: '+f.bytes());
   assert.ok(f.bytes()<12_200_000);
 });
});
