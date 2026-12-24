import { excessOf, percentOf, signed, toneOf } from '../../packages/news/returns.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { actionOf, assetsOf, buildDesk, isKey, isKoreanTransfer, leading, type DeskStory } from '../../packages/news/desk.ts';
import { DeskWindow, nextPage } from '../../packages/news/desk-window.ts';
import { excessAt, nextRead, reactionFrom, readReaction, type MarketReaction, type Point } from '../../packages/news/reaction.ts';

const now = Date.UTC(2026, 0, 2, 12), MIN = 60_000;
let id = 0;
const story = (title: string, more: Partial<DeskStory> = {}): DeskStory => ({ key: `event-${++id}`, id: String(id), time: now, title, summary: '', original: '', source: 'Example', url: '', symbols: [], sources: 1, feed: 'latest', ...more });

test('notices are classified by what a holder must act on', () => {
  for (const [title, action] of [['Upbit暂停AAA充提', 'halt'], ['AAA 提现服务恢复及提现支持终止预告通知', 'delist'], ['Upbit恢复AAA提现', 'resume'],
    ['Bithumb将上线AAA韩元市场', 'list'], ['Coinbase将暂停5种代币交易', 'halt'], ['某交易所被盗约102万美元并暂停提现', 'security'],
    ['Binance Will List AAA (AAA)', 'list'], ['美联储维持利率不变', 'macro'], ['币安否认被盗，确认暂停AAA提币', 'halt']] as const) assert.equal(actionOf(story(title)), action, title);
  for (const title of ['发现Linux内核三处高危漏洞', 'Upbit被指靠上币赚手续费', 'Bybit上线交易奖励活动', '币安否认将下架AAA', '币安将下架AAA，官方否认', '币安将下架AAA，官方否认此事', 'Binance to delist AAA, exchange denies the report', '据传Upbit上线AAA']) assert.equal(actionOf(story(title)), undefined, title);
});

test('headline codes are marked as inferred and ordinary capitals are ignored', () => {
  assert.deepEqual(assetsOf(story('Bithumb将终止AAA提币')), [{ code: 'AAA', inferred: true }]);
  assert.deepEqual(assetsOf(story('Upbit上线AAA', { symbols: ['AAAUSDT', 'BBB'] })), [{ code: 'AAA', inferred: false }, { code: 'BBB', inferred: false }]);
  assert.deepEqual(assetsOf(story('股票Coinbase(COIN)上涨')), []);
  assert.deepEqual(assetsOf(story('美股走高，AAA/USDT上涨')), [{ code: 'AAA', inferred: true }]);
  assert.deepEqual(assetsOf(story('SEC与CFTC讨论ETF，CEO称AI重要')), []);
});

test('reasons are explicit, and social posts never enter through the watchlist', () => {
  const items = buildDesk([story('AAA生态周报', { symbols: ['AAAUSDT'] }), story('hi AAA', { symbols: ['AAA'], source: 'someone [reply]', feed: 'equation' }), story('RT @someone: crypto wallet hacked (AAA)', { feed: 'equation' }), story('大事', { importance: 3, sources: 6 })], ['AAAUSDT']);
  assert.deepEqual(items.map(i => i.reasons), [['watch'], [], [], ['major', 'sources']]);
  assert.equal(items.filter(isKey).length, 2);
});

test('only an unambiguous notice from both providers is linked, and nothing is lost', () => {
  const a = story('Upbit暂停AAA充提'), b = story('AAA 充提暂停公告', { feed: 'equation', key: 'eq-1', source: 'Upbit', time: now + 7000 });
  const [lead, ...rest] = leading(buildDesk([a, b], []));
  assert.equal(rest.length, 0); assert.equal(lead.story.key, a.key); assert.deepEqual(lead.related.map(r => r.key), ['eq-1']);
  const separate: [string, Partial<DeskStory>][] = [['Upbit恢复AAA充提', {}], ['Upbit暂停BBB充提', {}], ['Bithumb暂停AAA充提', {}], ['Upbit暂停AAA交易', {}], ['Upbit暂停AAA提币', {}], ['Upbit暂停AAA充提', { time: now + 11 * MIN }], ['Upbit暂停AAA、BBB充提', {}]];
  for (const [title, more] of separate) assert.equal(leading(buildDesk([a, story(title, { feed: 'equation', ...more })], [])).length, 2, title);
  // Two candidates on one side: guessing would hide a report.
  assert.equal(leading(buildDesk([a, b, { ...b, key: 'eq-2', time: now + 9000 }], [])).length, 3);
});

