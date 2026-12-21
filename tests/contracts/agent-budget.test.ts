import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {investigate} from '../../packages/ai-research/agent.ts';
import {agentInput} from '../../shared/agent.ts';

const root=mkdtempSync(join(tmpdir(),'coink-tools-'));
process.env.DATA_DIR=root;
after(()=>rmSync(root,{recursive:true,force:true}));
const now=Date.now(),sessionId=randomUUID();
const tool=(name:string,args={})=>({tool_calls:[{type:'function',id:randomUUID(),function:{name,arguments:JSON.stringify(args)}}]});
const tooLong=()=>Response.json({error:{code:'context_length_exceeded'}},{status:400});
const prior=Array.from({length:12},()=>[
  {role:'user',content:'history'.repeat(20)},
  {role:'assistant',content:'reply'.repeat(500),agent:{requestId:randomUUID(),at:now,evidence:[],notes:[]}},
]);
async function study(replies:unknown[],bodies:any[],window=128000,count=0,official=false,freeOnly=false){
  const saved=globalThis.fetch;
  globalThis.fetch=async(_,options)=>{
    bodies.push(JSON.parse(String(options?.body)));
    const item=replies.shift();
    if(item instanceof Response)return item;
    assert.ok(item);
    const message=typeof item==='string'?{content:item}:item;
    return Response.json({choices:[{finish_reason:typeof item==='string'?'stop':'tool_calls',message}],usage:{prompt_tokens:100,completion_tokens:20,total_tokens:120}});
  };
  process.env.COINK_STUDY_LIMITS=JSON.stringify({synthetic:{contextWindow:window}});
  const noop=()=>{};
  try{return await investigate({
    input:agentInput.parse({version:4,language:'zh',market:'BTCUSDT',tf:'1h',zone:'UTC',selectedMethod:false,freeOnly,observed:now,preferences:{}}),
    question:'当前市场如何？',runId:randomUUID(),signal:new AbortController().signal,
    session:{id:sessionId,title:'sample',method:'订单流',symbol:'BTCUSDT',interval:'1h',createdAt:now,updatedAt:now,messages:prior.slice(0,count).flat()},
    settings:{provider:'openai-compatible',model:'synthetic',baseUrl:official?'https://api.openai.com/v1/chat/completions':'http://127.0.0.1:12345/v1',apiKey:'synthetic',riskPercent:1,accountBalance:100,theme:'dark'},
    wire:{},guard:noop,authorizeChart:noop,send:noop,progress:noop,directory:()=>[],querySource:async()=>({}),sources:()=>({}),
    freeze:async()=>({data:{market:{id:'BTCUSDT',quote:'USDT'},price:128,series:[],observed:now,received:now}}),
  } as unknown as Parameters<typeof investigate>[0])}finally{globalThis.fetch=saved}
}
const names=(body:any)=>body.tools.map((t:any)=>t.function.name);
test('native tools switch groups without widening free access',async t=>{
  for(const window of [8192,32768,128000]) {
    const bodies:any[]=[];
    const {agent}=await study([tool('select_tools',{group:'derivatives'}),tool('get_quote'),'现价 128 USDT [e1]'],bodies,window);
    const bytes=Buffer.byteLength(JSON.stringify(bodies[0].tools));
    t.diagnostic(`${window}: ${bytes}B schema, ${names(bodies[0]).join(',')}`);
    assert.ok(bytes<13500);
    assert.ok(!names(bodies[0]).includes('get_funding'));
    assert.ok(names(bodies[1]).includes('get_funding'));
    assert.deepEqual(bodies[1].tools,bodies[2].tools);
    assert.equal(agent.verification,'quote-matched');
    assert.equal(agent.status,'completed');
  }
  const free:any[]=[];
  await study([tool('select_tools',{group:'sources'}),'plain'],free,128000,0,false,true);
  assert.ok(free.every(body=>!names(body).includes('request_paid_data')));
});
test('context rejection retries a smaller body once; irreducible prompt fails immediately',async t=>{
  for (const window of [8192,32768,128000]) {
  const bodies:any[]=[];
  await study([tooLong(),'plain'],bodies,window,1);
  const sizes=bodies.map(body=>Buffer.byteLength(JSON.stringify(body)));
  t.diagnostic(`context bytes: ${sizes}`);
  assert.equal(bodies.length,2);
  assert.ok(sizes[1]<sizes[0]);
  assert.deepEqual(bodies[0].messages.at(-1),bodies[1].messages.at(-1));
  }
  for(const count of [0,2]){
    const failed:any[]=[];
    await assert.rejects(study([tooLong(),tooLong()],failed,128000,count));
    assert.equal(failed.length,count?2:1);
  }
});
test('unknown, missing and mismatched prices are partial; preserve ordinary text and precise correction',async()=>{
  for(const answer of ['现价 123 USDT [e999]','现价 128 USD [e1]','现价 **128 USDT**']){
    const result=await study([tool('get_quote'),answer],[]);
    assert.equal(result.agent.status,'partial');
    assert.equal(result.agent.verification,'unverified');
    assert.equal(result.content,answer);
  }
  const plain=await study(['可关注流动性变化。'],[]);
  assert.equal(plain.agent.verification,'none');
  const corrected=await study([tool('get_quote'),'现价 123 USDT [e1]，历史价 123。','128'],[]);
  assert.equal(corrected.content,'现价 128 USDT [e1]，历史价 123。');
});
test('official-only session cache key and stable system, history and schema prefixes',async()=>{
  const first:any[]=[],next:any[]=[],compatible:any[]=[];
  await study(['first'],first,128000,11,true);
  await study(['next'],next,128000,12,true);
  await study(['compatible'],compatible,128000,3);
  assert.equal(first[0].prompt_cache_key,'ck:'+sessionId);
  assert.equal(next[0].prompt_cache_key,first[0].prompt_cache_key);
  assert.equal(compatible[0].prompt_cache_key,undefined);
  assert.deepEqual(first[0].messages.slice(0,19),next[0].messages.slice(0,19));
  assert.deepEqual(first[0].tools,next[0].tools);
});
test('full registry is reachable across group transitions, including plan and payment discovery',async()=>{
  const groups=['trades','depth','derivatives','liquidations','coverage','news','chart','drawing','history','indicators','statistics','sources','skills'];
  const reached=new Set<string>();
  for(const group of groups){
    const bodies:any[]=[];
    await study([tool('select_tools',{group}),'complete'],bodies);
    for(const name of names(bodies[1])) reached.add(name);
  }
  assert.equal(reached.size,57,[...reached].join(','));
  assert.ok(reached.has('request_paid_data'));
});
