import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {METHODS} from '../shared/analysis-method.ts';
import {publicAnalysisMemory} from '../shared/memory-scope.ts';
import {instructionScopeHint} from '../shared/instruction-scope.ts';
import {matchesInstrument,studyRequest,validStudy,verifiedModelMix,type StudyData,type StudyMode,type Fact} from '../shared/market-study.ts';
import {studyIntent,studyMatchesMarket} from '../shared/study-intent.ts';
import {questionWindow,bucketFlow,lastRecordedMinute} from '../shared/study-window.ts';
import {resolveAnalysisRequest} from '../shared/analysis-request.ts';
import {identity,feedTarget} from '../src/feeds/mapper.ts';
import {readAnalysisRecord} from '../src/analysis-record-responses.ts';
import {readSavedAnalysis} from '../src/api.ts';
import {checkStudyData,collectFacts,makeStudy,studyNews} from '../server/study-facts.ts';
import {eligible,readOpinion,runStudy} from '../server/study-review.ts';
import {newsList,WireService} from '../server/wire.ts';
import {browserVenues} from '../third-party/liquidity-mapper-fast/src/shared/venues.ts';
import {additionalMarkets} from '../third-party/liquidity-mapper-fast/src/app/browser/coink-venues.ts';
import {BTC} from '../third-party/liquidity-mapper-fast/src/shared/coins.ts';

const question='BTC 当前趋势偏多还是偏空？';
const base={symbol:'BTCUSDT',interval:'1m',method:'裸K分析',message:question,memoryOptions:publicAnalysisMemory()};
function sample(at=Date.now()){
  const time=Math.floor(at/60000)*60,end=Math.floor(at/1000)*1000;
  const candles=Array.from({length:151},(_,i)=>{const open=100+Math.sin(i/5)+i*.01;return {time:time+(i-150)*60,open,close:open+.2,high:open+1,low:open-1,volume:50+i};});
  const chartSnapshot={source:'binance',symbol:base.symbol,interval:base.interval,market:identity(feedTarget('BTCUSDT','1m','binance','perpetual')),isDemo:false,capturedAt:Math.floor(at/1000),candles};
  const market={id:'binance:BTCUSDT',base:'BTC',quote:'USDT',kind:'perpetual' as const};
  const data:StudyData={market,observed:at,price:candles.at(-1)!.close,received:at,interval:'1m',zone:'Asia/Shanghai',event:false,from:end-60000,to:end,
    series:[{tf:'1m',bars:candles.slice(0,-1).map(c=>[c.time*1000,c.open,c.high,c.low,c.close,c.volume])}],
    venues:[{market,online:true,liquidations:[],large:[],bins:[20100,10100,4100,2100,1100,300].map((v,i)=>({from:end-60000+i*10000,to:end-50000+i*10000,buy:(v+100)/2,sell:(v-100)/2,covered:10000,recovered:false}))}],
    absorption:[],icebergs:[],books:[],lines:[]};
  return {chartSnapshot,data};
}
function input(mode:StudyMode,at=Date.now()){
  const {data,chartSnapshot}=sample(at);
  return {...base,requestId:crypto.randomUUID(),chartSnapshot,study:studyRequest.parse({version:2,language:'zh',mode,roles:{},data})};
}
function answer(ref:string){return {bias:'unclear',refs:[ref],counter:null,watch:null,explanation:'存在分歧，仍需进一步核实。'};}
const report=(id:number,title:string,time:number)=>({id,title,time:new Date(time).toISOString(),source:{name:'Fixture'},importance:2});

