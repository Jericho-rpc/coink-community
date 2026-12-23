import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import express from 'express';
import { apiTarget, finance } from '../../../server/providers17.ts';
import { dataMarket } from '../data-market.ts';
import { loadRule } from '../interpretation/registry.ts';
import { freePlan } from '../provider-plans.ts';
import { reserveSoso, checkSoso, SosoError, sosoDefaults, nextSoso, validateSoso } from '../sosovalue.ts';

const source = 'SoSoValue';
const rows = finance.filter((row) => row.source === source);
test('v1 catalog: fixed origin, documented inputs, independent evidence, header only', async () => {
  const key = randomBytes(22).toString('hex');
  const sample: Record<string, string> = {
    currency_id: '9007199254740999',
    project_id: '123',
    symbol: 'BTC',
    country_code: 'US',
    keyword: 'market news',
    event: 'S&P Global Services PMI',
  };
  assert.equal(rows.length, 38);
  for (const row of rows) {
    const rule = await loadRule(row.id);
    assert(rule);
    assert(rule.url.startsWith('https://sosovalue-1.gitbook.io/'));
    assert.equal(rule.path, row.path);
    assert.deepEqual(Object.keys(rule.params), row.fields);
    assert.equal(row.method, 'api');
    assert(!freePlan(row));
    const params = sosoDefaults(row.path);
    for (const k of row.required) params[k] ??= sample[k] ?? 'TEST';
    const query = (p: Record<string, string>) =>
      apiTarget({ ...row, status: 'ready', save: false, ai: false }, p, key);
    const { url, headers } = query(params);
    assert(String(url).startsWith('https://openapi.sosovalue.com/openapi/v1/'));
    assert(!String(url).includes(key));
    assert.equal(headers['x-soso-api-key'], key);
    assert(!headers.Authorization);
    assert.throws(() => query({ ...params, 'x-soso-api-key': key }));
    if (params.event) {
      assert(String(url).includes('S%26P%20Global%20Services%20PMI'));
      assert.throws(() => query({ ...params, event: '../rates' }));
    }
  }
});

test('page and millisecond cursors stop at the boundary; no implicit query', () => {
  const response = (total: number) => ({ code: 0, data: { list: [{}], page: 2, page_size: 20, total } });
  assert.deepEqual(nextSoso('/news', {}, response(41)), { page: '3', page_size: '20' });
  assert.equal(nextSoso('/news', {}, response(40)), undefined);
  const path = '/indices/{index_ticker}/klines';
  const data = { code: 0, data: [{ timestamp: 100 }, { timestamp: 200 }] };
  assert.deepEqual(nextSoso(path, { limit: '2', start_time: '100' }, data), { start_time: '201' });
  assert.equal(nextSoso(path, { limit: '2', end_time: '200' }, data), undefined);
  assert.equal(nextSoso(path, { limit: '2' }, data), undefined);
  assert.throws(() => validateSoso('/news/pick', { page_size: '19' }));
  assert.throws(() => validateSoso('/news', { page: '0' }));
  assert.throws(() => validateSoso('/news', { page_size: '101' }));
  assert.throws(() => validateSoso(path, { interval: '1h' }));
  assert.throws(() => validateSoso(path, { start_time: '1234567890' }));
  assert.throws(() => validateSoso('/etfs/summary-history', { start_date: '2024-02-31' }));
});
test('cooldown is per key, honors provider reset and both documented rate codes', () => {
  for (let i = 0; i < 20; i++) reserveSoso('a', 1000);
  assert.throws(() => reserveSoso('a', 2000), { wait: 59 });
  reserveSoso('b', 2000);
  reserveSoso('a', 61000);
  checkSoso(
    'c',
    new Response(null, { headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '65000' } }),
    { code: 0, data: null },
    61000,
  );
  assert.throws(() => reserveSoso('c', 62000), { wait: 3 });
  for (const code of [42901, 402901])
    assert.throws(
      () => checkSoso('d', new Response(null, { status: 429 }), { code, details: { retry_after: 45 } }, 1000),
      { wait: 45 },
    );
  for (const code of [400001, 400002, 400003, 400101, 400102, 400301, 400401, 400402, 500001, 500301])
    assert.throws(() => checkSoso('e', new Response(), { code }), SosoError);
  assert.throws(() => checkSoso('e', new Response(), { code: 0 }), SosoError);
});

test('encrypted setup, explicit verification, lossless receipt, errors and key removal', async () => {
  const root = mkdtempSync(join(tmpdir(), 'market-v1-'));
  const app = express();
  app.use(express.json());
  const prior = process.env.COINK_DATA_ENCRYPTION_KEY;
  process.env.COINK_DATA_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  const key = randomBytes(32).toString('hex');
  const realFetch = globalThis.fetch;
  dataMarket(app, join(root, 'workspace.json'), () => true).mount(() => root);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    const post = (route: string, data: unknown) =>
      realFetch('http://127.0.0.1:' + address.port + '/api/data-market/' + route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
    const run = () => post('query', { path: 'v17-1337', params: {} });
    let calls = 0;
    let response = Response.json({ code: 0, message: 'success', data: null });
    globalThis.fetch = async (url, opts) => {
      calls++;
      assert.equal(String(url), 'https://openapi.sosovalue.com/openapi/v1/market/overview');
      assert.equal(new Headers(opts?.headers).get('x-soso-api-key'), key);
      assert.equal(opts?.redirect, 'error');
      return response.clone();
    };
    assert((await post('providers', { source, value: key })).ok);
    assert.equal(calls, 0);
    assert((await post('verify', { source })).ok);
    assert.equal(calls, 1);
    const raw = '{"code":0,"message":"success","data":{"x":9007199254740993,"price":0.0000123400}}';
    response = new Response(raw);
    const result = (await (await run()).json()) as any;
    assert.equal(result.original.text, raw);
    assert.equal(result.readable, false);
    response = Response.json({ code: 400102, message: key }, { status: 401 });
    const expired = await run();
    assert.equal(expired.status, 422);
    assert(!(await expired.text()).includes(key));
    response = Response.json({ code: 0, data: { bad: key } });
    assert.equal((await run()).status, 502);
    response = Response.json({ code: 402901, details: { retry_after: 45 } }, { status: 429 });
    const limited = await run();
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '45');
    assert.equal((await run()).status, 429);
    assert.equal(calls, 5);
    assert((await post('providers', { source, value: '' })).ok);
    assert(!(await run()).ok);
    assert.equal(calls, 5);
  } finally {
    server.close();
    globalThis.fetch = realFetch;
    if (prior === undefined) delete process.env.COINK_DATA_ENCRYPTION_KEY;
    else process.env.COINK_DATA_ENCRYPTION_KEY = prior;
    rmSync(root, { recursive: true, force: true });
  }
});
