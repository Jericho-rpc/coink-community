import { BINANCE_ROUTES, SPOT_STREAM, spotHostOf, useBinanceRoutes } from '../../third-party/liquidity-mapper-fast/src/shared/binance-routes.ts';
import { BookSide } from '../../third-party/liquidity-mapper-fast/src/shared/book-side.ts';
import { BookConnector, type Market } from '../../third-party/liquidity-mapper-fast/src/shared/connector.ts';
import {
  BinancePerpConnector, BinancePerpTrades, BinanceSpotBook, BinanceSpotTrades,
  BybitConnector, BybitSpotConnector, OkxConnector, OkxSpotConnector,
} from '../../third-party/liquidity-mapper-fast/src/shared/venues.ts';
import { candleTopic, parseCandles, parseFunding, record, timestamp } from './socket-payload.ts';
import type { Book, FeedEvent, FeedTarget, TapeTrade } from './types.ts';

// LiquidityMapperFast provides the venue subscriptions, trade normalization, order book synchronization and reconnects.
// The Coink bridge only adds candle/funding topics and adapts the upstream callbacks and raw book sides.
const BOOK_DEPTH = 40;
const BOOK_INTERVAL_MS = 125;
const OKX_BUSINESS = 'wss://ws.okx.com/ws/v5/business';

type Emit = (event: FeedEvent) => void;
type ConnectorClass = new (market: Market) => BookConnector;
type SocketPlan = {
  connector: ConnectorClass;
  book?: boolean;
  candle?: boolean;
  funding?: boolean;
  trades?: boolean;
};

function topLevels(side: ReadonlyMap<number, number>, bids: boolean, scale: number): [number, number][] {
  if (side instanceof BookSide) {
    const { prices, sizes, n } = side.sorted();
    return Array.from({ length: Math.min(n, BOOK_DEPTH) }, (_, i) => {
      const index = bids ? n - 1 - i : i;
      return [prices[index], sizes[index] * scale];
    });
  }
  return [...side].sort(([a], [b]) => bids ? b - a : a - b).slice(0, BOOK_DEPTH).map(([price, size]) => [price, size * scale]);
}

/** Candle-only connections use the same upstream WebSocket lifecycle and watchdog as the full feed. */
function candleConnector(target: FeedTarget): ConnectorClass {
  const topic = candleTopic(target);
  return class extends BookConnector {
    readonly id = target.source;
    readonly name = target.source;
    readonly symbol = target.exchangeSymbol;
    readonly quote = target.quote;
    readonly marketType = target.type;

    protected url(): string {
      if (target.source === 'okx') return OKX_BUSINESS;
      if (target.source === 'bybit') return `wss://stream.bybit.com/v5/public/${target.type === 'spot' ? 'spot' : 'linear'}`;
      if (target.type === 'perpetual') return 'wss://fstream.binance.com/market/ws';
      return `${SPOT_STREAM[BINANCE_ROUTES.spotStream.pick()]}/ws`;
    }

    protected open(send: (payload: unknown) => void): void {
      if (target.source === 'okx') send({ op: 'subscribe', args: [{ channel: topic, instId: this.symbol }] });
      if (target.source === 'bybit') send({ op: 'subscribe', args: [topic] });
    }

    override keepalive() {
      if (target.source === 'okx') return { everyMs: 20_000, frame: () => 'ping' };
      if (target.source === 'bybit') return { everyMs: 20_000, frame: () => ({ op: 'ping' }) };
      return null;
    }

    protected override silenceMs(): number { return 90_000; }
    protected override startupMs(): number { return 90_000; }
    protected override socketOpened(url: string): void {
      if (target.source === 'binance' && target.type === 'spot') BINANCE_ROUTES.spotStream.answered(spotHostOf(url));
    }
    protected override socketEnded(url: string, opened: boolean): void {
      if (!opened && target.source === 'binance' && target.type === 'spot') BINANCE_ROUTES.spotStream.refused(spotHostOf(url));
    }

    onMessage(text: string): void {
      if (text === 'pong') { this.alive(); return; }
      const frame = record(JSON.parse(text));
      if (frame?.event === 'error' || (frame?.op === 'subscribe' && frame.success === false)) this.fail('candle subscription refused');
      else if (frame?.event === 'subscribe' || frame?.op === 'pong' || (frame?.op === 'ping' && frame.success === true)) this.alive();
    }
  };
}

