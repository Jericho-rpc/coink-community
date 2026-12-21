import {currentRouting,chosenRoute} from './model-routing.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { receiptHistory } from './model-receipt-history.ts';
import { rmSync, mkdirSync, readFileSync, renameSync, writeFileSync } from './platform-storage.ts';
import { workspaceId } from './workspace-context.ts';
import { RuntimeError } from './runtime-error.ts';

export type ModelOperation = 'analysis' | 'report' | 'strategy' | 'connection-test' | 'memory-candidates';
export type ModelTokenUsage = { inputTokens: number | null; outputTokens: number | null; totalTokens: number | null; source: 'provider-reported' | 'unavailable' };
export type ModelCallOutcome = 'started' | 'completed' | 'http-error' | 'invalid-response' | 'cancelled-unknown' | 'timeout-unknown' | 'network-unknown';
import {activeStudyRole,studyRates} from './study-models.ts';
import {studyRunMs} from '../shared/market-study.ts';
export type ModelCallReceipt = {
  studyRole?:string;studyModel?:string;
  id: string; runId: string; tenant: string; operation: ModelOperation; protocol: 'responses' | 'chat-completions';
  startedAt: number; finishedAt?: number; queueMs: number; durationMs: number; inputBytes: number; maxOutputTokens: number;
  outcome: ModelCallOutcome; httpStatus?: number; usage: ModelTokenUsage;
};
const identity = new AsyncLocalStorage<string>();
type Run = { id: string; operation: ModelOperation; calls: number; inputBytes: number; outputTokens: number; deadline: number; reservedCny?:number;agentCalls?:number };
const runs = new AsyncLocalStorage<Run>();
export const withModelTenant = <T>(tenantId: string, action: () => T): T => identity.run(tenantId, action);
const tenantKey = (value: string) => createHash('sha256').update(value).digest('hex');
const tenant = () => tenantKey(identity.getStore() ?? workspaceId() ?? 'local-or-public');
const governanceCodes = new Set(['model_busy', 'model_queue_timeout', 'model_paused', 'model_budget_exhausted', 'model_context_limit', 'model_run_budget', 'model_governance_unavailable', 'model_request_cancelled', 'model_request_timeout', 'hosted_ai_paused', 'hosted_model_unavailable']);
export const isModelGovernanceError = (error: unknown): error is RuntimeError => error instanceof RuntimeError && governanceCodes.has(error.code);

