import type {StudyActivity,StudyMarket,StudyWindow} from './market-study.ts';

// Quotation does not imply collateral. Do not guess the settlement of a USD contract.
export function instrumentUnits(m:StudyMarket){
  const venue=m.id.split(':')[0];
  const collateral=m.kind==='spot'?'spot':m.id===`deribit:${m.base}-PERPETUAL`?m.base:
    venue==='hyperliquid'?'USDC':m.quote==='USDT'||m.quote==='USDC'?m.quote:'unknown';
  return {pair:`${m.base}/${m.quote}`,kind:m.kind,collateral,price:m.quote,oi:m.base,rate:'%/8h'};
}

export function tradeQuality(window:StudyWindow & {event:boolean},v:StudyActivity){
  const covered=v.bins.reduce((n,b)=>n+b.covered,0);
  const latest=v.bins.findLast(b=>b.covered>0)?.to;
  const lag=latest==null?undefined:window.to-latest;
  const state=!window.event&&!v.online?'offline':v.sampled?'sample':!covered?'missing':
    lag!==undefined&&lag>3000?'stale':covered!==window.to-window.from?'partial':'full';
  return {state,coveredMs:covered,windowMs:window.to-window.from,lastBucketLagMs:lag,
    turnover:v.sampled?v.market.quote:'USD',...instrumentUnits(v.market)} as const;
}
