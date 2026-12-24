import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test, { type TestContext } from 'node:test';
import type { WebsocketClientV2 } from 'bitget-api';
import { BitgetFuturesAdapter } from '../../third-party/order-flow-screener/lib/adapters/bitget.ts';
import { fundingRate8h, mergeDerivatives } from '../../third-party/order-flow-screener/lib/engine/derivatives.ts';
import type { DerivativesSnapshot } from '../../third-party/order-flow-screener/lib/types/market.ts';

class FakeBitgetClient extends EventEmitter {
  subscribeTopic(): void {}
  unsubscribeTopic(): void {}
  close(): void {}
  isConnected(): boolean { return false; }
  getWsStore(): { getKeys(): unknown[] } { return { getKeys: () => [] }; }
}

class TestBitgetFuturesAdapter extends BitgetFuturesAdapter {
  fakeClient = new FakeBitgetClient();

  protected override async createClient(): Promise<WebsocketClientV2> {
    this.fakeClient = new FakeBitgetClient();
    return this.fakeClient as unknown as WebsocketClientV2;
  }

  pushTicker(row: Record<string, string | undefined>): void {
    this.fakeClient.emit('update', { arg: { channel: 'ticker' }, data: [row] });
  }
}

interface Harness {
  adapter: TestBitgetFuturesAdapter;
  emitted: DerivativesSnapshot[];
  merged(): DerivativesSnapshot | undefined;
}

const settle = async (): Promise<void> => {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
};

const advancePoll = async (context: TestContext): Promise<void> => {
  context.mock.timers.tick(60_000);
  await settle();
};

const intervalResponse = (hours: string, symbol = 'HYPEUSDT', code = '00000') =>
  Response.json({
    code,
    msg: code === '00000' ? 'success' : 'error',
    data: [{ symbol, fundingRateInterval: hours }],
  });

const syntheticTicker = (fundingRate = '0.00015'): Record<string, string> => ({
  holdingAmount: '250000',
  fundingRate,
  nextFundingTime: '1798128000000',
  markPrice: '24.5',
  indexPrice: '24.48',
  ts: '1798113600000',
});

const deferredResponse = () => {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((r) => { resolve = r; });
  return { promise, resolve };
};

const assertClose = (actual: number | undefined, expected: number, tolerance = 1e-12): void => {
  if (typeof actual !== 'number') assert.fail(`expected number, got ${String(actual)}`);
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${actual} to be within ${tolerance} of ${expected}`);
};

const mockFetchSequence = (
  context: TestContext,
  handlers: Array<(input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>>,
): (() => number) => {
  let calls = 0;
  context.mock.method(globalThis, 'fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const handler = handlers[calls++];
    assert.ok(handler, `unexpected fetch #${calls}`);
    return Promise.resolve(handler(input, init));
  });
  return () => calls;
};

const withAdapter = async (run: (harness: Harness) => Promise<void>, symbol = 'HYPEUSDT'): Promise<void> => {
  const adapter = new TestBitgetFuturesAdapter(symbol);
  const emitted: DerivativesSnapshot[] = [];
  let latest: DerivativesSnapshot | undefined;
  adapter.on('derivatives', (snap: DerivativesSnapshot) => {
    emitted.push(snap);
    latest = mergeDerivatives(latest, snap);
  });
  try {
    await run({ adapter, emitted, merged: () => latest });
  } finally {
    adapter.disconnect();
  }
};

test('4h contract emits the REST interval and reports fundingRate8h as twice the native rate', async (context) => {
  const urls: string[] = [];
  mockFetchSequence(context, [
    (input) => {
      urls.push(String(input));
      return intervalResponse('4');
    },
  ]);

  await withAdapter(async ({ adapter, emitted, merged }) => {
    adapter.connect();
    await settle();
    adapter.pushTicker(syntheticTicker('0.00015'));

    const latest = merged();
    assert.ok(latest);
    assert.equal(latest.fundingIntervalHours, 4);
    assertClose(fundingRate8h(latest), 0.00015 * 2);
    assert.equal(emitted.length, 2);
    assert.equal(emitted[0]?.fundingIntervalHours, 4);
    assert.equal(emitted[0]?.fundingRate, undefined);
    assert.equal(emitted[1]?.fundingIntervalHours, 4);
    assert.deepEqual(urls, [
      'https://api.bitget.com/api/v2/mix/market/current-fund-rate?symbol=HYPEUSDT&productType=usdt-futures',
    ]);
  });
});

test('delayed and changed intervals update merged fundingRate8h while unchanged polls emit nothing', async (context) => {
  context.mock.timers.enable({ apis: ['setInterval'] });

  const first = deferredResponse();
  const calls = mockFetchSequence(context, [
    () => first.promise,
    () => intervalResponse('4'),
    () => intervalResponse('4'),
  ]);

  await withAdapter(async ({ adapter, emitted, merged }) => {
    const native = 0.00015;
    adapter.connect();
    await settle();
    assert.equal(calls(), 1);
    assert.equal(emitted.length, 0);

    // Ticker arrives before the REST reply; 8h fallback applies until the interval arrives.
    adapter.pushTicker(syntheticTicker(String(native)));
    const afterTicker = merged();
    assert.ok(afterTicker);
    assert.equal(emitted.length, 1);
    assert.equal(afterTicker.fundingIntervalHours, undefined);
    assertClose(fundingRate8h(afterTicker), native);

    // Delayed 1h reply corrects the merged 8h rate to native * 8.
    first.resolve(intervalResponse('1'));
    await settle();
    const afterFirstReply = merged();
    assert.ok(afterFirstReply);
    assert.equal(emitted.length, 2);
    assert.equal(emitted[1]?.fundingIntervalHours, 1);
    assert.equal(afterFirstReply.fundingIntervalHours, 1);
    assertClose(fundingRate8h(afterFirstReply), native * 8);

    // Later refresh changes the interval to 4h and corrects the merged 8h rate to native * 2.
    await advancePoll(context);
    const afterChange = merged();
    assert.ok(afterChange);
    assert.equal(calls(), 2);
    assert.equal(emitted.length, 3);
    assert.equal(emitted[2]?.fundingIntervalHours, 4);
    assert.equal(afterChange.fundingIntervalHours, 4);
    assertClose(fundingRate8h(afterChange), native * 2);

    // Further refresh with the same 4h emits nothing.
    const timestampBefore = afterChange.timestamp;
    await advancePoll(context);
    assert.equal(calls(), 3);
    assert.equal(emitted.length, 3);
    assert.equal(merged()?.timestamp, timestampBefore);
  });
});

