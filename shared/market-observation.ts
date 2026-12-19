import { z } from 'zod';
import type { Candle, MarketData } from './types.ts';
import { nextCandleTime } from './market-intervals.ts';
import { savedMarketIdentitySchema, savedMarketProvenanceSchema, savedMarketQualitySchema, savedMarketPriceScaleSchema } from './market-metadata.ts';
import { ema } from './indicators.ts';
import { formatMarketEvidenceTime } from './market-time.ts';
import { formatPrice, formatMarketPrice } from './price-format.ts';
import { splitMarketSymbol } from './market-symbol.ts';

const time = z.number().int().positive().max(1e11), price = z.number().finite().positive();
export const marketObservationSchema = z.object({
  schema: z.literal(1), symbol: z.string().min(1), interval: z.enum(['1m','5m','15m','1h','4h','1d','1w','1M']),
  source: z.enum(['binance','okx','bybit','demo']), isDemo: z.boolean(), capturedAt: time,
  market: savedMarketIdentitySchema.optional(), quality: savedMarketQualitySchema.optional(), provenance: savedMarketProvenanceSchema.optional(),
  priceScale: savedMarketPriceScaleSchema.optional(),
  quote: z.object({ price, basis: z.enum(['exchange-ticker','candle-window']), observedAt: time.nullable(), exchangeTime: time.nullable() }).strict(),
  reference: z.object({ price, openAt: time, closed: z.boolean() }).strict(),
  closed: z.object({ bars: z.number().int().nonnegative(), price: price.nullable(), closedAt: time.nullable(), firstAt: time.nullable() }).strict(),
  gaps: z.array(z.object({from:time,to:time,missingBars:z.number().int().positive()}).strict()),
  volume: z.object({ status: z.enum(['known','missing']), bars:z.number().int().nonnegative(), zeroBars:z.number().int().nonnegative(), positiveBars:z.number().int().nonnegative(), missingBars:z.number().int().nonnegative(), vwapAvailable:z.boolean() }).strict(),
}).strict().refine(v => v.isDemo === (v.source === 'demo') && v.closed.bars <= v.volume.bars
  && v.volume.zeroBars + v.volume.positiveBars + v.volume.missingBars === v.volume.bars);
export type MarketObservation = z.infer<typeof marketObservationSchema>;
export type RequestedIndicator = { name:string; kind:'MA'|'EMA'; period:number; sampleBars:number; value:number|null; reason?:string };

