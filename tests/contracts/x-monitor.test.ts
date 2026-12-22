import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { XService, backoff, classify, withReplies, xPost } from '../../packages/news/x-source.ts';
import { mountX } from '../../packages/news/x-routes.ts';
import { fastestRtt, formatAgo, formatMs, parseHandles, scanHandles, speedTone, successfulRtt, xReadState } from '../../packages/news/x-wire.ts';

type Row = Record<string, any>;
const start = Date.UTC(2026, 11, 22, 12, 0, 0);
const sec = (ms: number) => Math.floor(ms / 1000);
const avatar = 'https://pbs.twimg.com/profile_images/1/a_200x200.jpg';
const tweet = (id: number, created: number, extra: Row = {}, handle = 'alpha'): Row => ({
  id: String(id), text: 'tweet ' + id, created_timestamp: created,
  author: { screen_name: handle, name: handle.toUpperCase(), avatar_url: avatar },
  replies: 1, reposts: 2, likes: 3, views: 4, media: {}, replying_to: null, reposted_by: null, ...extra,
});

/** A stand-in for api.fxtwitter.com. Everything is synthetic. */
function world(handles: Record<string, number>, timelines: Record<number, Row[]>) {
  const w = {
    calls: [] as { path: string; init?: RequestInit }[],
    users: handles, timelines,
    broken: new Map<string, (path: string) => Response>(),
    live: 0, peak: 0, hold: 0,
    http: async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input)), path = url.pathname + url.search;
      w.calls.push({ path, init });
      w.live++; w.peak = Math.max(w.peak, w.live);
      try {
        if (w.hold) await new Promise(r => setTimeout(r, w.hold));
        const profile = /^\/2\/profile\/([^/]+)$/.exec(url.pathname), list = /^\/2\/profile\/id:(\d+)\/statuses$/.exec(url.pathname);
        const key = profile?.[1] ?? list?.[1] ?? '';
        const override = w.broken.get(key);
        if (override) return override(path);
        if (profile) {
          const id = w.users[profile[1].toLowerCase()];
          return id ? Response.json({ code: 200, message: 'OK', user: { id: String(id), screen_name: profile[1], name: profile[1].toUpperCase(), avatar_url: avatar } })
            : Response.json({ code: 404, message: 'User not found' }, { status: 404 });
        }
        if (list) {
          const since = Number(url.searchParams.get('since') || 0);
          // Measured against the public API: 204 when nothing is newer than `since`, otherwise the whole page.
          const rows = w.timelines[Number(list[1])] ?? [];
          return since && !rows.some(r => r.created_timestamp > since) ? new Response(null, { status: 204 }) : Response.json({ code: 200, results: rows });
        }
        return Response.json({ code: 404 }, { status: 404 });
      } finally { w.live--; }
    },
  };
  return w;
}
const clock = (t = start) => ({ now: () => t, set: (v: number) => { t = v; }, add: (v: number) => { t += v; } });

test('handles are parsed from names, mentions and links', () => {
  assert.deepEqual(parseHandles('@Elon, https://x.com/Polymarket/status/1 twitter.com/jack?s=20\nelon'), ['elon', 'polymarket', 'jack']);
  assert.deepEqual(parseHandles('x.com/home x.com/search too_long_name_over_15 bad-name ok_1'), ['ok_1']);
  assert.deepEqual(parseHandles(''), []);
  assert.deepEqual(scanHandles('bad name! ok_1 x.com/home'), { handles: ['bad', 'ok_1'], rejected: ['name!', 'x.com/home'] });
});

test('first poll resolves the id once, sends a plain request and reports the first page', async () => {
  const w = world({ alpha: 111 }, { 111: [tweet(3, sec(start) - 20), tweet(2, sec(start) - 90), tweet(1, sec(start) - 600, { replying_to: { screen_name: 'x' } })] });
  const c = clock(), service = new XService(w.http, c.now);
  const r = await service.poll(['alpha']);
  assert.equal(w.calls.length, 2);
  assert.equal(w.calls[0].path, '/2/profile/alpha');
  assert.equal(w.calls[1].path, '/2/profile/id:111/statuses?count=20&with_replies=true');
  for (const call of w.calls) {
    const headers = new Headers(call.init?.headers), init = call.init as Row;
    assert.equal(headers.get('user-agent'), 'CoinK (+https://coink.si)');
    assert.equal(headers.get('cache-control'), null);
    assert.equal(headers.get('pragma'), null);
    assert.equal(init.cache, undefined);
    assert.equal(init.redirect, 'manual');
    assert.ok(!call.path.includes('lang='));
  }
  assert.deepEqual(r.data.map(p => p.id), ['3', '2', '1']);
  assert.equal(r.data[2].isReply, true);
  assert.equal(r.accounts[0].lastPostAt, (sec(start) - 20) * 1000);
  assert.equal(r.accounts[0].ok, true);
  assert.equal(r.checked, start);
  assert.equal(r.stale, false);
});

