import {currentRouting,chosenRoute} from './model-routing.ts';
import {AsyncLocalStorage} from 'node:async_hooks';
import {z} from 'zod';
import {modelId,type StudyEffort,type StudyDelta} from '../shared/market-study.ts';
import type {AnalystRole} from '../shared/desk-review.ts';
import {RuntimeError} from './runtime-error.ts';
import {modelEndpointScope} from '../shared/model-endpoint.ts';
import {coinkEnv} from '../shared/legacy-coink.ts';

// Only the operator defines destinations. Requests may select a name, never a URL or key.
const entry=z.object({id:modelId,model:z.string().trim().min(1).max(160),baseUrl:z.string().url(),keyEnv:z.string().regex(/^COINK_STUDY_KEY_[A-Z0-9_]{1,48}$/)}).strict();
function registry(){
  try{
    const list=z.array(entry).max(24).parse(JSON.parse(process.env.COINK_STUDY_MODELS||'[]'));
    const seen=new Set<string>(),scopes=new Map<string,string>();
    for(const row of list){
      const u=new URL(row.baseUrl);
      const scope=modelEndpointScope(row.baseUrl);
      if(!scope||u.protocol!=='https:'&&!(coinkEnv(process.env,'COINK_EDITION')!=='commercial'&&u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))||seen.has(row.id))throw Error();
      if(scopes.has(row.keyEnv)&&scopes.get(row.keyEnv)!==scope)throw Error();
      scopes.set(row.keyEnv,scope);
      seen.add(row.id);
    }
    return list;
  }catch{throw new RuntimeError(503,'study_models_invalid','研究模型配置无效 / Invalid study model configuration');}
}
// Only opt in for the official endpoint; an OpenAI-compatible gateway may use different controls.
export function supportsStudyEffort({model,baseUrl}:{model:string;baseUrl:string}){
  return /^https:\/\/api\.deepseek\.com(?:\/v1)?(?:\/(?:chat\/completions|responses))?\/?$/i.test(baseUrl)&&
    /^(?:deepseek-flash|deepseek-v4-(?:flash|pro))$/.test(model);
}
type LocalModel={id:string;model:string;baseUrl:string;apiKey:string};
let localModels:()=>LocalModel[]=()=>[];
export function bindLocalModels(read:()=>LocalModel[]){localModels=read}
export function studyModels(){const ctx=currentRouting();if(ctx)return ctx.choices().map(r=>({id:r.id,model:r.model,origin:new URL(r.baseUrl).origin,available:true,effort:supportsStudyEffort(r)}));return localModels().map(({id,model,baseUrl,apiKey})=>({id,model,origin:new URL(baseUrl).origin,available:!!apiKey,effort:supportsStudyEffort({model,baseUrl})})).concat(registry().map(({id,model,baseUrl,keyEnv})=>({id,model,origin:new URL(baseUrl).origin,available:!!process.env[keyEnv]?.trim(),effort:supportsStudyEffort({model,baseUrl})})));}
export type StudyOutput={effort?:StudyEffort;emit?:(delta:StudyDelta)=>void;reserveFallback?:boolean};
const context=new AsyncLocalStorage<{role:AnalystRole;id?:string;model:string}&StudyOutput>();
export const activeStudyRole=()=>context.getStore();
// Operator-supplied yuan per million tokens. Never infer a tariff from a model name.
export function studyRates(model:string,id?:string){
  try{
    const table=JSON.parse(process.env.COINK_STUDY_RATES_CNY||'{}');
    const row=(id&&table['id:'+id])||table[model];
    if(!row)return;
    const {input,output,cached=input}=row;
    if(![input,output,cached].every(n=>Number.isFinite(n)&&n>=0&&n<=1e8))return;
    return {input,output,cached};
  }catch{return;}
}
export function inStudyRole<T>(role:AnalystRole,id:string|undefined,model:string,run:()=>T,output:StudyOutput){return context.run({role,id,model,...output},run);}
export function studyOverride(){
  const id=activeStudyRole()?.id;if(!id)return;
  const route=chosenRoute(id);
  if(route){if(route.model!==activeStudyRole()?.model)throw new RuntimeError(409,'study_model_unavailable','模型已变更，请重新选择。');return {model:route.model,baseUrl:route.baseUrl,provider:'openai-compatible' as const,apiKey:route.key()};}
  const local=localModels().find(m=>m.id===id);
  if(local&&local.apiKey&&local.model===activeStudyRole()?.model)return {provider:'openai-compatible' as const,model:local.model,apiKey:local.apiKey,baseUrl:local.baseUrl};
  const found=registry().find(e=>e.id===id),apiKey=found&&process.env[found.keyEnv]?.trim();
  if(!found||!apiKey||found.model!==activeStudyRole()?.model)throw new RuntimeError(503,'study_model_unavailable','所选角色模型不可用 / Selected model unavailable');
  return {model:found.model,baseUrl:found.baseUrl.replace(/\/+$/,''),provider:'openai-compatible' as const,apiKey};
}

// Operator-only model metadata. Keep the provider's declared window separate from
// usage quotas: the lower of the configured and application output limits wins.
export function studyLimits(model: string, id?: string) {
  const caps = z.object({
    contextWindow: z.number().int().min(8192).max(2_000_000),
    maxOutputTokens: z.number().int().min(256).max(2_000_000).optional(),
    inputLimit: z.number().int().min(2048).max(2_000_000).optional(),
  }).strict();
  try {
    const rows = JSON.parse(process.env.COINK_STUDY_LIMITS || '{}');
    const key = id && Object.hasOwn(rows, 'id:'+id) ? 'id:'+id : model;
    const limits = caps.parse(Object.hasOwn(rows,key) ? rows[key] : {contextWindow:128000});
    const ceiling = Math.min(Math.floor(limits.contextWindow/4),limits.maxOutputTokens??16384);
    return {contextWindow:limits.contextWindow, inputLimit:limits.inputLimit,
      maxOutputTokens:Math.min(8192,ceiling),finalOutputTokens:Math.min(16384,ceiling)};
  } catch {
    throw new RuntimeError(503,'study_limits_invalid','研究模型窗口配置无效 / Invalid study limits');
  }
}
