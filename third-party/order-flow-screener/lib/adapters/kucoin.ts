// ============================================================
// Coink adaptation: Siebly `kucoin-api` public Pro V2. The browser opens
// the public trade and snapshot channels directly, without a REST handshake.
//
// Books use the obu depth 50 snapshot channels
// (full top-50 every 100ms), so no delta sequencing is needed.
// ============================================================

import type { WebsocketClient } from "kucoin-api";
import { publicMarketJson } from "@/lib/public-data";
import { num } from "./base";
import { emitBook } from "./book";
import { quietLogger, SieblyAdapter, type AckResult } from "./siebly";
import type { Venue } from "@/lib/types/market";

type KucoinWsKey = "spotPublicProV2" | "futuresPublicProV2";
type Channel = {topic:string;payload:{tradeType:string;symbol:string;depth?:string}};
const OI_POLL_MS = 10_000;
const KUCOIN_PUBLIC_HOSTS = { spot: "https://api.kucoin.com", futures: "https://api-futures.kucoin.com" } as const;

// Pro V2 sends even its welcome packet as binary UTF-8. The SDK handles
// strings and Node Buffers, not browser Blobs. Decode synchronously so a book
// snapshot can't overtake a trade, including on a new socket after reconnect.
export function kucoinBrowserFrames({ws}:{ws:unknown}) {
  if(typeof WebSocket==='undefined'||!(ws instanceof WebSocket)||!ws.onmessage)return;
  const receive=ws.onmessage, decoder=new TextDecoder();
  ws.binaryType='arraybuffer';
  ws.onmessage=event=>{
    if(!(event.data instanceof ArrayBuffer))return receive.call(ws,event);
    const bytes=new Uint8Array(event.data);
    const data=bytes[0]===123||bytes[0]===91?decoder.decode(bytes):Buffer.from(bytes);
    return receive.call(ws,new MessageEvent('message',{data}));
  };
}

/** BTCUSDT → BTC-USDT (spot) or XBTUSDTM (USDT-M perpetual). */
export function kucoinSymbol(symbol: string, futures: boolean): string {
  const s = symbol.toUpperCase();
  const base = s.replace(/-?USDTM?$/, "");
  if (!futures) return s.includes("-") ? s : `${base}-USDT`;
  return s.endsWith("USDTM") ? s : `${base === "BTC" ? "XBT" : base}USDTM`;
}

abstract class KucoinAdapter extends SieblyAdapter<WebsocketClient, Channel> {
  protected abstract readonly wsKey: KucoinWsKey;
  protected abstract readonly market: "spot" | "futures";
  protected multiplier = 1;
  protected publicRequests: AbortController | null = null;

  connect(): void {
    this.publicRequests?.abort();
    this.publicRequests = new AbortController();
    super.connect();
  }

  disconnect(): void {
    this.publicRequests?.abort();
    this.publicRequests = null;
    super.disconnect();
  }

  protected async createClient(): Promise<WebsocketClient> {
    const { WebsocketClient } = await import("kucoin-api");
    const client = new WebsocketClient({ pingInterval: 10_000, pongTimeout: 5_000, reconnectTimeout: 5_000 }, quietLogger("kucoin-api"));
    client.on('open',kucoinBrowserFrames);
    client.on('reconnected',kucoinBrowserFrames);
    return client;
  }

  protected bookTopics(): Channel[] {return [{topic:'obu',payload:{tradeType:this.market.toUpperCase(),symbol:this.symbol,depth:'50'}}];}
  protected topics():Channel[]{return [{topic:'trade',payload:{tradeType:this.market.toUpperCase(),symbol:this.symbol}},...this.bookTopics()];}
  protected subscribeTopics(client: WebsocketClient, topics: Channel[]) { return client.subscribe(topics,this.wsKey); }
  protected unsubscribeTopics(client: WebsocketClient, topics: Channel[]) { return client.unsubscribe(topics, this.wsKey); }

  protected ackOf(response: unknown): AckResult {
    return (response as { result?: boolean }).result === true ? { ok: true } : null;
  }