test('results are shared inside the cache window, then fetched incrementally with since', async () => {
  const w = world({ alpha: 111 }, { 111: [tweet(1, sec(start) - 20)] });
  const c = clock(), service = new XService(w.http, c.now);
  await service.poll(['alpha']);
  c.add(10_000);
  await service.poll(['alpha']);
  assert.equal(w.calls.length, 2, 'a repeat inside the window must not reach upstream');
  c.add(20_000);
  const r = await service.poll(['alpha']);
  assert.equal(w.calls.length, 3);
  assert.equal(w.calls[2].path, `/2/profile/id:111/statuses?count=20&with_replies=true&since=${sec(start) - 20}`);
  assert.deepEqual(r.data.map(p => p.id), ['1'], '204 keeps the posts we already hold');
  assert.equal(r.accounts[0].ok, true);
  assert.equal(w.calls.filter(x => x.path === '/2/profile/alpha').length, 1, 'the id is cached');
});

/** Wraps a fake upstream so each request visibly takes the given number of milliseconds on the fake clock. */
const slow = (w: ReturnType<typeof world>, c: ReturnType<typeof clock>, ms: (path: string) => number) =>
  async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    const res = await w.http(input, init);
    c.add(ms(path));
    return res;
  };

test('the latest endpoint round trip is recorded per account, in milliseconds', async () => {
  const w = world({ alpha: 111, beta: 222 }, { 111: [tweet(1, sec(start) - 100)], 222: [tweet(2, sec(start) - 100, {}, 'beta')] });
  const c = clock();
  const times: Record<string, number> = { '/2/profile/alpha': 56, '/2/profile/id:111/statuses': 120, '/2/profile/beta': 300, '/2/profile/id:222/statuses': 3000 };
  const service = new XService(slow(w, c, p => times[p] ?? 0), c.now);
  // One account at a time: the fake clock is shared, so concurrent requests would add up.
  const alpha = (await service.poll(['alpha'])).accounts[0];
  assert.equal(alpha.rtt, 120, 'the most recent request wins, not the id lookup');
  assert.ok(alpha.rttAt > 0);
  const both = await service.poll(['alpha', 'beta']);
  assert.equal(both.accounts.find(a => a.handle === 'beta')!.rtt, 3000);
  // A 204 revalidation is a request too, so the figure follows the newest one.
  c.add(30_000);
  times['/2/profile/id:111/statuses'] = 56;
  const next = await service.poll(['alpha']);
  assert.equal(next.accounts[0].rtt, 56);
  assert.equal(next.accounts[0].kind, 'none');
});

test('a failed or timed out request keeps the last measured round trip', async () => {
  const w = world({ alpha: 111 }, { 111: [tweet(1, sec(start))] });
  const c = clock(), service = new XService(slow(w, c, p => p.includes('statuses') ? 80 : 10), c.now);
  assert.equal((await service.poll(['alpha'])).accounts[0].rtt, 80);
  w.broken.set('111', () => Response.json({ code: 500 }, { status: 500 }));
  c.add(30_000);
  const failed = await service.poll(['alpha']);
  assert.equal(failed.accounts[0].ok, false);
  assert.equal(failed.accounts[0].rtt, 80, 'an error response is still a measured round trip');
  // No response at all (network error) must not overwrite it with a meaningless number.
  const down = new XService(async () => { throw new TypeError('fetch failed'); }, c.now);
  const none = await down.poll(['alpha']);
  assert.equal(none.accounts[0].rtt, null);
  assert.equal(none.accounts[0].kind, 'network');
});

test('reposts are listed but never count as the account\'s last post', async () => {
  const w = world({ alpha: 111 }, { 111: [tweet(1, sec(start) - 100)] });
  const c = clock(), service = new XService(w.http, c.now);
  await service.poll(['alpha']);
  c.add(30_000);
  w.timelines[111].unshift(tweet(3, sec(start) - 50, { reposted_by: { screen_name: 'alpha' } }), tweet(2, sec(start) + 20));
  const r = await service.poll(['alpha']);
  assert.deepEqual(r.data.map(p => p.id), ['2', '3', '1']);
  assert.equal(r.data.find(p => p.id === '3')!.isRepost, true);
  assert.equal(r.accounts[0].lastPostAt, (sec(start) + 20) * 1000);
});

