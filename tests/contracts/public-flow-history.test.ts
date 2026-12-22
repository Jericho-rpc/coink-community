import assert from 'node:assert/strict';
import test from 'node:test';
import { PublicFlowArchive } from '../../third-party/liquidity-mapper-fast/src/app/browser/flow-archive.ts';
import { HOUR_MS } from '../../third-party/liquidity-mapper-fast/src/app/browser/history-import.ts';
import { waitOf } from '../../third-party/liquidity-mapper-fast/src/app/browser/waits.ts';
import type { FlowMinutesFrame } from '../../third-party/liquidity-mapper-fast/src/shared/flow.ts';

const id = 'binance:BTCUSDT';
const hour = Math.floor(Date.now() / HOUR_MS) * HOUR_MS - 26 * HOUR_MS;
function hourly() {
  const name = new TextEncoder().encode(id), size = 2 + name.length + 8 + 720;
  const raw = new ArrayBuffer(20 + size), view = new DataView(raw), bytes = new Uint8Array(raw);
  view.setUint32(0, 0x484c4d43); view.setUint16(4, 1, true); view.setBigInt64(8, BigInt(hour), true);
  view.setUint32(16, size, true); bytes[20] = 2; bytes[21] = name.length; bytes.set(name, 22);
  const at = 22 + name.length;
  view.setBigInt64(at, BigInt(hour), true);
  view.setFloat32(at + 8, 7, true); view.setFloat32(at + 12 + 240, 10, true); view.setFloat32(at + 12 + 480, 47000, true);
  return raw;
}
const manifest = () => Response.json({ v: 1, coin: 'BTC', first: hour, last: hour, open: null, steps: {}, trades: [id] });

test('historical flow waits for the recording while live feed messages stay independent', () => {
  assert.equal(waitOf({ method: 'flow', ids: [id], from: hour, to: hour + HOUR_MS }), 'history');
  assert.equal(waitOf({ method: 'flowMinutes', ids: [id], from: hour, to: hour + HOUR_MS }), 'history');
  assert.equal(waitOf({ method: 'bootstrap' }), 'none');
});

test('older public flow joins more recent local minutes without double counting a shared minute', async () => {
  const fetched: string[] = [];
  const source = new PublicFlowArchive('https://public.example/v1/btc', async input => {
    const url = String(input); fetched.push(url);
    return url.endsWith('latest.json') ? manifest() : new Response(hourly());
  });
  const t = Math.floor(Date.now() / 60000) * 60000 - 60000;
  const one = (n: number) => new Float32Array([n]);
  const local: FlowMinutesFrame = { from: hour - HOUR_MS, to: t + 60000, instruments: [
    { id, t0: hour, buy: one(1), sell: one(2), px: one(46500), lo: one(-1), hi: one(1) },
    { id, t0: t, buy: one(17), sell: one(9), px: one(47001), lo: one(0), hi: one(8) },
  ] };
  const frame = await source.merge([id], local), result = frame.instruments[0]!;
  assert.equal(frame.from, hour);
  assert.equal(result.t0, hour);
  assert.deepEqual([result.buy[0], result.sell[0], result.px[0], result.lo[0], result.hi[0]], [7, 10, 47000, -3, 7]);
  assert.equal(result.buy.at(-1), 17);
  assert.equal(result.sell.at(-1), 9);
  await source.merge([id], local);
  assert.deepEqual(fetched.map(url => url.substring(url.lastIndexOf('/') + 1)), ['latest.json', String(hour) + '.bin']);
});

test('the default fetch retains the browser worker receiver', async context => {
  context.mock.method(globalThis, 'fetch', function (this: unknown, input: RequestInfo | URL) {
    assert.equal(this, globalThis);
    return Promise.resolve(String(input).endsWith('latest.json') ? manifest() : new Response(hourly()));
  });
  const source = new PublicFlowArchive('https://public.example/v1/btc');
  const result = await source.merge([id], { from: hour, to: hour + 60000, instruments: [] });
  assert.equal(result.instruments[0]?.buy[0], 7);
});

test('a transient hour failure is retried instead of being stored as empty flow', async () => {
  let attempts = 0;
  const source = new PublicFlowArchive('https://public.example/v1/btc', async input => String(input).endsWith('latest.json') ? manifest() : ++attempts === 1 ? new Response(null, { status: 503 }) : new Response(hourly()));
  const window = { from: hour, to: hour + 60000, instruments: [] };
  await assert.rejects(source.merge([id], window));
  const result = await source.merge([id], window);
  assert.equal(result.instruments[0]?.buy[0], 7);
  assert.equal(attempts, 2);
});