function openSockets(target: FeedTarget, plans: SocketPlan[], emit: Emit): () => void {
  // The upstream routing switch also enables Bybit's REST-to-WebSocket fallback.
  useBinanceRoutes(true);
  const size = target.contractSize;
  const market: Market = {
    coin: target.base, symbol: target.exchangeSymbol, unit: 1,
    // The upstream connector can refresh missing OKX contract metadata. Until then, fields in contracts remain unknown.
    contract: target.source === 'okx' && target.type === 'perpetual' ? (size && Number.isFinite(size) && size > 0 ? size : NaN) : undefined,
  };
  let stopped = false;
  let state: Extract<FeedEvent, { kind: 'status' }>['state'] | undefined;
  const reportState = () => {
    if (stopped) return;
    // This status drives the candle fallback only. The book invalidates its own levels on failure.
    const priceFeed = sockets.find((_,index)=>plans[index].candle);
    const next = priceFeed?.state==='live' ? 'open' : priceFeed?.state==='error' ? 'closed' : 'connecting';
    if (state === next) return;
    state = next;
    emit({ kind: 'status', state: next });
  };
  const sockets = plans.map(plan => makeSocket(target, market, plan, emit, reportState));
  reportState();
  for (const socket of sockets) socket.start();
  return () => {
    if (stopped) return;
    stopped = true;
    for (const socket of sockets) socket.stop();
  };
}

