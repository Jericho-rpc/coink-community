**Coink 1.5.0 · 单 Agent 预览 / Single-agent preview** — [配置、工具与回滚 / Setup, tools and rollback](docs/v1.5.md)

# Coink Community 1.5.0 · Research preview

[简体中文](README.zh-CN.md) · [Research architecture](docs/v1.5.md) · [Changes](CHANGELOG.md) · [Terms and privacy](public/policies.html)

Coink is a local market research workspace. Its browser terminal connects directly to public exchange feeds. Compare spot and perpetual activity, inspect volume by price, review market news, annotate a chart and return to a frozen study. Coverage depends on the instrument, exchange and local network. No trading or custody.

## Start locally

Install Node.js 24.14+ and npm. From this directory run:

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:5173/ or use `npm run dev` for development. On Windows, after `npm ci`, `Coink-v1.5.cmd` uses http://127.0.0.1:5184/ and the previous preview workspace. Stop older instances using that workspace first. Back up your data before upgrading. The first build installs the pinned terminal dependencies. Use a local loopback address only. Community has no account boundary.

## Try it

1. Choose a market in Pro terminal. Gray means unavailable here, not zero activity. Check latency and actual coverage before comparing venues.
2. In AI analysis → Research models and tools select optional history, then Evidence. This is a data check with no model charge. The seven-day BTC levels are potential liquidation levels, not historical liquidation prints.
3. For model-assisted research, configure an OpenAI-compatible provider in settings or use server environment variables. Keep keys outside Git. Ask which markets led a move. Inspect citations, timing and missing periods. A follow-up uses saved evidence; Compare requests a fresh snapshot.
4. Data market shows the live Claw402 catalog. Prices are indicative. Only licensed, reviewed fixed-price endpoints can proceed to wallet signing. Payment is disabled without explicit per-route permissions and a verified recipient. No automatic payments. No model is required for tabular previews.

![Data market in Chrome, illustrative catalog prices](docs/data-market-v14.jpg)

The screenshot is from the Chinese interface. A catalog listing is not a checkout guarantee. A live CoinAnk BTC ETF quote and cancellation were verified in Chrome. Settlement and paid analysis have not been verified. No model credits or historical coverage are included.

## Development and license

See [development notes](docs/v1.5.md), [contributing](CONTRIBUTING.md), [security](SECURITY.md), and [upstream notices](THIRD_PARTY_NOTICES.md). MIT applies to Coink Community code. Data and dependencies retain their own terms. [Data: liquiditymapper.com](https://liquiditymapper.com/). Research and education only; no financial advice or returns guaranteed.