test('unusable interval replies never emit an interval and a later refresh recovers', async (context) => {
  context.mock.timers.enable({ apis: ['setInterval'] });

  const calls = mockFetchSequence(context, [
    () => intervalResponse('4', 'HYPEUSDT', '40001'),
    () => intervalResponse('8', 'BTCUSDT'),
    () => intervalResponse('0'),
    () => new Response(null, { status: 503 }),
    () => intervalResponse('4'),
    () => new Response(null, { status: 503 }),
  ]);

  await withAdapter(async ({ adapter, emitted }) => {
    adapter.connect();
    await settle();
    assert.equal(calls(), 1);
    assert.equal(emitted.length, 0);

    // Tickers before any usable reply must not invent an 8h interval.
    adapter.pushTicker(syntheticTicker('0.0001'));
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0]?.fundingIntervalHours, undefined);

    // Other symbol, interval "0", and HTTP 503 all stay silent.
    for (const expectedCalls of [2, 3, 4]) {
      await advancePoll(context);
      assert.equal(calls(), expectedCalls);
      assert.equal(emitted.length, 1);
    }

    // Later refresh recovers and emits immediately.
    await advancePoll(context);
    assert.equal(calls(), 5);
    assert.equal(emitted.length, 2);
    assert.equal(emitted[1]?.fundingIntervalHours, 4);

    // A later failure preserves the last known interval.
    await advancePoll(context);
    assert.equal(calls(), 6);
    assert.equal(emitted.length, 2);
    adapter.pushTicker(syntheticTicker('0.0002'));
    assert.equal(emitted.length, 3);
    assert.equal(emitted[2]?.fundingIntervalHours, 4);
  });
});

test('disconnect while request is pending aborts the signal and emits nothing afterwards', async (context) => {
  context.mock.timers.enable({ apis: ['setInterval'] });

  let capturedSignal: AbortSignal | undefined;
  const pending = deferredResponse();
  const calls = mockFetchSequence(context, [
    (_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      return pending.promise;
    },
  ]);

  await withAdapter(async ({ adapter, emitted }) => {
    adapter.connect();
    await settle();

    assert.equal(calls(), 1);
    const signal = capturedSignal;
    assert.ok(signal);
    assert.equal(signal.aborted, false);

    // No overlapping request while the first is still in flight.
    await advancePoll(context);
    assert.equal(calls(), 1);

    adapter.disconnect();
    assert.equal(signal.aborted, true);

    pending.resolve(intervalResponse('4'));
    await settle();
    assert.equal(emitted.length, 0);

    // Polling timer stays cleared after disconnect.
    await advancePoll(context);
    assert.equal(calls(), 1);
  });
});

test('reconnect via connect aborts an in-flight request and forgets the previous interval', async (context) => {
  context.mock.timers.enable({ apis: ['setInterval'] });

  let refreshSignal: AbortSignal | undefined;
  let reconnectSignal: AbortSignal | undefined;
  const refresh = deferredResponse();
  const reconnect = deferredResponse();
  const calls = mockFetchSequence(context, [
    () => intervalResponse('4'),
    (_input, init) => {
      refreshSignal = init?.signal ?? undefined;
      return refresh.promise;
    },
    (_input, init) => {
      reconnectSignal = init?.signal ?? undefined;
      return reconnect.promise;
    },
  ]);

  await withAdapter(async ({ adapter, emitted }) => {
    adapter.connect();
    await settle();
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0]?.fundingIntervalHours, 4);

    // Start a 60s refresh that stays pending, then reconnect before it finishes.
    await advancePoll(context);
    assert.equal(calls(), 2);
    const firstRefreshSignal = refreshSignal;
    assert.ok(firstRefreshSignal);
    assert.equal(firstRefreshSignal.aborted, false);

    adapter.connect();
    assert.equal(firstRefreshSignal.aborted, true);
    await settle();
    assert.equal(calls(), 3);
    const secondSignal = reconnectSignal;
    assert.ok(secondSignal);
    assert.equal(secondSignal.aborted, false);

    // A late reply from the aborted refresh is ignored, and the prior 4h interval is forgotten.
    refresh.resolve(intervalResponse('8'));
    await settle();
    assert.equal(emitted.length, 1);

    adapter.pushTicker(syntheticTicker('0.0001'));
    assert.equal(emitted.length, 2);
    assert.equal(emitted[1]?.fundingIntervalHours, undefined);

    adapter.disconnect();
    assert.equal(secondSignal.aborted, true);
    reconnect.resolve(intervalResponse('1'));
    await settle();
    assert.equal(emitted.length, 2);
  });
});