test('the actual 19 terminal instruments agree with the research identity; no cross-kind or cross-coin substitution',()=>{
  const list=[...browserVenues(BTC),...additionalMarkets(BTC)].filter(v=>v.recommended&&v.listed).map(v=>v.make().book);
  assert.equal(list.length,19);
  for(const b of list){const m={id:b.instrumentId,kind:b.marketType,base:b.base,quote:b.quote};
    assert.ok(matchesInstrument(m),m.id);assert.ok(!matchesInstrument({...m,base:'ETH'}));assert.ok(!matchesInstrument({...m,kind:m.kind==='spot'?'perpetual':'spot'}));}
  const {data,chartSnapshot}=sample();checkStudyData(data,base.symbol,Date.now(),chartSnapshot);
  assert.throws(()=>checkStudyData(data,'ETHUSDT'));assert.throws(()=>checkStudyData(data,base.symbol,data.observed+12000));
  chartSnapshot.candles[2].volume++;assert.throws(()=>checkStudyData(data,base.symbol,Date.now(),chartSnapshot));
  data.series[0].bars.length=15;assert.equal(collectFacts(data,'en').some(f=>f.metric==='close:1m'),false);
});
test('one composer preserves drawings and tools, accepts perpetual, parses local dates and rejects ambiguous hours',()=>{
  assert.equal(studyIntent('用 ICT-SMC 分析一下这次上涨，保留我原来的趋势线，并标出这次突破相关的 FVG，再看看有没有订单流支持。'),'mixed');
  assert.equal(instructionScopeHint('分析这次突破，这次只看盘口'),'temporary');
  assert.equal(instructionScopeHint('这次上涨，仅本轮参考我的附注'),'temporary');
  for(const q of ['用缠论分析一下当前BTC','画出支撑和阻力','保留原图，补充一个FVG','撤销上一次AI图形操作','什么是吸收？'])assert.equal(studyIntent(q),'legacy',q);
  for(const q of ['现在 BTC 的趋势怎么样？','北京时间19:00为什么上涨','不要画线，分析订单流','合约持仓量变化'])assert.equal(studyIntent(q),'study',q);
  assert.equal(studyIntent('结合这次爆仓，解释这条支撑线'),'linked');assert.equal(studyIntent('计算这笔交易的仓位'),'plan');
  assert.equal(studyIntent('What is the BTC trend right now?'),'study');
  assert.equal(studyMatchesMarket('BTC目前如何？','BTCUSD','1m'),true);
  assert.equal(studyMatchesMarket('BTC/USDT目前如何？','BTCUSD','1m'),false);
  assert.equal(studyMatchesMarket('ETH目前如何？','BTCUSD','1m'),false);
  assert.equal(resolveAnalysisRequest('分析永续合约持仓量',{...base,marketType:'perpetual'}).scope?.purpose,'market');
  assert.ok(resolveAnalysisRequest('分析永续合约',{...base,marketType:'spot'}).issue);
  const at=Date.UTC(2026,11,13,11);
  assert.deepEqual(questionWindow('19:00 BTC 为什么上涨？',at+3600000,'Asia/Shanghai'),{from:at,to:at+60000});
  assert.equal(questionWindow('昨天23:59至00:01',at,'Asia/Shanghai')?.to,Date.UTC(2026,11,12,16,1));
  assert.throws(()=>questionWindow('2026-11-01 01:15',at,'America/New_York'));
});
test('equal net deltas, opposite turnover speeds, partial seconds and misquoted evidence',()=>{
  const {data}=sample(),v=data.venues[0];
  const facts=collectFacts(data,'en'),delta=facts.find(f=>f.metric==='delta:USD')!;
  assert.match(delta.value,/19,200 \/ 18,600/);assert.equal(delta.amount,600);assert.equal(facts.find(f=>f.metric==='speed')?.amount,30);
  v.bins=v.bins.map((b,i)=>({...b,buy:v.bins[5-i].buy,sell:v.bins[5-i].sell}));
  assert.equal(collectFacts(data,'en').find(f=>f.metric==='speed')?.amount,2010);
  v.bins[0].covered=5000;assert.ok(!collectFacts(data,'en').some(f=>f.metric==='speed'));
  for(const explanation of ['卖出高于买入','卖方占优','卖盘更强','卖压占上风','Sellers outweigh buyers','Sell volume higher than buy volume','建议现在做多'])assert.equal(readOpinion(JSON.stringify({...answer(delta.id),explanation}),'flow',facts),undefined,explanation);
  assert.equal(readOpinion(JSON.stringify({...answer(delta.id),explanation:'买方占优'}),'flow',collectFacts(data,'en')),undefined);
  assert.ok(!readOpinion(JSON.stringify({...answer(delta.id),bias:'bearish'}),'flow',facts));
  const float=(n:number)=>new Float32Array(60).fill(n),frame={id:v.market.id,t0:data.from,buy:float(3),sell:float(1),px:float(100)};
  const {bins}=bucketFlow(frame,{id:frame.id,spans:[[data.from,data.from+5000]],recovered:[]} as any,data);
  assert.deepEqual(bins.map(b=>b.covered),[5000,0,0,0,0,0]);
  assert.deepEqual(bucketFlow({...frame,buy:float(0),sell:float(0)},undefined,data).bins,[]);
});
test('a lagging recording clock changes only the rolling trade window, never the price, and a real gap remains partial',()=>{
  const observed=Date.UTC(2026,11,13,11,30,21,100),received=observed-5200,through=received-300;
  const {data,chartSnapshot}=sample(observed);
  const win=lastRecordedMinute(observed,received,through);
  assert.equal(win.to,Date.UTC(2026,11,13,11,30,15));assert.equal(win.to-win.from,60000);
  Object.assign(data,win,{received});
  const frame={id:data.market.id,t0:win.from,buy:new Float32Array(60).fill(4),sell:new Float32Array(60).fill(1)};
  const activity=data.venues[0];
  const cover=(spans:number[][])=>bucketFlow(frame,{spans,recovered:[]} as any,win).bins;
  activity.bins=cover([[win.from,through]]);checkStudyData(data,base.symbol,received,chartSnapshot);
  const facts=collectFacts(data,'en');
  assert.equal(facts.find(f=>f.metric==='last')?.from,observed);
  assert.equal(facts.find(f=>f.metric==='aggregate:perpetual')?.amount,180);
  activity.bins=cover([[win.from,win.from+22000],[win.from+23000,through]]);
  assert.equal(collectFacts(data,'en').find(f=>f.metric==='aggregate:perpetual')?.coverage,'missing');
  assert.equal(lastRecordedMinute(observed,received,observed-60000).to,win.to);
  assert.throws(()=>checkStudyData({...data,from:data.from-120000,to:data.to-120000},base.symbol,received));
});
test('event timing deduplicates news and prevents hindsight entering either reviewers or the original evidence',async()=>{
  const {data}=sample();data.event=true;delete data.price;data.to=Math.floor(data.observed/60000)*60000;data.from=data.to-60000;
  const items=newsList({data:[report(1,'BTC',data.from-5000),report(2,'BTC',data.from+2000),report(3,'BTC',data.to+1)]},'latest',data.observed);
  const news=await studyNews(data,{list:async()=>({data:items,checked:data.observed,stale:false}),detail:async()=>{throw Error();}} as any);
  const request=studyRequest.parse({version:2,language:'zh',mode:'deep',roles:{},data});
  const s=makeStudy({request,sessionId:crypto.randomUUID(),requestId:crypto.randomUUID(),...base,question,news});
  assert.equal(s.facts.filter(f=>f.group==='news').length,3);
  assert.deepEqual(eligible('news',s).map(f=>f.story),['report-1']);assert.ok(!eligible('lead',s).some(f=>f.relation==='during'||f.relation==='after'));
});

