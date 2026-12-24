# Third-party notices

The professional market view runs LiquidityMapperFast's application and includes its original browser workers, WebAssembly kernels, history and levels clients. Data: [liquiditymapper.com](https://liquiditymapper.com/). Its [hosted data terms](https://liquiditymapper.com/terms/#data-credit) are separate from the MIT licence for the code. Hyperliquid levels use MarketLens and HyperTracker. The optional Community SSH package includes the upstream local server and `ws` with their licences.

The market workspace and optional personal recorder use modules from [LiquidityMapperFast](https://github.com/Karlheinzniebuhr/LiquidityMapperFast/tree/61e78a150d7456faed98c956a5b602c947d0141d), MIT (Copyright 2026 Karl). The workspace uses a TypeScript port of the anchored VWAP calculation in [Flowsurface indicator-engine](https://github.com/flowsurface-rs/flowsurface/tree/9b4a79fc827454598037c982be064e0cd1e5319b/indicator-engine), Apache-2.0. See `third-party/liquidity-mapper-fast` and `third-party/flowsurface-indicator-engine` for revisions, adaptation details and license texts. Both are included in `/order-flow-assets/licenses.txt`.

Coink is an independent implementation and is not affiliated with HaoLo.
Official application packages, website images and research captures are not distributed with the Community source export.

The chart uses TradingView's Lightweight Charts 5.2.1 under Apache License 2.0. Help → User guide & credits (`/guide.html`) includes the copyright, attribution link and the bundled licenses and notices. The chart displays the Coink watermark and uses Coink's own drawing overlays; it does not include the full TradingView Advanced Charts product or a Pine Script runtime.

The exact upstream LICENSE and NOTICE for v5.2.1 are included in `third-party/lightweight-charts/LICENSE` and `third-party/lightweight-charts/NOTICE` in both source editions. See `third-party/lightweight-charts/README.md` for their provenance and hashes. Upstream project: https://github.com/tradingview/lightweight-charts. Preserve these files and the user-accessible attribution when redistributing the chart library or a bundle containing it.

The professional view adapts [Order Flow Screener v2.5.0](https://github.com/zadescoxp/order-flow-screener/tree/9cc565bdc7f732bc19cfdff5056af34eef45b951) under Apache-2.0 for shared market subscriptions, analytics, themes, alerts and recording. See `third-party/order-flow-screener/README.md` and `LICENSE`. Its Geist fonts retain their SIL Open Font License. Its ten public exchange SDKs are maintained by Tiago Siebler / [Siebly](https://siebly.io/) and distributed under MIT. Browser builds include the license texts at `/order-flow-assets/licenses.txt`. Exchange names and logos identify the data sources and do not imply endorsement.

CoinK serves Geist and CoinK CJK from its own public assets. CoinK CJK is a renamed WOFF2 subset of [Noto Sans SC 2.004](https://github.com/notofonts/noto-cjk/blob/523d033d6cb47f4a80c58a35753646f5c3608a78/Sans/Variable/TTF/Subset/NotoSansSC-VF.ttf), covering GB2312 ideographs, Chinese punctuation and additional characters used by the bundled UI. The variable weight axis is retained. The upstream copyrights and SIL Open Font License 1.1 are shipped in public/Geist-OFL.txt and public/CoinK-CJK-OFL.txt.

TradingAgents indicators and citations — Copyright 2026 Tauric Research, Apache-2.0. See [source and provenance](third-party/tradingagents/README.md) and [license](third-party/tradingagents/LICENSE).

React, Express, Vite, Lucide and other dependencies retain their respective licenses and copyright notices. Their exact installed versions are recorded in package-lock.json; see each dependency's LICENSE/NOTICE files when redistributing dependency binaries or bundles.

Automation calendars use cron-parser 5.10.3 (MIT, Copyright 2014–2023 Harri Siirak), https://github.com/harrisiirak/cron-parser, and its Luxon dependency (MIT, Copyright 2019 JS Foundation and other contributors), https://github.com/moment/luxon. These packages run on the server; their original license files remain in the installed dependencies.

Thanks to [1ms.news](https://api.1ms.news/v1/docs) and [Equation News / 方程式新闻](https://eqn.news/api) for the REST news feeds. News items retain source attribution and link to the original publisher where provided. Coink does not grant rights to redistribute third-party news or market data. The default exchange-only chart does not request hosted history or levels; enabling these sources also enables their required visible data credit.

Since v1.8.0, CoinK Community uses Apache-2.0. See LICENSE-MIT for earlier work. These own-code terms do not replace the chart library's Apache License 2.0 or other dependency licenses. The private website extension is not distributed in the Community source export.

The feature-sequence logic in server/chan-segments.ts is adapted from chan.py,
https://github.com/Vespa314/chan.py, commit f8ca3b5e44d7166e2abd756a8e7fa816c79faebe.
Coink uses its own conservative segment-boundary and tentative-tail handling.
Its second feature sequence uses ordinary inclusion with per-element merge directions,
retains normalized elements when advancing the sequence, and requires a strict
high/low opposite fractal without a third recursive gap confirmation,
following lessons 67/71: https://czsc.readthedocs.io/en/0.9.6/_static/缠中说禅技术原理.html.
Actual covered price ranges are retained separately from structural segment
endpoints for subsequent feature and center calculations, following lesson 78:
https://www.fengmr.com/cld78ka.html (reprint of the original lesson).

MIT License

Copyright (c) 2022 Memos

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Coink 1.4 — public data catalog and client payments

The catalog is provided by https://claw402.ai/marketplace . Each supplier retains its data rights. Purchasing an API response does not transfer redistribution rights. The optional browser signer uses the x402 protocol packages (@x402/core, @x402/evm) and viem under their upstream licenses; see their distribution files. Data: https://liquiditymapper.com/ .


TradingAgents v1.0.3, Copyright 2026 Tauric Research, Apache-2.0. https://github.com/TauricResearch/TradingAgents/tree/1d94c9c3a81567987d56b14b093f98fa995b71cd . v103/ embeds agents, contracts, tools, data, engine and compute subsets. Coink changed module paths, narrowed barrel imports, added a tool budget and a stop condition, and reserved one final step. See third-party/tradingagents/LICENSE.

## Wallet connection (MIT)

- [RainbowKit](https://github.com/rainbow-me/rainbowkit) 2.2.11, Copyright (c) 2024 Rainbow
- [wagmi](https://github.com/wevm/wagmi) 2.19.5, Copyright (c) 2022-present weth, LLC
- [mipd](https://github.com/wevm/mipd) 0.0.7, Copyright (c) 2023-present weth, LLC
- [TanStack Query](https://github.com/TanStack/query) 5.108.7, Copyright (c) 2021-present Tanner Linsley

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
