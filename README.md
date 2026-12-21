<p align="center"><img src="docs/banner.svg" width="920" alt="CoinK"></p>
<h1 align="center">CoinK Community</h1>
<p align="center">Millisecond market intelligence and AI research on your own machine.</p>
<p align="center"><a href="https://coink.si">Website</a> · <a href="http://127.0.0.1:5173/guide.html#en">Documentation</a> · <a href="#installation">Quick start</a> · <a href="../../issues">Issues</a> · <a href="CONTRIBUTING.md#modules">Module map</a> · <a href="CONTRIBUTING.md">Contribute</a> · <a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><img alt="v1.10.2" src="https://img.shields.io/badge/version-1.10.2-2aa67c?style=flat-square"> <img alt="Apache 2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square"> <img alt="Node 24.14+" src="https://img.shields.io/badge/node-24.14%2B-485060?style=flat-square"></p>

[Latest release](https://github.com/coinksi/coink-community/releases/latest) · [History recorder](docs/history-recorder.md) · [Agent API](API.md)

The version above identifies this source tree. Open `/guide.html` on your running server for order recovery, offline migration and browser export/import.

**News updates:** CoinK Community checks 1ms and Equation News every 30 seconds while the news workspace is visible. No account or news API key is needed. For real-time push, [try CoinK on the web](https://coink.si/news) with approved beta access.

![Market terminal](public/showcase/chart.jpg)

Study live order flow, compare data providers and connect breaking news to price action. Run CoinK locally without a hosted account.

## Installation

Install Node.js 24.14 or later, npm and Git. Run from a writable directory.

```sh
git clone https://github.com/coinksi/coink-community.git
cd coink-community
npm ci
npm run build
npm start
```

Open the loopback URL printed by the server. Keep the service on localhost. The first build installs the chart engine from its own lockfile.

## Workspace

| [Terminal](public/showcase/chart.jpg) | [Data market](public/showcase/market.png) | [News](public/showcase/news.png) | [AI research](public/showcase/research.png) |
|---|---|---|---|
| Heatmaps, footprint, volume and drawings | Compare providers, API keys and x402 quotes | Three feeds and chart navigation | Follow-up questions, source inspection and session history |

<details><summary>Workspace examples</summary>

![Market](public/showcase/market.png)
![News](public/showcase/news.png)
![Research](public/showcase/research.png)

</details>

## Configuration

- In Settings, select your model endpoint and model ID and supply your own API key. Prompts and selected evidence go to that provider. Provider charges apply. Prefix caching depends on the provider.
- For new key storage stop the service, run `node scripts/configure-storage.mjs`, back up `.env` separately and restart. Restore the original `.env` for existing encrypted data. Enter licensed provider keys in Data market. Sign each paid request in your wallet.
- Local state defaults to `data/`. Protect the data directory and `.env`, and stop the server before taking backups. Never include them in reports or commits.

## Developer guide

[Modules and branches](CONTRIBUTING.md#modules) · [Project board](https://github.com/users/coinksi/projects/1) · [Live branches](https://github.com/coinksi/coink-community/branches) · [Open a PR](https://github.com/coinksi/coink-community/compare)

Working on AI research? Look for [feature/ai-analysis](https://github.com/coinksi/coink-community/branches?query=feature%2Fai-analysis) in the branch list and start in [packages/ai-research](packages/ai-research/). Run `npm ci` and `npm run dev` at the repository root, then open http://127.0.0.1:5173/ai. You can open a PR without an issue.

Other entry points: [Chart](packages/terminal/) · [Data market](packages/data-market/) · [News](packages/news/) · [Server](server/)

Run `npm run dev` for local development and `npm run build` for a production build. See [Contributing](CONTRIBUTING.md), [Security](SECURITY.md), [Code of conduct](CODE_OF_CONDUCT.md) and [Changelog](CHANGELOG.md).

[Architecture](ARCHITECTURE.md) · [Development](DEVELOPMENT.md) · [Contracts](API.md) · [Design](DESIGN.md) · [Releases](RELEASING.md)

## License

Since v1.8.0, CoinK Community is licensed under [Apache-2.0](LICENSE). Earlier releases retain their [MIT terms](LICENSE-MIT). See [NOTICE](NOTICE) and [third-party notices](THIRD_PARTY_NOTICES.md) for independent components and data rights.
