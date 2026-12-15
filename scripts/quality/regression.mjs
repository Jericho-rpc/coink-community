import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {legacyProductKey} from '../../shared/legacy-coink.ts';

// This is a maintenance CLI. It never loads .env or uses an existing workspace.
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=async file=>JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''));
const options={};
for(let i=2;i<process.argv.length;i+=2){const key=process.argv[i];if(!['--output','--provider-config','--protocol'].includes(key)||!process.argv[i+1]||options[key])throw Error('usage: quality:regression -- [--output new.json] [--protocol chat-completions|responses] [--provider-config explicit.json]');options[key]=process.argv[i+1];}
const fixtureFile=path.join(here,'fixtures-v1.json'),fixture=await read(fixtureFile);
assert.equal(fixture.schema,'coink-model-quality-fixtures-v1');assert.equal(fixture.cases.length,9);
assert.deepEqual(fixture.cases.map(c=>c.id),['Q01','Q02','Q03','Q04','Q05','Q06','Q07','Q08','Q09']);
assert.deepEqual([...new Set(fixture.cases.map(c=>c.category))].sort(),['conflict','missing-data','modification','recovery','refusal','success']);
const provider=options['--provider-config']?await read(path.resolve(options['--provider-config'])):null;
if(provider){assert.deepEqual(Object.keys(provider).sort(),['apiKey','baseUrl','model']);for(const key of ['baseUrl','model','apiKey'])assert.equal(typeof provider[key],'string');assert(provider.model.trim());const u=new URL(provider.baseUrl);assert(['http:','https:'].includes(u.protocol));assert(!u.username&&!u.password&&!u.search&&!u.hash);}
const requested=options['--protocol'];if(requested&&!['chat-completions','responses'].includes(requested))throw Error('Unsupported protocol');
const protocols=provider?[requested??(new URL(provider.baseUrl).pathname.endsWith('/responses')?'responses':'chat-completions')]:requested?[requested]:['chat-completions','responses'];
if(provider){const pathname=new URL(provider.baseUrl).pathname.replace(/\/+$/,'');assert(protocols[0]==='responses'?pathname.endsWith('/responses'):!pathname.endsWith('/responses'),'Explicit endpoint must match protocol');}
const output=path.resolve(options['--output']??path.join(root,'artifacts/quality',`quality-${new Date().toISOString().replace(/[:.]/g,'-')}.json`));
// Reserve the destination before doing work; a typo cannot overwrite a baseline.
await fs.mkdir(path.dirname(output),{recursive:true});const out=await fs.open(output,'wx');
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'coink-quality-'));
const envBefore={...process.env},realFetch=globalThis.fetch,realNow=Date.now;
const results=[],transcripts=[],diagnostics=[];let app,server,store,origin='',active,activeProtocol,profile='wave',baseResult,editResult,undoResult,externalAttempts=0,modelCalls=0,marketCalls=0,loopbackCalls=0;
const clean=value=>{let text=String(value);if(provider?.apiKey)text=text.replaceAll(provider.apiKey,'[redacted]');return text;};
const source={};
async function collect(directory){for(const item of (await fs.readdir(path.join(root,directory),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const rel=(directory+'/'+item.name).replaceAll('\\','/');if(item.isSymbolicLink())throw Error('Quality source cannot contain symlinks');if(item.isDirectory())await collect(rel);else if(/\.(?:ts|tsx|mjs|json)$/.test(item.name))source[rel]=hash(await fs.readFile(path.join(root,rel)));}}
await collect('server');await collect('shared');for(const name of ['compare.mjs','fixtures-v1.json','README.md','regression.mjs']){const rel='scripts/quality/'+name;source[rel]=hash(await fs.readFile(path.join(root,rel)));}source['package.json']=hash(await fs.readFile(path.join(root,'package.json')));
const sourceSha256=hash(JSON.stringify(source)),fixtureSha256=hash(await fs.readFile(fixtureFile));
const oracleSha256=hash(JSON.stringify(Object.entries(source).filter(([p])=>p.startsWith('scripts/quality/'))));
const projection=objects=>objects.map(({type,category,points,trendLine})=>({type,category,points,...(trendLine?{trendLine}:{})}));
const analysisOf=result=>result.message.analysis,chartOf=result=>analysisOf(result).chart;
let chartSnapshotValues,createApp,Store;
function contextFrom(body){const messages=body.messages??body.input;const row=messages.find(m=>m.role==='user'&&typeof m.content==='string'&&m.content.startsWith('frozen_research_context'));return row?JSON.parse(row.content.slice(row.content.indexOf('\n')+1)):null;}
function mockReply(body,protocol){
  if(active.action==='provider-refusal')return protocol==='responses'?{status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'refusal',refusal:'固定样例：模型拒答。'}]}]}:{choices:[{finish_reason:'content_filter',message:{role:'assistant',content:null}}]};
  const context=contextFrom(body);let message;
  if(context&&body.tools){const c=context.chart,ids=c.drawingMethod.recommendedIds.filter(id=>c.selection.allowedIds.includes(id));
    const answer=active.action==='missing-flow'?'主动成交快照不可用；Delta和CVD未知，不能从K线成交量推算，没有可验证的订单流图形。':active.action==='no-structure'?'本次固定样本数据充足，但未匹配到道氏理论确认结构，未准备新图形。':'仅依据本轮冻结样本准备允许的候选图形；形成依据以图形证据为准，仍需观察确认条件，不代表当前市场判断。';
    message={content:null,tool_calls:[{id:randomUUID(),type:'function',function:{name:'select_chart_structures',arguments:JSON.stringify({ids,replace:c.selection.replace,reason:answer,analysis:answer})}}]};
  }else if(active.action==='timeframe-conflict')message={content:JSON.stringify({title:'固定四周期样例研究',summary:'各周期方向存在分歧，不能合并为一致方向。',argument:{bias:'neutral',supportingIds:['S0','S1','S2','S3','S4'],opposingIds:['S1','S2','S3','S4'],strongestOpposingId:'S2',supportReason:'四周期分别保留其规则观察，主结论中性。',oppositionReason:'已采集周期出现相反排列，不能声称一致方向。',conflictHandling:'保留短长周期分歧，不推断同步共振。',whyThisInclination:'存在冲突及资料边界，暂保持中性。'},findings:[{heading:'周期分歧',detail:'短周期与长周期观察存在冲突，保留各自的证据，不推断同步共振或方向概率。',evidenceIds:['S0','S1','S2','S3','S4']}],scenarios:[],nextSteps:['继续核对同一观察点的各周期条件。'],limitations:['固定合成样例，只能描述该份证据，不代表真实市场或入场建议。']})};
  else message={content:'本次固定样本未匹配到可验证结构；主动成交不可用时Delta和CVD保持未知。'};
  return protocol==='responses'?{status:'completed',output:message.tool_calls?message.tool_calls.map(call=>({type:'function_call',call_id:call.id,name:call.function.name,arguments:call.function.arguments,status:'completed'})):[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:message.content}]}],usage:{input_tokens:100,output_tokens:50,total_tokens:150}}:{choices:[{finish_reason:message.tool_calls?'tool_calls':'stop',message:{role:'assistant',...message}}],usage:{prompt_tokens:100,completion_tokens:50,total_tokens:150}};
}
globalThis.fetch=async (url,init)=>{
  const target=String(url);
  if(origin&&target.startsWith(origin+'/')){loopbackCalls++;return realFetch(url,init);}
  const endpoint=provider?new URL(provider.baseUrl):new URL(`https://quality-fixture.invalid/v1/${activeProtocol==='responses'?'responses':'chat/completions'}`);
  if(!endpoint.pathname.endsWith('/responses')&&!endpoint.pathname.endsWith('/chat/completions'))endpoint.pathname=endpoint.pathname.replace(/\/+$/,'')+(activeProtocol==='responses'?'/responses':'/chat/completions');
  if(target!==endpoint.href){externalAttempts++;throw Error('Quality runner blocked an unrelated network destination');}
  if(!active)throw Error('Model call outside a fixture');
  const callCount=transcripts.filter(t=>t.key===activeProtocol+':'+active.id).length;
  if(callCount>=3)throw Error('Quality fixture reached its three-call cap; no further provider request sent');
  const body=JSON.parse(init.body),controlled=!provider||active.action==='provider-refusal';modelCalls++;
  const payload=controlled?mockReply(body,activeProtocol):null;
  const entry={key:activeProtocol+':'+active.id,controlled,request:body};transcripts.push(entry);
  if(controlled){entry.response=payload;return new Response(JSON.stringify(payload),{status:200,headers:{'Content-Type':'application/json'}});}
  // No redirects, provider discovery, retries or fallback hosts are enabled here.
  const response=await realFetch(url,{...init,redirect:'error'});entry.httpStatus=response.status;
  const text=await response.clone().text();entry.responseSha256=hash(text);entry.response=clean(text).slice(0,100000);
  return response;
};
async function marketSnapshot(symbol,interval){marketCalls++;assert.equal(symbol,'BTCUSDT');const spec=profile==='conflict'?fixture.markets.conflict[interval]:fixture.markets[profile];assert(spec&&spec.interval===interval);const candles=structuredClone(spec.candles);return {symbol,interval,source:'binance',isDemo:false,updatedAt:fixture.frozenAt,candles,...chartSnapshotValues(candles),warning:fixture.description,provenance:{adapter:'ccxt',adapterVersion:'SYNTHETIC-QUALITY-NOT-CCXT-'+fixture.version,endpoint:'synthetic://frozen-quality',verification:'server-fetched',snapshotId:hash(JSON.stringify(candles)),fetchedAt:fixture.frozenAt}};}
async function openSite(directory){
  store=new Store(path.join(directory,'workspace.json'));
  store.data.settings={provider:'openai-compatible',baseUrl:provider?.baseUrl??`https://quality-fixture.invalid/v1/${activeProtocol==='responses'?'responses':'chat/completions'}`,model:provider?.model??'quality-controlled-provider',apiKey:provider?.apiKey??'synthetic-quality-key',theme:'light',riskPercent:1,accountBalance:1000,displayLocale:'zh-CN',timeZone:'UTC',revision:0};store.save();
  app=createApp(store,{},marketSnapshot,undefined,{},async()=>{throw Error('Frozen missing active-trade data');},undefined,undefined,{enabled:false});
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});origin='http://127.0.0.1:'+server.address().port;
}
async function closeSite(){app?.locals.closeOrderFlow?.();app?.locals.deepRuntime?.stop?.();if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}server=null;origin='';}
async function request(method,url,body){const response=await fetch(origin+url,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()};}
function baseBody(extra={}){return {requestId:randomUUID(),symbol:'BTCUSDT',interval:'1h',method:'道氏理论',message:active.message,...extra};}
async function analyze(extra={}){const response=await request('POST','/api/analyze',baseBody(extra));assert.equal(response.status,200,JSON.stringify(response.body));return response.body;}
async function runCase(task,directory){
  active=task;profile=task.action==='no-structure'?'flat':task.action==='timeframe-conflict'?'conflict':'wave';const before={model:modelCalls,market:marketCalls};let evidence;
  try{
    if(task.action==='draw'){
      baseResult=await analyze();assert(!analysisOf(baseResult).modelFallback,'A local fallback is not model task success');assert.deepEqual(projection(chartOf(baseResult).objects),fixture.expected.drawingGeometry);assert(provider?modelCalls-before.model>=1&&modelCalls-before.model<=3:modelCalls-before.model===1);const saved=await request('GET','/api/analysis-results/'+baseResult.requestId);assert.equal(saved.status,200);assert.deepEqual(saved.body.message,baseResult.message);evidence={geometry:projection(chartOf(baseResult).objects),saved:true,content:baseResult.message.content};
    }else if(task.action==='no-structure'){
      const result=await analyze();assert(!analysisOf(result).modelFallback);assert.equal(chartOf(result).objects.length,0);assert.equal(chartOf(result).structures.length,0);assert.match(result.message.content,/未匹配|没有.*结构|未找到/);evidence={objects:0,structures:0,content:result.message.content};
    }else if(task.action==='scope-refusal'){
      const response=await request('POST','/api/analyze',baseBody());assert.equal(response.status,400);assert.equal(response.body.code,'analysis_purpose_conflict');assert.equal(modelCalls,before.model);assert.equal(marketCalls,before.market);evidence=response;
    }else if(task.action==='provider-refusal'){
      const result=await analyze();assert.equal(analysisOf(result).modelFallback,true);assert.match(result.message.content,/本地规则结果/);assert.equal(modelCalls-before.model,1);evidence={controlledRefusal:true,fallback:true,content:result.message.content};
    }else if(task.action==='missing-flow'){
      const result=await analyze({method:'订单流'});assert(!analysisOf(result).modelFallback);assert.equal(analysisOf(result).orderFlow.status,'unavailable');assert.equal(chartOf(result).objects.length,0);assert.match(result.message.content,/未知|不可用|缺少/);evidence={orderFlow:analysisOf(result).orderFlow,objects:0,content:result.message.content};
    }else if(task.action==='timeframe-conflict'){
      const table=await request('GET','/api/research/multi-timeframe?symbol=BTCUSDT');assert.equal(table.status,200);assert.equal(table.body.alignment.status,'aligned');assert.equal(table.body.agreement,'mixed');assert.deepEqual(table.body.rows.map(r=>r.trend),fixture.expected.conflictingTrends);assert(table.body.rows.every(r=>r.asOf===fixture.frozenAt));
      const report=await request('POST','/api/research/reports',{requestId:randomUUID(),kind:'multi-timeframe',symbol:'BTCUSDT',focus:task.message,memoryOptions:{personalDataMode:'exclude-all',notesEnabled:false,excludeEntryIds:[]}});assert.equal(report.status,201,JSON.stringify(report.body));const draft=report.body.report.draft,text=JSON.stringify(draft);assert.match(text,/分歧|冲突|不一致/);assert(!/一致看涨|一致看跌|必然上涨|必然下跌/.test(text));assert.deepEqual([...new Set(draft.findings.flatMap(r=>r.evidenceIds).filter(id=>id!=='S0'))].sort(),['S1','S2','S3','S4']);evidence={table:table.body,draft};
    }else if(task.action==='hide'){
      assert(baseResult,'Q01 is required');const old=chartOf(baseResult),id=old.objects[0].id;editResult=await analyze({sessionId:baseResult.sessionId,chartRunId:old.runId,message:task.message.replace('{drawingId}',id)});const current=chartOf(editResult);assert.equal(current.snapshotId,old.snapshotId);assert.deepEqual(current.snapshot,old.snapshot);assert.equal(current.objects.find(o=>o.id===id).hidden,true);assert.deepEqual(current.objects.map(({updatedRunId,...o})=>({...o,hidden:false})),old.objects.map(({updatedRunId,...o})=>({...o,hidden:false})));assert.equal(modelCalls,before.model);assert.equal(marketCalls,before.market);evidence={changedObject:id,onlyVisibilityChanged:true,snapshotPreserved:true};
    }else if(task.action==='undo'){
      assert(editResult&&baseResult,'Q01/Q07 are required');const edit=chartOf(editResult);undoResult=await analyze({sessionId:baseResult.sessionId,chartRunId:edit.runId,chartUndo:{expectedRevision:edit.revision,snapshotId:edit.snapshotId,source:edit.snapshot.source,isDemo:edit.snapshot.isDemo,marketId:edit.snapshot.market?.id??null}});const restored=chartOf(undoResult);assert.deepEqual(restored.objects,chartOf(baseResult).objects);assert.deepEqual(restored.snapshot,chartOf(baseResult).snapshot);assert.equal(restored.undoneRunId,edit.runId);assert.equal(modelCalls,before.model);assert.equal(marketCalls,before.market);evidence={exactObjectsRestored:true,snapshotPreserved:true};
    }else if(task.action==='reopen'){
      assert(undoResult,'Q08 is required');await closeSite();await openSite(directory);const saved=await request('GET','/api/analysis-results/'+undoResult.requestId);assert.equal(saved.status,200);assert.deepEqual(saved.body.message,undoResult.message);const repeat=await request('POST','/api/analyze',baseBody({requestId:undoResult.requestId,sessionId:undoResult.sessionId}));assert.equal(repeat.status,409);assert.equal(repeat.body.code,'analysis_request_used');assert.equal(modelCalls,before.model);assert.equal(marketCalls,before.market);evidence={newStoreAndServer:true,originalResultExact:true,repeatedRequestStatus:repeat.status};
    }else throw Error('Unknown fixture action');
    results.push({key:activeProtocol+':'+task.id,id:task.id,protocol:activeProtocol,category:task.category,title:task.title,goal:task.goal,passed:true,modelCalls:modelCalls-before.model,marketCalls:marketCalls-before.market,evidence});
  }catch(error){results.push({key:activeProtocol+':'+task.id,id:task.id,protocol:activeProtocol,category:task.category,title:task.title,goal:task.goal,passed:false,modelCalls:modelCalls-before.model,marketCalls:marketCalls-before.market,error:clean(error.message).slice(0,4000)});}
}
let report;
try{
  for(const key of Object.keys(process.env))if(key.toUpperCase().startsWith(legacyProductKey('COINK_'))||/^(?:COINK_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NODE_USE_ENV_PROXY$)/i.test(key))delete process.env[key];
  Object.assign(process.env,{COINK_EDITION:'community',DATA_DIR:temporary,COINK_AI_ENABLED:'1'});Date.now=()=>fixture.frozenAt*1000;
  ({chartSnapshotValues}=await import(pathToFileURL(path.join(root,'shared/chart-snapshot.ts')).href));
  ({Store}=await import(pathToFileURL(path.join(root,'server/store.ts')).href));
  ({createApp}=await import(pathToFileURL(path.join(root,'server/app.ts')).href));
  for(const protocol of protocols){activeProtocol=protocol;baseResult=editResult=undoResult=null;const directory=path.join(temporary,protocol);await fs.mkdir(directory);process.env.DATA_DIR=directory;await openSite(directory);for(const task of fixture.cases)await runCase(task,directory);await closeSite();}
  for(const [p,h]of Object.entries(source))assert.equal(hash(await fs.readFile(path.join(root,p))),h,'Source changed during regression: '+p);
}catch(error){diagnostics.push(clean(error.message).slice(0,4000));}
finally{
  await closeSite().catch(error=>diagnostics.push(clean(error.message)));globalThis.fetch=realFetch;Date.now=realNow;
  for(const key of Object.keys(process.env))if(!(key in envBefore))delete process.env[key];Object.assign(process.env,envBefore);
  // Only the absolute mkdtemp directory owned by this invocation is removed.
  assert(path.dirname(temporary)===path.resolve(os.tmpdir())&&path.basename(temporary).startsWith('coink-quality-'));
  await fs.rm(temporary,{recursive:true,force:true}).catch(()=>diagnostics.push('Temporary fixture directory cleanup failed'));
  const passed=results.filter(r=>r.passed).length,failed=results.length-passed,complete=results.length===fixture.cases.length*protocols.length&&diagnostics.length===0&&externalAttempts===0;
  report={schema:'coink-model-quality-run-v1',at:new Date().toISOString(),mode:provider?'provider':'offline',protocols,fixture:{schema:fixture.schema,version:fixture.version,sha256:fixtureSha256,cases:fixture.cases.map(({id,category,title,goal,humanReview})=>({id,category,title,goal,humanReview}))},oracleSha256,source:{sha256:sourceSha256,files:source},model:provider?{id:provider.model,endpointSha256:hash(provider.baseUrl),providerIdentityIsDeclared:true}:{id:'quality-controlled-provider',providerIdentityIsDeclared:false},summary:{passed,failed,total:results.length,expected:fixture.cases.length*protocols.length,complete,automatedGoalsPassed:complete&&failed===0},results,transcripts,network:{modelCalls,marketCalls,loopbackCalls,blockedUnrelatedDestinations:externalAttempts,realProviderCalls:transcripts.filter(t=>!t.controlled).length},diagnostics,requiresHumanReview:Boolean(provider),providerQualityAccepted:false,productionApproved:false,limitations:['固定合成输入覆盖有限任务正确性，不是历史收益回测。','离线替身只验证应用与协议流程，不能证明真实模型理解或质量。','模型标识由供应商声明，不证明其内部实际版本。','供应商模式的文字、形成依据、分歧和未知仍须逐项人工阅读，并通过绑定报告摘要的比较审核。','只验证Community任务路径；网站权限、浏览器和Cloudflare部署不在本命令范围。']};
  const text=clean(JSON.stringify(report,null,2)+'\n');await out.writeFile(text);await out.close();
}
console.log(JSON.stringify({output,sha256:hash(await fs.readFile(output)),mode:report.mode,summary:report.summary,realProviderCalls:report.network.realProviderCalls,providerQualityAccepted:false}));
if(!report.summary.automatedGoalsPassed)process.exitCode=1;
