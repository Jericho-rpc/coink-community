import { indicatorsOf } from '../third-party/tradingagents/indicators.ts';
import { continuousClosedCandles } from '../shared/market-observation.ts';
import { nextCandleTime } from '../shared/market-intervals.ts';
import { MAX_CLOCK_LEAD } from '../shared/terminal-feed.ts';
import type { DeskFacts, DeskRequest } from '../shared/desk-review.ts';
import type { MarketData } from '../shared/types.ts';
import type { Story, WireFeed } from '../shared/wire.ts';
import type { WireService } from './wire.ts';
import { RuntimeError } from './runtime-error.ts';

/** The chart supplies actual prints, not precomputed monetary totals or a claimed full minute. */
export function tradeSample({trades, observedMs}: DeskRequest, market: MarketData): DeskFacts['flow'] {
  if (!trades.length) return null;
  const delta: (number|null)[] = Array(6).fill(null), seen=new Set<string>();
  let buy=0, sell=0, last=0;
  for (const row of trades) {
    const age=observedMs-row.time, value=row.price*row.size;
    const bar=market.candles.findLast(b=>b.time*1000<=row.time);
    if (age<0 || age>=60000 || row.time<last || seen.has(row.id) || !Number.isFinite(value) || !value || !bar
      || row.time>=nextCandleTime(bar.time,market.interval)*1000 || row.price>bar.high || row.price<bar.low) return null;
    const index=5-Math.floor(age/10000);
    if(row.side==='buy')buy+=value;else sell+=value;
    delta[index]=(delta[index]??0)+(row.side==='buy'?value:-value);
    last=row.time;seen.add(row.id);
  }
  if(observedMs-last>12000||!Number.isFinite(buy+sell))return null;
  return {count:trades.length,first:trades[0].time,last,buy,sell,delta};
}

export function chartFacts(input:DeskRequest,market:MarketData,now=Date.now()) {
  const bars=continuousClosedCandles(market), last=bars.at(-1), forming=market.candles.at(-1);
  if(!market.market||market.market.id!==input.marketId||market.isDemo||market.market.quote!=='USDT'||market.market.exchange!==market.source
    ||Math.min(Math.floor(input.observedMs/1000),market.provenance?.fetchedAt??Infinity)!==market.updatedAt
    ||input.observedMs>now+MAX_CLOCK_LEAD||now-input.observedMs>=12000
    ||!forming||forming.time>market.updatedAt||nextCandleTime(forming.time,market.interval)*1000<=input.observedMs)
    throw new RuntimeError(400,'desk_snapshot_mismatch',input.language==='zh'?'当前交易所或行情时点已变化，请刷新后研判。':'Market or timestamp changed. Refresh before reviewing.');
  if(!last||bars.length<20||nextCandleTime(last.time,market.interval)!==forming.time)
    throw new RuntimeError(400,'desk_short_series',input.language==='zh'?'研判需要最近连续 20 根已收盘 K 线。':'Review needs the last 20 consecutive closed bars.');
  const {columns}=indicatorsOf({dates:bars.map(b=>new Date(b.time*1000).toISOString()),closes:bars.map(b=>b.close),
    highs:bars.map(b=>b.high),lows:bars.map(b=>b.low)},[{name:'ema'},{name:'rsi'},{name:'macd'},{name:'atr'},{name:'adx'}],bars.length-20);
  const read=(k:string)=>{const n=columns[k]?.at(-1);return n!=null&&Number.isFinite(n)?n:null;};
  const recent=bars.slice(-20), avg=bars.slice(-21,-1).reduce((v,b)=>v+b.volume,0)/20;
  const volumeRatio=bars.length>20&&avg>0&&Number.isFinite(avg)&&Number.isFinite(last.volume/avg)?last.volume/avg:null;
  return {price:forming.close,closed:bars.length,close:last.close,previous:bars.at(-2)!.close,
    high:Math.max(...recent.map(b=>b.high)),low:Math.min(...recent.map(b=>b.low)),
    ema:read('ema_20'),rsi:read('rsi_14'),macd:read('macd_histogram_12_26_9'),atr:read('atr_14'),adx:read('adx_14'),volumeRatio,
    flow:tradeSample(input,market)};
}

const macro=/美联储|联邦基金利率|议息|非农|降息|加息|通胀|美国国债|美元指数|欧央行|日本央行|\b(?:fomc|fed|cpi|ppi|pce|nfp|ecb|boj|dxy|inflation|interest rates?|treasury yields?|nonfarm payrolls)\b/i;
export function scopeOf(row:Story,asset:string) {
  const symbols=row.symbols.map(v=>v.toUpperCase().replace(/^\$/,'').split(/[\/:_-]/)[0]);
  const title=row.title+' '+(row.en??'');
  if(symbols.includes(asset)||symbols.includes(asset+'USDT')||title.toUpperCase().split(/[^A-Z0-9]+/).includes(asset)&&asset.length>=3
    ||asset==='BTC'&&/比特币|\bbitcoin\b/i.test(title)||asset==='ETH'&&/以太坊|\bethereum\b/i.test(title))return 'asset';
  if(macro.test(title)) return 'macro';
}
export async function publicContext(wire:Pick<WireService,'list'>,asset:string,request:DeskRequest) {
  const sources:WireFeed[]=['latest','important','equation'];
  const responses=await Promise.allSettled(sources.map(feed=>wire.list(feed)));
  const feeds:DeskFacts['feeds']={latest:'unavailable',important:'unavailable',equation:'unavailable'};
  const matched=new Map<string,DeskFacts['stories'][number]>();
  for(const [i,result] of responses.entries()) {
    if(result.status==='rejected')continue;
    feeds[sources[i]]=result.value.stale?'stale':'ok';
    if(result.value.stale)continue;
    for(const row of result.value.data){
      if(row.time>request.observedMs||row.time<request.observedMs-86400000)continue;
      const scope=scopeOf(row,asset);if(!scope||(matched.get(row.key)?.time??0)>=row.time)continue;
      const en=request.language==='en';
      matched.set(row.key,{key:row.key,scope,source:row.source,time:row.time,title:((en&&row.en)||row.title).slice(0,240),
        summary:((en&&row.summaryEn)||row.summary).slice(0,300)});
    }
  }
  const all=[...matched.values()].sort((a,b)=>b.time-a.time);
  // Preserve both types of context on a busy tape; never fill spare slots with unrelated headlines.
  const stories=all.slice(0,5);
  for(const scope of ['asset','macro']) {
    const first=all.find(r=>r.scope===scope);
    if(first&&!stories.includes(first))stories[4]=first;
  }
  return {feeds,stories};
}
