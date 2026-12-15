// Adapt the four additional public feeds to the existing recorder. The seven
// families the engine already knows never enter this list or start another SDK.
import { Buffer } from 'buffer/index.js';
import { BookConnector } from '../../shared/connector.ts';
import type { BrowserVenue } from '../../shared/venues.ts';
import type { Coin } from '../../shared/coins.ts';
import { venuesWithData } from '@/lib/config/instruments';
import type { BaseExchangeAdapter } from '@/lib/adapters/base';
import { GateFuturesAdapter, GateSpotAdapter } from '@/lib/adapters/gate';
import { HtxFuturesAdapter, HtxSpotAdapter } from '@/lib/adapters/htx';
import { KucoinFuturesAdapter, KucoinSpotAdapter } from '@/lib/adapters/kucoin';
import { KrakenFuturesAdapter, KrakenSpotAdapter } from '@/lib/adapters/kraken';
import type { DerivativesSnapshot, NormalizedLiquidation, NormalizedOrderBook, NormalizedTrade, VenueConnection } from '@/lib/types/market';
import {VenueTracker,venueSummary} from '@/lib/engine/venues';
import type {Venue} from '@/lib/types/market';
import type {EngineMarket} from '../../shared/engine.ts';
import type {TradeCoverage} from '../../shared/coverage.ts';
import type {TradeEvent} from '../../shared/connector.ts';
import {currentTrade,type VenueComparison} from '../../../../../shared/terminal-feed.ts';

// Only aggregate identical contract types and quote currencies. The upstream
// tracker uses exchange timestamps and rejects weak lead/lag correlations.
export class MarketComparison {
  private tracker=new VenueTracker();
  private venues=new Map<string,{source:string;venue:Venue;kind:'spot'|'perpetual';quote:string;since?:number;last?:{at:number;received:number}}>();
  constructor(markets:EngineMarket[],ids:string[]){
    this.select(markets.filter(m=>ids.includes(m.instrumentId)));
  }
  select(markets:EngineMarket[]){
    for(const [id,item] of this.venues)if(!markets.some(m=>m.instrumentId===id)){
      this.tracker.disconnect(item.venue);this.venues.delete(id);
    }
    for(const m of markets){
      const kind=m.marketType;
      if(this.venues.has(m.instrumentId)||(kind!=='spot'&&kind!=='perpetual'))continue;
      const name=m.venue.replace(/spot$/,'').replace(/^gateio$/,'gate');
      const key=name==='hyperliquid'||name==='deribit'?name:name+(kind==='spot'?'-spot':'-futures');
      const venue=venuesWithData(m.base+m.quote,kind).find(v=>v===key);
      if(venue)this.venues.set(m.instrumentId,{source:m.venue,venue,kind,quote:m.quote});
    }
  }
  trade(t:TradeEvent){
    const item=this.venues.get(t.instrumentId);if(!item)return;
    const received=Date.now();
    if(!currentTrade(t.t,received,received)||!positive(t.price)||!positive(t.amount))return;
    item.since??=received;
    if(!item.last||t.t>=item.last.at)item.last={at:t.t,received};
    this.tracker.onTrade({venue:item.venue,marketType:item.kind,symbol:t.instrumentId,id:t.tradeId,price:t.price,quantity:t.amount,
      timestamp:t.t,localTimestamp:received,side:t.side,quoteVolume:t.notionalUsd});
  }
  disconnectMissing(online:ReadonlySet<string>){
    for(const item of this.venues.values())if(!online.has(item.source)){
      item.last=undefined;item.since=undefined;this.tracker.disconnect(item.venue);
    }
  }
  snapshot(now:number,online?:ReadonlySet<string>,ids?:string[],coverage?:TradeCoverage):VenueComparison[]{
    const seconds=new Map<Venue,number>();
    // Use the same completed buckets for all venues, allowing one second for the recorder's last pass.
    const end=Math.floor((now-1000)/250)*250;
    const series=this.tracker.snapshot(), groups=new Map<string,{buckets:typeof series;missing:NonNullable<VenueComparison['missing']>}>();
    for(const [id,{source,venue,kind,quote,last,since}] of this.venues){
      if(ids&&!ids.includes(id))continue;
      const key=kind+':'+quote;
      const group:NonNullable<ReturnType<typeof groups.get>>=groups.get(key)??{buckets:{},missing:[]};
      const offline=!!online&&!online.has(source);
      if(!offline&&last&&currentTrade(last.at,last.received,now)){
        const start=Math.max(since??end,coverage?.openFrom(id)??end);
        seconds.set(venue,(coverage?.openTo(id)??0)>=end?Math.max(0,Math.min(60,Math.floor((end-start)/1000))):0);
        group.buckets[venue]=series[venue];
      }
      else group.missing.push({venue,offline});
      groups.set(key,group);
    }
    return [...groups].map(([key,{buckets,missing}])=>{
      const [kind,quote]=key.split(':');
      const complete:typeof series={};
      for(const [venue,secs] of seconds)if(secs===60&&buckets[venue])complete[venue]=buckets[venue]!.filter(b=>b.time<end&&b.time>=end-60000);
      const ranked=venueSummary(complete,end).stats;
      const quotes=venueSummary(buckets,now).stats;
      const stats=quotes.map(q=>{
        const full=ranked.find(s=>s.venue===q.venue);
        return {...q,...full,last:q.last,premiumBps:q.premiumBps,coveredSeconds:full?60:Math.min(59,seconds.get(q.venue)??0)};
      }).sort((a,b)=>b.coveredSeconds-a.coveredSeconds||b.volume-a.volume);
      return {kind:kind!,quote:quote!,stats,missing};
    });
  }
}