test('failures back off per account, alternate the timeline source, and do not disturb other accounts', async () => {
  const w = world({ alpha: 111, beta: 222 }, { 111: [tweet(1, sec(start) - 20)], 222: [tweet(2, sec(start) - 30, {}, 'beta')] });
  w.broken.set('111', () => Response.json({ code: 404 }, { status: 200 }));   // HTTP 200 wrapping a failure
  const c = clock(), service = new XService(w.http, c.now);
  const first = await service.poll(['alpha', 'beta']);
  assert.equal(first.accounts.find(a => a.handle === 'alpha')!.kind, 'not_found');
  assert.equal(first.accounts.find(a => a.handle === 'alpha')!.ok, false);
  assert.equal(first.accounts.find(a => a.handle === 'beta')!.ok, true);
  assert.deepEqual(first.data.map(p => p.id), ['2']);
  const used = w.calls.length;
  c.add(5_000);
  await service.poll(['alpha', 'beta']);
  assert.equal(w.calls.length, used, 'nothing is requested while backing off or fresh');
  w.broken.delete('111');
  c.add(60_000);
  w.calls.length = 0;
  const healed = await service.poll(['alpha', 'beta']);
  const timeline = w.calls.find(x => x.path.includes('/statuses') && x.path.includes('id:111'))!;
  assert.ok(!timeline.path.includes('with_replies'), 'the first retry uses the alternate source');
  assert.equal(healed.accounts.find(a => a.handle === 'alpha')!.ok, true);
  assert.ok(healed.data.some(p => p.id === '1'));
  assert.equal(withReplies(0), true);
  assert.equal(withReplies(1), false);
  assert.equal(withReplies(2), true);
});

test('429 honours Retry-After and malformed or mismatched bodies are rejected', async () => {
  const w = world({ alpha: 111, beta: 222, gamma: 333 }, { 111: [tweet(1, sec(start))], 222: [], 333: [] });
  w.broken.set('alpha', () => new Response('{}', { status: 429, headers: { 'retry-after': '120' } }));
  w.broken.set('beta', () => new Response('<html>oops</html>', { status: 200 }));
  w.broken.set('gamma', () => Response.json({ code: 200, user: { id: '999', screen_name: 'someone_else' } }));
  const c = clock(), service = new XService(w.http, c.now);
  const r = await service.poll(['alpha', 'beta', 'gamma']);
  const by = Object.fromEntries(r.accounts.map(a => [a.handle, a]));
  assert.equal(by.alpha.kind, 'limited');
  assert.ok(by.alpha.retryAt - start >= 120_000);
  assert.equal(by.beta.kind, 'format');
  assert.equal(by.gamma.kind, 'format');
  assert.equal(r.data.length, 0);
});

test('an account that keeps resolving to 404 is parked for half an hour', async () => {
  const w = world({}, {});
  const c = clock(), service = new XService(w.http, c.now);
  let last = await service.poll(['ghost']);
  for (let i = 0; i < 12 && !last.accounts[0].unresolvable; i++) {
    c.add(11 * 60_000);
    last = await service.poll(['ghost']);
  }
  assert.equal(last.accounts[0].unresolvable, true);
  assert.ok(last.accounts[0].retryAt - c.now() >= 25 * 60_000);
  const parked = w.calls.length;
  c.add(10 * 60_000);
  await service.poll(['ghost']);
  assert.equal(w.calls.length, parked, 'parked accounts are skipped');
  c.add(25 * 60_000);
  w.users.ghost = 444; w.timelines[444] = [tweet(1, sec(c.now()), {}, 'ghost')];
  const back = await service.poll(['ghost']);
  assert.equal(back.accounts[0].unresolvable, false);
  assert.equal(back.accounts[0].ok, true);
});

test('upstream concurrency never exceeds three', async () => {
  const names = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
  const w = world(Object.fromEntries(names.map((n, i) => [n, 100 + i])), Object.fromEntries(names.map((n, i) => [100 + i, [tweet(i + 1, sec(start), {}, n)]])));
  w.hold = 15;
  const r = await new XService(w.http, clock().now).poll(names);
  assert.equal(w.peak, 3);
  assert.equal(r.data.length, 8);
});