export type ModelCapacityLimits = {
  globalConcurrent: number; tenantConcurrent: number; globalQueued: number; tenantQueued: number; queueTimeoutMs: number;
  maxInputBytes: number; maxRunInputBytes: number; maxRunOutputTokens: number; maxRunCalls: number; maxRunMs: number;
  dailyCalls: number; monthlyCalls: number; tenantDailyCalls: number; tenantMonthlyCalls: number;
  dailyOutputTokens: number; monthlyOutputTokens: number; tenantDailyOutputTokens: number; tenantMonthlyOutputTokens: number;
  maxTenants: number; retainedReceipts: number;
};
export const DEFAULT_MODEL_CAPACITY: Readonly<ModelCapacityLimits> = Object.freeze({
  globalConcurrent: 4, tenantConcurrent: 1, globalQueued: 32, tenantQueued: 3, queueTimeoutMs: 10000,
  // A supported 4 MiB image expands to ~5.34 MiB base64 before chart/context.
  maxInputBytes: 8 * 1024 * 1024, maxRunInputBytes: 32 * 1024 * 1024, maxRunOutputTokens: 30000, maxRunCalls: 6, maxRunMs: 60000,
  dailyCalls: 1000, monthlyCalls: 20000, tenantDailyCalls: 100, tenantMonthlyCalls: 2000,
  dailyOutputTokens: 5_000_000, monthlyOutputTokens: 100_000_000, tenantDailyOutputTokens: 500_000, tenantMonthlyOutputTokens: 10_000_000,
  maxTenants: 10000, retainedReceipts: 500,
});
const envFields: Partial<Record<keyof ModelCapacityLimits, string>> = {
  maxInputBytes:'COINK_AI_MAX_INPUT_BYTES',
  globalConcurrent: 'COINK_AI_MAX_CONCURRENT', tenantConcurrent: 'COINK_AI_TENANT_CONCURRENT',
  globalQueued: 'COINK_AI_MAX_QUEUED', tenantQueued: 'COINK_AI_TENANT_QUEUED', queueTimeoutMs: 'COINK_AI_QUEUE_TIMEOUT_MS',
  dailyCalls: 'COINK_AI_DAILY_CALLS', monthlyCalls: 'COINK_AI_MONTHLY_CALLS', tenantDailyCalls: 'COINK_AI_TENANT_DAILY_CALLS', tenantMonthlyCalls: 'COINK_AI_TENANT_MONTHLY_CALLS',
  dailyOutputTokens: 'COINK_AI_DAILY_OUTPUT_TOKENS', monthlyOutputTokens: 'COINK_AI_MONTHLY_OUTPUT_TOKENS',
  tenantDailyOutputTokens: 'COINK_AI_TENANT_DAILY_OUTPUT_TOKENS', tenantMonthlyOutputTokens: 'COINK_AI_TENANT_MONTHLY_OUTPUT_TOKENS',
};
export function modelCapacityLimits(environment = process.env): ModelCapacityLimits {
  const limits = { ...DEFAULT_MODEL_CAPACITY };
  for (const [field, variable] of Object.entries(envFields)) {
    const raw = environment[variable!]; if (raw === undefined) continue;
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1 || Number(raw) > 1_000_000_000)
      throw new RuntimeError(503, 'model_governance_unavailable', '模型容量配置无效，未发送外部请求。');
    (limits as Record<string, number>)[field] = Number(raw);
  }
  // The operator may lower production limits, but cannot create unbounded queues.
  if (limits.maxInputBytes>DEFAULT_MODEL_CAPACITY.maxInputBytes || limits.globalConcurrent > 32 || limits.tenantConcurrent > limits.globalConcurrent || limits.globalQueued > 256 || limits.tenantQueued > limits.globalQueued || limits.queueTimeoutMs > 60000)
    throw new RuntimeError(503, 'model_governance_unavailable', '模型容量配置超出支持范围，未发送外部请求。');
  return limits;
}
const nonnegative = z.number().int().nonnegative().safe();
const counterSchema = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), month: z.string().regex(/^\d{4}-\d{2}$/), dailyCalls: nonnegative, monthlyCalls: nonnegative, dailyOutputTokens: nonnegative, monthlyOutputTokens: nonnegative }).strict();
type Counter = z.infer<typeof counterSchema>;
const usageSchema = z.object({ inputTokens: nonnegative.nullable(), outputTokens: nonnegative.nullable(), totalTokens: nonnegative.nullable(), source: z.enum(['provider-reported', 'unavailable']) }).strict();
const receiptSchema = z.object({ id: z.string().uuid(), runId: z.string().uuid(), tenant: z.string().regex(/^[a-f0-9]{64}$/), operation: z.enum(['analysis','report','strategy','connection-test','memory-candidates']), protocol: z.enum(['responses','chat-completions']), startedAt: nonnegative, finishedAt: nonnegative.optional(), queueMs: nonnegative, durationMs: nonnegative, inputBytes: nonnegative, maxOutputTokens: nonnegative, outcome: z.enum(['started','completed','http-error','invalid-response','cancelled-unknown','timeout-unknown','network-unknown']), httpStatus: z.number().int().min(100).max(599).optional(), usage: usageSchema }).strict();
const stateSchema = z.object({ version: z.literal(1), site: counterSchema, tenants: z.record(z.string().regex(/^[a-f0-9]{64}$/),counterSchema), receipts: z.array(receiptSchema.extend({studyRole:z.string().max(20).optional(),studyModel:z.string().max(200).optional()})).max(500) }).strict();
export const modelGovernanceStateSchema = stateSchema;
const savedReceipt=stateSchema.shape.receipts.element;
export const receiptHistorySchema=receiptHistory('model-usage.json',savedReceipt).schema;
type State = z.infer<typeof stateSchema>;
const unavailableUsage = (): ModelTokenUsage => ({ inputTokens: null, outputTokens: null, totalTokens: null, source: 'unavailable' });
const abortAdmissionError = (signal?: AbortSignal) => signal?.reason?.name === 'TimeoutError'
  ? new RuntimeError(504,'model_request_timeout','模型等待达到时长上限，未发送新的外部调用。')
  : new RuntimeError(499,'model_request_cancelled','模型请求已停止，未发送新的外部调用。');
