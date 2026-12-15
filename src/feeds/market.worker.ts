import { FlowRecorder } from '../../third-party/liquidity-mapper-fast/src/shared/flow';
import { fetchOiReading } from '../../third-party/liquidity-mapper-fast/src/shared/history';
import { readFundingNow } from '../../third-party/liquidity-mapper-fast/src/app/funding';
import { directGet, feedTarget } from './mapper';
import { openCandleFeed, openFeed } from './socket';
import type { FeedEvent, FeedTarget, Pulse, WorkerUpdate } from './types';

const send = (message: WorkerUpdate) => self.postMessage(message);
const valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

function track(target: FeedTarget, secondary: boolean) {
  const pulse: Pulse = { trades: [] };
  const instrument = target.exchangeSymbol;
  const spot = target.type === 'spot';
  const flow = new FlowRecorder(null, Date.now, 180_000, 180_000);
  const scope = new AbortController();
  const streamStarted = Date.now();
  let oiAt = 0, fundingAt = 0, lastClock = 0, lastFlush = 0;
  let pending = false;
  const emit = (event: FeedEvent) => {
    const now = Date.now();
    if (event.kind === 'status' || event.kind === 'candle') {
      send(event);
    } else if (event.kind === 'trades') {
      for (const trade of event.trades) {
        if (!valid(trade.price) || !valid(trade.size) || !valid(trade.price*trade.size) || !trade.id || !Number.isSafeInteger(trade.time) || trade.time < now - 90_000 || trade.time > now + 5000) continue;
        if (flow.ingest([{ instrumentId: instrument, tradeId: trade.id, side: trade.side, price: trade.price, amount: trade.size, sourceTimestamp: trade.time }])) pulse.trades.push(trade);
      }
      pending = true;
    } else if (event.kind === 'book') {
      const { book } = event;
      const sideValid = (rows: [number, number][], direction: number) => rows.length && rows.every(([price, size], index) => valid(price) && valid(size) && (!index || (price - rows[index-1][0]) * direction > 0));
      pulse.book = book && sideValid(book.bids, -1) && sideValid(book.asks, 1) && book.bids[0][0] < book.asks[0][0] && Math.abs(event.at - now) <= 15_000
        ? { bids: book.bids.slice(0,20), asks: book.asks.slice(0,20) } : undefined;
      pulse.bookAt = now; pulse.exchangeBookAt = event.at; pending = true;
    } else if (!spot && Math.abs(event.at - now) < 90_000) {
      if (valid(event.oi) && event.at >= oiAt) { pulse.oi = event.oi; oiAt = event.at; }
      if (event.funding !== undefined && Number.isFinite(event.funding) && event.at >= fundingAt) { pulse.funding = event.funding; fundingAt = event.at; }
      pending = true;
    }
  };
  if (secondary) return openCandleFeed(target, emit);
  const close = openFeed(target, emit);
  const clock = async () => {
    const address = target.source === 'okx' ? 'https://www.okx.com/api/v5/public/time' : target.source === 'bybit' ? 'https://api.bybit.com/v5/market/time'
      : spot ? 'https://api.binance.com/api/v3/time' : 'https://fapi.binance.com/fapi/v1/time';
    const start = performance.now();
    try {
      const json = await directGet(scope.signal, 4500)(address) as {serverTime?:number; time?:number; data?:{ts:string}[]};
      const remote = Number(json.serverTime ?? json.time ?? json.data?.[0]?.ts);
      const elapsed = performance.now() - start;
      if (!Number.isSafeInteger(remote) || remote < 1e12) throw new Error();
      pulse.rtt = Math.round(elapsed); pulse.clockSkew = Math.round(Date.now() - elapsed/2 - remote); lastClock = Date.now();
    } catch { pulse.rtt = undefined; pulse.clockSkew = undefined; }
    pending = true;
  };
  const derivatives = async () => {
    if (target.quote !== 'USDT') return;
    const listing = { symbol: feedTarget(target.symbol, target.interval, target.source, 'perpetual').exchangeSymbol, unit: 1 };
    const request = directGet(scope.signal, 6000);
    // Bybit supplies both fields in the same response. Share that request within this refresh only.
    const requests=new Map<string,Promise<unknown>>();
    let okxHours:number|undefined;
    const get:typeof request = (url,init) => {
      if (requests.has(url)) return requests.get(url)!;
      const response=request(url,init).then(json=>{
        if(target.source==='okx'&&url.includes('/funding-rate?')){
          const row=(json as {data?:{fundingTime:string;nextFundingTime:string;prevFundingTime?:string}[]})?.data?.[0];
          const hours=(Number(row?.fundingTime)-Number(row?.prevFundingTime))/3600000;
          if(Number.isFinite(hours)&&hours>0&&hours<=24)okxHours=hours;
        }
        return json;
      });
      requests.set(url,response);return response;
    };
    const fetched = Date.now();
    await Promise.allSettled([
      fetchOiReading(target.source, get, listing).then(result => {
        const at = result?.sourceTimestamp ?? fetched;
        if (result && valid(result.base) && at >= oiAt && Math.abs(Date.now() - at) < 90_000) { pulse.oi = result.base; oiAt = at; pending = true; }
      }),
      readFundingNow(target.source, listing, get).then(result => {
        if (result && (result.next === null || result.next > Date.now())) {
          if (fetched >= fundingAt) { pulse.funding = result.rate; fundingAt = fetched; }
          pulse.fundingHours = target.source==='okx'?okxHours:result.hours; pulse.nextFunding = result.next ?? undefined; pending = true;
        }
      }),
    ]);
  };
  void clock(); void derivatives();
  const heartbeat = setInterval(clock, 10_000), metrics = setInterval(derivatives, 20_000);
  const publish = setInterval(() => {
    const now = Date.now();
    if (now - lastFlush >= 1000) {
      flow.flush(); flow.take(); lastFlush = now;
      if (pulse.bookAt && now - pulse.bookAt > 10_000) pulse.book = undefined;
      if (now - lastClock > 20_000) { pulse.rtt = undefined; pulse.clockSkew = undefined; }
      if (pulse.nextFunding && now>=pulse.nextFunding) {pulse.nextFunding=undefined; pulse.fundingHours=undefined;}
      if (now - oiAt > 60_000) pulse.oi = undefined;
      if (now - fundingAt > 60_000) { pulse.funding = undefined; pulse.nextFunding = undefined; pulse.fundingHours = undefined; }
      const end=Math.floor(now/1000)*1000;
      const start = Math.max(end - 60_000, Math.floor(streamStarted/1000)*1000);
      const series = flow.frame([instrument], start, end).instruments[0];
      pulse.taker = undefined;
      if (series && now-flow.lastSecond(instrument)<15_000) {
        let buy = 0, sell = 0;
        for (let index = Math.max(0, (start - series.t0) / 1000); index < (end-series.t0)/1000; index++) {
          buy += series.buy[index]; sell += series.sell[index];
        }
        if (buy + sell > 0 && Number.isFinite(buy+sell)) pulse.taker = { buy, sell, seconds: (end-start)/1000 };
      }
      pending = true;
    }
    if (!pending) return;
    pending = false;
    pulse.trades = pulse.trades.filter(row => now - row.time <= 90_000).sort((left,right) => left.time-right.time).slice(-500);
    send({kind:'pulse', pulse});
  }, 300);
  return () => { scope.abort(); clearInterval(heartbeat); clearInterval(metrics); clearInterval(publish); close(); flow.close(); };
}

let stop: (() => void) | undefined;
self.onmessage = ({data}: MessageEvent<{target:FeedTarget; secondary:boolean} | null>) => {
  stop?.(); stop = data ? track(data.target, data.secondary) : undefined;
};
