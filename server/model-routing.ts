import {AsyncLocalStorage} from 'node:async_hooks';
import type {ModelCallReceipt} from './model-governance.ts';
import type {StudyEffort} from '../shared/market-study.ts';
import {RuntimeError} from './runtime-error.ts';

export type ModelRoute={price?:{input:number;cached:number;output:number}|null;id:string;model:string;baseUrl:string;key:()=>string;effort?:StudyEffort;personal:boolean};
export type ModelRouting={
  userId:string;
  selected:()=>ModelRoute;
  choices:()=>ModelRoute[];
  limits:()=>{daily:number;monthly:number};
  start:(receipt:ModelCallReceipt,route:ModelRoute)=>void;
  // Only a prepared hold is reversible. Once dispatched, failures need reconciliation.
  dispatch?:(receipt:ModelCallReceipt)=>void;
  cancelPrepared?:(receipt:ModelCallReceipt,releaseQuota:()=>void)=>void;
  finish:(receipt:ModelCallReceipt,cached?:number,written?:number)=>void;
};
const routing=new AsyncLocalStorage<ModelRouting>();
export const withRouting=<T>(context:ModelRouting,action:()=>T)=>routing.run(context,action);
export const currentRouting=()=>routing.getStore();
export function chosenRoute(id?:string){
  const ctx=currentRouting();if(!ctx)return;
  if(!id)return ctx.selected();
  const route=ctx.choices().find(r=>r.id===id);
  if(!route)throw new RuntimeError(409,'study_model_unavailable','所选模型已停用或当前模式不允许使用，请重新选择。');
  return route;
}