const additions=[
  ['gateio','Gate',GateFuturesAdapter,GateSpotAdapter],['kucoin','KuCoin',KucoinFuturesAdapter,KucoinSpotAdapter],
  ['kraken','Kraken',KrakenFuturesAdapter,KrakenSpotAdapter],['htx','HTX',HtxFuturesAdapter,HtxSpotAdapter],
] as const;
const positive=(n:number)=>Number.isFinite(n)&&n>0;
export class SessionBook extends BookConnector {
  readonly symbol:string;
  constructor(coin:string, readonly id:string, readonly name:string, readonly marketType:'spot'|'perpetual', readonly quote:string, private adapter:BaseExchangeAdapter) {
    super({coin,symbol:adapter.symbol,unit:1}); this.symbol=adapter.symbol;
  }
  // The upstream SDK owns the transport, heartbeats, retries and decoding.
  protected url():never {throw new Error('SDK transport');}
  protected open() {}
  onMessage() {}
  override start() {
    if(this.state!=='stopped')return;
    this.state='connecting';
    const a=this.adapter;
    if(!globalThis.Buffer) Reflect.set(globalThis,'Buffer',Buffer);
    a.on('status',(s:VenueConnection)=>{
      if(s.status==='live')return;
      if(this.state==='live'){this.reconnects++;}
      if(this.state==='live'||s.status==='error'){this.failures++;this.lastFailure=s.error??'Connection interrupted';}
      this.state=s.status==='error'?'error':'connecting';this.lastError=s.error??null;
      this.reset();this.lastUpdate=0;
    });
    a.on('orderbook',(book:NormalizedOrderBook)=>{
      if(book.venue!==a.venue||book.symbol!==this.symbol)return;
      const side=(levels:NormalizedOrderBook['asks'])=>levels.filter(x=>positive(x.price)&&positive(x.size)).map(({price,size}):[number,number]=>[price,size]);
      const bids=side(book.bids),asks=side(book.asks);
      if(!bids.length||!asks.length||bids[0][0]>=asks[0][0]){this.reset();this.lastUpdate=0;return;}
      this.replace(this.bids,bids);this.replace(this.asks,asks);
      if(this.state==='error')this.state='connecting';
      this.touch();
    });
    a.on('trade',(t:NormalizedTrade)=>{
      if(t.venue!==a.venue||t.symbol!==this.symbol||!t.id||![t.price,t.timestamp,t.quantity,t.quoteVolume].every(positive))return;
      this.emitTrade({t:t.timestamp,tradeId:t.id,side:t.side,price:t.price,amount:t.quantity,notionalUsd:t.quoteVolume});
    });
    a.on('liquidation',(e:NormalizedLiquidation)=>{
      if(e.venue!==a.venue||e.symbol!==this.symbol||![e.price,e.timestamp,e.quantity,e.quoteVolume].every(positive))return;
      this.emitLiquidation({t:e.timestamp,side:e.side,kind:'fill',price:e.price,amount:e.quantity,notionalUsd:e.quoteVolume});
    });
    a.on('derivatives',(e:DerivativesSnapshot)=>{
      if(e.venue===a.venue&&e.openInterest!==undefined)this.emitOi({t:e.timestamp,base:e.openInterest});
    });
    a.connect();
  }
  override stop() {
    if(this.state==='stopped')return;
    this.adapter.removeAllListeners();this.adapter.disconnect();this.state='stopped';this.lastUpdate=0;this.reset();
  }
}

export function additionalMarkets({coin}:Coin):BrowserVenue[] {
  const symbol=coin+'USDT';
  return additions.flatMap(([exchange,label,perp,spot])=>(['perpetual','spot'] as const).map((kind):BrowserVenue=>{
    const isSpot=kind==='spot', Adapter=isSpot?spot:perp;
    const id=exchange+(isSpot?'spot':''),name=label+(isSpot?' spot':'');
    const venue=(exchange==='gateio'?'gate':exchange)+(isSpot?'-spot':'-futures');
    const listed=venuesWithData(symbol,kind).some(v=>v===venue);
    return {id,name,kind:isSpot?'spot':'perp',recommended:true,listed,probe:null,make(){
      if(!listed)throw new Error('Unsupported market');
      return {book:new SessionBook(coin,id,name,kind,exchange==='kraken'?'USD':'USDT',new Adapter(symbol)),feeds:[]};
    }};
  }));
}