function makeSocket(target: FeedTarget, market: Market, plan: SocketPlan, emit: Emit, reportState: () => void): BookConnector {
  const Base = plan.connector;
  // Each plan supplies a concrete subclass. Its protected methods are abstract on BookConnector.
  const venue = Base.prototype as {
    url(this: BookConnector): string;
    open(this: BookConnector, send: (payload: unknown) => void): void;
    onMessage(this: BookConnector, text: string): void;
  };
  const topic = candleTopic(target);
  const symbol = target.exchangeSymbol;
  // Tradoor uses a bare socket + SUBSCRIBE: some networks accept a handshake
  // with stream names in the URL but never deliver the selected streams.
  const binanceTopics = target.source === 'binance' ? [
    ...(plan.book ? [`${symbol.toLowerCase()}@depth@100ms`] : []),
    ...(plan.trades ? [`${symbol.toLowerCase()}@aggTrade`] : []),
    ...(plan.candle ? [topic] : []),
    ...(plan.funding ? [`${symbol.toLowerCase()}@markPrice@1s`] : []),
  ] : [];
  return new class extends Base {
    declare readonly id: BookConnector['id'];
    declare readonly name: BookConnector['name'];
    declare readonly symbol: BookConnector['symbol'];
    declare readonly quote: BookConnector['quote'];
    declare readonly marketType: BookConnector['marketType'];

    #trades: TapeTrade[] = [];
    #frameAt: number | undefined;
    #bookAt = 0;
    #bookTimer: ReturnType<typeof setTimeout> | undefined;
    #sentBook = false;

    override onTrade: BookConnector['onTrade'] = trade => {
      if (!Number.isFinite(trade.price) || trade.price <= 0 || !Number.isFinite(trade.amount) || trade.amount <= 0) return;
      this.#trades.push({ id: trade.tradeId, time: timestamp(trade.t), price: trade.price, size: trade.amount, side: trade.side });
    };
    override onOi: BookConnector['onOi'] = oi => emit({ kind: 'metrics', oi: oi.base, at: oi.t });

    protected override url(): string {
      const url = venue.url.call(this);
      return binanceTopics.length ? url.replace(/\/ws\/.+$/, '/ws') : url;
    }

    protected override open(send: (payload: unknown) => void): void {
      if (binanceTopics.length) send({ method: 'SUBSCRIBE', params: binanceTopics, id: this.generation });
      if (plan.book && plan.candle && target.source === 'bybit') {
        venue.open.call(this, payload => {
          const request = record(payload);
          send(request?.op === 'subscribe' && Array.isArray(request.args) ? { ...request, args: [...request.args, topic] } : payload);
        });
      } else {
        venue.open.call(this, send);
      }
      if (plan.funding && target.source === 'okx') send({ op: 'subscribe', args: [{ channel: 'funding-rate', instId: symbol }] });
    }

    // Coink reads the nearest levels, so OKX's optional REST extension beyond 400 levels is unnecessary here.
    protected override farBook(): null { return null; }

    protected override socketOpened(url: string): void {
      super.socketOpened(url);
      reportState();
    }

    protected override alive(): void {
      const wasLive = this.state === 'live';
      super.alive();
      if (!wasLive) reportState();
    }

    override onMessage(text: string): void {
      if (text === 'pong') { venue.onMessage.call(this, text); return; }
      const frame = record(JSON.parse(text));
      if (!frame) return;
      if (binanceTopics.length) {
        if (frame.code !== undefined || frame.error) { this.fail('Binance subscription refused'); return; }
        if (frame.s !== symbol) return;
      }
      const candles = plan.candle ? parseCandles(target, topic, frame) : undefined;
      if (candles) {
        if (candles.length) this.alive();
        for (const event of candles) emit(event);
        return;
      }
      if (plan.funding) {
        const events = parseFunding(target, frame);
        if (events.length) this.alive();
        for (const event of events) emit(event);
        if (frame.e === 'markPriceUpdate') return;
      }
      this.#frameAt = timestamp(frame.E, frame.cts, frame.ts, record(Array.isArray(frame.data) ? frame.data[0] : undefined)?.ts);
      this.#trades = [];
      try {
        venue.onMessage.call(this, text);
        if (this.#trades.length) {
          const time = this.#trades.reduce((latest, trade) => Math.max(latest, trade.time), 0);
          emit({ kind: 'trades', trades: this.#trades, at: time });
        }
      } finally {
        this.#frameAt = undefined;
        this.#trades = [];
      }
    }

    protected override touch(): void {
      super.touch();
      if (!plan.book) return;
      this.#bookAt = this.#frameAt ?? Date.now();
      this.#bookTimer ??= setTimeout(() => {
        this.#bookTimer = undefined;
        this.#publishBook();
      }, BOOK_INTERVAL_MS);
    }

    #publishBook(): void {
      const scale = this instanceof OkxConnector ? this.contract : 1;
      let book: Book | null = null;
      if (this.state === 'live' && this.bookReady(Date.now()) && this.bids.size && this.asks.size && Number.isFinite(scale) && scale > 0) {
        const bids = topLevels(this.bids, true, scale), asks = topLevels(this.asks, false, scale);
        if (bids[0][0] < asks[0][0]) book = { bids, asks };
      }
      if (book || this.#sentBook) emit({ kind: 'book', book, at: this.#bookAt });
      this.#sentBook = book !== null;
    }

    protected override reset(): void {
      super.reset();
      clearTimeout(this.#bookTimer);
      this.#bookTimer = undefined;
    }

    override fail(reason: string): void {
      super.fail(reason);
      if (this.#sentBook) {
        this.#sentBook = false;
        emit({ kind: 'book', book: null, at: Date.now() });
      }
      reportState();
    }
  }(market);
}

export function openFeed(target: FeedTarget, emit: Emit): () => void {
  const perpetual = target.type === 'perpetual';
  if (target.source === 'binance') return openSockets(target, [
    { connector: perpetual ? BinancePerpConnector : BinanceSpotBook, book: true },
    { connector: perpetual ? BinancePerpTrades : BinanceSpotTrades, candle: true, funding: perpetual, trades: true },
  ], emit);
  if (target.source === 'okx') return openSockets(target, [
    { connector: perpetual ? OkxConnector : OkxSpotConnector, book: true, funding: perpetual },
    { connector: candleConnector(target), candle: true },
  ], emit);
  return openSockets(target, [
    { connector: perpetual ? BybitConnector : BybitSpotConnector, book: true, candle: true, funding: perpetual },
  ], emit);
}

export function openCandleFeed(target: FeedTarget, emit: Emit): () => void {
  return openSockets(target, [{ connector: candleConnector(target), candle: true }], emit);
}