export function completeTokenUsage(u: ModelTokenUsage) {
  if (u.source!=='provider-reported' || u.inputTokens===null || u.outputTokens===null) return false;
  const sum=u.inputTokens+u.outputTokens;
  return Number.isSafeInteger(sum) && sum>0 && (u.totalTokens===null || u.totalTokens===sum);
}
export function modelTokenUsage(payload: unknown, protocol: 'responses' | 'chat-completions'): ModelTokenUsage {
  if (!payload || typeof payload !== 'object') return unavailableUsage();
  const usage = (payload as {usage?: unknown}).usage; if (!usage || typeof usage !== 'object') return unavailableUsage();
  const number = (key: string) => { const value = (usage as Record<string,unknown>)[key]; return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null; };
  const inputTokens=number(protocol==='responses'?'input_tokens':'prompt_tokens'), outputTokens=number(protocol==='responses'?'output_tokens':'completion_tokens'), sum=inputTokens!==null&&outputTokens!==null?inputTokens+outputTokens:null;
  const reported=number('total_tokens');
  if (reported===null && (usage as Record<string,unknown>).total_tokens!=null) return unavailableUsage();
  const totalTokens=reported??(Number.isSafeInteger(sum)?sum:null);
  const result:ModelTokenUsage=inputTokens === null && outputTokens === null && totalTokens === null ? unavailableUsage() : { inputTokens, outputTokens, totalTokens, source: 'provider-reported' };
  const detail=(usage as {prompt_tokens_details?:{cached_tokens?:number};input_tokens_details?:{cached_tokens?:number}});
  const cached=detail.prompt_tokens_details?.cached_tokens??detail.input_tokens_details?.cached_tokens??number('prompt_cache_hit_tokens');
  if(cached!=null&&Number.isSafeInteger(cached)&&cached>=0&&inputTokens!=null&&cached<=inputTokens)cacheHits.set(result,cached);
  const written=number('cache_creation_input_tokens')??number('cache_write_tokens');if(written!=null)cacheWrites.set(result,written);
  return result;
}
const cacheWrites=new WeakMap<ModelTokenUsage,number>();
const cacheHits=new WeakMap<ModelTokenUsage,number>();
const emptyCounter = (now: number): Counter => ({ day: new Date(now).toISOString().slice(0,10), month: new Date(now).toISOString().slice(0,7), dailyCalls:0,monthlyCalls:0,dailyOutputTokens:0,monthlyOutputTokens:0 });
function refreshCounter(saved: Counter, at: number): Counter {
  const next=emptyCounter(at);return {...next,...(saved.month===next.month?{monthlyCalls:saved.monthlyCalls,monthlyOutputTokens:saved.monthlyOutputTokens}:{}),...(saved.day===next.day?{dailyCalls:saved.dailyCalls,dailyOutputTokens:saved.dailyOutputTokens}:{})};
}
type Pending = { tenant: string; queuedAt: number; resolve: (release: () => void) => void; reject: (error: unknown) => void; signal?: AbortSignal; timer: ReturnType<typeof setTimeout>; abort: () => void };
export type ModelCallLease = { receipt: ModelCallReceipt; signal?: AbortSignal; finish: (outcome: ModelCallOutcome, usage?: ModelTokenUsage, httpStatus?: number) => void };

/** One process/fixed Durable Object owns concurrency. Counters survive its restart.
 * Multiple Node processes or multiple DO IDs require an external shared coordinator;
 * a JSON file is not an inter-process lock. No currency conversion or user charging. */
