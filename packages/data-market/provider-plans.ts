import windows from './cryptoquant-windows.json' with {type:'json'};
import type {DataEndpoint} from '../../shared/providers17.ts';

// Billing hints only. Entitlements and limits are enforced by the provider.
// 2026-12-22: https://docs.cryptoquant.com/guides/plans-and-limits.md
// Match the exact version and route; market-indicator is NOT market-data.
export const cqPlans=['Basic','Advanced','Professional','Premium'];
export function resolutions(row:DataEndpoint){
  if(row.source!=='CryptoQuant'||row.method!=='api')return;
  const path='/'+row.version.toLowerCase()+row.path;
  return (windows as Record<string,string[]>)[path];
}
// https://api-cn.doc.coinank.com/ : sidebar and operation descriptions.
// Contract market data and the funding heatmap disagree (title 3 vs body 1).
const sidebar:Record<string,number>={'v17-144':1,'v17-158':2,'v17-159':2,'v17-169':1,'v17-171':1,'v17-208':3};
export function coinLevel(row:DataEndpoint){
  if(row.source!=='CoinAnk'||row.method!=='api'||['v17-148','v17-157'].includes(row.id))return;
  return sidebar[row.id] || Number(/API(?:等级)? *([1-4])/.exec(row.scope)?.[1]) || undefined;
}
// https://sifting.io/pricing : free per market. Do not infer an entitlement for
// other products (e.g. filing analysis, wallets) from a price feed alone.
export function freePlan(row:DataEndpoint){
  if(row.method!=='api')return false;
  if(row.source==='SiftingIO')return /^\/v1\/(?:last\/(?:trade|quote|close|eod)\/|hist\/(?:stocks|forex|commodities|crypto|dex)\/[^/]+\/bars$)/.test(row.path);
  return resolutions(row)?.[0]==='day';
}
export const billing=['x402','api','free','all'] as const;
export type Billing=typeof billing[number];
export function matchesPlan(row:DataEndpoint,method:Billing,tier=''){
  if(method==='free')return freePlan(row);
  if(method==='all')return true;
  if(row.method!==method)return false;
  if(method==='x402'||!tier)return true;
  if(row.source==='CoinAnk')return (coinLevel(row)??Infinity)<=Number(tier);
  const allowed=resolutions(row)?.[cqPlans.indexOf(tier)];
  return !!allowed&&allowed!=='✕'||row.source==='CryptoQuant'&&row.version==='情绪'&&tier==='Premium';
}
export function planLabel(row:DataEndpoint,zh:boolean){
  if(row.source==='CoinAnk'){
    const n=coinLevel(row);
    return n?(zh?'套餐 ':'Plan ')+n+'+':(zh?'需核对':'Check tier');
  }
  if(row.source==='CryptoQuant'){
    if(row.version==='情绪')return 'Premium';
    const index=resolutions(row)?.findIndex(item=>item!=='✕');
    if(index!=null&&index>=0)return index===0?(zh?'免费日线':'Basic · 1D'):cqPlans[index]+'+';
  }
  return freePlan(row)?(zh?'免费可试':'Free tier'):(zh?'核对套餐':'Check plan');
}