  protected handleMessage(raw: unknown): void {
    const {T,d,t,dp}=raw as {T?:string;d?:Record<string,unknown>;t?:string;dp?:string};
    if(!d||d.s!==this.symbol)return;
    const market=this.market.toUpperCase();
    if(T===`obu.${market}`&&t==='snapshot'&&String(dp)==='50'&&Array.isArray(d.b)&&Array.isArray(d.a)){
      this.replaceBook({bids:d.b,asks:d.a},this.multiplier);
    }else if(T===`trade.${market}`&&typeof d.ti==='string'&&d.ti&&(d.S==='buy'||d.S==='sell')){
      const price=Number(d.p),qty=Number(d.q)*this.multiplier,ts=Math.round(Number(d.M)/1e6);
      if(!(price>0&&qty>0&&ts>0&&Number.isFinite(price*qty+ts)))return;
      this.emitTrade({id:`${this.market==='spot'?'kcs':'kcf'}-${d.ti}`,venue:this.venue,symbol:this.symbol,
        timestamp:ts,localTimestamp:Date.now(),price,quantity:qty,quoteVolume:price*qty,side:d.S,marketType:this.market==='spot'?'spot':'perpetual'});
    }
  }

  protected replaceBook(data: Record<string, unknown>, multiplier: number): void {
    this.bids.clear();
    this.asks.clear();
    for (const [p, q] of (data.bids ?? []) as Array<[string | number, string | number]>) { const price = Number(p), qty = Number(q) * multiplier; if (price > 0 && qty > 0) this.bids.set(price, qty); }
    for (const [p, q] of (data.asks ?? []) as Array<[string | number, string | number]>) { const price = Number(p), qty = Number(q) * multiplier; if (price > 0 && qty > 0) this.asks.set(price, qty); }
    emitBook(this, this.bids, this.asks, (b) => this.emitOrderBook(b));
  }
}

export class KucoinSpotAdapter extends KucoinAdapter {
  readonly venue: Venue = "kucoin-spot";
  protected readonly wsKey = "spotPublicProV2";
  protected readonly market = "spot";

  constructor(symbol: string) { super(kucoinSymbol(symbol, false)); }

}

export class KucoinFuturesAdapter extends KucoinAdapter {
  readonly venue: Venue = "kucoin-futures";
  protected readonly wsKey = "futuresPublicProV2";
  protected readonly market = "futures";
  private fundingIntervalHours: number | undefined;
  private nextFundingTime: number | undefined;
  private oiTimer: ReturnType<typeof setInterval> | null = null;

  constructor(symbol: string) { super(kucoinSymbol(symbol, true)); }

  /** Contract size first: trades and books are quoted in contracts. */
  protected async prepare(): Promise<void> {
    const signal = this.publicRequests?.signal;
    if (!signal) return;
    if (!(await this.loadContract(signal))) {
      // Published XBTUSDTM contract specification (Get Symbol, unitSize).
      // https://www.kucoin.com/docs-new/v2/rest/ua/instrument.md
      if(this.symbol!=='XBTUSDTM')throw new Error("KuCoin 公开合约规格不可用");
      this.multiplier=.001;
    }
    if (signal.aborted) return;
    if (this.oiTimer) clearInterval(this.oiTimer);
    this.oiTimer = setInterval(() => void this.loadContract(signal), OI_POLL_MS);
  }

  disconnect(): void {
    if (this.oiTimer) clearInterval(this.oiTimer);
    this.oiTimer = null;
    super.disconnect();
  }

  /** Contract details carry the size multiplier, open interest (contracts) and funding schedule. */
  private async loadContract(signal: AbortSignal): Promise<boolean> {
    try {
      const url = `${KUCOIN_PUBLIC_HOSTS.futures}/api/v1/contracts/${encodeURIComponent(this.symbol)}`;
      const { data } = await publicMarketJson<{ data?: Record<string, unknown> }>(url, { signal });
      const multiplier = num(data?.multiplier);
      if (signal.aborted || !data || !multiplier || multiplier <= 0) return false;
      this.multiplier = multiplier;
      const granularity = num(data.fundingRateGranularity as number);
      if (granularity) this.fundingIntervalHours = granularity / 3_600_000;
      this.nextFundingTime = num(data.nextFundingRateDateTime as number) ?? this.nextFundingTime;
      const oi = num(data.openInterest as string);
      this.emitDerivatives({
        openInterest: oi !== undefined ? oi * this.multiplier : undefined,
        markPrice:num(data.markPrice),indexPrice:num(data.indexPrice),fundingRate:num(data.fundingFeeRate),
        fundingIntervalHours: this.fundingIntervalHours,
        nextFundingTime: this.nextFundingTime,
      });
      return true;
    } catch {
      return false;
    }
  }

}