export function createModelGovernance(options: { path?: string; limits?: Partial<ModelCapacityLimits>; now?: () => number; enabled?: () => boolean } = {}) {
  const path=options.path??resolve(process.env.DATA_DIR??'data','model-usage.json'), limits={...modelCapacityLimits(),...options.limits};
  const now=options.now??Date.now, enabled=options.enabled??(()=>process.env.COINK_AI_ENABLED!=='0');
  let state: State | undefined, active=0, lastTenant='';const activeByTenant=new Map<string,number>(), queue: Pending[]=[];
  const checkEnabled=()=>{if(!enabled())throw new RuntimeError(503,'model_paused','Coink AI 已暂停新模型调用；历史记录与普通取数仍可使用。');};
  const history=receiptHistory(path,savedReceipt), activeReceipts=new Set<string>();
  const read=()=>{
    if(state)return state;
    try { const raw=readFileSync(path,'utf8');if(raw.length>8*1024*1024)throw Error();const saved=stateSchema.parse(JSON.parse(raw));if(Object.keys(saved.tenants).length>limits.maxTenants)throw Error();
      history.restore(saved.receipts,limits.retainedReceipts);state=saved; }
    catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')state={version:1,site:emptyCounter(now()),tenants:{},receipts:[]};else throw new RuntimeError(503,'model_governance_unavailable','模型用量记录不可读，已暂停外部调用；未覆盖原记录。');}
    return state;
  };
  const persist=()=>{
    const data=read();
    function write(target:string,raw:string) {
      if (raw.length>8*1024*1024) throw Error();
      const temp=target+'.'+process.pid+'.tmp';
      try {writeFileSync(temp,raw,{encoding:'utf8',mode:0o600,flush:true});renameSync(temp,target);}
      catch(error){try{rmSync(temp,{force:true})}catch{}throw error;}
    }
    try {
      mkdirSync(dirname(path),{recursive:true});
      const receipts=history.seal(data.receipts,activeReceipts,write);
      write(path,JSON.stringify({...data,receipts}));
    }
    catch { state=undefined;throw new RuntimeError(503,'model_governance_unavailable','模型用量记录保存失败，已暂停后续外部调用；已发出的调用结果及用量可能需要核对。'); }
  };
  function releaseUnsent(id:string,owner:string){
    const data=read(),index=data.receipts.findIndex(r=>r.id===id && r.tenant===tenantKey(owner) && r.outcome==='started');
    if(index<0)return;
    const [r]=data.receipts.splice(index,1), period=emptyCounter(r.startedAt);
    for(const counter of [data.site,data.tenants[r.tenant]]){
      if(!counter)continue;
      if(counter.day===period.day){counter.dailyCalls--;counter.dailyOutputTokens-=r.maxOutputTokens;}
      if(counter.month===period.month){counter.monthlyCalls--;counter.monthlyOutputTokens-=r.maxOutputTokens;}
      if(Math.min(counter.dailyCalls,counter.monthlyCalls,counter.dailyOutputTokens,counter.monthlyOutputTokens)<0){state=undefined;throw Error('Invalid reserved model counters');}
    }
    persist();
  }
  const reserve=(key:string,tokens:number,personal:boolean,custom?:{daily:number;monthly:number})=>{
    const data=read(), at=now();data.site=refreshCounter(data.site,at);
    for(const [id,counter]of Object.entries(data.tenants))if(counter.month!==data.site.month)delete data.tenants[id];
    if(!data.tenants[key]&&Object.keys(data.tenants).length>=limits.maxTenants)throw new RuntimeError(503,'model_governance_unavailable','当前模型账户容量已满，请联系维护者；未发送外部请求。');
    const own=refreshCounter(data.tenants[key]??emptyCounter(at),at),site=personal?refreshCounter(data.tenants[tenantKey('byok:aggregate')]??emptyCounter(at),at):data.site;
    if(site.dailyCalls>=limits.dailyCalls||site.monthlyCalls>=limits.monthlyCalls||own.dailyCalls>=(custom?.daily??limits.tenantDailyCalls)||own.monthlyCalls>=(custom?.monthly??limits.tenantMonthlyCalls)||site.dailyOutputTokens+tokens>limits.dailyOutputTokens||site.monthlyOutputTokens+tokens>limits.monthlyOutputTokens||own.dailyOutputTokens+tokens>limits.tenantDailyOutputTokens||own.monthlyOutputTokens+tokens>limits.tenantMonthlyOutputTokens)
      throw new RuntimeError(429,'model_budget_exhausted','已达到模型调用或输出预算，本轮未发送外部请求。个人剩余输出额度：'+Math.max(0,limits.tenantDailyOutputTokens-own.dailyOutputTokens)+'，本次申请：'+tokens+'。',60);
    for(const counter of [site,own]){counter.dailyCalls++;counter.monthlyCalls++;counter.dailyOutputTokens+=tokens;counter.monthlyOutputTokens+=tokens;}data.tenants[key]=own;if(personal)data.tenants[tenantKey('byok:aggregate')]=site;
  };
  // Admission always reserves the request maximum. Reconcile newly completed
  // requests once, never reopening ambiguous or legacy reservations.
  const settle=(key:string,personal:boolean,r:ModelCallReceipt)=>{
    const u=r.usage;
    if(r.outcome!=='completed'||!completeTokenUsage(u)||u.outputTokens===null||u.outputTokens>=r.maxOutputTokens)return;
    const unused=r.maxOutputTokens-u.outputTokens,period=emptyCounter(r.startedAt),data=read();
    for(const counter of [data.tenants[key],personal?data.tenants[tenantKey('byok:aggregate')]:data.site]){
      if(!counter)continue;
      if(period.day===counter.day&&counter.dailyOutputTokens>=unused)counter.dailyOutputTokens-=unused;
      if(period.month===counter.month&&counter.monthlyOutputTokens>=unused)counter.monthlyOutputTokens-=unused;
    }
  };
  const releaseFor=(key:string)=>{active++;lastTenant=key;activeByTenant.set(key,(activeByTenant.get(key)??0)+1);let released=false;return()=>{if(released)return;released=true;active--;const n=(activeByTenant.get(key)??1)-1;if(n)activeByTenant.set(key,n);else activeByTenant.delete(key);drain();};};
  const remove=(item:Pending)=>{const i=queue.indexOf(item);if(i>=0)queue.splice(i,1);clearTimeout(item.timer);item.signal?.removeEventListener('abort',item.abort);};
  const drain=()=>{
    while(active<limits.globalConcurrent&&queue.length){
      const eligible=queue.filter(item=>(activeByTenant.get(item.tenant)??0)<limits.tenantConcurrent);
      if(!eligible.length)return;const item=eligible.find(candidate=>candidate.tenant!==lastTenant)??eligible[0];remove(item);
      try{checkEnabled();if(item.signal?.aborted)throw abortAdmissionError(item.signal);lastTenant=item.tenant;item.resolve(releaseFor(item.tenant));}catch(error){item.reject(error);}
    }
  };
  const acquire=async(key:string,signal?:AbortSignal)=>{
    checkEnabled();if(signal?.aborted)throw abortAdmissionError(signal);
    if(!queue.length&&active<limits.globalConcurrent&&(activeByTenant.get(key)??0)<limits.tenantConcurrent)return releaseFor(key);
    if(queue.length>=limits.globalQueued||queue.filter(item=>item.tenant===key).length>=limits.tenantQueued)throw new RuntimeError(429,'model_busy','当前模型任务或等待队列已满，请稍后重试；本轮未发送外部请求。',Math.max(1,Math.ceil(limits.queueTimeoutMs/1000)));
    return new Promise<()=>void>((resolve,reject)=>{
      const item:Pending={tenant:key,queuedAt:now(),resolve,reject,signal,timer:undefined!,abort:()=>{remove(item);reject(abortAdmissionError(signal));drain();}};
      item.timer=setTimeout(()=>{remove(item);reject(new RuntimeError(429,'model_queue_timeout','模型等待已超时，未发送外部请求；请稍后新建请求。',1));drain();},limits.queueTimeoutMs);
      signal?.addEventListener('abort',item.abort,{once:true});queue.push(item);drain();
    });
  };
  return {
    // Only an exact, fully-reported personal ledger for this UTC day can
    // release a previously over-reserved amount. Do not touch call counts.
    reconcilePersonal(id:string,rows:ReadonlyArray<Record<string,unknown>>){
      if(!rows.length||rows.length>limits.retainedReceipts||active>0)return;
      const data=read(),period=emptyCounter(now()),owner=tenantKey(id);
      const own=data.tenants[tenantKey('byok:'+owner)],pool=data.tenants[tenantKey('byok:aggregate')];
      if(!own||own.day!==period.day||own.month!==period.month||own.dailyCalls!==rows.length)return;
      const byId=new Map(data.receipts.map(r=>[r.id,r])),seen=new Set<string>();let used=0;
      for(const item of rows){
        const stamp=Number(item.stamp),rowId=String(item.id),r=byId.get(rowId);
        if(!rowId||seen.has(rowId)||!Number.isSafeInteger(stamp)||emptyCounter(stamp).day!==period.day)return;
        seen.add(rowId);
        const i=Number(item.inputs),o=Number(item.outputs),t=Number(item.tokens);
        if(r&&(r.tenant!==owner||r.startedAt!==stamp))return;
        if(item.outcome==='completed'&&Number.isSafeInteger(i)&&i>0&&Number.isSafeInteger(o)&&o>0&&i+o===t&&(!r||r.outcome==='completed'&&r.usage.inputTokens===i&&r.usage.outputTokens===o&&r.maxOutputTokens>=o))used+=o;
        else if(r)used+=r.maxOutputTokens;
        else return;
      }
      const delta=own.dailyOutputTokens-used;
      if(delta<=0||own.monthlyOutputTokens<own.dailyOutputTokens)return;
      // Legacy site aggregates may have a different epoch. Do not apply a
      // tenant adjustment to a pool that lacks matching reservations.
      if(pool&&pool.day===period.day&&pool.month===period.month&&pool.dailyCalls===own.dailyCalls&&pool.dailyOutputTokens===own.dailyOutputTokens&&pool.monthlyOutputTokens>=own.dailyOutputTokens){
        pool.dailyOutputTokens-=delta;pool.monthlyOutputTokens-=delta;
      }
      own.dailyOutputTokens-=delta;own.monthlyOutputTokens-=delta;
      persist();
    },
    remainingOutput(key:string,personal:boolean){
      const data=read(),at=now();
      const own=refreshCounter(data.tenants[personal?tenantKey('byok:'+key):key]??emptyCounter(at),at);
      const site=refreshCounter(personal?data.tenants[tenantKey('byok:aggregate')]??emptyCounter(at):data.site,at);
      return Math.max(0,Math.min(limits.dailyOutputTokens-site.dailyOutputTokens,limits.monthlyOutputTokens-site.monthlyOutputTokens,limits.tenantDailyOutputTokens-own.dailyOutputTokens,limits.tenantMonthlyOutputTokens-own.monthlyOutputTokens));
    },
    releaseUnsent,limits,agentCallCap:options.limits?.maxRunCalls??13,
    async call<T>(input:{runId:string;tenant:string;operation:ModelOperation;protocol:'responses'|'chat-completions';inputBytes:number;maxOutputTokens:number;signal?:AbortSignal;deadline?:number},action:(lease:ModelCallLease)=>Promise<T>):Promise<T>{
      const queuedAt=now();if(input.inputBytes>limits.maxInputBytes)throw new RuntimeError(413,'model_context_limit','模型请求正文超过容量上限，未截断内容或发送外部请求；请精简附件或问题。');
      const release=await acquire(input.tenant,input.signal);let receipt:ModelCallReceipt|undefined;
      try{
        // Admission can wait in a queue; never renew the original business-run deadline.
        if(input.deadline!==undefined&&Date.now()>=input.deadline)throw new RuntimeError(429,'model_run_budget','本轮模型等待已达到原始时长上限，未启动新的外部调用；请新建请求。');
        checkEnabled();if(input.signal?.aborted)throw abortAdmissionError(input.signal);const ctx=currentRouting(),route=chosenRoute(activeStudyRole()?.id);
        if(ctx&&tenantKey(ctx.userId)!==input.tenant)throw new RuntimeError(409,'model_request_cancelled','模型账户已切换。');
        const meterKey=route?.personal?tenantKey('byok:'+input.tenant):input.tenant;
        const quotas=ctx?.limits();
        reserve(meterKey,input.maxOutputTokens,!!route?.personal,route?.personal?undefined:quotas);
        receipt={id:randomUUID(),runId:input.runId,tenant:input.tenant,operation:input.operation,protocol:input.protocol,startedAt:now(),queueMs:Math.max(0,Math.floor(now()-queuedAt)),durationMs:0,inputBytes:input.inputBytes,maxOutputTokens:input.maxOutputTokens,outcome:'started',usage:unavailableUsage()};
        const role=activeStudyRole();if(role){receipt.studyRole=role.role;receipt.studyModel=role.model;}
        if(ctx&&route){
          try{ctx.start(receipt,route);}catch(e){state=undefined;throw e;}
        }
        activeReceipts.add(receipt.id);
        try {
          const data=read();data.receipts.unshift(receipt);data.receipts.length=Math.min(data.receipts.length,limits.retainedReceipts);persist();
          ctx?.dispatch?.(receipt);
        } catch(error) {
          ctx?.cancelPrepared?.(receipt,()=>releaseUnsent(receipt!.id,ctx.userId));
          throw error;
        }
        const lease:ModelCallLease={receipt,signal:input.signal,finish:(outcome,usage,httpStatus)=>{receipt!.outcome=outcome;if(usage)receipt!.usage=usage;if(httpStatus!==undefined)receipt!.httpStatus=httpStatus;}};
        try {const value=await action(lease);if(receipt.outcome==='started')receipt.outcome='completed';return value;}
        catch(error){if(receipt.outcome==='started')receipt.outcome=input.signal?.aborted?(input.signal.reason?.name==='TimeoutError'?'timeout-unknown':'cancelled-unknown'):'network-unknown';throw error;}
        finally{receipt.finishedAt=now();receipt.durationMs=Math.max(0,Math.floor(receipt.finishedAt-receipt.startedAt));try{
          // A concurrent writer may have invalidated the cached state while we awaited the provider.
          const rows=read().receipts,index=rows.findIndex(r=>r.id===receipt!.id);
          if(index!==-1)rows[index]=receipt;
          settle(meterKey,!!route?.personal,receipt);persist();
        }finally{ctx?.finish(receipt,cacheHits.get(receipt.usage),cacheWrites.get(receipt.usage));}}
      }finally{if(receipt)activeReceipts.delete(receipt.id);release();}
    },
    snapshot(key=tenant()){
      const data=read(),at=now(),own=refreshCounter(data.tenants[key]??emptyCounter(at),at);
      return {scope:'single-process-or-fixed-durable-object' as const,limits:{...limits},enabled:enabled(),active,queued:queue.length,tenantActive:activeByTenant.get(key)??0,tenantQueued:queue.filter(item=>item.tenant===key).length,site:refreshCounter(data.site,at),tenant:own,receipts:data.receipts.filter(item=>item.tenant===key).map(({tenant:_tenant,...item})=>structuredClone(item)),budgetMeaning:'UTC calendar calls and output tokens. Completed calls with verified totals release unused output reservations. No currency price, credits charge or refund. Unknown/failed dispatched calls retain their reservation.'};
    },
  };
}