test('event lookup follows the public symbol cursor; later articles remain outside model inputs',async()=>{
  const {data}=sample();data.event=true;delete data.price;data.observed+=3600000;
  const paths:URL[]=[];
  const wire=new WireService('test-private',async(url,init)=>{
    const u=new URL(String(url));
    if(!u.searchParams.has('symbol'))return Response.json({data:[],items:[]});
    assert.equal(new Headers(init?.headers).has('Authorization'),false);
    paths.push(u);return Response.json(u.searchParams.has('cursor')?{data:[report(3,'BTC before',data.from-2000)]}:{data:[report(4,'BTC later',data.to+2000)],next_cursor:'older'});
  });
  const news=await studyNews(data,wire);
  assert.deepEqual(paths.map(u=>[u.searchParams.get('symbol'),u.searchParams.get('limit'),u.searchParams.get('cursor')]),[['BTC','24',null],['BTC','24','older']]);
  assert.deepEqual(news.items.map(r=>r.key),['report-3','report-4']);
});
test('compare venue shifts only from a common first second with uninterrupted coverage',()=>{
  const {data}=sample(),a=data.venues[0];
  const b=structuredClone(a);b.market={...a.market,id:'binancespot:BTCUSDT',kind:'spot'};data.venues.push(b);
  a.moveBase=b.moveBase=[data.from,100];a.firstMove=[data.from+4000,99];b.firstMove=[data.from+2000,101];
  checkStudyData(data,base.symbol);
  const order=()=>collectFacts(data,'en').filter(f=>f.metric==='move').map(f=>[f.market,f.tone]);
  assert.deepEqual(order(),[[b.market.id,'up'],[a.market.id,'down']]);
  b.bins[0].covered=9000;assert.deepEqual(order(),[]);
  assert.equal(collectFacts(data,'en').find(f=>f.metric==='aggregate:spot')?.coverage,'missing');
  assert.equal(collectFacts(data,'en').find(f=>f.metric==='aggregate:perpetual')?.amount,600);
  b.bins[0].covered=10000;b.moveBase=[data.from+1000,100];assert.deepEqual(order(),[]);
  b.moveBase=[data.from,101];assert.throws(()=>checkStudyData(data,base.symbol));
});
test('nearby OI samples, turnover speed and unobserved events cannot support the opposite claim',()=>{
  const {data}=sample();data.venues[0].oi=[[data.from-120000,100],[data.to,98]];
  checkStudyData(data,base.symbol);const facts=collectFacts(data,'zh');
  const oi=facts.find(f=>f.metric==='oi')!,speed=facts.find(f=>f.metric==='speed')!;
  assert.match(oi.label,/邻近采样/);
  for(const [ref,explanation] of [[oi.id,'持仓量增加'],[speed.id,'成交加速'],[speed.id,'已经向上突破']])assert.equal(readOpinion(JSON.stringify({...answer(ref),explanation}),'flow',facts),undefined);
  assert.ok(readOpinion(JSON.stringify({...answer(oi.id),explanation:'持仓量回落，方向待核对。'}),'flow',facts));
  data.venues[0].oi[1][0]=data.to+1;assert.throws(()=>checkStudyData(data,base.symbol));
});
test('real API: zero-call, old quick, agent destinations, private context exclusion, snapshot follow-up, comparison, recovery, drawing history',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'coink-study-'));
  for(const k of Object.keys(process.env))if(/^(COEVO|COINK)_/.test(k))delete process.env[k];
  process.env.DATA_DIR=dir;
  process.env.COINK_STUDY_KEY_FLOW='flow-fixture';
  process.env.COINK_STUDY_MODELS=JSON.stringify([{id:'second',model:'external-test',keyEnv:'COINK_STUDY_KEY_FLOW',baseUrl:'https://second.invalid/v1'}]);
  const {createApp}=await import('../server/app.ts'),{Store}=await import('../server/store.ts');
  const {modelCapacitySnapshot}=await import('../server/model-governance.ts');
  const {withRequestAccess}=await import('../server/request-access.ts');
  const {assertRequestAccess}=await import('../server/request-access.ts');
  const http=globalThis.fetch,calls:any[]=[];let fail='',revoked=false;
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    if(String(url).startsWith('https://api.1ms.news/'))return Response.json({data:[report(1,'BTC',Date.now()-200000)]});
    if(String(url).startsWith('https://api.eqn.news/'))return Response.json({items:[]});
    const body=JSON.parse(String(init.body));
    const frozen=body.messages.find((m:any)=>m.role==='user'&&typeof m.content==='string'&&m.content.startsWith('frozen_research_context'));
    if(frozen){
      const context=JSON.parse(frozen.content.slice(frozen.content.indexOf('\n')+1)),chart=context.chart;
      assert.equal(context.bias,undefined);assert.equal(context.evidenceBalance,undefined);
      calls.push({role:'chart',model:body.model});
      const analysis='仅依据本轮冻结样本核对图形，形成依据以图形证据为准。';
      let message:any={role:'assistant',content:analysis};
      if(body.tools){
        const permitted=new Set<string>(chart.selection.allowedIds);
        const ids=chart.selection.replace?chart.drawingMethod.recommendedIds.filter((id:string)=>permitted.has(id)):
          chart.structures.filter((s:any)=>s.kind==='fvg'&&permitted.has(s.id)).slice(-1).map((s:any)=>s.id);
        message={role:'assistant',content:null,tool_calls:[{type:'function',id:crypto.randomUUID(),function:{name:'select_chart_structures',arguments:JSON.stringify({ids,replace:chart.selection.replace,analysis})}}]};
      }
      return Response.json({model:body.model,choices:[{message,finish_reason:message.tool_calls?'tool_calls':'stop'}],usage:{prompt_tokens:120,completion_tokens:30,total_tokens:150}});
    }
    const context=JSON.parse(body.messages[1].content),role=context.role??'lead';
    calls.push({role,model:body.model,context,url:String(url),auth:new Headers(init.headers).get('Authorization')});
    if(fail===role)return new Response(null,{status:503});
    if(fail==='revoke')revoked=true;
    const content=JSON.stringify(context.evidence?{bias:'neutral',text:'等待更多证据。',refs:role==='lead'?['e1','e4']:[Object.keys(context.evidence)[0]]}:!context.facts.length?{queries:[{tool:'price'}]}:answer(context.facts[0].id));
    return Response.json({model:body.model,choices:[{message:{role:'assistant',content},finish_reason:'stop'}],usage:{prompt_tokens:120,completion_tokens:30,total_tokens:150}});
  });
  const store=new Store(join(dir,'local','workspace.json'));
  Object.assign(store.data.settings,{provider:'openai-compatible',model:'main-test',baseUrl:'http://127.0.0.1:1/v1',apiKey:'main-fixture'});store.save();
  const server=createApp(store).listen(0,'127.0.0.1');await once(server,'listening');
  const at=`http://127.0.0.1:${(server.address() as {port:number}).port}/api`;
  const get=async(path:string)=>(await http(at+path)).json();
  const post=(request:unknown)=>http(at+'/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
  const run=async(body:any)=>{const req={requestId:crypto.randomUUID(),...body},r=await post(req);
    const v=req.delivery==='study-events'?JSON.parse((await r.text()).trim().split('\n').at(-1)!):await r.json();
    assert.equal(r.status,200,`${req.message} ${v.error}`);assert.ok(!v.error,v.error);readSavedAnalysis(v,req);return v;};
  try{
    const list=await get('/study/models');assert.equal(list.version,2);assert.equal(list.models[0].available,true);assert.doesNotMatch(JSON.stringify(list),/fixture|keyEnv|apiKey/);
    const fixed=input('local',Date.now()-4000);
    for(const change of [{attachment:{name:'private.txt',text:'secret'}},{memoryOptions:{personalDataMode:'include'}},{context:{accountBalance:10}},{chartSnapshot:{...fixed.chartSnapshot,capturedAt:fixed.chartSnapshot.capturedAt-1}}])assert.ok((await post({...fixed,...change})).status>=400);
    const local=await run({...fixed,delivery:'study-events'});assert.equal(calls.length,0);
    const s=local.message.study;assert.ok(validStudy(s,local.sessionId));assert.equal(local.message.analysis,undefined);
    const follow={...base,sessionId:local.sessionId,study:{version:2,language:'zh',roles:{},reuse:s.requestId,mode:'quick'}};
    const quick=await run(follow);assert.equal(calls.length,1);assert.equal(quick.message.study.seats[0].state,'ready');
    assert.equal(quick.message.study.snapshotId,s.snapshotId);assert.deepEqual(quick.message.study.facts,s.facts);assert.equal(calls[0].context.previous.question,question);
    const pending=await post({...follow,requestId:crypto.randomUUID(),study:{...follow.study,mode:'deep'}});
    assert.equal(pending.status,409);assert.equal(calls.length,1);
    const agent=await run({...follow,study:{...follow.study,preferences:{modelId:'second'},mode:'agent'}});
    assert.equal(calls.length,3);assert.deepEqual(calls[1].context.facts,[]);assert.ok(calls[2].context.facts.length);
    assert.equal(agent.message.study.seats.length,1);assert.equal(agent.message.study.seats[0].calls,2);
    assert.equal(agent.message.study.crossChecked,false);assert.ok(!verifiedModelMix(agent.message.study.seats));
    for(const call of calls.slice(1)){assert.equal(call.url,'https://second.invalid/v1/chat/completions');assert.equal(call.auth,'Bearer flow-fixture');}
    const config=process.env.COINK_STUDY_MODELS;
    process.env.COINK_STUDY_MODELS=JSON.stringify([...JSON.parse(config),{id:'other',model:'other',baseUrl:'https://other.invalid/v1',keyEnv:'COINK_STUDY_KEY_FLOW'}]);
    assert.equal((await get('/study/models')).configurationError,true);process.env.COINK_STUDY_MODELS=config;
    for(const c of calls){if(c===calls[0]){assert.equal(c.model,'main-test');assert.equal(c.auth,'Bearer main-fixture');}
      assert.doesNotMatch(JSON.stringify(c.context),/apiKey|historyContext|accountBalance|settings|memory|attachment|ledger|secret/);}
    const receipts=modelCapacitySnapshot().receipts;assert.equal(receipts.filter(r=>r.studyModel==='external-test'&&r.studyRole==='lead').length,2);
    assert.equal((await post({...follow,requestId:agent.requestId})).status,409);assert.equal(calls.length,3);
    const fresh=input('local');fresh.study.compare=s.requestId;
    const comparison=await run({...fresh,sessionId:local.sessionId});assert.ok(comparison.message.study.facts.some((f:Fact)=>f.group==='change'&&f.coverage==='full'));
    assert.deepEqual((await get('/analysis-results/'+agent.requestId)).message,agent.message);
    const archive=async()=>(await http(at+'/study/'+agent.requestId+'/report',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).json();
    const reportId=(await archive()).id;assert.ok(reportId);assert.equal((await archive()).id,reportId);
    const {readResearchReport}=await import('../src/research-responses.ts');
    const archived=readResearchReport(await get('/research/reports/'+reportId),reportId);
    assert.equal(archived.evidence.length,s.facts.length);assert.ok(archived.draft.limitations.join().includes(s.snapshotId));assert.equal(calls.length,3);
    const saved=await get('/sessions/'+local.sessionId);assert.deepEqual(readAnalysisRecord(saved,local.sessionId).messages[1].study,s);
    saved.messages[1].study.market.id='binance:ETHUSDT';assert.throws(()=>readAnalysisRecord(saved,local.sessionId));
    fail='lead';const failed=await run(follow);assert.equal(calls.length,4);assert.equal(failed.message.study.seats[0].state,'failed');assert.deepEqual(failed.message.study.facts,s.facts);
    fail='revoke';const draft={...s,mode:'agent',seats:[]};
    await assert.rejects(withRequestAccess(()=>{if(revoked)throw Error('revoked');},()=>runStudy(draft,{...follow.study,mode:'agent'} as any,store.data.settings,new AbortController().signal,assertRequestAccess,()=>{})),/revoked/);
    assert.equal(calls.length,5);fail='';
    const {reviewQuestion}=await import('../shared/desk-review.ts');
    const legacy=await post({...base,requestId:crypto.randomUUID(),message:reviewQuestion.zh,chartSnapshot:{...fixed.chartSnapshot,desk:{mode:'model',language:'zh',marketId:fixed.chartSnapshot.market.id,observedMs:fixed.study.data!.observed,trades:[{time:fixed.study.data!.observed-2,id:'fixture',side:'buy',price:100,size:1}]}}});
    assert.equal(legacy.status,409);assert.equal(calls.length,5);
    await t.test('same frozen tape: retired rules rejected, evidence / quick / single model',async()=>{
      const at=Math.floor(Date.now()/1000)*1000,{data,chartSnapshot}=sample(at);
      const trades=data.venues[0].bins.flatMap(b=>(['buy','sell'] as const).map((side,i)=>{
        const time=b.from+1000+i*2000,price=chartSnapshot.candles.findLast(c=>c.time*1000<=time)!.open;
        return {time,id:side+'-'+b.from,price,side,size:b[side]/price};
      }));
      const message=reviewQuestion.zh,rows=[];
      const retired=await post({...base,message,requestId:crypto.randomUUID(),chartSnapshot:{...chartSnapshot,desk:{mode:'local',language:'zh',marketId:chartSnapshot.market.id,observedMs:at,trades}}});
      assert.equal(retired.status,409);assert.equal((await retired.json()).code,'desk_retired');
      for(const method of ['local','quick','agent']){
        const body={chartSnapshot,study:{version:2,mode:method,data,roles:{},language:'zh'}};
        const start=performance.now(),offset=calls.length;
        const result=await run({...base,message,...body});
        const entry=result.message.study;
        const flow=entry.venues[0].bins.reduce((v:any,b:any)=>({buy:v.buy+b.buy,sell:v.sell+b.sell}),{buy:0,sell:0});
        const last=entry.series.at(-1)[4];
        assert.equal(last,data.series[0].bars.at(-1)![4]);
        assert.ok(Math.abs(flow.buy-19200)<1e-6&&Math.abs(flow.sell-18600)<1e-6);
        const count=calls.length-offset;
        assert.equal(count,method==='local'?0:method==='quick'?1:2);
        if(method==='local')assert.deepEqual(entry.seats,[]);
        if(count)assert.ok(entry.seats.every((r:any)=>r.state==='ready'));
        rows.push({method,calls:count,close:last,buy:Math.round(flow.buy),sell:Math.round(flow.sell),validReplies:entry.seats.filter((s:any)=>s.opinion).length,localRoundtripMs:Math.round(performance.now()-start),realModelCost:null});
      }
      const out={notice:'Offline synthetic market and model responses. Tests data, routing and citations only; timings exclude real provider latency.',message,at,
        market:data.market,sourceSHA256:createHash('sha256').update(JSON.stringify({chartSnapshot,trades})).digest('hex'),candles:chartSnapshot.candles.length,prints:trades.length,rows};
      if(process.argv.includes('--save-comparison')){mkdirSync('artifacts/v13',{recursive:true});writeFileSync('artifacts/v13/compare-offline.json',JSON.stringify(out,null,2)+'\n');}
    });
    const beforeDraw=calls.length,connected={...store.data.settings};
    Object.assign(store.data.settings,{provider:'local',model:'',baseUrl:'',apiKey:''});
    for(const method of METHODS){
      const requestId=crypto.randomUUID();
      const blocked=await post({...base,requestId,method,message:`用${method}分析并画图`,chartSnapshot:sample().chartSnapshot});
      assert.equal(blocked.status,409);assert.equal((await blocked.json()).code,'model_not_configured');
      assert.equal((await http(at+'/analysis-results/'+requestId)).status,404);
    }
    assert.equal(calls.length,beforeDraw);
    Object.assign(store.data.settings,connected);
    for(const method of METHODS){
      const result=await run({...base,method,message:`用${method}分析并画图`,chartSnapshot:sample().chartSnapshot});
      assert.equal(result.analysis.method,method);assert.equal(result.analysis.chart.runId,result.requestId);
      assert.equal(result.analysis.modelProvider,connected.model);
      readAnalysisRecord(await get('/sessions/'+result.sessionId),result.sessionId);
    }
    const drawn=await run({...base,message:'请在100画一条水平线',chartSnapshot:sample().chartSnapshot});
    const origin=drawn.analysis.chart,sessionId=drawn.sessionId;assert.ok(origin.objects.length);
    assert.equal(drawn.analysis.modelProvider,connected.model);
    const afterDraw=calls.length;assert.ok(afterDraw>beforeDraw);
    Object.assign(store.data.settings,{provider:'local',model:'',baseUrl:'',apiKey:''});
    const edit=await run({...base,sessionId,chartRunId:origin.runId,message:'隐藏 '+origin.objects[0].id});
    assert.equal(edit.analysis.chart.objects[0].hidden,true);
    const study=await run({...input('local'),sessionId});assert.equal(study.analysis,undefined);
    const history=(c:any,message:string)=>run({...base,sessionId,message,chartRunId:c.runId,chartUndo:{expectedRevision:c.revision,snapshotId:c.snapshotId,source:c.snapshot.source,isDemo:c.snapshot.isDemo,marketId:c.snapshot.market.id}});
    const undo=await history(edit.analysis.chart,'把刚才那条线撤销');assert.deepEqual(undo.analysis.chart.objects,origin.objects);
    const redo=await history(undo.analysis.chart,'重做上一次AI图形操作');assert.equal(redo.analysis.chart.objects[0].hidden,true);
    assert.deepEqual(redo.analysis.chart.snapshot,origin.snapshot);readAnalysisRecord(await get('/sessions/'+sessionId),sessionId);
    const chartBefore=await history(redo.analysis.chart,'撤销上一次AI图形操作');
    assert.equal(calls.length,afterDraw);
    Object.assign(store.data.settings,connected);
    const current=input('local');
    // A real, unfilled three-bar gap on a different price snapshot, not a hand-built drawing.
    for(const c of current.chartSnapshot.candles.slice(-5)){c.open+=8;c.high+=8;c.low+=8;c.close+=8;}
    for(const b of current.study.data!.series[0].bars.slice(-4))for(const i of [1,2,3,4])b[i]+=8;
    current.study.data!.price=current.chartSnapshot.candles.at(-1)!.close;
    const combined=await run({...current,sessionId,message:'用 ICT-SMC 分析一下这次上涨，保留我原来的趋势线，并标出这次突破相关的 FVG，再看看有没有订单流支持。',study:{...current.study,draw:true}});
    assert.equal(combined.message.study.chartRef,combined.analysis.chart.runId);assert.ok(calls.length>afterDraw);
    assert.equal(combined.analysis.modelProvider,connected.model);
    assert.deepEqual(combined.analysis.chart.objects.find((o:any)=>o.id===origin.objects[0].id),chartBefore.analysis.chart.objects[0]);
    assert.ok(combined.message.study.facts.some((f:Fact)=>f.metric==='anchor'&&f.price===100));
    assert.ok(combined.analysis.chart.objects.some((o:any)=>o.category==='fvg'));
    const back=await history(combined.analysis.chart,'把刚才那条线撤销');
    assert.deepEqual(back.analysis.chart.objects,chartBefore.analysis.chart.objects);
    assert.deepEqual(back.analysis.chart.snapshot,chartBefore.analysis.chart.snapshot);
    const forward=await history(back.analysis.chart,'重做上一次AI图形操作');
    assert.deepEqual(forward.analysis.chart.objects,combined.analysis.chart.objects);
    assert.deepEqual(forward.analysis.chart.snapshot,combined.analysis.chart.snapshot);
    process.env.COINK_STUDY_ENABLED='0';assert.equal((await post(input('quick'))).status,503);assert.equal((await get('/study/models')).enabled,false);
    readAnalysisRecord(await get('/sessions/'+sessionId),sessionId);
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