const raw = (n: number, age: number) => ({ id: n, time: new Date(now - age).toISOString(), title: 'Report ' + n });
test('the window pages once, then reads only what is new, and reports gaps', async () => {
  let clock = now, calls = 0, mode: 'ok' | 'down' | 'jump' = 'ok';
  const http = (async (input: string) => {
    calls++;
    if (mode === 'down') return new Response(null, { status: 429, headers: { 'retry-after': '120' } });
    if (mode === 'jump') return Response.json({ data: [raw(900 + calls, -120_000)], next_cursor: 'j' + calls });
    const cursor = new URL(input).searchParams.get('cursor');
    return Response.json(cursor ? { data: [raw(1, 25 * 3600_000)], next_cursor: 'more' } : { data: [raw(3, 1000), raw(2, 3600_000)], next_cursor: 'a' });
  }) as typeof fetch;
  const desk = new DeskWindow('latest', http, () => clock);
  const first = await Promise.all([desk.read(), desk.read()]);
  assert.equal(calls, 2); assert.equal(first[0].complete, true); assert.deepEqual(first[0].data.map(s => s.id), ['3', '2']);
  clock += 30_000; await desk.read(); assert.equal(calls, 3);
  mode = 'down'; clock += 30_000; const stale = await desk.read();
  assert.equal(stale.failed, true); assert.equal(stale.data.length, 2);
  clock += 60_000; await desk.read(); assert.equal(calls, 4, 'Retry-After is honoured');
  mode = 'jump'; clock += 90_000; assert.equal((await desk.read()).complete, false, 'a hole between new and held reports is not hidden');
});

test('an updated story on page one does not stop paging before unread reports', async () => {
  let clock = now, round = 0;
  const event = (n: number, age: number, ev: number) => ({ ...raw(n, age), event: { id: ev } });
  const http = (async (input: string) => {
    const cursor = new URL(input).searchParams.get('cursor');
    if (!round) return Response.json({ data: [event(1, 1000, 7)] });
    return Response.json(cursor ? { data: [event(2, 500, 8), event(1, 1000, 7)] } : { data: [event(3, 0, 7)], next_cursor: 'p2' });
  }) as typeof fetch;
  const desk = new DeskWindow('latest', http, () => clock);
  await desk.read(); round = 1; clock += 30_000;
  assert.deepEqual((await desk.read()).data.map(s => s.key), ['event-7', 'event-8']);
});

test('coverage is claimed only when the provider ends the list or the window is reached', async () => {
  const page = (data: unknown[], rest: object) => Response.json({ data, ...rest });
  const run = async (answers: (url: URL, n: number) => Response) => {
    const urls: URL[] = [];
    const http = (async (input: string) => { urls.push(new URL(input)); return answers(urls.at(-1)!, urls.length); }) as typeof fetch;
    return { result: await new DeskWindow('latest', http, () => now).read(), urls };
  };
  // The shape 1ms returns once paging by id: more to read, an id to continue from, and no cursor.
  const byId = await run((_, n) => n === 1 ? page([raw(9, 1000), raw(8, 3600_000)], { has_more: true, next_before_id: 8 }) : page([raw(7, 5 * 3600_000), raw(6, 25 * 3600_000)], { has_more: true, next_before_id: 6, next_cursor: null }));
  assert.equal(byId.urls[1].searchParams.get('before_id'), '8'); assert.equal(byId.urls[1].searchParams.has('cursor'), false);
  assert.equal(byId.result.complete, true); assert.equal(byId.result.data.length, 3);
  // The id never advances: stop, and say the window is not covered.
  const stuck = await run(() => page([raw(9, 1000), raw(8, 3600_000)], { has_more: true, next_before_id: 8 }));
  assert.equal(stuck.result.complete, false); assert.equal(stuck.urls.length, 2); assert.equal(stuck.result.from, now - 3600_000);
  assert.equal((await run(() => page([], { has_more: true }))).result.complete, false);
  assert.equal((await run(() => page([raw(9, 1000)], { has_more: false, next_before_id: 9 }))).result.complete, true);
  assert.deepEqual(nextPage('latest', { has_more: true }, [12, 11], 100), { next: { name: 'before_id', value: '11' }, end: false });
  assert.deepEqual(nextPage('latest', {}, [2, 1], 2), { end: false }, 'a full page without paging fields proves nothing');
  assert.deepEqual(nextPage('equation', { next_cursor: 'x' }, [1], 50), { next: { name: 'before', value: 'x' }, end: false });
});

test('Korean transfer notices can be filtered without hiding delistings or trading halts', () => {
  const pick = (title: string) => isKoreanTransfer(buildDesk([story(title)], [])[0]);
  for (const title of ['Upbit暂停AAA充提', 'Bithumb恢复AAA提现', 'Upbit暂停AAA充值']) assert.equal(pick(title), true, title);
  for (const title of ['Bithumb将终止AAA提现支持', 'Upbit暂停AAA交易', 'Upbit将上线AAA韩元市场', 'Binance暂停AAA充提']) assert.equal(pick(title), false, title);
});