let shared: ReturnType<typeof createModelGovernance> | undefined;
const controller=()=>shared??=createModelGovernance();
export const releaseUndispatchedQuota=(id:string,owner:string)=>controller().releaseUnsent(id,owner);
export const modelCapacitySnapshot=()=>controller().snapshot();
export const reconcilePersonalUsage=(id:string,rows:ReadonlyArray<Record<string,unknown>>)=>controller().reconcilePersonal(id,rows);
export const accountCapacity=(id:string,personal=false)=>controller().snapshot(personal?tenantKey('byok:'+tenantKey(id)):tenantKey(id));
export function withModelRun<T>(operation:ModelOperation,action:()=>T,streamStudy=false,agentCalls?:number,requestId?:string):T{
  if(runs.getStore())return action();
  const duration=streamStudy&&operation==='analysis'?studyRunMs:controller().limits.maxRunMs;
  return runs.run({id:requestId??randomUUID(),operation,calls:0,agentCalls,inputBytes:0,outputTokens:0,deadline:Date.now()+duration},action);
}
// Keep room for the reviewers still to come. The last reviewer can use every
// remaining token, including unused capacity from earlier, completed requests.
export function agentOutputLimit(){return controller().remainingOutput(tenant(),!!chosenRoute(activeStudyRole()?.id)?.personal)}
export function lastAgentCall(){
 const r=runs.getStore();if(!r?.agentCalls)return false;
 const c=controller();return r.calls+1>=Math.min(r.agentCalls,c.agentCallCap)||c.limits.maxRunOutputTokens-r.outputTokens<=4096;
}
export function studyTokenBudget(){
  const study=activeStudyRole(),run=runs.getStore();
  if(!study||!run)throw new Error('Missing study run');
  const left=controller().limits.maxRunOutputTokens-run.outputTokens;
  const reserve={chart:21_000,flow:16_500,news:14_000,challenge:9_000,lead:0};
  const available=left-reserve[study.role];
  if(available<1)throw new RuntimeError(429,'model_run_budget','研究输出额度不足，未发送新的模型请求。');
  // A failed request with unknown usage keeps its entire reservation. Leave
  // space for the user's explicitly selected backup even in that case.
  return study.reserveFallback?Math.max(1,Math.floor(available/2)):available;
}
export async function governedModelCall<T>(input:{protocol:'responses'|'chat-completions';body:string;maxOutputTokens:number;signal?:AbortSignal},action:(lease:ModelCallLease)=>Promise<T>):Promise<T>{
  const governance=controller(),run:Run=runs.getStore()??{id:randomUUID(),operation:'analysis',calls:0,inputBytes:0,outputTokens:0,deadline:Date.now()+governance.limits.maxRunMs};
  const inputBytes=new TextEncoder().encode(input.body).byteLength;
  if(run.calls>=(run.agentCalls?Math.min(run.agentCalls,governance.agentCallCap):governance.limits.maxRunCalls)||run.inputBytes+inputBytes>governance.limits.maxRunInputBytes||run.outputTokens+input.maxOutputTokens>governance.limits.maxRunOutputTokens||Date.now()>=run.deadline)
    throw new RuntimeError(429,'model_run_budget','本轮模型调用已达到回合、正文、输出或时长上限；未启动新的外部调用，未自动续写。');
  run.calls++;run.inputBytes+=inputBytes;run.outputTokens+=input.maxOutputTokens;
  const deadlineSignal=AbortSignal.timeout(Math.max(1,run.deadline-Date.now()));
  const signal=input.signal?AbortSignal.any([input.signal,deadlineSignal]):deadlineSignal;
  const study=activeStudyRole();
  const ceiling=process.env.COINK_STUDY_MAX_CNY?.trim();
  const price=study&&ceiling?studyRates(study.model,study.id):undefined;
  // Reserve conservatively for uncached UTF-8 input, protocol overhead and
  // maximum output. Unknown usage, including a failed primary, stays reserved.
  const inputRate=price?Math.max(price.input,price.cached):0;
  const reserve=price?((inputBytes+512)*inputRate+input.maxOutputTokens*price.output)/1e6:0;
  if(study&&ceiling){
    if(!price||!Number.isFinite(Number(ceiling))||Number(ceiling)<=0||(run.reservedCny??0)+reserve>Number(ceiling))
      throw new RuntimeError(429,'model_run_budget','研究费率未配置或本轮费用预算不足，未发出请求。');
    run.reservedCny=(run.reservedCny??0)+reserve;
  }
  return governance.call({runId:run.id,tenant:tenant(),operation:run.operation,protocol:input.protocol,inputBytes,maxOutputTokens:input.maxOutputTokens,signal,deadline:run.deadline},async lease=>{
    const value=await action(lease);
    // Only share inside this study. Site and tenant reservations stay unchanged.
    // A failed stream, missing usage or inconsistent totals keep the full charge.
    const u=lease.receipt.usage;
    if(study&&lease.receipt.outcome==='completed'&&completeTokenUsage(u)&&
      u.inputTokens!==null&&u.outputTokens!==null&&u.outputTokens<=input.maxOutputTokens){
      run.outputTokens-=input.maxOutputTokens-u.outputTokens;
      if(price)run.reservedCny=Math.max(0,(run.reservedCny??0)-reserve)+(u.inputTokens*inputRate+u.outputTokens*price.output)/1e6;
    }
    return value;
  });
}
