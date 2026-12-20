// node --import tsx scripts/agent-check.mjs [--live]
// Only --live contacts exchange public endpoints. Model transport is always local replay.
import assert from 'node:assert/strict';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import express from 'express';
import { attachCommunityResearch, createCommunityResearchService, createResearchService } from '../packages/agent-api/research-api.ts';
import { attachResearchMcp } from '../packages/agent-api/research-mcp.ts';
import { researchOpenApi } from '../packages/agent-api/research-openapi.ts';
import { researchResponseSchemas } from '../shared/research-response.ts';

const live = process.argv.includes('--live');
const directory = mkdtempDisposableSync(join(tmpdir(), 'coink-agent-'));
process.env.DATA_DIR = directory.path;
const transport = globalThis.fetch;
let mode = 'replay', modelCalls = 0, configured = false;
const settings = { provider: 'openai-compatible', baseUrl: 'https://replay.invalid/v1', model: 'local-replay', apiKey: 'replay-only', theme: 'dark', accountBalance: 1, riskPercent: 1 };
const service = createCommunityResearchService(undefined, () => configured ? settings : { ...settings, provider: 'local', apiKey: '' });
const app = express();
app.use(express.json());
attachCommunityResearch(app, service);
attachResearchMcp(app, service, () => ({ allow() {} }));
app.use((err, req, res, next) => res.status(err.status ?? (err.name === 'ZodError' ? 400 : 500)).json({ code: err.code, message: err.message }));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/api/v1`;

function replay(url) {
  const time = Date.now();
  const symbol = 'BTCUSDT';
  if (mode === 'offline' || (mode === 'partial' && url.hostname === 'www.okx.com')) throw Error('offline');
  switch (url.pathname.split('/').at(-1)) {
    case 'exchangeInfo': return { symbols: [{ symbol, baseAsset: 'BTC', quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true }] };
    case 'klines': return Array.from({ length: 120 }, (_, index) => {
      const hour = Math.floor(time / 3600000) - 119 + index;
      const price = 10_000 + index + 80 * Math.sin(index / 3);
      return [(mode === 'gap' && index === 40 ? hour + 1 : hour) * 3600000, price, price + 12, price - 12, price + 2, 50];
    });
    case 'depth': return { bids: [['10000', '1']], asks: [['10001', '2']] };
    case '24hr': return { symbol, closeTime: mode === 'stale' ? time - 300_000 : time,
      lastPrice: '10000', priceChangePercent: '0.5', highPrice: '10500', lowPrice: '9900', volume: '1200' };
    case 'premiumIndex': return { symbol, time, lastFundingRate: '-0.0001', markPrice: '10100', nextFundingTime: time + 3600000 };
    case 'openInterest': return { symbol, time, openInterest: '2345' };
    case 'fundingInfo': return [{ symbol, fundingIntervalHours: 4 }];
    default: return { code: '0', data: [{ instId: 'BTC-USDT-SWAP', ts: time, oiCcy: '340', markPx: '10105',
      fundingRate: '0.0002', fundingTime: time + 3600000, nextFundingTime: time + 9 * 3600000 }] };
  }
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input);
  if (url.hostname === 'replay.invalid') {
    modelCalls++;
    const request = JSON.parse(init.body);
    assert.equal(request.model, settings.model);
    const args = { ids: [], replace: true, reason: '证据不足，暂不选择结构。', analysis: '暂不判断方向，继续观察已收盘的价格结构。' };
    const call = { id: 'local-selection', type: 'function', function: { name: 'select_chart_structures', arguments: JSON.stringify(args) } };
    return Response.json({ model: settings.model, choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [call] } }] });
  }
  assert.ok(['data-api.binance.vision', 'fapi.binance.com', 'www.okx.com'].includes(url.hostname));
  return mode === 'live' && live ? transport(input, init) : Response.json(replay(url));
};
async function call(method, kind, params) {
  const mcp = method === 'MCP';
  const body = mcp ? { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: `coink_${kind}`, arguments: params } }
    : kind === 'analysis' ? params : undefined;
  const url = mcp ? `${base}/mcp` : `${base}/${kind}?${body ? '' : new URLSearchParams(params)}`;
  const response = await transport(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) } : undefined);
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  if (mcp) assert.ok(data.result?.structuredContent, JSON.stringify(data));
  return researchResponseSchemas[kind].parse(mcp ? data.result.structuredContent : data);
}

try {
  assert.throws(() => createResearchService().assertAvailable('market'), { code: 'server_market_disabled' });
  assert.equal(researchOpenApi('community').paths['/api/v1/market'].get.security.length, 0);
  assert.equal((await (await transport(`${base}/catalog`)).json()).analysisConfigured, false);
  await assert.rejects(service.run('analysis', {}), { code: 'model_not_configured' });
  await assert.rejects(service.run('derivatives', { symbol: 'BTCUSDC' }), { name: 'ZodError' });
  for (mode of ['offline', 'gap', 'stale']) await assert.rejects(service.run('market', {}), { code: 'market_evidence_unavailable' });
  mode = 'offline';
  await assert.rejects(service.run('derivatives', {}), { code: 'derivatives_unavailable' });
  mode = 'partial';
  const partial = await call('REST', 'derivatives', {});
  assert.deepEqual(partial.data.venues.map(v => v.venue), ['binance']);
  assert.ok(partial.warnings.length);
  configured = true;
  for (mode of live ? ['replay', 'live'] : ['replay']) {
    for (const method of ['REST', 'MCP']) {
      const market = await call(method, 'market', { symbol: 'BTC/USDT', limit: 120 });
      assert.equal(market.data.candles.length, 120);
      const derivatives = await call(method, 'derivatives', { symbol: 'BTCUSDT' });
      if (mode === 'replay') assert.deepEqual(derivatives.data.venues.map(v => v.fundingInterval.hours), [4, 8]);
      const evidence = await call(method, 'evidence', { limit: 120 });
      assert.equal(evidence.data.analysis.chart.snapshotId, evidence.provenance.snapshotId);
      const before = modelCalls;
      const analysis = await call(method, 'analysis', { limit: 120 });
      assert.equal(analysis.data.analysis.modelProvider, settings.model);
      assert.equal(modelCalls, before + 1);
      console.log(mode, method, market.data.symbol, market.data.candles.length, 'bars;',
        derivatives.data.venues.map(v => v.venue).join(', '), 'swaps;', evidence.data.evidence.length, 'evidence items; local model replay OK');
    }
  }
} finally {
  globalThis.fetch = transport;
  server.close();
  directory.remove();
}