test('every return is a percentage, whichever module computes it', () => {
  assert.equal(percentOf(100, 105), 5); assert.equal(percentOf(0.1, 0.105), 5); assert.equal(excessOf(5, 2), 3); assert.equal(excessOf(5, undefined), undefined);
  assert.equal(signed(5), '+5.00%'); assert.equal(signed(-0.001), '0.00%'); assert.equal(toneOf(0.004), undefined); assert.equal(toneOf(5), 'up');
  const r = reactionFrom(bars(now - 16 * MIN, 30, i => i < 16 ? 100 : 105), now, now + 10 * MIN)!;
  assert.equal(r.points[0].percent, percentOf(100, 105), 'a 5% move is 5, never 0.05');
});

const bars = (from: number, count: number, price: (i: number) => number, open = false) => Array.from({ length: count }, (_, i) => ({ open: from + i * MIN, close: price(i), closed: !open || i < count - 1 }));
const ready = (minutes: number, percent: number): Point => ({ minutes, status: 'ready', percent }), wait = (minutes: number): Point => ({ minutes, status: 'pending' });
test('the base price predates the report and unfinished horizons carry no number', () => {
  const time = now + 30_000;                                     // published mid-minute
  const series = bars(now - 16 * MIN, 30, i => i < 16 ? 100 : 200);  // the minute containing the report already doubled
  const r = reactionFrom(series, time, now + 10 * MIN)!;
  assert.equal(r.base, 100); assert.equal(r.baseAt, now); assert.deepEqual(r.before, ready(-15, 0));
  assert.deepEqual(r.points, [ready(5, 100), wait(15), wait(60)]);
  assert.deepEqual(reactionFrom(series, now + 59_000, now + 5 * MIN)!.points[0], wait(5), 'the close exists, but five minutes have not passed');
  assert.deepEqual(reactionFrom(bars(now - 16 * MIN, 21, () => 100, true), now, now + 5 * MIN)!.points[0], { minutes: 5, status: 'missing' }, 'a forming candle is not a price');
  assert.equal(reactionFrom(series.filter(b => b.open !== now - MIN), time, now + 10 * MIN), undefined, 'a missing base bar is not approximated');
});

test('each horizon is read when due even after failures, and retries are bounded', () => {
  const at = (due: number, holes = false): MarketReaction => { const r = { base: 1, baseAt: now, before: ready(-15, 0), points: [5, 15, 60].map((minutes, i): Point => i >= due ? wait(minutes) : holes ? { minutes, status: 'missing' } : ready(minutes, 0)) }; return { ...r, market: { source: 'okx', type: 'perpetual' }, symbol: 'm', btc: r }; };
  assert.equal(nextRead(at(0), 'AAA', now, now + MIN, 0), 4 * MIN + 5000);
  assert.equal(nextRead(undefined, 'AAA', now, now + 6 * MIN, 0), 30_000);
  assert.equal(nextRead(undefined, 'AAA', now, now + 6 * MIN, 3), 9 * MIN + 5000, 'a failed 5m read still leaves the 15m read scheduled');
  assert.equal(nextRead({ ...at(1), btc: at(1, true).btc }, 'AAA', now, now + 6 * MIN, 0), 30_000, 'a BTC gap is retried');
  assert.equal(nextRead(at(3), 'AAA', now, now + 90 * MIN, 0), undefined);
  assert.equal(nextRead(at(3, true), 'AAA', now, now + 90 * MIN, 3), undefined);
  assert.equal(nextRead(at(2), 'AAA', now, now + 60 * MIN + 5000, 0), 1000, 'a reply that crossed the 60m mark is read again');
  assert.equal(nextRead('none', 'AAA', now, now + 90 * MIN, 0), undefined);
});

test('BTC comes from the same venue, and an outage is not an unlisted pair', async () => {
  const candles = (price: number) => bars(now - 16 * MIN, 79, i => i < 16 ? 100 : price).map(b => [b.open, 0, 0, 0, b.close, 0, 0, 0, '1']);
  const calls: string[] = [];
  const http = (spot: () => Response) => async (url: string) => {
    calls.push(url);
    if (url.includes('binance')) return url.includes('BTCUSDT') ? Response.json(candles(150)) : spot();
    return Response.json({ code: '0', data: candles(url.includes('BTC-') ? 102 : 105).toReversed() });
  };
  const signal = new AbortController().signal, clock = () => now + 90 * MIN;
  const r = (await readReaction('AAA', now, signal, http(() => new Response('{}', { status: 400 })), clock))!;
  assert.deepEqual(r.market, { source: 'okx', type: 'perpetual' }); assert.equal(r.points[2].percent, 5);
  assert.equal(r.btc?.points[2].percent, 2, 'not the 50% that BTC did on the other venue'); assert.equal(excessAt(r, 60), 3);
  assert.equal(excessAt({ ...r, btc: { ...r.btc!, baseAt: now + MIN } }, 60), undefined); assert.equal(excessAt({ ...r, btc: undefined }, 60), undefined);
  await assert.rejects(readReaction('AAA', now, signal, http(() => new Response(null, { status: 503 })), clock));
  calls.length = 0; assert.equal(await readReaction('A&symbol=B', now, signal, http(() => Response.json([])), clock), undefined); assert.equal(calls.length, 0);
});