test('upstream content is reduced to safe fields', () => {
  const ok = xPost(tweet(7, 1_800_000_000, {
    media: { photos: [{ url: 'https://pbs.twimg.com/media/a.jpg?name=orig' }, { url: 'http://pbs.twimg.com/media/b.jpg' }, { url: 'https://evil.example/c.jpg' }, { url: 'javascript:alert(1)' }],
      videos: [{ url: 'https://video.twimg.com/v.mp4', thumbnail_url: 'https://pbs.twimg.com/amplify_video_thumb/1/img/t.jpg' }] },
    quote: { id: '8', text: 'quoted', author: { screen_name: 'beta', name: 'Beta' } },
    text: '<img src=x onerror=alert(1)>',
  }), 'alpha')!;
  assert.deepEqual(ok.media.map(m => [m.kind, m.url]), [['photo', 'https://pbs.twimg.com/media/a.jpg?name=medium'], ['video', 'https://pbs.twimg.com/amplify_video_thumb/1/img/t.jpg']]);
  assert.equal(ok.url, 'https://x.com/alpha/status/7');
  assert.equal(ok.quote?.url, 'https://x.com/beta/status/8');
  assert.equal(ok.text, '<img src=x onerror=alert(1)>', 'text stays plain text; the column never renders it as markup');
  assert.equal(xPost(tweet(7, 1_800_000_000, { author: { screen_name: '../etc', name: 'x' } }), 'alpha'), undefined);
  assert.equal(xPost(tweet(7, 1_800_000_000, { id: 'abc' }), 'alpha'), undefined);
  assert.equal(xPost(tweet(7, 0), 'alpha'), undefined);
  assert.equal(xPost(tweet(7, 1_800_000_000, { author: { screen_name: 'alpha', name: 'A', avatar_url: 'https://evil.example/a.png' } }), 'alpha')!.author.avatar, '');
});

test('classification and backoff', () => {
  assert.equal(classify(204, {}), 'none');
  assert.equal(classify(200, { code: 200 }), 'ok');
  assert.equal(classify(200, { code: 404 }), 'not_found');
  assert.equal(classify(404, {}), 'not_found');
  assert.equal(classify(429, {}), 'limited');
  assert.equal(classify(500, {}), 'upstream');
  assert.equal(classify(200, {}), 'upstream');
  assert.ok(backoff(1, 0.5) === 20_000 && backoff(2, 0.5) === 40_000);
  assert.ok(backoff(30, 1) <= 720_001, "capped at ten minutes plus jitter");
});

test('formatting helpers', () => {
  assert.equal(formatMs(56.4), '56ms');
  assert.equal(formatMs(3000), '3000ms');
  assert.equal(formatMs(-5), '0ms');
  assert.equal(formatAgo(start - 5_000, start, true), '5s ago');
  assert.equal(formatAgo(start - 7_200_000, start, false), '2 小时前');
  assert.deepEqual([56, 499, 500, 1499, 1500, 3000].map(speedTone), ['good', 'good', 'warn', 'warn', 'bad', 'bad']);
});

test('the fastest recent round trip ignores failed, stale and missing measurements', () => {
  const now = start;
  const a = (rtt: number | null, age: number, ok = true) => ({ rtt, rttAt: now - age, ok });
  assert.equal(fastestRtt([a(6, 0, false), a(200, 0)], now), 200);
  assert.equal(fastestRtt([a(6, 0, false)], now), null);
  assert.equal(successfulRtt(a(6, 0, false), now), null);
  assert.equal(fastestRtt([a(300, 1000), a(56, 2000), a(3000, 0)], now), 56);
  assert.equal(fastestRtt([a(10, 11 * 60_000), a(200, 5000)], now), 200, 'a measurement older than ten minutes is not current');
  assert.equal(fastestRtt([a(null, 0)], now), null);
  assert.equal(fastestRtt([], now), null);
});

test('empty monitor distinguishes no new posts, pending checks and failures', () => {
  const up = { ok: true, kind: 'none' } as const;
  const down = { ok: false, kind: 'limited' } as const;
  assert.equal(xReadState([up], false), 'ready');
  assert.equal(xReadState([up, undefined], false), 'pending');
  assert.equal(xReadState([up, down], false), 'failed');
  assert.equal(xReadState([up], true), 'failed');
});

test('the route validates handles and returns the service result', async () => {
  const w = world({ alpha: 111 }, { 111: [tweet(1, sec(start))] });
  const app = express();
  mountX(app, new XService(w.http, clock().now));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/news/x`;
  try {
    for (const bad of ['', '?handles=', '?handles=bad-name', '?handles=../x', '?handles=a&handles=b',
      '?handles=' + Array.from({ length: 21 }, (_, i) => 'u' + i).join(',')]) {
      assert.equal((await fetch(base + bad)).status, 400, bad);
    }
    assert.equal(w.calls.length, 0);
    const ok = await fetch(base + '?handles=Alpha,alpha');
    const body = await ok.json() as Row;
    assert.equal(ok.status, 200);
    assert.equal(body.data.length, 1);
    assert.equal(body.accounts.length, 1, 'duplicates collapse');
  } finally { server.close(); }
});
