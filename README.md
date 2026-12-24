> [!IMPORTANT]
> **Sponsorship** · [Contact CoinK](https://coink.si/contact?lang=en)
>
> <a href="https://apikey.fun/register?aff=A7KYEKXYYDLH"><img src="docs/sponsors/apikey-fan.png" width="246" alt="APIKEY.FAN, a CoinK sponsor"></a>

---

<p align="center"><img src="docs/brand/coink-lockup.svg" width="246" alt="CoinK"></p>
<h1 align="center">CoinK Community</h1>
<p align="center">Millisecond market intelligence and AI research on your own machine.</p>

<p align="center"><a href="https://coink.si">Website</a> · <a href="http://127.0.0.1:5173/guide.html#en">Documentation</a> · <a href="#quick-start">Quick start</a> · <a href="../../issues">Issues</a> · <a href="CONTRIBUTING.md#modules">Module map</a> · <a href="CONTRIBUTING.md">Contribute</a> · <a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><img alt="v1.10.3" src="https://img.shields.io/badge/version-1.10.3-2aa67c?style=flat-square"> <img alt="Apache 2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square"> <img alt="Node 24.14+" src="https://img.shields.io/badge/node-24.14%2B-485060?style=flat-square"></p>
<p align="center"><a href="https://github.com/coinksi/coink-community/releases/latest">Latest release</a> · <a href="docs/history-recorder.md">History recorder</a> · <a href="API.md">Agent API</a></p>

---

<details>
<summary>Contents</summary>

- [Workspace](#workspace)
  - [Market terminal](#market-terminal)
  - [Real-time news](#real-time-news)
  - [AI research](#ai-research)
  - [Data market](#data-market)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Developer guide](#developer-guide)
- [Contributors](#contributors)
- [Star history](#star-history)
- [Contact](#contact)
- [License](#license)

</details>

Study live order flow, compare data providers and connect breaking news to price action. Run CoinK locally without a hosted account.

## Workspace

### Market terminal

Track order flow with multi-timeframe charts, heatmaps, footprints and volume. Compare order book depth across exchanges and mark key levels with drawing tools.

![Market terminal with a BTC chart, trade markers and a multi-exchange order book](docs/showcase/en/terminal.png)

### Real-time news

Follow multiple news feeds, filter by symbol or keyword, open the original source and jump to the corresponding point on the chart. The screenshot shows CoinK on the web.

![CoinK web news workspace with the latest headlines, important news, Equation News and X Monitor](docs/showcase/en/news.png)

**News updates:** CoinK Community checks 1ms and Equation News every 30 seconds while the news workspace is visible. No account or news API key is needed. For real-time push, [try CoinK on the web](https://coink.si/news) with approved beta access.

### AI research

Investigate market moves using news and price data, inspect the cited sources and ask follow-up questions in the same session. The screenshot shows an example in Chinese.

![AI research workspace with a market analysis, source citations and session history](docs/showcase/zh-CN/ai-research.png)

### Data market

Browse API endpoints by provider or category, inspect available data and compare API plans with per-call x402 quotes.

![Data market catalog with provider filters, endpoint details and a per-call quote](docs/showcase/en/data-market.png)

<a name="installation"></a>

## Quick start

Install Node.js 24.14 or later, npm and Git. Run these commands from a writable directory.

```sh
git clone https://github.com/coinksi/coink-community.git
cd coink-community
npm ci
npm run build
npm start
```

**Open CoinK in your browser** at [http://127.0.0.1:5173](http://127.0.0.1:5173), or use the local address printed in the terminal if you configured a different port. Keep the terminal open while using CoinK. The app opens to the market terminal, and the top navigation links to News, Data market and AI research.

On Windows, you can also double-click `CoinK.cmd` from the project folder. The first build installs the chart engine from its own lockfile. Open `/guide.html` on your running server for order recovery, offline migration and browser export/import.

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

## Contributors

<table>
  <tr>
    <td align="center"><a href="https://github.com/coinksi"><img src="https://avatars.githubusercontent.com/u/84694804?v=4&amp;s=96" width="48" height="48" alt=""><br>coinksi</a></td>
    <td align="center"><a href="https://github.com/wangzhijun1999-source"><img src="https://avatars.githubusercontent.com/u/295070357?v=4&amp;s=96" width="48" height="48" alt=""><br>wangzhijun1999-source</a></td>
  </tr>
</table>

[All contributors](https://github.com/coinksi/coink-community/graphs/contributors)

## Star history

<a href="https://www.star-history.com/#coinksi/coink-community&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=coinksi/coink-community&amp;type=date&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=coinksi/coink-community&amp;type=date" alt="CoinK Community GitHub star history">
  </picture>
</a>

## Contact

CoinK Community · [Official contact email](mailto:admin@coink.si)

**Project link** · [coinksi/coink-community](https://github.com/coinksi/coink-community)

## License

Since v1.8.0, CoinK Community is licensed under [Apache-2.0](LICENSE). Earlier releases retain their [MIT terms](LICENSE-MIT). See [NOTICE](NOTICE) and [third-party notices](THIRD_PARTY_NOTICES.md) for independent components and data rights.
