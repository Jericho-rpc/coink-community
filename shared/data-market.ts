import type {PaymentRequirements} from '@x402/core/types';
export const origin402='https://claw402.ai';
export const usdc='0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
export const chain='eip155:8453';
export type Route402={path:string;provider:string;method:string;category:string;description:string;description_en:string;price_usdc:string;allowed_params:string[];required_params:string[];fixed:boolean;enabled:boolean;save:boolean;ai:boolean};
export type Quote402={id:string;url:string;expires:number;requirements:PaymentRequirements;enabled:boolean;ai:boolean;save:boolean};
export function price402(amount:string){return (Number(amount)/1e6).toFixed(6).replace(/0+$/,'').replace(/\.$/,'');}
export function check402(r:PaymentRequirements){return r?.network===chain&&r.scheme==='exact'&&r.asset?.toLowerCase()===usdc&&/^[1-9]\d{0,11}$/.test(r.amount)&&/^0x[\da-fA-F]{40}$/.test(r.payTo)&&!/^0x0+$/.test(r.payTo)&&Number.isSafeInteger(r.maxTimeoutSeconds)&&r.maxTimeoutSeconds>=10&&r.maxTimeoutSeconds<=600&&r.extra?.name==='USD Coin'&&String(r.extra?.version)==='2'&&(!r.extra.assetTransferMethod||r.extra.assetTransferMethod==='eip3009');}
export function dataUrl(path:string,params:Record<string,string>){const url=new URL(path,origin402);if(url.origin!==origin402||url.pathname!==path||!/^\/api\/v1\/coinank\/[\w/-]+$/.test(path))throw Error('Invalid route');for(const k of Object.keys(params).sort())url.searchParams.set(k,params[k]);return url.href;}
export const fields402=['symbol','exchange','baseCoin','endTime','size','interval','productType','exchangeType'] as const;
export const reviewed402=['kline/lists','liquidation/history','funding-rate/hist','orderbook/heatmap','etf/us-btc','etf/us-eth'].map(x=>'/api/v1/coinank/'+x);