/** Only the final contiguous, closed segment can support confirmed structures. */
export function continuousClosedCandles(market: Pick<MarketData,'candles'|'updatedAt'> & {interval: import('./market-intervals.ts').CandleInterval}): Candle[] {
  const bars=market.candles.filter(c=>nextCandleTime(c.time,market.interval)<=market.updatedAt);
  let start=0;
  for(let n=1;n<bars.length;n++) if(bars[n].time!==nextCandleTime(bars[n-1].time,market.interval)) start=n;
  return bars.slice(start);
}
export function observeMarket(market: MarketData): MarketObservation {
  const last=market.candles.at(-1); if(!last) throw new Error('行情没有可观察的K线');
  const closed=continuousClosedCandles(market), end=closed.at(-1), gaps:MarketObservation['gaps']=[];
  for(let n=1;n<market.candles.length;n++) {
    const expected=nextCandleTime(market.candles[n-1].time,market.interval), actual=market.candles[n].time;
    if(actual>expected){ let cursor=expected,to=expected,missingBars=0;while(cursor<actual&&missingBars<100000){missingBars++;to=cursor;cursor=nextCandleTime(cursor,market.interval);}gaps.push({from:expected,to,missingBars}); }
  }
  const known=(c:Candle)=>typeof c.volume==='number'&&Number.isFinite(c.volume)&&c.volume>=0;
  const zeroBars=market.candles.filter(c=>known(c)&&c.volume===0).length, positiveBars=market.candles.filter(c=>known(c)&&c.volume>0).length;
  const missingBars=market.candles.length-zeroBars-positiveBars;
  const exchangeQuote=market.ticker.window==='24h' && market.quality?.ticker.status==='live';
  return {schema:1,symbol:market.symbol,interval:market.interval,source:market.source,isDemo:market.isDemo,capturedAt:market.updatedAt,
    ...(market.market?{market:structuredClone(market.market)}:{}),...(market.quality?{quality:structuredClone(market.quality)}:{}),...(market.provenance?{provenance:structuredClone(market.provenance)}:{}),...(market.priceScale?{priceScale:structuredClone(market.priceScale)}:{}),
    quote:{price:market.ticker.price,basis:exchangeQuote?'exchange-ticker':'candle-window',observedAt:exchangeQuote?market.quality!.ticker.observedAt:market.updatedAt,exchangeTime:exchangeQuote?market.quality!.ticker.exchangeTime:null},
    reference:{price:last.close,openAt:last.time,closed:nextCandleTime(last.time,market.interval)<=market.updatedAt},
    closed:{bars:closed.length,price:end?.close??null,closedAt:end?nextCandleTime(end.time,market.interval):null,firstAt:closed[0]?.time??null},gaps,
    volume:{status:missingBars?'missing':'known',bars:market.candles.length,zeroBars,positiveBars,missingBars,vwapAvailable:closed.length>0&&closed.every(known)&&closed.some(c=>c.volume>0)}};
}
export function requestedMarketIndicators(message:string,market:MarketData):RequestedIndicator[] {
  const bars=continuousClosedCandles(market), values=bars.map(c=>c.close), result:RequestedIndicator[]=[];
  const pattern=/(?:\b(EMA|SMA|MA)\s*\(?\s*(\d{1,5})\s*\)?|(?<![\d.])(\d{1,5})\s*(?:周期|根|日)?\s*(指数移动平均线|指数均线|移动平均线|均线))/gi;
  for(const m of message.matchAll(pattern)) {
    const kind=(m[1]?.toUpperCase()==='EMA'||m[4]?.includes('指数'))?'EMA':'MA',period=Number(m[2]??m[3]),name=kind+period;
    if(result.some(row=>row.name===name))continue;
    const reason=period<2||period>1000?'当前支持2–1000周期均线。':values.length<period?`连续已收盘样本仅${values.length}根，${name}至少需要${period}根；未补造数据。`:undefined;
    const value=reason?null:kind==='EMA'?ema(values,period).at(-1)??null:values.slice(-period).reduce((a,b)=>a+b,0)/period;
    result.push({name,kind,period,sampleBars:values.length,value,...(reason?{reason}:{})});
    if(result.length===12) break;
  }
  return result;
}
export function marketObservationSourceLabel(o:Pick<MarketObservation,'source'|'isDemo'|'provenance'>):string {
  if(o.isDemo)return '演示行情';
  return o.provenance?.verification==='user-provided'
    ? `用户提供的行情快照（来源标签：${o.source.toUpperCase()}，未经服务端核验）`
    : o.source.toUpperCase()+' 公开行情';
}
export function marketObservationMarkdown(o:MarketObservation):string {
  const unit=o.market?.quote??splitMarketSymbol(o.symbol)?.quote??'报价币未记录';
  const fmt=(value:unknown)=>formatMarketPrice(value,o.priceScale)+` ${unit}`, at=formatMarketEvidenceTime;
  return `### 行情观察口径\n${marketObservationSourceLabel(o)} · ${o.market?.unifiedSymbol??o.symbol} · ${o.market?.type==='spot'?'现货':o.market?.type==='perpetual'?'永续':'市场类型未记录'} · ${o.interval}；采集 ${at(o.capturedAt)}。\n`
    + `${o.quote.basis==='exchange-ticker'?'交易所报价':'K线窗口参考价'} ${fmt(o.quote.price)}（${o.quote.exchangeTime?at(o.quote.exchangeTime):'交易所成交时刻未知'}）；末根K线参考价 ${fmt(o.reference.price)}，${o.reference.closed?'已收盘':'尚未收盘，不能作为收盘确认'}。\n`
    + `结构与分析指标仅用最近连续 ${o.closed.bars} 根已收盘K线；最近收盘 ${o.closed.price===null?'未知':fmt(o.closed.price)}${o.closed.closedAt?'，收盘于 '+at(o.closed.closedAt):''}。\n`
    + (o.priceScale?`交易所价格步长 ${formatPrice(o.priceScale.tickSize)}；研究参考价保留原值，不据显示格式调整计算或视为可执行订单。\n`:'交易所价格步长未记录；显示保留原值，不据小数位推断下单刻度。\n')
    + (o.gaps.length?`存在 ${o.gaps.reduce((n,g)=>n+g.missingBars,0)} 根采样缺口，未补造K线，结构不跨缺口。\n`:'')
    + (o.volume.status==='missing'?'成交量有缺失，量价与VWAP依据不可用。':`已知零成交量 ${o.volume.zeroBars}/${o.volume.bars} 根；${o.volume.vwapAvailable?'VWAP仅描述连续已收盘窗口。':'连续已收盘窗口没有正成交量，VWAP无定义。'}`);
}
export function requestedIndicatorsMarkdown(rows:RequestedIndicator[]):string {
  return rows.length?'### 请求的指标\n'+rows.map(row=>`- ${row.name}：${row.value===null?row.reason:formatPrice(row.value)+'（连续已收盘窗口）'}`).join('\n'):'';
}
