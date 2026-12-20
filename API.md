# Integration contracts

## Community: use the local research API · 本机研究接口

Start the Community server (`npm ci`, `npm run build`, `npm start`). Use the loopback URL it prints; replace `5173` below if the port differs. No hosted account, signature or wallet is required. Keep this interface local. A public origin or trusted reverse proxy disables it. The four tools use public observations only; they do not read personal positions, chat history or account balances.

启动后用终端输出的本机地址接入。以下三个 GET 不调用模型。`analysis` 使用设置中配置的模型服务，可能产生模型费用；只向可信任的本机客户端开放此能力。社区版 `requestId` 仅用于关联本次结果，不保证跨请求去重，断线后请核实用量，勿自动重试。

```sh
curl 'http://127.0.0.1:5173/api/v1/catalog'
curl 'http://127.0.0.1:5173/api/v1/market?symbol=BTCUSDT&interval=1h&limit=120'
curl 'http://127.0.0.1:5173/api/v1/derivatives?symbol=ETHUSDT'
curl 'http://127.0.0.1:5173/api/v1/evidence?symbol=BTCUSDT&interval=1h'
```

| REST | MCP | Result |
| --- | --- | --- |
| GET `/api/v1/market` | `coink_market` | Binance spot candles, 24 h ticker, indicators and depth when available. |
| GET `/api/v1/derivatives` | `coink_derivatives` | USDT perpetual funding rate per period, mark price and open interest, separated by venue. Only `symbol` is accepted. Never sum native Binance quantities with OKX coin quantities. |
| GET `/api/v1/evidence` | `coink_evidence` | Rule-based structures and drawing evidence with a frozen chart snapshot. No model call. |
| POST `/api/v1/analysis` | `coink_analysis` | Model explanation and checked drawing instructions. **May incur provider fees.** Set a compatible model URL, ID and API key in Settings before use. |

Streamable HTTP MCP URL: `http://127.0.0.1:5173/api/v1/mcp` (stateless POST). Schema: `/api/v1/openapi.json`. For example, discover the tools without invoking them:

```sh
curl -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' http://127.0.0.1:5173/api/v1/mcp
```

For `analysis`, send JSON such as `{"symbol":"BTCUSDT","interval":"1h","limit":120,"message":"分析当前市场结构"}`. The MCP arguments use the same fields as REST. Do not automatically retry an analysis: a failed response may still represent a completed model call. Each request freezes a new snapshot; compare `provenance.snapshotId` before reusing evidence. Candle open times use UTC seconds. `limit` is 60–500. See `/api/v1/catalog` for allowed intervals, methods, and `analysisConfigured`. Enabled means the adapter is installed, not that the exchange is reachable.

行情按请求从交易所获取，不依赖正在打开的图表。`400` 请检查交易对、周期和输入参数；`403 loopback_required` 请直接连接本机；`503 market_evidence_unavailable` 或 `derivatives_unavailable` 请检查系统时间、网络和交易所可用性；`503 model_not_configured` 请检查模型设置。单一来源失败时查看 `warnings`；缺失数据不是零。社区版外部研究接口不代付数据、不代客交易，也不提供后台预警所需的持续行情流。

Run `node --import tsx scripts/agent-check.mjs` offline, or `node --use-env-proxy --import tsx scripts/agent-check.mjs --live` to include public exchange requests. Both use a local model replay and no real model service.

## Workspace contracts

- Server: packages/contracts/edition.ts. IdentityAdapter gates access before routes. StorageAdapter scopes background workers and shutdown. ModelAdapter supplies research limits. UsageAdapter receives run receipts. DataAccessAdapter installs optional market services. Without an edition the local server uses its local permission checks.
- Browser: packages/contracts/workspace.ts. NewsAdapter accepts the current feed, active state, REST snapshot, sort and retry callback. WorkspaceExtensions supplies optional market actions and feedback. All modules must tolerate offline and paused states.
- GET /api/news?feed=important&sort=time selects latest-first. Default importance sorts by importance, source count, publication time and stable key. Times are epoch milliseconds. Keep the 24h window and minimum importance of 2.
- Use existing data and order endpoints for quote, explicit approval and readback. A quote is not payment. Do not retry unknown settlements or forward wallet signatures to an agent. New scopes require explicit approval. Agent tool definitions live in packages/agent-api in the public core.
- GET /api/health reports product version and availability. It does not establish account eligibility. Coordinate changes with both applications; add fields compatibly and preserve previous data readers.
