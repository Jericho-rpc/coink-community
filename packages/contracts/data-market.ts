import {routes402} from '../../shared/claw-routes.ts';
import type {PaymentRequirements} from '@x402/core/types';
export const origin402='https://claw402.ai';
export const usdc='0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
export const chain='eip155:8453';
export type Route402={path:string;provider:string;method:string;category:string;description:string;description_en:string;price_usdc:string;allowed_params:string[];required_params:string[];fixed:boolean;enabled:boolean;save:boolean;ai:boolean};
export type Quote402={id:string;url:string;digest?:string;sponsor?:boolean;expires:number;requirements:PaymentRequirements;enabled:boolean;ai:boolean;save:boolean};
export function price402(amount:string){return (Number(amount)/1e6).toFixed(6).replace(/0+$/,'').replace(/\.$/,'');}
export const facilitator='0xa32ccda98ba7529705a059bd2d213da8de10d101';
export const permit2='0x000000000022d473030f116ddee9f6b43ac78ba3';
export const proxy402='0x4020a4f3b7b90cca423b9fabcc0ce57c6c240002';
export const reviewed402=[...routes402].filter(([,s])=>s.method==='GET'&&['coinank','vergex','nofxos'].includes(s.provider)).map(([p])=>p);
export function check402(r:PaymentRequirements){
 if(!r||r.network!==chain||r.asset?.toLowerCase()!==usdc||typeof r.amount!=='string'||!/^[1-9]\d{0,11}$/.test(r.amount)||!/^0x[\da-fA-F]{40}$/.test(r.payTo)||/^0x0+$/.test(r.payTo)||!Number.isSafeInteger(r.maxTimeoutSeconds)||r.maxTimeoutSeconds<10||r.extra?.name!=='USD Coin'||String(r.extra.version)!=='2')return false;
 if(r.scheme==='exact')return r.maxTimeoutSeconds<=600&&(!r.extra.assetTransferMethod||r.extra.assetTransferMethod==='eip3009');
 return r.scheme==='upto'&&r.maxTimeoutSeconds<=660&&r.extra.assetTransferMethod==='permit2'&&String(r.extra.facilitatorAddress).toLowerCase()===facilitator;
}
export function form402(path:string){
 const spec=routes402.get(path);
 if(!spec)return;
 if(spec.scheme==='upto')return {fields:['prompt','max_tokens'],required:['prompt']};
 if(spec.method==='POST'&&spec.provider==='openai'){
  const fields=[path.endsWith('/images')?'prompt':'input'];return {fields,required:fields};
 }
 return spec;
}
export const booleanFields=['precise_x_search','include_team','include_investors','include_investments','heat','influence','followers','recent_joinees','recent_resignations'];
export function request402(path:string,p:Record<string,string>){
 const s=routes402.get(path),form=form402(path),url=new URL(path,origin402);
 if(!s||!form||url.origin!==origin402||url.pathname!==path||url.hash||url.search)throw Error('Invalid route');
 const keys=Object.keys(p).sort();
 if(keys.some(k=>!form.fields.includes(k)||!p[k].trim())||form.required.some(k=>!p[k]?.trim()))throw Error('请检查必填参数 / Check required parameters');
 const invalid=()=>{throw Error('请核对参数格式和取值范围 / Check parameter format and range');};
 const integer=(v:string,min=1,max=Number.MAX_SAFE_INTEGER)=>{
  if(!/^\d+$/.test(v)||!Number.isSafeInteger(+v)||+v<min||+v>max)invalid();return +v;
 };
 if(s.method==='GET'){
  if(p.marketType&&!['core_perp','hip3_perp'].includes(p.marketType))invalid();
  for(const k of keys){if(p[k].length>256||/[\u0000-\u001f\u007f]/.test(p[k]))invalid();url.searchParams.set(k,p[k]);}
  return {url:url.href,body:undefined};
 }
 const body:Record<string,unknown>={};
 if(s.provider==='rootdata'){
  for(const k of keys){const v=p[k];if(v.length>512)invalid();
   if(booleanFields.includes(k)){if(!['true','false'].includes(v))invalid();body[k]=v==='true';}
   else if(['query','contract_address','rank_type','ecosystem_ids','tag_ids'].includes(k))body[k]=v;
   else body[k]=integer(v,k.endsWith('_amount')?0:1,k==='page_size'?100:undefined);
  }
  if(path.endsWith('/project')&&!!p.project_id===!!p.contract_address)invalid();
  if((path.endsWith('/hot-x')||path.endsWith('/job-changes'))&&!Object.values(body).includes(true))invalid();
  if(p.days&&!['1','7'].includes(p.days)||p.type&&!['1','2','3'].includes(p.type)||p.rank_type&&!['heat','influence'].includes(p.rank_type))invalid();
  if((p.ecosystem_ids||p.tag_ids)&&!/^\d+(,\d+)*$/.test(p.ecosystem_ids||p.tag_ids))invalid();
 }else{
  const text=p.prompt??p.input;
  if(new TextEncoder().encode(text).length>(s.scheme==='upto'?32000:p.input?8192:1024))invalid();
  if(s.scheme==='upto'){
   body.messages=[{role:'user',content:text}];body.stream=false;
   body[s.provider==='openai'?'max_completion_tokens':'max_tokens']=p.max_tokens?integer(p.max_tokens,s.min,s.max):s.min;
  }else if(p.input)body.input=text;else body.prompt=text;
 }
 return {url:url.href,body:JSON.stringify(body)};
}
export async function digest402(body:string){
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body));
 return Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('');
}
