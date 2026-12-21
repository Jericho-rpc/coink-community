# 数据市场 · 供应商依据与待核实清单

[补证及回放差异](market-gaps.md)：下表中 505 个端点具有响应路径，另有 15 个从供应商客户端或字段说明找到部分依据；原 177 个缺口已补入 8 个实测结构、76 个上游映射与 88 个公开样例参考。另有 5 个端点仍需补证。下表是补证前的官方规范基线，不是实盘验证数。

补充依据：[CoinAnk 直连错误码](https://api-cn.doc.coinank.com/api-394180349.md)仅用于直连响应的 code；[SiftingIO 申报资料](https://sifting.io/docs/filings/get)、[财报](https://sifting.io/docs/financials/all)和[科目](https://sifting.io/docs/financials/concept)仅用于各自通道实际声明的字段。完整财报按解压后 8,000,000 字节限额接收，超限提示接收不完整。

核查日期：2026-12-22。697 个通道端点，235 个 x402、462 个 API。下表只统计公开资料；存在字段路径不等于定义、公式、单位或实盘已核实。响应样例与类型声明分别统计。

| 供应商 | 登记 | 有响应字段路径（不含演示） | 有结构示例 | 仅演示 | 无字段路径 |
|---|---:|---:|---:|---:|---:|
| vergex | 11 | 6 | 0 | 0 | 5 |
| nofxos | 18 | 0 | 0 | 0 | 18 |
| financial-data | 88 | 0 | 0 | 5 | 83 |
| coinank | 159 | 78 | 31 | 0 | 81 |
| cryptoquant | 336 | 336 | 251 | 0 | 0 |
| sifting | 85 | 85 | 0 | 0 | 0 |

按目录 ID 联接 shared/finance17.json 的请求参数、必填项、名称及通道与 packages/data-market/interpretation/providers 下的对应档案。params 记录可证实的参数定义和范围；fields 的 * 代表数组元素。缺少定义、单位、计算公式或时间口径时保持未知，不能用同名指标推断。AI / 导出由当前账户的端点许可与回执决定，不从文档推定授权。

补充资料：[Claw402 端点目录](https://claw402.ai/api/v1/catalog)、[NOFXOS](https://nofxos.ai/api-docs)、[Vergex 目录](https://claw402.ai/api/v1/marketplace/providers/vergex)、[SiftingIO 字段说明](https://sifting.io/llms-full.txt)、[CryptoQuant 全文](https://docs.cryptoquant.com/llms-full.txt)、[x402 Financial Data 接口说明](https://www.x402financialdata.com/llms.txt)。后者官网演示不作为真实响应契约。

## 优先补证

以下为官方规范缺少字段路径或只有首页示意的端点。优先索取对应通道的成功响应结构和字段字典；不能把直连示例当作付费通道的保证。未核实的五因子缩写不扩写，评分不转为概率。

- vergex：v17-0、v17-1、v17-2、v17-3、v17-4
- nofxos：v17-11、v17-12、v17-13、v17-14、v17-15、v17-16、v17-17、v17-18、v17-19、v17-20、v17-21、v17-22、v17-23、v17-24、v17-25、v17-26、v17-27、v17-28
- financial-data：v17-29、v17-30、v17-31、v17-32、v17-33、v17-34、v17-35、v17-36、v17-37、v17-38、v17-39、v17-40、v17-41、v17-42、v17-43、v17-44、v17-45、v17-46、v17-47、v17-48、v17-49、v17-50、v17-51、v17-52、v17-53、v17-55、v17-56、v17-57、v17-58、v17-59、v17-60、v17-61、v17-62、v17-63、v17-64、v17-65、v17-66、v17-67、v17-68、v17-69、v17-70、v17-71、v17-72、v17-73、v17-74、v17-75、v17-76、v17-77、v17-78、v17-79、v17-80、v17-81、v17-82、v17-83、v17-84、v17-85、v17-86、v17-92、v17-93、v17-94、v17-95、v17-97、v17-98、v17-99、v17-100、v17-101、v17-102、v17-103、v17-104、v17-107、v17-108、v17-117、v17-118、v17-119、v17-120、v17-121、v17-122、v17-123、v17-124、v17-125、v17-126、v17-127、v17-129、v17-130、v17-131、v17-132、v17-133、v17-134
- coinank：v17-159、v17-179、v17-1171、v17-1139、v17-1140、v17-1141、v17-1142、v17-1143、v17-1158、v17-1159、v17-1182、v17-1172、v17-1173、v17-1144、v17-1145、v17-1146、v17-1147、v17-1183、v17-1184、v17-1185、v17-1186、v17-1187、v17-1188、v17-1189、v17-1190、v17-1191、v17-1192、v17-1193、v17-1194、v17-1195、v17-1196、v17-1197、v17-1198、v17-1160、v17-1161、v17-1162、v17-1164、v17-1165、v17-1166、v17-1168、v17-1163、v17-1167、v17-1169、v17-1199、v17-1200、v17-1201、v17-1202、v17-1203、v17-1204、v17-1205、v17-1212、v17-1211、v17-1213、v17-1214、v17-1215、v17-1216、v17-1217、v17-1218、v17-1174、v17-1175、v17-1176、v17-1177、v17-1178、v17-1179、v17-1180、v17-1181、v17-1207、v17-1208、v17-1209、v17-1149、v17-1150、v17-1206、v17-1151、v17-1152、v17-1153、v17-1154、v17-1155、v17-1156、v17-1157、v17-1170、v17-1210

## 逐项索引

字段列为规范及示例提取的路径数，含父节点；说明列仅统计规范自带文字。请按列区分结构、定义和样例，不把有示例视作全部核实。

| ID | 供应商 | 通道 | 名称 | 路径及依据 | 字段 | 说明 | 响应示例 | 另一通道 |
|---|---|---|---|---|---:|---:|---:|---|
| v17-0 | Vergex | x402 | 牛熊雷达排行榜 | [/api/v1/vergex/direction-change/leaderboard](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1direction-change~1leaderboard/get) | 0 | 0 | 0 |  |
| v17-1 | Vergex | x402 | 牛熊雷达当前状态 | [/api/v1/vergex/direction-change/current](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1direction-change~1current/get) | 0 | 0 | 0 |  |
| v17-2 | Vergex | x402 | 牛熊雷达历史 | [/api/v1/vergex/direction-change/history](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1direction-change~1history/get) | 0 | 0 | 0 |  |
| v17-3 | Vergex | x402 | 巨鲸异动列表 | [/api/v1/vergex/whale-flashes](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1whale-flashes/get) | 0 | 0 | 0 |  |
| v17-4 | Vergex | x402 | 巨鲸异动详情 | [/api/v1/vergex/whale-flashes/detail](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1whale-flashes~1detail/get) | 0 | 0 | 0 |  |
| v17-5 | Vergex | x402 | 成本 / 清算热力图 | [/api/v1/vergex/cost-liquidation-heatmap](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1cost-liquidation-heatmap/get) | 36 | 34 | 0 |  |
| v17-6 | Vergex | x402 | Signal Lab | [/api/v1/vergex/signal-lab](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1signal-lab/get) | 51 | 49 | 0 |  |
| v17-7 | Vergex | x402 | 订单流排行 | [/api/v1/vergex/flow-markets](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1flow-markets/get) | 24 | 23 | 0 |  |
| v17-8 | Vergex | x402 | 信号排名 | [/api/v1/vergex/signal-ranking](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1signal-ranking/get) | 21 | 19 | 0 |  |
| v17-9 | Vergex | x402 | 持仓胜率分布 | [/api/v1/vergex/holder-winrate-map](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1holder-winrate-map/get) | 88 | 84 | 0 |  |
| v17-10 | Vergex | x402 | 持仓地址 | [/api/v1/vergex/holder-winrate-map/holders](https://claw402.ai/openapi.json#/paths/~1api~1v1~1vergex~1holder-winrate-map~1holders/get) | 18 | 16 | 0 |  |
| v17-11 | NOFXOS | x402 | AI500 高潜力币种列表（AI Score > 70） | [/api/v1/nofx/ai500/list](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1ai500~1list/get) | 0 | 0 | 0 |  |
| v17-12 | NOFXOS | x402 | AI500 整体指数统计数据 | [/api/v1/nofx/ai500/stats](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1ai500~1stats/get) | 0 | 0 | 0 |  |
| v17-13 | NOFXOS | x402 | AI300 量化模型排行（按资金流强度） | [/api/v1/nofx/ai300/list](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1ai300~1list/get) | 0 | 0 | 0 |  |
| v17-14 | NOFXOS | x402 | AI300 模型统计（按信号强度分布） | [/api/v1/nofx/ai300/stats](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1ai300~1stats/get) | 0 | 0 | 0 |  |
| v17-15 | NOFXOS | x402 | 持仓量增仓最大排行 | [/api/v1/nofx/oi/top-ranking](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1oi~1top-ranking/get) | 0 | 0 | 0 |  |
| v17-16 | NOFXOS | x402 | 持仓量减仓最大排行 | [/api/v1/nofx/oi/low-ranking](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1oi~1low-ranking/get) | 0 | 0 | 0 |  |
| v17-17 | NOFXOS | x402 | 净资金流入最大排行 | [/api/v1/nofx/netflow/top-ranking](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1netflow~1top-ranking/get) | 0 | 0 | 0 |  |
| v17-18 | NOFXOS | x402 | 净资金流出最大排行 | [/api/v1/nofx/netflow/low-ranking](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1netflow~1low-ranking/get) | 0 | 0 | 0 |  |
| v17-19 | NOFXOS | x402 | 价格涨跌幅排行（gainers & losers） | [/api/v1/nofx/price/ranking](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1price~1ranking/get) | 0 | 0 | 0 |  |
| v17-20 | NOFXOS | x402 | 多空比异常币种列表 | [/api/v1/nofx/long-short/list](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1long-short~1list/get) | 0 | 0 | 0 |  |
| v17-21 | NOFXOS | x402 | 最高正资金费率排行 | [/api/v1/nofx/funding-rate/top](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1funding-rate~1top/get) | 0 | 0 | 0 |  |
| v17-22 | NOFXOS | x402 | 最低负资金费率排行 | [/api/v1/nofx/funding-rate/low](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1funding-rate~1low/get) | 0 | 0 | 0 |  |
| v17-23 | NOFXOS | x402 | 未平仓合约市值排行 | [/api/v1/nofx/oi-cap/ranking](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1oi-cap~1ranking/get) | 0 | 0 | 0 |  |
| v17-24 | NOFXOS | x402 | Upbit 热门币种排行（按交易量） | [/api/v1/nofx/upbit/hot](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1upbit~1hot/get) | 0 | 0 | 0 |  |
| v17-25 | NOFXOS | x402 | Upbit 净流入排行 | [/api/v1/nofx/upbit/netflow/top-ranking](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1upbit~1netflow~1top-ranking/get) | 0 | 0 | 0 |  |
| v17-26 | NOFXOS | x402 | Upbit 净流出排行 | [/api/v1/nofx/upbit/netflow/low-ranking](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1upbit~1netflow~1low-ranking/get) | 0 | 0 | 0 |  |
| v17-27 | NOFXOS | x402 | 订单簿热力图概览（全币种） | [/api/v1/nofx/heatmap/list](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1heatmap~1list/get) | 0 | 0 | 0 |  |
| v17-28 | NOFXOS | x402 | 今日最热搜查询币种排行 | [/api/v1/nofx/query-rank/list](https://claw402.ai/openapi.json#/paths/~1api~1v1~1nofx~1query-rank~1list/get) | 0 | 0 | 0 |  |
| v17-29 | x402 Financial Data | x402 | 技术指标 | [/indicators/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1indicators~1{ticker}/get) | 10 | 0 | 0 |  |
| v17-30 | x402 Financial Data | x402 | 财报 | [/earnings/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1earnings~1{ticker}/get) | 5 | 0 | 0 |  |
| v17-31 | x402 Financial Data | x402 | Get Analyst | [/analyst/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1analyst~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-32 | x402 Financial Data | x402 | 历史行情 | [/history/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1history~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-33 | x402 Financial Data | x402 | 宏观日历 | [/macro-calendar](https://www.x402financialdata.com/openapi.json#/paths/~1macro-calendar/get) | 0 | 0 | 0 |  |
| v17-34 | x402 Financial Data | x402 | 收益率曲线 | [/yield-curve](https://www.x402financialdata.com/openapi.json#/paths/~1yield-curve/get) | 0 | 0 | 0 |  |
| v17-35 | x402 Financial Data | x402 | Get Economic Indicators | [/economic-indicators](https://www.x402financialdata.com/openapi.json#/paths/~1economic-indicators/get) | 0 | 0 | 0 |  |
| v17-36 | x402 Financial Data | x402 | Get Market Risk Sentiment | [/market-risk-sentiment](https://www.x402financialdata.com/openapi.json#/paths/~1market-risk-sentiment/get) | 0 | 0 | 0 |  |
| v17-37 | x402 Financial Data | x402 | Get Jobless Claims | [/jobless-claims](https://www.x402financialdata.com/openapi.json#/paths/~1jobless-claims/get) | 0 | 0 | 0 |  |
| v17-38 | x402 Financial Data | x402 | 美股报价 | [/quote/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1quote~1{ticker}/get) | 7 | 0 | 0 |  |
| v17-39 | x402 Financial Data | x402 | Get Options | [/options/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1options~1{ticker}/get) | 5 | 0 | 0 |  |
| v17-40 | x402 Financial Data | x402 | Get News | [/news/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1news~1{ticker}/get) | 6 | 0 | 0 |  |
| v17-41 | x402 Financial Data | x402 | Get Movers | [/movers](https://www.x402financialdata.com/openapi.json#/paths/~1movers/get) | 0 | 0 | 0 |  |
| v17-42 | x402 Financial Data | x402 | Get Insider Activity | [/insider-activity/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1insider-activity~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-43 | x402 Financial Data | x402 | Get Dividends | [/dividends/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1dividends~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-44 | x402 Financial Data | x402 | 恐惧与贪婪指数 | [/fear-greed](https://www.x402financialdata.com/openapi.json#/paths/~1fear-greed/get) | 0 | 0 | 0 |  |
| v17-45 | x402 Financial Data | x402 | Get Prediction Markets | [/prediction-markets](https://www.x402financialdata.com/openapi.json#/paths/~1prediction-markets/get) | 0 | 0 | 0 |  |
| v17-46 | x402 Financial Data | x402 | 加密货币批量报价 | [/crypto-prices](https://www.x402financialdata.com/openapi.json#/paths/~1crypto-prices/get) | 0 | 0 | 0 |  |
| v17-47 | x402 Financial Data | x402 | 加密货币汇率 | [/crypto-pair/{base}/{quote}](https://www.x402financialdata.com/openapi.json#/paths/~1crypto-pair~1{base}~1{quote}/get) | 0 | 0 | 0 |  |
| v17-48 | x402 Financial Data | x402 | Get Crypto Leverage | [/crypto-leverage/{symbol}](https://www.x402financialdata.com/openapi.json#/paths/~1crypto-leverage~1{symbol}/get) | 0 | 0 | 0 |  |
| v17-49 | x402 Financial Data | x402 | Get Wallet Balance | [/wallet-balance/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1wallet-balance~1{address}/get) | 0 | 0 | 0 |  |
| v17-50 | x402 Financial Data | x402 | Get Wallet Transactions | [/wallet-transactions/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1wallet-transactions~1{address}/get) | 0 | 0 | 0 |  |
| v17-51 | x402 Financial Data | x402 | Get Internal Transactions Route | [/internal-transactions/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1internal-transactions~1{address}/get) | 0 | 0 | 0 |  |
| v17-52 | x402 Financial Data | x402 | Get Token Transfers Route | [/token-transfers/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1token-transfers~1{address}/get) | 0 | 0 | 0 |  |
| v17-53 | x402 Financial Data | x402 | Get Token Balance Route | [/token-balance/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1token-balance~1{address}/get) | 0 | 0 | 0 |  |
| v17-55 | x402 Financial Data | x402 | Get Gas Oracle Route | [/gas-oracle](https://www.x402financialdata.com/openapi.json#/paths/~1gas-oracle/get) | 0 | 0 | 0 |  |
| v17-56 | x402 Financial Data | x402 | Get Nft Transfers Route | [/nft-transfers/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1nft-transfers~1{address}/get) | 0 | 0 | 0 |  |
| v17-57 | x402 Financial Data | x402 | Get Eth Supply Route | [/eth-supply](https://www.x402financialdata.com/openapi.json#/paths/~1eth-supply/get) | 0 | 0 | 0 |  |
| v17-58 | x402 Financial Data | x402 | Get Block By Timestamp Route | [/block-by-timestamp](https://www.x402financialdata.com/openapi.json#/paths/~1block-by-timestamp/get) | 0 | 0 | 0 |  |
| v17-59 | x402 Financial Data | x402 | Get Transaction Status Route | [/transaction-status/{tx_hash}](https://www.x402financialdata.com/openapi.json#/paths/~1transaction-status~1{tx_hash}/get) | 0 | 0 | 0 |  |
| v17-60 | x402 Financial Data | x402 | Get Contract Creator Route | [/contract-creator/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1contract-creator~1{address}/get) | 0 | 0 | 0 |  |
| v17-61 | x402 Financial Data | x402 | Get Multi Balance Route | [/multi-balance](https://www.x402financialdata.com/openapi.json#/paths/~1multi-balance/get) | 0 | 0 | 0 |  |
| v17-62 | x402 Financial Data | x402 | Get Token Supply Route | [/token-supply/{contract_address}](https://www.x402financialdata.com/openapi.json#/paths/~1token-supply~1{contract_address}/get) | 0 | 0 | 0 |  |
| v17-63 | x402 Financial Data | x402 | Get Eth Price Route | [/eth-price](https://www.x402financialdata.com/openapi.json#/paths/~1eth-price/get) | 0 | 0 | 0 |  |
| v17-64 | x402 Financial Data | x402 | Get Housing Market | [/housing-market](https://www.x402financialdata.com/openapi.json#/paths/~1housing-market/get) | 0 | 0 | 0 |  |
| v17-65 | x402 Financial Data | x402 | Get Transaction Count Route | [/transaction-count/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1transaction-count~1{address}/get) | 0 | 0 | 0 |  |
| v17-66 | x402 Financial Data | x402 | Get Financials | [/financials/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1financials~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-67 | x402 Financial Data | x402 | Get Labor Market | [/labor-market](https://www.x402financialdata.com/openapi.json#/paths/~1labor-market/get) | 0 | 0 | 0 |  |
| v17-68 | x402 Financial Data | x402 | Get Prediction Market Detail | [/prediction-market/{source}/{market_id}](https://www.x402financialdata.com/openapi.json#/paths/~1prediction-market~1{source}~1{market_id}/get) | 0 | 0 | 0 |  |
| v17-69 | x402 Financial Data | x402 | Get Money Supply | [/money-supply](https://www.x402financialdata.com/openapi.json#/paths/~1money-supply/get) | 0 | 0 | 0 |  |
| v17-70 | x402 Financial Data | x402 | Get Company Profile | [/company-profile/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1company-profile~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-71 | x402 Financial Data | x402 | Get Volatility | [/volatility/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1volatility~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-72 | x402 Financial Data | x402 | Get Wallet Overview | [/wallet-overview/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1wallet-overview~1{address}/get) | 0 | 0 | 0 |  |
| v17-73 | x402 Financial Data | x402 | Get Defi Protocol | [/defi-protocol/{slug}](https://www.x402financialdata.com/openapi.json#/paths/~1defi-protocol~1{slug}/get) | 0 | 0 | 0 |  |
| v17-74 | x402 Financial Data | x402 | Get Stablecoins | [/stablecoins](https://www.x402financialdata.com/openapi.json#/paths/~1stablecoins/get) | 0 | 0 | 0 |  |
| v17-75 | x402 Financial Data | x402 | Get Defi Yields | [/defi-yields](https://www.x402financialdata.com/openapi.json#/paths/~1defi-yields/get) | 0 | 0 | 0 |  |
| v17-76 | x402 Financial Data | x402 | Get Sec Filings | [/sec-filings/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1sec-filings~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-77 | x402 Financial Data | x402 | Get Congress Trades | [/congress-trades/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1congress-trades~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-78 | x402 Financial Data | x402 | Get Trending Markets | [/trending-markets](https://www.x402financialdata.com/openapi.json#/paths/~1trending-markets/get) | 0 | 0 | 0 |  |
| v17-79 | x402 Financial Data | x402 | Get Producer Prices | [/producer-prices](https://www.x402financialdata.com/openapi.json#/paths/~1producer-prices/get) | 0 | 0 | 0 |  |
| v17-80 | x402 Financial Data | x402 | Get Crypto Market Overview | [/crypto-market-overview](https://www.x402financialdata.com/openapi.json#/paths/~1crypto-market-overview/get) | 0 | 0 | 0 |  |
| v17-81 | x402 Financial Data | x402 | 加密货币历史价格 | [/crypto-history/{symbol}](https://www.x402financialdata.com/openapi.json#/paths/~1crypto-history~1{symbol}/get) | 0 | 0 | 0 |  |
| v17-82 | x402 Financial Data | x402 | 加密货币涨跌排行 | [/crypto-movers](https://www.x402financialdata.com/openapi.json#/paths/~1crypto-movers/get) | 0 | 0 | 0 |  |
| v17-83 | x402 Financial Data | x402 | Get Defi Dex Volume | [/defi-dex-volume](https://www.x402financialdata.com/openapi.json#/paths/~1defi-dex-volume/get) | 0 | 0 | 0 |  |
| v17-84 | x402 Financial Data | x402 | Get Prediction Market Series | [/prediction-market-series/{series_ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1prediction-market-series~1{series_ticker}/get) | 0 | 0 | 0 |  |
| v17-85 | x402 Financial Data | x402 | Get Prediction Market Event | [/prediction-market-event/{slug}](https://www.x402financialdata.com/openapi.json#/paths/~1prediction-market-event~1{slug}/get) | 0 | 0 | 0 |  |
| v17-86 | x402 Financial Data | x402 | Get Crypto Correlation | [/crypto-correlation/{symbol}](https://www.x402financialdata.com/openapi.json#/paths/~1crypto-correlation~1{symbol}/get) | 0 | 0 | 0 |  |
| v17-92 | x402 Financial Data | x402 | Get Token Price | [/token-price/{chain}/{contract}](https://www.x402financialdata.com/openapi.json#/paths/~1token-price~1{chain}~1{contract}/get) | 0 | 0 | 0 |  |
| v17-93 | x402 Financial Data | x402 | Get Options Max Pain | [/options-max-pain/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1options-max-pain~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-94 | x402 Financial Data | x402 | Get Fred Series | [/fred/{series}](https://www.x402financialdata.com/openapi.json#/paths/~1fred~1{series}/get) | 0 | 0 | 0 |  |
| v17-95 | x402 Financial Data | x402 | Get Prediction Market History | [/prediction-market-history/{slug}](https://www.x402financialdata.com/openapi.json#/paths/~1prediction-market-history~1{slug}/get) | 0 | 0 | 0 |  |
| v17-97 | x402 Financial Data | x402 | Get Stock Verdict | [/verdict/stock/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1verdict~1stock~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-98 | x402 Financial Data | x402 | Get Token Verdict | [/verdict/token/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1verdict~1token~1{address}/get) | 0 | 0 | 0 |  |
| v17-99 | x402 Financial Data | x402 | Get Market Brief | [/signal/market-brief](https://www.x402financialdata.com/openapi.json#/paths/~1signal~1market-brief/get) | 0 | 0 | 0 |  |
| v17-100 | x402 Financial Data | x402 | Get Base Balance | [/base/balance/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1base~1balance~1{address}/get) | 0 | 0 | 0 |  |
| v17-101 | x402 Financial Data | x402 | Get Base Block Number | [/base/block-number](https://www.x402financialdata.com/openapi.json#/paths/~1base~1block-number/get) | 0 | 0 | 0 |  |
| v17-102 | x402 Financial Data | x402 | Get Base Gas | [/base/gas](https://www.x402financialdata.com/openapi.json#/paths/~1base~1gas/get) | 0 | 0 | 0 |  |
| v17-103 | x402 Financial Data | x402 | Get Base Token Balance | [/base/token-balance/{address}/{contract}](https://www.x402financialdata.com/openapi.json#/paths/~1base~1token-balance~1{address}~1{contract}/get) | 0 | 0 | 0 |  |
| v17-104 | x402 Financial Data | x402 | Get Base Tx | [/base/tx/{tx_hash}](https://www.x402financialdata.com/openapi.json#/paths/~1base~1tx~1{tx_hash}/get) | 0 | 0 | 0 |  |
| v17-107 | x402 Financial Data | x402 | Get Base Token Transfers | [/base/token-transfers/{address}/{contract}](https://www.x402financialdata.com/openapi.json#/paths/~1base~1token-transfers~1{address}~1{contract}/get) | 0 | 0 | 0 |  |
| v17-108 | x402 Financial Data | x402 | Get Base Chain Info | [/base/chain-info](https://www.x402financialdata.com/openapi.json#/paths/~1base~1chain-info/get) | 0 | 0 | 0 |  |
| v17-117 | x402 Financial Data | x402 | Get 13F | [/13f/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~113f~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-118 | x402 Financial Data | x402 | Get Sec Xbrl | [/sec-xbrl/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1sec-xbrl~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-119 | x402 Financial Data | x402 | Get Prediction Market Movers | [/prediction-market-movers](https://www.x402financialdata.com/openapi.json#/paths/~1prediction-market-movers/get) | 0 | 0 | 0 |  |
| v17-120 | x402 Financial Data | x402 | Get Prediction Market Arb | [/prediction-market-arb/{slug}](https://www.x402financialdata.com/openapi.json#/paths/~1prediction-market-arb~1{slug}/get) | 0 | 0 | 0 |  |
| v17-121 | x402 Financial Data | x402 | 永续合约资金费率 | [/perp-funding/{symbol}](https://www.x402financialdata.com/openapi.json#/paths/~1perp-funding~1{symbol}/get) | 0 | 0 | 0 |  |
| v17-122 | x402 Financial Data | x402 | Get Hyperliquid Positions | [/hyperliquid/positions/{address}](https://www.x402financialdata.com/openapi.json#/paths/~1hyperliquid~1positions~1{address}/get) | 0 | 0 | 0 |  |
| v17-123 | x402 Financial Data | x402 | Get Hyperliquid Whale Flow | [/hyperliquid/whale-flow/{symbol}](https://www.x402financialdata.com/openapi.json#/paths/~1hyperliquid~1whale-flow~1{symbol}/get) | 0 | 0 | 0 |  |
| v17-124 | x402 Financial Data | x402 | Get Trending Tokens | [/trending-tokens](https://www.x402financialdata.com/openapi.json#/paths/~1trending-tokens/get) | 0 | 0 | 0 |  |
| v17-125 | x402 Financial Data | x402 | Get Token Safety | [/token-safety/{chain}/{contract}](https://www.x402financialdata.com/openapi.json#/paths/~1token-safety~1{chain}~1{contract}/get) | 0 | 0 | 0 |  |
| v17-126 | x402 Financial Data | x402 | Get Watchlist Verdict | [/watchlist-verdict](https://www.x402financialdata.com/openapi.json#/paths/~1watchlist-verdict/get) | 0 | 0 | 0 |  |
| v17-127 | x402 Financial Data | x402 | Get Multi Quote | [/multi-quote](https://www.x402financialdata.com/openapi.json#/paths/~1multi-quote/get) | 0 | 0 | 0 |  |
| v17-129 | x402 Financial Data | x402 | Get Perp Verdict | [/perp-verdict/{symbol}](https://www.x402financialdata.com/openapi.json#/paths/~1perp-verdict~1{symbol}/get) | 0 | 0 | 0 |  |
| v17-130 | x402 Financial Data | x402 | Get New Pairs Verdict | [/new-pairs-verdict](https://www.x402financialdata.com/openapi.json#/paths/~1new-pairs-verdict/get) | 0 | 0 | 0 |  |
| v17-131 | x402 Financial Data | x402 | Get Options Signal | [/options-signal/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1options-signal~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-132 | x402 Financial Data | x402 | Get Defi Yield Verdict | [/defi-yield-verdict](https://www.x402financialdata.com/openapi.json#/paths/~1defi-yield-verdict/get) | 0 | 0 | 0 |  |
| v17-133 | x402 Financial Data | x402 | Get Crypto Dip | [/crypto-dip/{symbol}](https://www.x402financialdata.com/openapi.json#/paths/~1crypto-dip~1{symbol}/get) | 0 | 0 | 0 |  |
| v17-134 | x402 Financial Data | x402 | Get Earnings Verdict | [/earnings-verdict/{ticker}](https://www.x402financialdata.com/openapi.json#/paths/~1earnings-verdict~1{ticker}/get) | 0 | 0 | 0 |  |
| v17-139 | CoinAnk | api | 美股BTCETF | [/api/etf/getUsBtcEtf](https://api-cn.doc.coinank.com/api-394180420.md) | 30 | 23 | 0 | v17-1139 |
| v17-140 | CoinAnk | api | 美股ETHETF | [/api/etf/getUsEthEtf](https://api-cn.doc.coinank.com/api-394180421.md) | 30 | 23 | 0 | v17-1140 |
| v17-141 | CoinAnk | api | 美股BTC ETF净流入流出 | [/api/etf/usBtcInflow](https://api-cn.doc.coinank.com/api-394180422.md) | 12 | 3 | 0 | v17-1141 |
| v17-142 | CoinAnk | api | 美股ETH ETF净流入流出 | [/api/etf/usEthInflow](https://api-cn.doc.coinank.com/api-394180423.md) | 12 | 3 | 0 | v17-1142 |
| v17-143 | CoinAnk | api | 港股ETH ETF净流入流出 | [/api/etf/hkEtfInflow](https://api-cn.doc.coinank.com/api-394180424.md) | 16 | 12 | 0 | v17-1143 |
| v17-144 | CoinAnk | api | 交易对最新价格 | [/api/instruments/getLastPrice](https://api-cn.doc.coinank.com/api-394180351.md) | 7 | 3 | 0 | v17-1144 |
| v17-145 | CoinAnk | api | 获取币种市值 | [/api/instruments/getCoinMarketCap](https://api-cn.doc.coinank.com/api-394180352.md) | 9 | 4 | 0 | v17-1145 |
| v17-146 | CoinAnk | api | 支持的币种 | [/api/baseCoin/list](https://api-cn.doc.coinank.com/api-394180353.md) | 4 | 0 | 1 | v17-1146 |
| v17-147 | CoinAnk | api | 支持的交易对 | [/api/baseCoin/symbols](https://api-cn.doc.coinank.com/api-394180354.md) | 7 | 0 | 0 | v17-1147 |
| v17-148 | CoinAnk | api | 合约聚合行情 | [/api/instruments/agg](https://api-cn.doc.coinank.com/api-394180348.md) | 28 | 2 | 0 |  |
| v17-149 | CoinAnk | api | 实时资金流入流出 | [/api/fund/fundReal](https://api-cn.doc.coinank.com/api-394180378.md) | 25 | 1 | 0 | v17-1149 |
| v17-150 | CoinAnk | api | 历史资金流入流出 | [/api/fund/getFundHisList](https://api-cn.doc.coinank.com/api-394180379.md) | 20 | 3 | 0 | v17-1150 |
| v17-151 | CoinAnk | api | 历史结算资金费率 | [/api/fundingRate/hist](https://api-cn.doc.coinank.com/api-394180380.md) | 25 | 1 | 1 | v17-1151 |
| v17-152 | CoinAnk | api | 实时资金费率 | [/api/fundingRate/current](https://api-cn.doc.coinank.com/api-394180381.md) | 165 | 8 | 1 | v17-1152 |
| v17-153 | CoinAnk | api | 累计资金费率 | [/api/fundingRate/accumulated](https://api-cn.doc.coinank.com/api-394180382.md) | 106 | 6 | 0 | v17-1153 |
| v17-154 | CoinAnk | api | 交易对资金费率历史 | [/api/fundingRate/indicator](https://api-cn.doc.coinank.com/api-394180383.md) | 6 | 2 | 0 | v17-1154 |
| v17-155 | CoinAnk | api | 交易对资金费率k线 | [/api/fundingRate/kline](https://api-cn.doc.coinank.com/api-394180384.md) | 9 | 5 | 1 | v17-1155 |
| v17-156 | CoinAnk | api | 加权资金费率 | [/api/fundingRate/getWeiFr](https://api-cn.doc.coinank.com/api-394180385.md) | 7 | 3 | 0 | v17-1156 |
| v17-157 | CoinAnk | api | 资金费率热力图 | [/api/fundingRate/frHeatmap](https://api-cn.doc.coinank.com/api-394180386.md) | 10 | 3 | 0 | v17-1157 |
| v17-158 | CoinAnk | api | 鲸鱼持仓列表 | [/api/hyper/topPosition](https://api-cn.doc.coinank.com/api-394180427.md) | 23 | 18 | 0 | v17-1158 |
| v17-159 | CoinAnk | api | 鲸鱼最新动态 | [/api/hyper/topAction](https://api-cn.doc.coinank.com/api-394180428.md) | 0 | 0 | 0 | v17-1159 |
| v17-160 | CoinAnk | api | 两年MA乘数 | [/api/indicator/getBtcMultiplier](https://api-cn.doc.coinank.com/api-394180410.md) | 11 | 4 | 0 | v17-1160 |
| v17-161 | CoinAnk | api | 贪婪恐惧指数 | [/api/indicator/getCnnEntity](https://api-cn.doc.coinank.com/api-394180411.md) | 9 | 3 | 0 | v17-1161 |
| v17-162 | CoinAnk | api | ahr999指标 | [/api/indicator/getAhr999](https://api-cn.doc.coinank.com/api-394180412.md) | 11 | 4 | 0 | v17-1162 |
| v17-163 | CoinAnk | api | BTC市值占比 | [/api/indicator/getMarketCapRank](https://api-cn.doc.coinank.com/api-394180413.md) | 11 | 3 | 0 | v17-1163 |
| v17-164 | CoinAnk | api | 普尔系数 | [/api/indicator/getPuellMultiple](https://api-cn.doc.coinank.com/api-394180414.md) | 9 | 3 | 0 | v17-1164 |
| v17-165 | CoinAnk | api | pi循环 | [/api/indicator/getBtcPi](https://api-cn.doc.coinank.com/api-394180415.md) | 11 | 4 | 0 | v17-1165 |
| v17-166 | CoinAnk | api | 200周移动热力图 | [/api/indicator/getMovingAvgHeatmap](https://api-cn.doc.coinank.com/api-394180416.md) | 11 | 4 | 0 | v17-1166 |
| v17-167 | CoinAnk | api | 灰度持仓 | [/api/indicator/getGrayscaleOpenInterest](https://api-cn.doc.coinank.com/api-394180417.md) | 9 | 3 | 0 | v17-1167 |
| v17-168 | CoinAnk | api | 山寨指数 | [/api/indicator/getAltcoinSeason](https://api-cn.doc.coinank.com/api-394180418.md) | 4 | 2 | 0 | v17-1168 |
| v17-169 | CoinAnk | api | 特色指标数据 | [/api/indicator/index/charts](https://api-cn.doc.coinank.com/api-394180419.md) | 49 | 14 | 0 | v17-1169 |
| v17-170 | CoinAnk | api | SMC指标 | [/api/indicator/smc](https://api-cn.doc.coinank.com/api-446622869.md) | 101 | 37 | 1 | v17-1170 |
| v17-171 | CoinAnk | api | k线接口 | [/api/kline/lists](https://api-cn.doc.coinank.com/api-394180409.md) | 5 | 1 | 0 | v17-1171 |
| v17-172 | CoinAnk | api | 大额市价订单 | [/api/trades/largeTrades](https://api-cn.doc.coinank.com/api-394180399.md) | 22 | 7 | 2 | v17-1172 |
| v17-173 | CoinAnk | api | 大额限价订单 | [/api/bigOrder/queryOrderList](https://api-cn.doc.coinank.com/api-394180400.md) | 20 | 15 | 1 | v17-1173 |
| v17-174 | CoinAnk | api | 币种爆仓实时统计 | [/api/liquidation/allExchange/intervals](https://api-cn.doc.coinank.com/api-394180362.md) | 29 | 17 | 1 | v17-1174 |
| v17-175 | CoinAnk | api | 币种爆仓聚合历史 | [/api/liquidation/aggregated-history](https://api-cn.doc.coinank.com/api-394180363.md) | 8 | 3 | 1 | v17-1175 |
| v17-176 | CoinAnk | api | 交易对爆仓统计历史 | [/api/liquidation/history](https://api-cn.doc.coinank.com/api-394180364.md) | 9 | 5 | 1 | v17-1176 |
| v17-177 | CoinAnk | api | 爆仓订单 | [/api/liquidation/orders](https://api-cn.doc.coinank.com/api-394180365.md) | 13 | 8 | 0 | v17-1177 |
| v17-178 | CoinAnk | api | 清算地图 | [/api/liqMap/getLiqMap](https://api-cn.doc.coinank.com/api-394180366.md) | 26 | 11 | 0 | v17-1178 |
| v17-179 | CoinAnk | api | 聚合清算地图 | [/api/liqMap/getAggLiqMap](https://api-cn.doc.coinank.com/api-394180367.md) | 0 | 0 | 0 | v17-1179 |
| v17-180 | CoinAnk | api | 清算热力图 | [/api/liqMap/getLiqHeatMap](https://api-cn.doc.coinank.com/api-394180368.md) | 16 | 0 | 1 | v17-1180 |
| v17-181 | CoinAnk | api | 清算热图支持的交易对 | [/api/liqMap/getLiqHeatMapSymbol](https://api-cn.doc.coinank.com/api-394180369.md) | 4 | 0 | 1 | v17-1181 |
| v17-182 | CoinAnk | api | 净多头和净空头 | [/api/netPositions/getNetPositions](https://api-cn.doc.coinank.com/api-394180393.md) | 11 | 7 | 0 | v17-1182 |
| v17-183 | CoinAnk | api | 币种主动买卖多空比 | [/api/longshort/buySell](https://api-cn.doc.coinank.com/api-394180387.md) | 12 | 3 | 1 | v17-1183 |
| v17-184 | CoinAnk | api | 交易所实时多空比 | [/api/longshort/realtimeAll](https://api-cn.doc.coinank.com/api-394180388.md) | 8 | 4 | 0 | v17-1184 |
| v17-185 | CoinAnk | api | 多空持仓人数比 | [/api/longshort/person](https://api-cn.doc.coinank.com/api-394180389.md) | 7 | 2 | 1 | v17-1185 |
| v17-186 | CoinAnk | api | 大户多空比(持仓量) | [/api/longshort/position](https://api-cn.doc.coinank.com/api-394180390.md) | 7 | 2 | 0 | v17-1186 |
| v17-187 | CoinAnk | api | 大户多空比 (账户数) | [/api/longshort/account](https://api-cn.doc.coinank.com/api-394180391.md) | 7 | 2 | 0 | v17-1187 |
| v17-188 | CoinAnk | api | 多空比K线 | [/api/longshort/kline](https://api-cn.doc.coinank.com/api-394180392.md) | 9 | 5 | 1 | v17-1188 |
| v17-189 | CoinAnk | api | CVD Kline | [/api/marketOrder/getCvd](https://api-cn.doc.coinank.com/api-394180370.md) | 8 | 1 | 1 | v17-1189 |
| v17-190 | CoinAnk | api | 主动买卖笔数 | [/api/marketOrder/getBuySellCount](https://api-cn.doc.coinank.com/api-394180371.md) | 8 | 1 | 1 | v17-1190 |
| v17-191 | CoinAnk | api | 主动买卖额 | [/api/marketOrder/getBuySellValue](https://api-cn.doc.coinank.com/api-394180372.md) | 8 | 1 | 1 | v17-1191 |
| v17-192 | CoinAnk | api | 主动买卖量 | [/api/marketOrder/getBuySellVolume](https://api-cn.doc.coinank.com/api-394180373.md) | 8 | 1 | 1 | v17-1192 |
| v17-193 | CoinAnk | api | 聚合CVD数据 | [/api/marketOrder/getAggCvd](https://api-cn.doc.coinank.com/api-394180374.md) | 8 | 1 | 1 | v17-1193 |
| v17-194 | CoinAnk | api | 聚合主动买卖笔数 | [/api/marketOrder/getAggBuySellCount](https://api-cn.doc.coinank.com/api-394180375.md) | 8 | 1 | 1 | v17-1194 |
| v17-195 | CoinAnk | api | 聚合主动买卖额 | [/api/marketOrder/getAggBuySellValue](https://api-cn.doc.coinank.com/api-394180376.md) | 8 | 1 | 1 | v17-1195 |
| v17-196 | CoinAnk | api | 聚合主动买卖量 | [/api/marketOrder/getAggBuySellVolume](https://api-cn.doc.coinank.com/api-394180377.md) | 8 | 1 | 1 | v17-1196 |
| v17-197 | CoinAnk | api | 新闻列表 | [/api/news/getNewsList](https://api-cn.doc.coinank.com/api-394180425.md) | 18 | 6 | 0 | v17-1197 |
| v17-198 | CoinAnk | api | 新闻详情 | [/api/news/getNewsDetail](https://api-cn.doc.coinank.com/api-394180426.md) | 12 | 6 | 0 | v17-1198 |
| v17-199 | CoinAnk | api | 持仓列表（按交易所排序） | [/api/openInterest/all](https://api-cn.doc.coinank.com/api-394180355.md) | 19 | 7 | 0 | v17-1199 |
| v17-200 | CoinAnk | api | 币种聚合持仓历史 | [/api/openInterest/v2/chart](https://api-cn.doc.coinank.com/api-394180356.md) | 32 | 3 | 1 | v17-1200 |
| v17-201 | CoinAnk | api | 交易对持仓历史 | [/api/openInterest/symbol/Chart](https://api-cn.doc.coinank.com/api-394180357.md) | 8 | 3 | 1 | v17-1201 |
| v17-202 | CoinAnk | api | 交易对持仓K线 | [/api/openInterest/kline](https://api-cn.doc.coinank.com/api-394180358.md) | 10 | 5 | 1 | v17-1202 |
| v17-203 | CoinAnk | api | 聚合持仓k线 | [/api/openInterest/aggKline](https://api-cn.doc.coinank.com/api-394180359.md) | 9 | 5 | 1 | v17-1203 |
| v17-204 | CoinAnk | api | 实时持仓（币种） | [/api/tickers/topOIByEx](https://api-cn.doc.coinank.com/api-394180360.md) | 7 | 2 | 0 | v17-1204 |
| v17-205 | CoinAnk | api | 历史持仓市值比 | [/api/instruments/oiVsMc](https://api-cn.doc.coinank.com/api-394180361.md) | 15 | 10 | 1 | v17-1205 |
| v17-206 | CoinAnk | api | 订单流列表 | [/api/orderFlow/lists](https://api-cn.doc.coinank.com/api-394180397.md) | 14 | 6 | 1 | v17-1206 |
| v17-207 | CoinAnk | api | 交易对差值列表 | [/api/orderBook/v2/bySymbol](https://api-cn.doc.coinank.com/api-394180394.md) | 5 | 1 | 0 | v17-1207 |
| v17-208 | CoinAnk | api | 交易所聚合差值列表 | [/api/orderBook/v2/byExchange](https://api-cn.doc.coinank.com/api-394180395.md) | 5 | 1 | 0 | v17-1208 |
| v17-209 | CoinAnk | api | 挂单流动性热力图 | [/api/orderBook/getHeatMap](https://api-cn.doc.coinank.com/api-394180396.md) | 16 | 4 | 0 | v17-1209 |
| v17-210 | CoinAnk | api | RSI | [/api/rsiMap/list](https://api-cn.doc.coinank.com/api-394180398.md) | 12 | 2 | 0 | v17-1210 |
| v17-211 | CoinAnk | api | 持仓/市值 | [/api/instruments/oiVsMarketCap](https://api-cn.doc.coinank.com/api-394180401.md) | 7 | 4 | 0 | v17-1211 |
| v17-212 | CoinAnk | api | 视觉筛选器 | [/api/instruments/visualScreener](https://api-cn.doc.coinank.com/api-394180402.md) | 7 | 3 | 0 | v17-1212 |
| v17-213 | CoinAnk | api | 多空持仓人数比排行榜 | [/api/instruments/longShortRank](https://api-cn.doc.coinank.com/api-394180403.md) | 18 | 9 | 0 | v17-1213 |
| v17-214 | CoinAnk | api | 持仓排行榜 | [/api/instruments/oiRank](https://api-cn.doc.coinank.com/api-394180404.md) | 27 | 5 | 1 | v17-1214 |
| v17-215 | CoinAnk | api | 交易笔数排行榜 | [/api/trades/count](https://api-cn.doc.coinank.com/api-394180405.md) | 22 | 2 | 0 | v17-1215 |
| v17-216 | CoinAnk | api | 爆仓排行榜 | [/api/instruments/liquidationRank](https://api-cn.doc.coinank.com/api-394180406.md) | 24 | 5 | 1 | v17-1216 |
| v17-217 | CoinAnk | api | 价格变化排行榜 | [/api/instruments/priceRank](https://api-cn.doc.coinank.com/api-394180407.md) | 27 | 2 | 0 | v17-1217 |
| v17-218 | CoinAnk | api | 交易量变化排行榜 | [/api/instruments/volumeRank](https://api-cn.doc.coinank.com/api-394180408.md) | 23 | 5 | 0 | v17-1218 |
| v17-219 | CryptoQuant | api | Apparent Demand Growth 30-days | [/community/bitcoin-apparent-demand](https://docs.cryptoquant.com/v2/community/bitcoin-apparent-demand) | 10 | 4 | 0 |  |
| v17-220 | CryptoQuant | api | ETF Bitcoin Demand 30-days | [/community/bitcoin-etf-demand](https://docs.cryptoquant.com/v2/community/bitcoin-etf-demand) | 10 | 6 | 0 |  |
| v17-221 | CryptoQuant | api | MVRV Z-score | [/community/bitcoin-mvrv-z-score](https://docs.cryptoquant.com/v2/community/bitcoin-mvrv-z-score) | 9 | 4 | 0 |  |
| v17-222 | CryptoQuant | api | On-chain Trader Realized Price bands | [/community/bitcoin-trader-realized-price](https://docs.cryptoquant.com/v2/community/bitcoin-trader-realized-price) | 13 | 4 | 0 |  |
| v17-223 | CryptoQuant | api | Bitcoin Metcalfe&#39;s Price | [/community/bitcoin-metcalfe-price](https://docs.cryptoquant.com/v2/community/bitcoin-metcalfe-price) | 15 | 4 | 0 |  |
| v17-224 | CryptoQuant | api | On-chain Trader Unrealized Profit/Loss Margin | [/community/bitcoin-trader-unrealized-profit-margin](https://docs.cryptoquant.com/v2/community/bitcoin-trader-unrealized-profit-margin) | 9 | 4 | 0 |  |
| v17-225 | CryptoQuant | api | Realized Net Profit and Loss | [/community/bitcoin-realized-profit-loss](https://docs.cryptoquant.com/v2/community/bitcoin-realized-profit-loss) | 18 | 4 | 0 |  |
| v17-226 | CryptoQuant | api | OP Return Count | [/community/bitcoin-op-return-count](https://docs.cryptoquant.com/v2/community/bitcoin-op-return-count) | 9 | 4 | 0 |  |
| v17-227 | CryptoQuant | api | Satoshi-era miner | [/community/bitcoin-satoshi-era-miner](https://docs.cryptoquant.com/v2/community/bitcoin-satoshi-era-miner) | 13 | 4 | 0 |  |
| v17-228 | CryptoQuant | api | PnL Index | [/community/bitcoin-pnl-index](https://docs.cryptoquant.com/v2/community/bitcoin-pnl-index) | 12 | 4 | 0 |  |
| v17-229 | CryptoQuant | api | Bull-Bear Market Indicator | [/community/bitcoin-bull-bear-indicator](https://docs.cryptoquant.com/v2/community/bitcoin-bull-bear-indicator) | 10 | 4 | 0 |  |
| v17-231 | CryptoQuant | api | 状态 · Entity List | [/btc/status/entity-list](https://docs.cryptoquant.com/api-reference/btc-entity-status/entity-list) | 13 | 8 | 1 |  |
| v17-232 | CryptoQuant | api | 交易所 · Reserve | [/btc/exchange-flows/reserve](https://docs.cryptoquant.com/api-reference/btc-exchange-flows/reserve) | 12 | 9 | 1 |  |
| v17-233 | CryptoQuant | api | 交易所 · Netflow | [/btc/exchange-flows/netflow](https://docs.cryptoquant.com/api-reference/btc-exchange-flows/netflow) | 11 | 8 | 1 |  |
| v17-234 | CryptoQuant | api | 交易所 · Inflow | [/btc/exchange-flows/inflow](https://docs.cryptoquant.com/api-reference/btc-exchange-flows/inflow) | 13 | 10 | 1 |  |
| v17-235 | CryptoQuant | api | 交易所 · Outflow | [/btc/exchange-flows/outflow](https://docs.cryptoquant.com/api-reference/btc-exchange-flows/outflow) | 13 | 10 | 1 |  |
| v17-236 | CryptoQuant | api | 交易所 · Transactions Count | [/btc/exchange-flows/transactions-count](https://docs.cryptoquant.com/api-reference/btc-exchange-flows/transactions-count) | 12 | 9 | 1 |  |
| v17-237 | CryptoQuant | api | 交易所 · Addresses Count | [/btc/exchange-flows/addresses-count](https://docs.cryptoquant.com/api-reference/btc-exchange-flows/addresses-count) | 12 | 9 | 1 |  |
| v17-238 | CryptoQuant | api | 交易所 · In-House Flow | [/btc/exchange-flows/in-house-flow](https://docs.cryptoquant.com/api-reference/btc-exchange-flows/in-house-flow) | 13 | 10 | 1 |  |
| v17-239 | CryptoQuant | api | 矿工 · Reserve | [/btc/miner-flows/reserve](https://docs.cryptoquant.com/api-reference/btc-miner-flows/reserve) | 12 | 9 | 1 |  |
| v17-240 | CryptoQuant | api | 矿工 · Netflow | [/btc/miner-flows/netflow](https://docs.cryptoquant.com/api-reference/btc-miner-flows/netflow) | 11 | 8 | 1 |  |
| v17-241 | CryptoQuant | api | 矿工 · Inflow | [/btc/miner-flows/inflow](https://docs.cryptoquant.com/api-reference/btc-miner-flows/inflow) | 14 | 10 | 1 |  |
| v17-242 | CryptoQuant | api | 矿工 · Outflow | [/btc/miner-flows/outflow](https://docs.cryptoquant.com/api-reference/btc-miner-flows/outflow) | 14 | 10 | 1 |  |
| v17-243 | CryptoQuant | api | 矿工 · Transactions Count | [/btc/miner-flows/transactions-count](https://docs.cryptoquant.com/api-reference/btc-miner-flows/transactions-count) | 12 | 9 | 1 |  |
| v17-244 | CryptoQuant | api | 矿工 · Addresses Count | [/btc/miner-flows/addresses-count](https://docs.cryptoquant.com/api-reference/btc-miner-flows/addresses-count) | 12 | 9 | 1 |  |
| v17-245 | CryptoQuant | api | 矿工 · In-House Flow | [/btc/miner-flows/in-house-flow](https://docs.cryptoquant.com/api-reference/btc-miner-flows/in-house-flow) | 13 | 10 | 1 |  |
| v17-246 | CryptoQuant | api | 实体间 · Exchange to Exchange | [/btc/inter-entity-flows/exchange-to-exchange](https://docs.cryptoquant.com/api-reference/btc-inter-entity-flows/exchange-to-exchange) | 13 | 10 | 1 |  |
| v17-247 | CryptoQuant | api | 实体间 · Miner to Exchange | [/btc/inter-entity-flows/miner-to-exchange](https://docs.cryptoquant.com/api-reference/btc-inter-entity-flows/miner-to-exchange) | 13 | 10 | 1 |  |
| v17-248 | CryptoQuant | api | 实体间 · Exchange to Miner | [/btc/inter-entity-flows/exchange-to-miner](https://docs.cryptoquant.com/api-reference/btc-inter-entity-flows/exchange-to-miner) | 13 | 10 | 1 |  |
| v17-249 | CryptoQuant | api | 实体间 · Miner to Miner | [/btc/inter-entity-flows/miner-to-miner](https://docs.cryptoquant.com/api-reference/btc-inter-entity-flows/miner-to-miner) | 13 | 10 | 1 |  |
| v17-250 | CryptoQuant | api | 网络 · Supply | [/btc/network-data/supply](https://docs.cryptoquant.com/api-reference/btc-network-data/supply) | 12 | 9 | 1 |  |
| v17-251 | CryptoQuant | api | 网络 · Velocity | [/btc/network-data/velocity](https://docs.cryptoquant.com/api-reference/btc-network-data/velocity) | 11 | 8 | 1 |  |
| v17-252 | CryptoQuant | api | 网络 · Transactions Count | [/btc/network-data/transactions-count](https://docs.cryptoquant.com/api-reference/btc-network-data/transactions-count) | 12 | 9 | 1 |  |
| v17-253 | CryptoQuant | api | 网络 · Addresses Count | [/btc/network-data/addresses-count](https://docs.cryptoquant.com/api-reference/btc-network-data/addresses-count) | 13 | 10 | 1 |  |
| v17-254 | CryptoQuant | api | 网络 · Tokens Transferred | [/btc/network-data/tokens-transferred](https://docs.cryptoquant.com/api-reference/btc-network-data/tokens-transferred) | 13 | 10 | 1 |  |
| v17-255 | CryptoQuant | api | 网络 · Block Bytes | [/btc/network-data/block-bytes](https://docs.cryptoquant.com/api-reference/btc-network-data/block-bytes) | 11 | 8 | 1 |  |
| v17-256 | CryptoQuant | api | 网络 · Block Count | [/btc/network-data/block-count](https://docs.cryptoquant.com/api-reference/btc-network-data/block-count) | 11 | 8 | 1 |  |
| v17-257 | CryptoQuant | api | 网络 · Block Interval | [/btc/network-data/block-interval](https://docs.cryptoquant.com/api-reference/btc-network-data/block-interval) | 11 | 8 | 1 |  |
| v17-258 | CryptoQuant | api | 网络 · UTXO Count | [/btc/network-data/utxo-count](https://docs.cryptoquant.com/api-reference/btc-network-data/utxo-count) | 11 | 8 | 1 |  |
| v17-259 | CryptoQuant | api | 网络 · Fees | [/btc/network-data/fees](https://docs.cryptoquant.com/api-reference/btc-network-data/fees) | 15 | 12 | 1 |  |
| v17-260 | CryptoQuant | api | 网络 · Fees Transaction | [/btc/network-data/fees-transaction](https://docs.cryptoquant.com/api-reference/btc-network-data/fees-transaction) | 14 | 11 | 1 |  |
| v17-261 | CryptoQuant | api | 网络 · Blockreward | [/btc/network-data/blockreward](https://docs.cryptoquant.com/api-reference/btc-network-data/blockreward) | 12 | 9 | 1 |  |
| v17-262 | CryptoQuant | api | 网络 · Difficulty | [/btc/network-data/difficulty](https://docs.cryptoquant.com/api-reference/btc-network-data/difficulty) | 11 | 8 | 1 |  |
| v17-263 | CryptoQuant | api | 网络 · Hashrate | [/btc/network-data/hashrate](https://docs.cryptoquant.com/api-reference/btc-network-data/hashrate) | 11 | 8 | 1 |  |
| v17-264 | CryptoQuant | api | Price OHLCV | [/btc/market-data/price-ohlcv](https://docs.cryptoquant.com/api-reference/btc-market-data/price-ohlcv) | 15 | 12 | 1 |  |
| v17-265 | CryptoQuant | api | Open Interest | [/btc/market-data/open-interest](https://docs.cryptoquant.com/api-reference/btc-market-data/open-interest) | 10 | 7 | 1 |  |
| v17-266 | CryptoQuant | api | Funding Rates | [/btc/market-data/funding-rates](https://docs.cryptoquant.com/api-reference/btc-market-data/funding-rates) | 10 | 7 | 1 |  |
| v17-267 | CryptoQuant | api | 市场 · Taker Buy Sell Stats | [/btc/market-data/taker-buy-sell-stats](https://docs.cryptoquant.com/api-reference/btc-market-data/taker-buy-sell-stats) | 14 | 11 | 1 |  |
| v17-268 | CryptoQuant | api | Liquidations | [/btc/market-data/liquidations](https://docs.cryptoquant.com/api-reference/btc-market-data/liquidations) | 13 | 10 | 1 |  |
| v17-269 | CryptoQuant | api | 市场 · Capitalization | [/btc/market-data/capitalization](https://docs.cryptoquant.com/api-reference/btc-market-data/capitalization) | 15 | 12 | 1 |  |
| v17-270 | CryptoQuant | api | 市场 · Coinbase Premium Index | [/btc/market-data/coinbase-premium-index](https://docs.cryptoquant.com/api-reference/btc-market-data/coinbase-premium-index) | 13 | 8 | 1 |  |
| v17-271 | CryptoQuant | api | 基金 · Market Price USD | [/btc/fund-data/market-price-usd](https://docs.cryptoquant.com/api-reference/btc-fund-data/market-price-usd) | 13 | 10 | 1 |  |
| v17-272 | CryptoQuant | api | 基金 · Market Volume | [/btc/fund-data/market-volume](https://docs.cryptoquant.com/api-reference/btc-fund-data/market-volume) | 9 | 6 | 1 |  |
| v17-273 | CryptoQuant | api | 基金 · Market Premium | [/btc/fund-data/market-premium](https://docs.cryptoquant.com/api-reference/btc-fund-data/market-premium) | 9 | 6 | 1 |  |
| v17-274 | CryptoQuant | api | 基金 · Digital Asset Holdings | [/btc/fund-data/digital-asset-holdings](https://docs.cryptoquant.com/api-reference/btc-fund-data/digital-asset-holdings) | 9 | 6 | 1 |  |
| v17-275 | CryptoQuant | api | 链上 · Stock to Flow | [/btc/network-indicator/stock-to-flow](https://docs.cryptoquant.com/api-reference/btc-network-indicator/stock-to-flow) | 12 | 9 | 1 |  |
| v17-276 | CryptoQuant | api | 链上 · NVT | [/btc/network-indicator/nvt](https://docs.cryptoquant.com/api-reference/btc-network-indicator/nvt) | 9 | 6 | 1 |  |
| v17-277 | CryptoQuant | api | 链上 · NVT Golden Cross | [/btc/network-indicator/nvt-golden-cross](https://docs.cryptoquant.com/api-reference/btc-network-indicator/nvt-golden-cross) | 9 | 6 | 1 |  |
| v17-278 | CryptoQuant | api | 链上 · NVM | [/btc/network-indicator/nvm](https://docs.cryptoquant.com/api-reference/btc-network-indicator/nvm) | 9 | 6 | 1 |  |
| v17-279 | CryptoQuant | api | 链上 · Puell Multiple | [/btc/network-indicator/puell-multiple](https://docs.cryptoquant.com/api-reference/btc-network-indicator/puell-multiple) | 9 | 6 | 1 |  |
| v17-280 | CryptoQuant | api | 链上 · Coin Days Destroyed | [/btc/network-indicator/cdd](https://docs.cryptoquant.com/api-reference/btc-network-indicator/coin-days-destroyed) | 14 | 11 | 1 |  |
| v17-281 | CryptoQuant | api | 链上 · Mean Coin Age | [/btc/network-indicator/mca](https://docs.cryptoquant.com/api-reference/btc-network-indicator/mean-coin-age) | 12 | 9 | 1 |  |
| v17-282 | CryptoQuant | api | 链上 · Sum Coin Age | [/btc/network-indicator/sca](https://docs.cryptoquant.com/api-reference/btc-network-indicator/sum-coin-age) | 12 | 9 | 1 |  |
| v17-283 | CryptoQuant | api | 链上 · Sum Coin Age Distribution | [/btc/network-indicator/sca-distribution](https://docs.cryptoquant.com/api-reference/btc-network-indicator/sum-coin-age-distribution) | 36 | 33 | 1 |  |
| v17-284 | CryptoQuant | api | 链上 · Net Unrealized Profit and Loss | [/btc/network-indicator/nupl](https://docs.cryptoquant.com/api-reference/btc-network-indicator/net-unrealized-profit-and-loss) | 13 | 10 | 1 |  |
| v17-285 | CryptoQuant | api | 链上 · Net Realized Profit and Loss | [/btc/network-indicator/nrpl](https://docs.cryptoquant.com/api-reference/btc-network-indicator/net-realized-profit-and-loss) | 11 | 8 | 1 |  |
| v17-286 | CryptoQuant | api | 链上 · Profit and Loss (UTxO) | [/btc/network-indicator/pnl-utxo](https://docs.cryptoquant.com/api-reference/btc-network-indicator/profit-and-loss-utxo) | 12 | 9 | 1 |  |
| v17-287 | CryptoQuant | api | 链上 · Profit and Loss (Supply) | [/btc/network-indicator/pnl-supply](https://docs.cryptoquant.com/api-reference/btc-network-indicator/profit-and-loss-supply) | 14 | 11 | 1 |  |
| v17-288 | CryptoQuant | api | 链上 · Dormancy | [/btc/network-indicator/dormancy](https://docs.cryptoquant.com/api-reference/btc-network-indicator/dormancy) | 12 | 9 | 1 |  |
| v17-289 | CryptoQuant | api | 链上 · UTxO Age Distribution | [/btc/network-indicator/utxo-age-distribution](https://docs.cryptoquant.com/api-reference/btc-network-indicator/utxo-age-distribution) | 49 | 46 | 1 |  |
| v17-290 | CryptoQuant | api | 链上 · UTxO Realized Age Distribution | [/btc/network-indicator/utxo-realized-age-distribution](https://docs.cryptoquant.com/api-reference/btc-network-indicator/utxo-realized-age-distribution) | 36 | 33 | 1 |  |
| v17-291 | CryptoQuant | api | 链上 · UTxO Count Age Distribution | [/btc/network-indicator/utxo-count-age-distribution](https://docs.cryptoquant.com/api-reference/btc-network-indicator/utxo-count-age-distribution) | 36 | 33 | 1 |  |
| v17-292 | CryptoQuant | api | 链上 · Spent Output Age Distribution | [/btc/network-indicator/spent-output-age-distribution](https://docs.cryptoquant.com/api-reference/btc-network-indicator/spent-output-age-distribution) | 49 | 46 | 1 |  |
| v17-293 | CryptoQuant | api | 链上 · UTxO Supply Distribution | [/btc/network-indicator/utxo-supply-distribution](https://docs.cryptoquant.com/api-reference/btc-network-indicator/utxo-supply-distribution) | 26 | 23 | 1 |  |
| v17-294 | CryptoQuant | api | 链上 · UTxO Realized Supply Distribution | [/btc/network-indicator/utxo-realized-supply-distribution](https://docs.cryptoquant.com/api-reference/btc-network-indicator/utxo-realized-supply-distribution) | 26 | 23 | 1 |  |
| v17-295 | CryptoQuant | api | 链上 · UTxO Count Supply Distribution | [/btc/network-indicator/utxo-count-supply-distribution](https://docs.cryptoquant.com/api-reference/btc-network-indicator/utxo-count-supply-distribution) | 26 | 23 | 1 |  |
| v17-296 | CryptoQuant | api | 链上 · Spent Output Supply Distribution | [/btc/network-indicator/spent-output-supply-distribution](https://docs.cryptoquant.com/api-reference/btc-network-indicator/spent-output-supply-distribution) | 34 | 31 | 1 |  |
| v17-297 | CryptoQuant | api | 市场指标 · Estimated Leverage Ratio | [/btc/market-indicator/estimated-leverage-ratio](https://docs.cryptoquant.com/api-reference/btc-market-indicator/estimated-leverage-ratio) | 11 | 8 | 1 |  |
| v17-298 | CryptoQuant | api | 市场指标 · Stablecoin Supply Ratio | [/btc/market-indicator/stablecoin-supply-ratio](https://docs.cryptoquant.com/api-reference/btc-market-indicator/stablecoin-supply-ratio) | 9 | 6 | 1 |  |
| v17-299 | CryptoQuant | api | 市场指标 · MVRV | [/btc/market-indicator/mvrv](https://docs.cryptoquant.com/api-reference/btc-market-indicator/mvrv) | 11 | 8 | 1 |  |
| v17-300 | CryptoQuant | api | 市场指标 · Spent Output Profit Ratio | [/btc/market-indicator/sopr](https://docs.cryptoquant.com/api-reference/btc-market-indicator/spent-output-profit-ratio) | 14 | 11 | 1 |  |
| v17-301 | CryptoQuant | api | 市场指标 · SOPR Ratio | [/btc/market-indicator/sopr-ratio](https://docs.cryptoquant.com/api-reference/btc-market-indicator/sopr-ratio) | 11 | 8 | 1 |  |
| v17-302 | CryptoQuant | api | 市场指标 · Realized Price | [/btc/market-indicator/realized-price](https://docs.cryptoquant.com/api-reference/btc-market-indicator/realized-price) | 11 | 8 | 1 |  |
| v17-303 | CryptoQuant | api | 市场指标 · UTxO Realized Price Age Distribution | [/btc/market-indicator/utxo-realized-price-age-distribution](https://docs.cryptoquant.com/api-reference/btc-market-indicator/utxo-realized-price-age-distribution) | 23 | 20 | 1 |  |
| v17-304 | CryptoQuant | api | 资金流 · Miners&#39; Position Index (MPI) | [/btc/flow-indicator/mpi](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/miners-position-index-mpi) | 9 | 6 | 1 |  |
| v17-305 | CryptoQuant | api | 资金流 · Exchange Shutdown Index | [/btc/flow-indicator/exchange-shutdown-index](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/exchange-shutdown-index) | 11 | 8 | 1 |  |
| v17-306 | CryptoQuant | api | 资金流 · Exchange Whale Ratio | [/btc/flow-indicator/exchange-whale-ratio](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/exchange-whale-ratio) | 11 | 8 | 1 |  |
| v17-307 | CryptoQuant | api | 资金流 · Fund Flow Ratio | [/btc/flow-indicator/fund-flow-ratio](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/fund-flow-ratio) | 11 | 8 | 1 |  |
| v17-308 | CryptoQuant | api | 资金流 · Stablecoins Ratio | [/btc/flow-indicator/stablecoins-ratio](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/stablecoins-ratio) | 12 | 9 | 1 |  |
| v17-309 | CryptoQuant | api | 资金流 · Exchange Inflow Age Distribution | [/btc/flow-indicator/exchange-inflow-age-distribution](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/exchange-inflow-age-distribution) | 36 | 33 | 1 |  |
| v17-310 | CryptoQuant | api | 资金流 · Exchange Inflow Supply Distribution | [/btc/flow-indicator/exchange-inflow-supply-distribution](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/exchange-inflow-supply-distribution) | 26 | 23 | 1 |  |
| v17-311 | CryptoQuant | api | 资金流 · Exchange Inflow CDD (Coin Days Destroyed) | [/btc/flow-indicator/exchange-inflow-cdd](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/exchange-inflow-cdd-coin-days-destroyed) | 11 | 8 | 1 |  |
| v17-312 | CryptoQuant | api | 资金流 · Exchange Supply Ratio | [/btc/flow-indicator/exchange-supply-ratio](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/exchange-supply-ratio) | 12 | 8 | 1 |  |
| v17-313 | CryptoQuant | api | 资金流 · Miner Supply Ratio | [/btc/flow-indicator/miner-supply-ratio](https://docs.cryptoquant.com/api-reference/btc-flow-indicator/miner-supply-ratio) | 12 | 8 | 1 |  |
| v17-314 | CryptoQuant | api | mempool · BTC Memory pool Statistics by relative fee range | [/btc/mempool/stats-by-relative-fee](https://docs.cryptoquant.com/api-reference/btc-mempool-statistics/btc-memory-pool-statistics-by-relative-fee-range) | 104 | 53 | 1 |  |
| v17-315 | CryptoQuant | api | mempool · BTC Memory pool Statistics (Sum) | [/btc/mempool/stats-in-total](https://docs.cryptoquant.com/api-reference/btc-mempool-statistics/btc-memory-pool-statistics-sum) | 11 | 8 | 1 |  |
| v17-316 | CryptoQuant | api | lightning · BTC Lightning Statistics | [/btc/lightning/stats-in-total](https://docs.cryptoquant.com/api-reference/btc-lightning-statistics/btc-lightning-statistics) | 42 | 20 | 1 |  |
| v17-317 | CryptoQuant | api | miner-data · Companies | [/btc/miner-data/companies](https://docs.cryptoquant.com/api-reference/btc-miner-data/companies) | 19 | 16 | 1 |  |
| v17-318 | CryptoQuant | api | 状态 · Entity List | [/stablecoin/status/entity-list](https://docs.cryptoquant.com/api-reference/stablecoin-entity-status/entity-list) | 13 | 8 | 1 |  |
| v17-319 | CryptoQuant | api | 交易所 · Reserve | [/stablecoin/exchange-flows/reserve](https://docs.cryptoquant.com/api-reference/stablecoin-exchange-flows/reserve) | 11 | 8 | 1 |  |
| v17-320 | CryptoQuant | api | 交易所 · Netflow | [/stablecoin/exchange-flows/netflow](https://docs.cryptoquant.com/api-reference/stablecoin-exchange-flows/netflow) | 11 | 8 | 1 |  |
| v17-321 | CryptoQuant | api | 交易所 · Inflow | [/stablecoin/exchange-flows/inflow](https://docs.cryptoquant.com/api-reference/stablecoin-exchange-flows/inflow) | 14 | 10 | 1 |  |
| v17-322 | CryptoQuant | api | 交易所 · Outflow | [/stablecoin/exchange-flows/outflow](https://docs.cryptoquant.com/api-reference/stablecoin-exchange-flows/outflow) | 14 | 10 | 1 |  |
| v17-323 | CryptoQuant | api | 交易所 · Transactions Count | [/stablecoin/exchange-flows/transactions-count](https://docs.cryptoquant.com/api-reference/stablecoin-exchange-flows/transactions-count) | 12 | 9 | 1 |  |
| v17-324 | CryptoQuant | api | 交易所 · Addresses Count | [/stablecoin/exchange-flows/addresses-count](https://docs.cryptoquant.com/api-reference/stablecoin-exchange-flows/addresses-count) | 12 | 9 | 1 |  |
| v17-325 | CryptoQuant | api | 网络 · Supply | [/stablecoin/network-data/supply](https://docs.cryptoquant.com/api-reference/stablecoin-network-data/supply) | 16 | 13 | 1 |  |
| v17-326 | CryptoQuant | api | 网络 · Events Count | [/stablecoin/network-data/events-count](https://docs.cryptoquant.com/api-reference/stablecoin-network-data/events-count) | 15 | 12 | 1 |  |
| v17-327 | CryptoQuant | api | 网络 · Tokens Transferred | [/stablecoin/network-data/tokens-transferred](https://docs.cryptoquant.com/api-reference/stablecoin-network-data/tokens-transferred) | 12 | 9 | 1 |  |
| v17-328 | CryptoQuant | api | 网络 · Addresses Count | [/stablecoin/network-data/addresses-count](https://docs.cryptoquant.com/api-reference/stablecoin-network-data/addresses-count) | 15 | 12 | 1 |  |
| v17-329 | CryptoQuant | api | Price OHLCV | [/stablecoin/market-data/price-ohlcv](https://docs.cryptoquant.com/api-reference/stablecoin-market-data/price-ohlcv) | 15 | 12 | 1 |  |
| v17-330 | CryptoQuant | api | 市场 · Capitalization | [/stablecoin/market-data/capitalization](https://docs.cryptoquant.com/api-reference/stablecoin-market-data/capitalization) | 11 | 8 | 1 |  |
| v17-331 | CryptoQuant | api | 资金流 · Exchange Supply Ratio | [/stablecoin/flow-indicator/exchange-supply-ratio](https://docs.cryptoquant.com/api-reference/stablecoin-flow-indicator/exchange-supply-ratio) | 12 | 8 | 1 |  |
| v17-332 | CryptoQuant | api | 网络 · Supply | [/eth/network-data/supply](https://docs.cryptoquant.com/api-reference/eth-network-data/supply) | 12 | 9 | 1 |  |
| v17-333 | CryptoQuant | api | 网络 · Velocity | [/eth/network-data/velocity](https://docs.cryptoquant.com/api-reference/eth-network-data/velocity) | 11 | 8 | 1 |  |
| v17-334 | CryptoQuant | api | 网络 · Contracts Count | [/eth/network-data/contracts-count](https://docs.cryptoquant.com/api-reference/eth-network-data/contracts-count) | 13 | 10 | 1 |  |
| v17-335 | CryptoQuant | api | 网络 · Transactions Count | [/eth/network-data/transactions-count](https://docs.cryptoquant.com/api-reference/eth-network-data/transactions-count) | 12 | 9 | 1 |  |
| v17-336 | CryptoQuant | api | 网络 · Transactions Count Between EOA | [/eth/network-data/transactions-count-between-eoa](https://docs.cryptoquant.com/api-reference/eth-network-data/transactions-count-between-eoa) | 12 | 9 | 1 |  |
| v17-337 | CryptoQuant | api | 网络 · Contract Calls Count External | [/eth/network-data/contract-calls-count-external](https://docs.cryptoquant.com/api-reference/eth-network-data/contract-calls-count-external) | 12 | 9 | 1 |  |
| v17-338 | CryptoQuant | api | 网络 · Contract Calls Count Internal | [/eth/network-data/contract-calls-count-internal](https://docs.cryptoquant.com/api-reference/eth-network-data/contract-calls-count-internal) | 12 | 9 | 1 |  |
| v17-339 | CryptoQuant | api | 网络 · Contract Calls Count | [/eth/network-data/contract-calls-count](https://docs.cryptoquant.com/api-reference/eth-network-data/contract-calls-count) | 12 | 9 | 1 |  |
| v17-340 | CryptoQuant | api | 网络 · Transactions Count All | [/eth/network-data/transactions-count-all](https://docs.cryptoquant.com/api-reference/eth-network-data/transactions-count-all) | 12 | 9 | 1 |  |
| v17-341 | CryptoQuant | api | 网络 · Addresses Count | [/eth/network-data/addresses-count](https://docs.cryptoquant.com/api-reference/eth-network-data/addresses-count) | 13 | 10 | 1 |  |
| v17-342 | CryptoQuant | api | 网络 · Addresses Count All | [/eth/network-data/addresses-count-all](https://docs.cryptoquant.com/api-reference/eth-network-data/addresses-count-all) | 13 | 10 | 1 |  |
| v17-343 | CryptoQuant | api | 网络 · Tokens Transferred Count | [/eth/network-data/tokens-transferred-count](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-count) | 12 | 9 | 1 |  |
| v17-344 | CryptoQuant | api | 网络 · Tokens Transferred Count Between EOA | [/eth/network-data/tokens-transferred-count-between-eoa](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-count-between-eoa) | 12 | 9 | 1 |  |
| v17-345 | CryptoQuant | api | 网络 · Tokens Transferred Count By Contract Calls External | [/eth/network-data/tokens-transferred-count-by-contract-calls-external](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-count-by-contract-calls-external) | 12 | 9 | 1 |  |
| v17-346 | CryptoQuant | api | 网络 · Tokens Transferred Count By Contract Calls Internal | [/eth/network-data/tokens-transferred-count-by-contract-calls-internal](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-count-by-contract-calls-internal) | 12 | 9 | 1 |  |
| v17-347 | CryptoQuant | api | 网络 · Tokens Transferred Count By Contract Calls | [/eth/network-data/tokens-transferred-count-by-contract-calls](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-count-by-contract-calls) | 12 | 9 | 1 |  |
| v17-348 | CryptoQuant | api | 网络 · Tokens Transferred Count All | [/eth/network-data/tokens-transferred-count-all](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-count-all) | 12 | 9 | 1 |  |
| v17-349 | CryptoQuant | api | 网络 · Tokens Transferred | [/eth/network-data/tokens-transferred](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred) | 16 | 13 | 1 |  |
| v17-350 | CryptoQuant | api | 网络 · Tokens Transferred Between EOA | [/eth/network-data/tokens-transferred-between-eoa](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-between-eoa) | 16 | 13 | 1 |  |
| v17-351 | CryptoQuant | api | 网络 · Tokens Transferred By Contract Calls External | [/eth/network-data/tokens-transferred-by-contract-calls-external](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-by-contract-calls-external) | 16 | 13 | 1 |  |
| v17-352 | CryptoQuant | api | 网络 · Tokens Transferred By Contract Calls Internal | [/eth/network-data/tokens-transferred-by-contract-calls-internal](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-by-contract-calls-internal) | 16 | 13 | 1 |  |
| v17-353 | CryptoQuant | api | 网络 · Tokens Transferred By Contract Calls | [/eth/network-data/tokens-transferred-by-contract-calls](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-by-contract-calls) | 16 | 13 | 1 |  |
| v17-354 | CryptoQuant | api | 网络 · Tokens Transferred All | [/eth/network-data/tokens-transferred-all](https://docs.cryptoquant.com/api-reference/eth-network-data/tokens-transferred-all) | 16 | 13 | 1 |  |
| v17-355 | CryptoQuant | api | 网络 · Failed Transactions Count | [/eth/network-data/failed-transactions-count](https://docs.cryptoquant.com/api-reference/eth-network-data/failed-transactions-count) | 11 | 8 | 1 |  |
| v17-356 | CryptoQuant | api | 网络 · Failed Tokens Transferred Count | [/eth/network-data/failed-tokens-transferred-count](https://docs.cryptoquant.com/api-reference/eth-network-data/failed-tokens-transferred-count) | 11 | 8 | 1 |  |
| v17-357 | CryptoQuant | api | 网络 · Block Bytes | [/eth/network-data/block-bytes](https://docs.cryptoquant.com/api-reference/eth-network-data/block-bytes) | 11 | 8 | 1 |  |
| v17-358 | CryptoQuant | api | 网络 · Block Count | [/eth/network-data/block-count](https://docs.cryptoquant.com/api-reference/eth-network-data/block-count) | 10 | 7 | 1 |  |
| v17-359 | CryptoQuant | api | 网络 · Block Interval | [/eth/network-data/block-interval](https://docs.cryptoquant.com/api-reference/eth-network-data/block-interval) | 11 | 8 | 1 |  |
| v17-360 | CryptoQuant | api | 网络 · Fees | [/eth/network-data/fees](https://docs.cryptoquant.com/api-reference/eth-network-data/fees) | 15 | 12 | 1 |  |
| v17-361 | CryptoQuant | api | 网络 · Fees Burnt | [/eth/network-data/fees-burnt](https://docs.cryptoquant.com/api-reference/eth-network-data/fees-burnt) | 12 | 9 | 1 |  |
| v17-362 | CryptoQuant | api | 网络 · Fees Tips | [/eth/network-data/fees-tips](https://docs.cryptoquant.com/api-reference/eth-network-data/fees-tips) | 12 | 9 | 1 |  |
| v17-363 | CryptoQuant | api | 网络 · Fees Transaction | [/eth/network-data/fees-transaction](https://docs.cryptoquant.com/api-reference/eth-network-data/fees-transaction) | 14 | 11 | 1 |  |
| v17-364 | CryptoQuant | api | 网络 · Fees Burnt Transaction | [/eth/network-data/fees-burnt-transaction](https://docs.cryptoquant.com/api-reference/eth-network-data/fees-burnt-transaction) | 14 | 11 | 1 |  |
| v17-365 | CryptoQuant | api | 网络 · Fees Tips Transaction | [/eth/network-data/fees-tips-transaction](https://docs.cryptoquant.com/api-reference/eth-network-data/fees-tips-transaction) | 14 | 11 | 1 |  |
| v17-366 | CryptoQuant | api | 网络 · Blockreward | [/eth/network-data/blockreward](https://docs.cryptoquant.com/api-reference/eth-network-data/blockreward) | 12 | 9 | 1 |  |
| v17-367 | CryptoQuant | api | 网络 · Blockreward Except Uncle | [/eth/network-data/blockreward-except-uncle](https://docs.cryptoquant.com/api-reference/eth-network-data/blockreward-except-uncle) | 12 | 9 | 1 |  |
| v17-368 | CryptoQuant | api | 网络 · Gas | [/eth/network-data/gas](https://docs.cryptoquant.com/api-reference/eth-network-data/gas) | 14 | 11 | 1 |  |
| v17-369 | CryptoQuant | api | 网络 · Base Fee | [/eth/network-data/base-fee](https://docs.cryptoquant.com/api-reference/eth-network-data/base-fee) | 11 | 8 | 1 |  |
| v17-370 | CryptoQuant | api | 网络 · Max Fee | [/eth/network-data/max-fee](https://docs.cryptoquant.com/api-reference/eth-network-data/max-fee) | 11 | 8 | 1 |  |
| v17-371 | CryptoQuant | api | 网络 · Max Priority Fee | [/eth/network-data/max-priority-fee](https://docs.cryptoquant.com/api-reference/eth-network-data/max-priority-fee) | 11 | 8 | 1 |  |
| v17-372 | CryptoQuant | api | 网络 · Difficulty | [/eth/network-data/difficulty](https://docs.cryptoquant.com/api-reference/eth-network-data/difficulty) | 11 | 8 | 1 |  |
| v17-373 | CryptoQuant | api | 网络 · Hashrate | [/eth/network-data/hashrate](https://docs.cryptoquant.com/api-reference/eth-network-data/hashrate) | 11 | 8 | 1 |  |
| v17-374 | CryptoQuant | api | 网络 · Uncle Block Count | [/eth/network-data/uncle-block-count](https://docs.cryptoquant.com/api-reference/eth-network-data/uncle-block-count) | 11 | 8 | 1 |  |
| v17-375 | CryptoQuant | api | 网络 · Uncle Blockreward | [/eth/network-data/uncle-blockreward](https://docs.cryptoquant.com/api-reference/eth-network-data/uncle-blockreward) | 12 | 9 | 1 |  |
| v17-376 | CryptoQuant | api | 状态 · Entity List | [/eth/status/entity-list](https://docs.cryptoquant.com/api-reference/eth-entity-status/entity-list) | 13 | 8 | 1 |  |
| v17-377 | CryptoQuant | api | eth2 · Total Value Staked · eth2 | [/eth/eth2/total-value-staked](https://docs.cryptoquant.com/api-reference/eth-20/total-value-staked) | 11 | 8 | 1 |  |
| v17-378 | CryptoQuant | api | eth2 · Staking Inflow Total · eth2 | [/eth/eth2/staking-inflow-total](https://docs.cryptoquant.com/api-reference/eth-20/staking-inflow-total) | 11 | 8 | 1 |  |
| v17-379 | CryptoQuant | api | eth2 · Staking Transaction Count · eth2 | [/eth/eth2/staking-transaction-count](https://docs.cryptoquant.com/api-reference/eth-20/staking-transaction-count) | 11 | 8 | 1 |  |
| v17-380 | CryptoQuant | api | eth2 · Staking Validator Total · eth2 | [/eth/eth2/staking-validator-total](https://docs.cryptoquant.com/api-reference/eth-20/staking-validator-total) | 11 | 8 | 1 |  |
| v17-381 | CryptoQuant | api | eth2 · Depositor Count Total · eth2 | [/eth/eth2/depositor-count-total](https://docs.cryptoquant.com/api-reference/eth-20/depositor-count-total) | 11 | 8 | 1 |  |
| v17-382 | CryptoQuant | api | eth2 · Depositor Count New · eth2 | [/eth/eth2/depositor-count-new](https://docs.cryptoquant.com/api-reference/eth-20/depositor-count-new) | 11 | 8 | 1 |  |
| v17-383 | CryptoQuant | api | eth2 · Staking Rate · eth2 | [/eth/eth2/staking-rate](https://docs.cryptoquant.com/api-reference/eth-20/staking-rate) | 11 | 8 | 1 |  |
| v17-384 | CryptoQuant | api | eth2 · Phase 0 Success Rate · eth2 | [/eth/eth2/phase0-success-rate](https://docs.cryptoquant.com/api-reference/eth-20/phase-0-success-rate) | 11 | 8 | 1 |  |
| v17-385 | CryptoQuant | api | 交易所 · Reserve | [/eth/exchange-flows/reserve](https://docs.cryptoquant.com/api-reference/eth-exchange-flows/reserve) | 12 | 9 | 1 |  |
| v17-386 | CryptoQuant | api | 交易所 · Netflow | [/eth/exchange-flows/netflow](https://docs.cryptoquant.com/api-reference/eth-exchange-flows/netflow) | 11 | 8 | 1 |  |
| v17-387 | CryptoQuant | api | 交易所 · Inflow | [/eth/exchange-flows/inflow](https://docs.cryptoquant.com/api-reference/eth-exchange-flows/inflow) | 14 | 10 | 1 |  |
| v17-388 | CryptoQuant | api | 交易所 · Outflow | [/eth/exchange-flows/outflow](https://docs.cryptoquant.com/api-reference/eth-exchange-flows/outflow) | 14 | 10 | 1 |  |
| v17-389 | CryptoQuant | api | 交易所 · Transactions Count | [/eth/exchange-flows/transactions-count](https://docs.cryptoquant.com/api-reference/eth-exchange-flows/transactions-count) | 12 | 9 | 1 |  |
| v17-390 | CryptoQuant | api | 交易所 · Addresses Count | [/eth/exchange-flows/addresses-count](https://docs.cryptoquant.com/api-reference/eth-exchange-flows/addresses-count) | 12 | 9 | 1 |  |
| v17-391 | CryptoQuant | api | Price OHLCV | [/eth/market-data/price-ohlcv](https://docs.cryptoquant.com/api-reference/eth-market-data/price-ohlcv) | 15 | 12 | 1 |  |
| v17-392 | CryptoQuant | api | Open Interest | [/eth/market-data/open-interest](https://docs.cryptoquant.com/api-reference/eth-market-data/open-interest) | 10 | 7 | 1 |  |
| v17-393 | CryptoQuant | api | Funding Rates | [/eth/market-data/funding-rates](https://docs.cryptoquant.com/api-reference/eth-market-data/funding-rates) | 10 | 7 | 1 |  |
| v17-394 | CryptoQuant | api | 市场 · Taker Buy Sell Stats | [/eth/market-data/taker-buy-sell-stats](https://docs.cryptoquant.com/api-reference/eth-market-data/taker-buy-sell-stats) | 14 | 11 | 1 |  |
| v17-395 | CryptoQuant | api | Liquidations | [/eth/market-data/liquidations](https://docs.cryptoquant.com/api-reference/eth-market-data/liquidations) | 13 | 10 | 1 |  |
| v17-396 | CryptoQuant | api | 市场 · Coinbase Premium Index | [/eth/market-data/coinbase-premium-index](https://docs.cryptoquant.com/api-reference/eth-market-data/coinbase-premium-index) | 11 | 8 | 1 |  |
| v17-397 | CryptoQuant | api | 市场 · Capitalization | [/eth/market-data/capitalization](https://docs.cryptoquant.com/api-reference/eth-market-data/capitalization) | 11 | 8 | 1 |  |
| v17-398 | CryptoQuant | api | 基金 · Market Price USD | [/eth/fund-data/market-price-usd](https://docs.cryptoquant.com/api-reference/eth-fund-data/market-price-usd) | 13 | 10 | 1 |  |
| v17-399 | CryptoQuant | api | 基金 · Market Volume | [/eth/fund-data/market-volume](https://docs.cryptoquant.com/api-reference/eth-fund-data/market-volume) | 9 | 6 | 1 |  |
| v17-400 | CryptoQuant | api | 基金 · Market Premium | [/eth/fund-data/market-premium](https://docs.cryptoquant.com/api-reference/eth-fund-data/market-premium) | 9 | 6 | 1 |  |
| v17-401 | CryptoQuant | api | 基金 · Digital Asset Holdings | [/eth/fund-data/digital-asset-holdings](https://docs.cryptoquant.com/api-reference/eth-fund-data/digital-asset-holdings) | 9 | 6 | 1 |  |
| v17-402 | CryptoQuant | api | 资金流 · Exchange Supply Ratio | [/eth/flow-indicator/exchange-supply-ratio](https://docs.cryptoquant.com/api-reference/eth-flow-indicator/exchange-supply-ratio) | 12 | 8 | 1 |  |
| v17-403 | CryptoQuant | api | 市场指标 · Estimated Leverage Ratio | [/eth/market-indicator/estimated-leverage-ratio](https://docs.cryptoquant.com/api-reference/eth-market-indicator/estimated-leverage-ratio) | 11 | 8 | 1 |  |
| v17-404 | CryptoQuant | api | 状态 · Entity List | [/erc20/status/entity-list](https://docs.cryptoquant.com/api-reference/erc20-entity-status/entity-list) | 13 | 8 | 1 |  |
| v17-405 | CryptoQuant | api | 交易所 · Reserve | [/erc20/exchange-flows/reserve](https://docs.cryptoquant.com/api-reference/erc20-exchange-flows/reserve) | 12 | 9 | 1 |  |
| v17-406 | CryptoQuant | api | 交易所 · Netflow | [/erc20/exchange-flows/netflow](https://docs.cryptoquant.com/api-reference/erc20-exchange-flows/netflow) | 11 | 8 | 1 |  |
| v17-407 | CryptoQuant | api | 交易所 · Inflow | [/erc20/exchange-flows/inflow](https://docs.cryptoquant.com/api-reference/erc20-exchange-flows/inflow) | 14 | 10 | 1 |  |
| v17-408 | CryptoQuant | api | 交易所 · Outflow | [/erc20/exchange-flows/outflow](https://docs.cryptoquant.com/api-reference/erc20-exchange-flows/outflow) | 14 | 10 | 1 |  |
| v17-409 | CryptoQuant | api | 交易所 · Transactions Count | [/erc20/exchange-flows/transactions-count](https://docs.cryptoquant.com/api-reference/erc20-exchange-flows/transactions-count) | 12 | 9 | 1 |  |
| v17-410 | CryptoQuant | api | 交易所 · Addresses Count | [/erc20/exchange-flows/addresses-count](https://docs.cryptoquant.com/api-reference/erc20-exchange-flows/addresses-count) | 12 | 9 | 1 |  |
| v17-411 | CryptoQuant | api | 网络 · Supply | [/erc20/network-data/supply](https://docs.cryptoquant.com/api-reference/erc20-network-data/supply) | 13 | 10 | 1 |  |
| v17-412 | CryptoQuant | api | 网络 · Velocity | [/erc20/network-data/velocity](https://docs.cryptoquant.com/api-reference/erc20-network-data/velocity) | 11 | 8 | 1 |  |
| v17-413 | CryptoQuant | api | 网络 · Transactions Count | [/erc20/network-data/transactions-count](https://docs.cryptoquant.com/api-reference/erc20-network-data/transactions-count) | 12 | 9 | 1 |  |
| v17-414 | CryptoQuant | api | 网络 · Tokens Transferred Count | [/erc20/network-data/tokens-transferred-count](https://docs.cryptoquant.com/api-reference/erc20-network-data/tokens-transferred-count) | 12 | 9 | 1 |  |
| v17-415 | CryptoQuant | api | 网络 · Tokens Transferred | [/erc20/network-data/tokens-transferred](https://docs.cryptoquant.com/api-reference/erc20-network-data/tokens-transferred) | 13 | 10 | 1 |  |
| v17-416 | CryptoQuant | api | 网络 · Addresses Count | [/erc20/network-data/addresses-count](https://docs.cryptoquant.com/api-reference/erc20-network-data/addresses-count) | 13 | 10 | 1 |  |
| v17-417 | CryptoQuant | api | Price OHLCV | [/erc20/market-data/price-ohlcv](https://docs.cryptoquant.com/api-reference/erc20-market-data/price-ohlcv) | 15 | 12 | 1 |  |
| v17-418 | CryptoQuant | api | 资金流 · Exchange Supply Ratio | [/erc20/flow-indicator/exchange-supply-ratio](https://docs.cryptoquant.com/api-reference/erc20-flow-indicator/exchange-supply-ratio) | 12 | 8 | 1 |  |
| v17-419 | CryptoQuant | api | Price OHLCV | [/alt/market-data/price-ohlcv](https://docs.cryptoquant.com/api-reference/alt-market-data/price-ohlcv) | 14 | 11 | 1 |  |
| v17-420 | CryptoQuant | api | Price OHLCV | [/xrp/market-data/price-ohlcv](https://docs.cryptoquant.com/api-reference/xrp-market-data/price-ohlcv) | 15 | 12 | 1 |  |
| v17-421 | CryptoQuant | api | Open Interest | [/xrp/market-data/open-interest](https://docs.cryptoquant.com/api-reference/xrp-market-data/open-interest) | 10 | 7 | 1 |  |
| v17-422 | CryptoQuant | api | Funding Rates | [/xrp/market-data/funding-rates](https://docs.cryptoquant.com/api-reference/xrp-market-data/funding-rates) | 10 | 7 | 1 |  |
| v17-423 | CryptoQuant | api | 市场 · Taker Buy Sell Stats | [/xrp/market-data/taker-buy-sell-stats](https://docs.cryptoquant.com/api-reference/xrp-market-data/taker-buy-sell-stats) | 14 | 11 | 1 |  |
| v17-424 | CryptoQuant | api | Liquidations | [/xrp/market-data/liquidations](https://docs.cryptoquant.com/api-reference/xrp-market-data/liquidations) | 13 | 10 | 1 |  |
| v17-425 | CryptoQuant | api | 市场 · Capitalization | [/xrp/market-data/capitalization](https://docs.cryptoquant.com/api-reference/xrp-market-data/capitalization) | 11 | 8 | 1 |  |
| v17-426 | CryptoQuant | api | 市场 · Estimated Leverage Ratio | [/xrp/market-data/estimated-leverage-ratio](https://docs.cryptoquant.com/api-reference/xrp-market-data/estimated-leverage-ratio) | 10 | 7 | 1 |  |
| v17-427 | CryptoQuant | api | entity-flows · Reserve | [/xrp/entity-flows/reserve](https://docs.cryptoquant.com/api-reference/xrp-entity-flows/reserve) | 11 | 8 | 1 |  |
| v17-428 | CryptoQuant | api | entity-flows · Share | [/xrp/entity-flows/share](https://docs.cryptoquant.com/api-reference/xrp-entity-flows/share) | 10 | 7 | 1 |  |
| v17-429 | CryptoQuant | api | entity-flows · Transactions Count | [/xrp/entity-flows/transactions-count](https://docs.cryptoquant.com/api-reference/xrp-entity-flows/transactions-count) | 12 | 9 | 1 |  |
| v17-430 | CryptoQuant | api | entity-flows · Inflow | [/xrp/entity-flows/inflow](https://docs.cryptoquant.com/api-reference/xrp-entity-flows/inflow) | 12 | 9 | 1 |  |
| v17-431 | CryptoQuant | api | entity-flows · Outflow | [/xrp/entity-flows/outflow](https://docs.cryptoquant.com/api-reference/xrp-entity-flows/outflow) | 12 | 9 | 1 |  |
| v17-432 | CryptoQuant | api | entity-flows · Addresses Count | [/xrp/entity-flows/addresses-count](https://docs.cryptoquant.com/api-reference/xrp-entity-flows/addresses-count) | 12 | 9 | 1 |  |
| v17-433 | CryptoQuant | api | entity-flows · Whale Movements | [/xrp/entity-flows/whale-movements](https://docs.cryptoquant.com/api-reference/xrp-entity-flows/whale-movements) | 13 | 9 | 1 |  |
| v17-434 | CryptoQuant | api | 资金流 · Exchange Inflow Value Distribution | [/xrp/flow-indicator/exchange-inflow-value-distribution](https://docs.cryptoquant.com/api-reference/xrp-flow-indicator/exchange-inflow-value-distribution) | 15 | 12 | 1 |  |
| v17-435 | CryptoQuant | api | 资金流 · Exchange Outflow Value Distribution | [/xrp/flow-indicator/exchange-outflow-value-distribution](https://docs.cryptoquant.com/api-reference/xrp-flow-indicator/exchange-outflow-value-distribution) | 15 | 12 | 1 |  |
| v17-436 | CryptoQuant | api | 资金流 · Exchange Inflow Count Value Distribution | [/xrp/flow-indicator/exchange-inflow-count-value-distribution](https://docs.cryptoquant.com/api-reference/xrp-flow-indicator/exchange-inflow-count-value-distribution) | 15 | 12 | 1 |  |
| v17-437 | CryptoQuant | api | 资金流 · Exchange Outflow Count Value Distribution | [/xrp/flow-indicator/exchange-outflow-count-value-distribution](https://docs.cryptoquant.com/api-reference/xrp-flow-indicator/exchange-outflow-count-value-distribution) | 15 | 12 | 1 |  |
| v17-438 | CryptoQuant | api | 资金流 · Exchange Supply Ratio | [/xrp/flow-indicator/exchange-supply-ratio](https://docs.cryptoquant.com/api-reference/xrp-flow-indicator/exchange-supply-ratio) | 10 | 7 | 1 |  |
| v17-439 | CryptoQuant | api | 网络 · Addresses Count | [/xrp/network-data/addresses-count](https://docs.cryptoquant.com/api-reference/xrp-network-data/addresses-count) | 13 | 9 | 1 |  |
| v17-440 | CryptoQuant | api | 网络 · Velocity | [/xrp/network-data/velocity](https://docs.cryptoquant.com/api-reference/xrp-network-data/velocity) | 9 | 5 | 1 |  |
| v17-441 | CryptoQuant | api | 网络 · Block Interval | [/xrp/network-data/block-interval](https://docs.cryptoquant.com/api-reference/xrp-network-data/block-interval) | 10 | 7 | 1 |  |
| v17-442 | CryptoQuant | api | 网络 · XRP Burnt | [/xrp/network-data/xrp-burnt](https://docs.cryptoquant.com/api-reference/xrp-network-data/xrp-burnt) | 10 | 7 | 1 |  |
| v17-443 | CryptoQuant | api | 网络 · Ledger Count | [/xrp/network-data/ledger-count](https://docs.cryptoquant.com/api-reference/xrp-network-data/ledger-count) | 11 | 8 | 1 |  |
| v17-444 | CryptoQuant | api | 网络 · Fees | [/xrp/network-data/fees](https://docs.cryptoquant.com/api-reference/xrp-network-data/fees) | 11 | 8 | 1 |  |
| v17-445 | CryptoQuant | api | 网络 · Transactions Count | [/xrp/network-data/transactions-count](https://docs.cryptoquant.com/api-reference/xrp-network-data/transactions-count) | 11 | 8 | 1 |  |
| v17-446 | CryptoQuant | api | 网络 · Tokens Transferred | [/xrp/network-data/tokens-transferred](https://docs.cryptoquant.com/api-reference/xrp-network-data/tokens-transferred) | 11 | 8 | 1 |  |
| v17-447 | CryptoQuant | api | 网络 · Supply | [/xrp/network-data/supply](https://docs.cryptoquant.com/api-reference/xrp-network-data/supply) | 9 | 6 | 1 |  |
| v17-448 | CryptoQuant | api | 链上 · NVT | [/xrp/network-indicator/nvt](https://docs.cryptoquant.com/api-reference/xrp-network-indicator/nvt) | 9 | 6 | 1 |  |
| v17-449 | CryptoQuant | api | entity-status · Entity List | [/xrp/entity-status/entity-list](https://docs.cryptoquant.com/api-reference/xrp-entity-status/entity-list) | 11 | 8 | 1 |  |
| v17-450 | CryptoQuant | api | dex-data · Volume | [/xrp/dex-data/volume](https://docs.cryptoquant.com/api-reference/xrp-dex-data/volume) | 9 | 6 | 1 |  |
| v17-451 | CryptoQuant | api | dex-data · Transaction count | [/xrp/dex-data/transactions-count](https://docs.cryptoquant.com/api-reference/xrp-dex-data/transaction-count) | 9 | 6 | 1 |  |
| v17-452 | CryptoQuant | api | dex-data · Liquidity | [/xrp/dex-data/liquidity](https://docs.cryptoquant.com/api-reference/xrp-dex-data/liquidity) | 10 | 6 | 1 |  |
| v17-453 | CryptoQuant | api | dex-data · XRP DEX Price | [/xrp/dex-data/dex-price](https://docs.cryptoquant.com/api-reference/xrp-dex-data/xrp-dex-price) | 10 | 6 | 1 |  |
| v17-454 | CryptoQuant | api | amm-data · Price | [/xrp/amm-data/price](https://docs.cryptoquant.com/api-reference/xrp-amm-data/price) | 10 | 7 | 1 |  |
| v17-455 | CryptoQuant | api | amm-data · Liquidity | [/xrp/amm-data/liquidity](https://docs.cryptoquant.com/api-reference/xrp-amm-data/liquidity) | 10 | 7 | 1 |  |
| v17-456 | CryptoQuant | api | amm-data · Fee | [/xrp/amm-data/fee](https://docs.cryptoquant.com/api-reference/xrp-amm-data/fee) | 9 | 6 | 1 |  |
| v17-457 | CryptoQuant | api | amm-data · Swap Statistics | [/xrp/amm-data/swap-stats](https://docs.cryptoquant.com/api-reference/xrp-amm-data/swap-statistics) | 10 | 7 | 1 |  |
| v17-458 | CryptoQuant | api | Price OHLCV | [/trx/market-data/price-ohlcv](https://docs.cryptoquant.com/api-reference/trx-market-data/price-ohlcv) | 13 | 10 | 1 |  |
| v17-459 | CryptoQuant | api | 市场 · Capitalization | [/trx/market-data/capitalization](https://docs.cryptoquant.com/api-reference/trx-market-data/capitalization) | 9 | 6 | 1 |  |
| v17-460 | CryptoQuant | api | 网络 · Supply | [/trx/network-data/supply](https://docs.cryptoquant.com/api-reference/trx-network-data/supply) | 13 | 10 | 1 |  |
| v17-461 | CryptoQuant | api | 网络 · Transactions Count | [/trx/network-data/transactions-count](https://docs.cryptoquant.com/api-reference/trx-network-data/transactions-count) | 10 | 7 | 1 |  |
| v17-462 | CryptoQuant | api | 网络 · Addresses Count | [/trx/network-data/addresses-count](https://docs.cryptoquant.com/api-reference/trx-network-data/addresses-count) | 11 | 8 | 1 |  |
| v17-463 | CryptoQuant | api | 网络 · Tokens Transferred | [/trx/network-data/tokens-transferred](https://docs.cryptoquant.com/api-reference/trx-network-data/tokens-transferred) | 11 | 8 | 1 |  |
| v17-464 | CryptoQuant | api | 网络 · Block Count | [/trx/network-data/block-count](https://docs.cryptoquant.com/api-reference/trx-network-data/block-count) | 9 | 6 | 1 |  |
| v17-465 | CryptoQuant | api | 网络 · Fees | [/trx/network-data/fees](https://docs.cryptoquant.com/api-reference/trx-network-data/fees) | 12 | 9 | 1 |  |
| v17-466 | CryptoQuant | api | 网络 · TPS | [/trx/network-data/tps](https://docs.cryptoquant.com/api-reference/trx-network-data/tps) | 9 | 6 | 1 |  |
| v17-467 | CryptoQuant | api | 网络 · Total Value Staked | [/trx/network-data/total-value-staked](https://docs.cryptoquant.com/api-reference/trx-network-data/total-value-staked) | 10 | 7 | 1 |  |
| v17-468 | CryptoQuant | api | 网络 · Staking Rate | [/trx/network-data/staking-rate](https://docs.cryptoquant.com/api-reference/trx-network-data/staking-rate) | 9 | 6 | 1 |  |
| v17-469 | CryptoQuant | api | 网络 · Energy Stake | [/trx/network-data/energy-stake](https://docs.cryptoquant.com/api-reference/trx-network-data/energy-stake) | 10 | 7 | 1 |  |
| v17-470 | CryptoQuant | api | defi · Sunpump Tokens | [/trx/defi/sunpump-tokens](https://docs.cryptoquant.com/api-reference/trx-defi/sunpump-tokens) | 10 | 7 | 1 |  |
| v17-471 | CryptoQuant | api | defi · Sunswap Activity | [/trx/defi/sunswap-activity](https://docs.cryptoquant.com/api-reference/trx-defi/sunswap-activity) | 14 | 11 | 1 |  |
| v17-472 | CryptoQuant | api | 交易所 · Reserve Latency | [/btc/exchange-flows/reserve/latency](https://docs.cryptoquant.com/api-reference/latency/reserve-latency) | 34 | 0 | 1 |  |
| v17-473 | CryptoQuant | api | Every covered asset + every enum (public, no API key) | [/assets](https://docs.cryptoquant.com/sentiment/assets) | 81 | 28 | 1 |  |
| v17-474 | CryptoQuant | api | Analyst Consensus Index — latest point (public) or daily series (API key) | [/consensus](https://docs.cryptoquant.com/sentiment/consensus-index) | 82 | 53 | 3 |  |
| v17-475 | CryptoQuant | api | Per-asset consensus breakdown — snapshot (API key, any plan; the original source text only on a key with Integration raw access) | [/consensus/breakdown](https://docs.cryptoquant.com/sentiment/consensus-breakdown) | 68 | 31 | 2 |  |
| v17-476 | CryptoQuant | api | What analysts are saying about an asset (public, no API key) | [/analyst-views](https://docs.cryptoquant.com/sentiment/analyst-views) | 42 | 22 | 1 |  |
| v17-477 | CryptoQuant | api | Newest analyst calls on an asset (public, no API key) | [/calls](https://docs.cryptoquant.com/sentiment/calls) | 20 | 9 | 1 |  |
| v17-478 | CryptoQuant | api | Top analysts for an asset by accuracy (public, no API key) | [/analysts/top](https://docs.cryptoquant.com/sentiment/top-analysts) | 58 | 36 | 1 |  |
| v17-479 | CryptoQuant | api | One analyst&#39;s track record (public, no API key) | [/analysts/{handle}](https://docs.cryptoquant.com/sentiment/analyst-track-record) | 123 | 45 | 1 |  |
| v17-480 | CryptoQuant | api | One analyst&#39;s daily stance on an asset (Premium / Enterprise API key) | [/sentiment](https://docs.cryptoquant.com/sentiment/analyst-stance) | 24 | 16 | 2 |  |
| v17-481 | CryptoQuant | api | Addresses Count | [/flows/exchange/addresses-count](https://docs.cryptoquant.com/v2/flows/addresses-count) | 11 | 7 | 0 |  |
| v17-482 | CryptoQuant | api | In-House Flow | [/flows/exchange/in-house-flow](https://docs.cryptoquant.com/v2/flows/in-house-flow) | 11 | 7 | 0 |  |
| v17-483 | CryptoQuant | api | Inflow | [/flows/exchange/inflow](https://docs.cryptoquant.com/v2/flows/inflow) | 12 | 8 | 0 |  |
| v17-484 | CryptoQuant | api | Netflow | [/flows/exchange/netflow](https://docs.cryptoquant.com/v2/flows/netflow) | 10 | 6 | 0 |  |
| v17-485 | CryptoQuant | api | Outflow | [/flows/exchange/outflow](https://docs.cryptoquant.com/v2/flows/outflow) | 12 | 8 | 0 |  |
| v17-486 | CryptoQuant | api | Reserve | [/flows/exchange/reserve](https://docs.cryptoquant.com/v2/flows/reserve) | 11 | 7 | 0 |  |
| v17-487 | CryptoQuant | api | Transactions Count | [/flows/exchange/transactions-count](https://docs.cryptoquant.com/v2/flows/transactions-count) | 11 | 7 | 0 |  |
| v17-488 | CryptoQuant | api | Exchange to Exchange | [/flows/inter-entity/exchange-to-exchange](https://docs.cryptoquant.com/v2/flows/inter-entity/exchange-to-exchange) | 12 | 8 | 0 |  |
| v17-489 | CryptoQuant | api | Exchange to Miner | [/flows/inter-entity/exchange-to-miner](https://docs.cryptoquant.com/v2/flows/inter-entity/exchange-to-miner) | 12 | 8 | 0 |  |
| v17-490 | CryptoQuant | api | Miner to Exchange | [/flows/inter-entity/miner-to-exchange](https://docs.cryptoquant.com/v2/flows/inter-entity/miner-to-exchange) | 12 | 8 | 0 |  |
| v17-491 | CryptoQuant | api | Miner to Miner | [/flows/inter-entity/miner-to-miner](https://docs.cryptoquant.com/v2/flows/inter-entity/miner-to-miner) | 12 | 8 | 0 |  |
| v17-492 | CryptoQuant | api | Mining Pool Addresses Count | [/flows/mining-pools/addresses-count](https://docs.cryptoquant.com/v2/flows/mining-pools/addresses-count) | 11 | 7 | 0 |  |
| v17-493 | CryptoQuant | api | Mining Pool In-House Flow | [/flows/mining-pools/in-house-flow](https://docs.cryptoquant.com/v2/flows/mining-pools/in-house-flow) | 12 | 8 | 0 |  |
| v17-494 | CryptoQuant | api | Mining Pool Inflow | [/flows/mining-pools/inflow](https://docs.cryptoquant.com/v2/flows/mining-pools/inflow) | 12 | 8 | 0 |  |
| v17-495 | CryptoQuant | api | Mining Pool Netflow | [/flows/mining-pools/netflow](https://docs.cryptoquant.com/v2/flows/mining-pools/netflow) | 10 | 6 | 0 |  |
| v17-496 | CryptoQuant | api | Mining Pool Outflow | [/flows/mining-pools/outflow](https://docs.cryptoquant.com/v2/flows/mining-pools/outflow) | 12 | 8 | 0 |  |
| v17-497 | CryptoQuant | api | Mining Pool Reserve | [/flows/mining-pools/reserve](https://docs.cryptoquant.com/v2/flows/mining-pools/reserve) | 11 | 7 | 0 |  |
| v17-498 | CryptoQuant | api | Mining Pool Transactions Count | [/flows/mining-pools/transactions-count](https://docs.cryptoquant.com/v2/flows/mining-pools/transactions-count) | 11 | 7 | 0 |  |
| v17-499 | CryptoQuant | api | Mean Coin Age | [/indicator/holder-composition/mca](https://docs.cryptoquant.com/v2/indicator/mca) | 11 | 7 | 0 |  |
| v17-500 | CryptoQuant | api | Estimated Leverage Ratio | [/indicator/leverage-risk/estimated-leverage-ratio](https://docs.cryptoquant.com/v2/indicator/estimated-leverage-ratio) | 10 | 6 | 0 |  |
| v17-501 | CryptoQuant | api | Realized Price | [/indicator/price-models/realized-price](https://docs.cryptoquant.com/v2/indicator/realized-price) | 10 | 6 | 0 |  |
| v17-502 | CryptoQuant | api | NRPL | [/indicator/realized-pnl/nrpl](https://docs.cryptoquant.com/v2/indicator/nrpl) | 10 | 6 | 0 |  |
| v17-503 | CryptoQuant | api | SOPR | [/indicator/realized-pnl/sopr](https://docs.cryptoquant.com/v2/indicator/sopr) | 13 | 9 | 0 |  |
| v17-504 | CryptoQuant | api | SOPR Ratio | [/indicator/realized-pnl/sopr-ratio](https://docs.cryptoquant.com/v2/indicator/sopr-ratio) | 10 | 6 | 0 |  |
| v17-505 | CryptoQuant | api | Coin Days Destroyed | [/indicator/selling-activity/cdd](https://docs.cryptoquant.com/v2/indicator/cdd) | 13 | 9 | 0 |  |
| v17-506 | CryptoQuant | api | Dormancy | [/indicator/selling-activity/dormancy](https://docs.cryptoquant.com/v2/indicator/dormancy) | 11 | 7 | 0 |  |
| v17-507 | CryptoQuant | api | Exchange Shutdown Index | [/indicator/selling-activity/exchange-shutdown-index](https://docs.cryptoquant.com/v2/indicator/exchange-shutdown-index) | 10 | 6 | 0 |  |
| v17-508 | CryptoQuant | api | Exchange Supply Ratio | [/indicator/selling-activity/exchange-supply-ratio](https://docs.cryptoquant.com/v2/indicator/exchange-supply-ratio) | 10 | 6 | 0 |  |
| v17-509 | CryptoQuant | api | Exchange Whale Ratio | [/indicator/selling-activity/exchange-whale-ratio](https://docs.cryptoquant.com/v2/indicator/exchange-whale-ratio) | 10 | 6 | 0 |  |
| v17-510 | CryptoQuant | api | Fund Flow Ratio | [/indicator/selling-activity/fund-flow-ratio](https://docs.cryptoquant.com/v2/indicator/fund-flow-ratio) | 10 | 6 | 0 |  |
| v17-511 | CryptoQuant | api | Mining Pool Supply Ratio | [/indicator/selling-activity/mining-pool-supply-ratio](https://docs.cryptoquant.com/v2/indicator/mining-pool-supply-ratio) | 10 | 6 | 0 |  |
| v17-512 | CryptoQuant | api | Stablecoin Supply Ratio | [/indicator/selling-activity/stablecoin-supply-ratio](https://docs.cryptoquant.com/v2/indicator/stablecoin-supply-ratio) | 9 | 5 | 0 |  |
| v17-513 | CryptoQuant | api | MVRV Ratio | [/indicator/unrealized-pnl/mvrv](https://docs.cryptoquant.com/v2/indicator/mvrv) | 10 | 6 | 0 |  |
| v17-514 | CryptoQuant | api | NUPL | [/indicator/unrealized-pnl/nupl](https://docs.cryptoquant.com/v2/indicator/nupl) | 12 | 8 | 0 |  |
| v17-515 | CryptoQuant | api | PnL Index | [/indicator/unrealized-pnl/pnl-index](https://docs.cryptoquant.com/v2/indicator/pnl-index) | 10 | 6 | 0 |  |
| v17-516 | CryptoQuant | api | NVM Ratio | [/indicator/valuation/nvm](https://docs.cryptoquant.com/v2/indicator/nvm) | 9 | 5 | 0 |  |
| v17-517 | CryptoQuant | api | NVT Ratio | [/indicator/valuation/nvt](https://docs.cryptoquant.com/v2/indicator/nvt) | 9 | 5 | 0 |  |
| v17-518 | CryptoQuant | api | NVT Golden Cross | [/indicator/valuation/nvt-golden-cross](https://docs.cryptoquant.com/v2/indicator/nvt-golden-cross) | 9 | 5 | 0 |  |
| v17-519 | CryptoQuant | api | Puell Multiple | [/indicator/valuation/puell-multiple](https://docs.cryptoquant.com/v2/indicator/puell-multiple) | 9 | 5 | 0 |  |
| v17-520 | CryptoQuant | api | Stock to Flow | [/indicator/valuation/stock-to-flow](https://docs.cryptoquant.com/v2/indicator/stock-to-flow) | 11 | 7 | 0 |  |
| v17-521 | CryptoQuant | api | Capitalization | [/market/capitalization](https://docs.cryptoquant.com/v2/market/capitalization) | 14 | 10 | 0 |  |
| v17-522 | CryptoQuant | api | Addresses Count | [/network/addresses-count](https://docs.cryptoquant.com/v2/network/addresses-count) | 12 | 8 | 0 |  |
| v17-523 | CryptoQuant | api | Block Bytes | [/network/block-bytes](https://docs.cryptoquant.com/v2/network/block-bytes) | 10 | 6 | 0 |  |
| v17-524 | CryptoQuant | api | Block Count | [/network/block-count](https://docs.cryptoquant.com/v2/network/block-count) | 9 | 5 | 0 |  |
| v17-525 | CryptoQuant | api | Block Interval | [/network/block-interval](https://docs.cryptoquant.com/v2/network/block-interval) | 10 | 6 | 0 |  |
| v17-526 | CryptoQuant | api | Block Reward | [/network/blockreward](https://docs.cryptoquant.com/v2/network/blockreward) | 11 | 7 | 0 |  |
| v17-527 | CryptoQuant | api | Difficulty | [/network/difficulty](https://docs.cryptoquant.com/v2/network/difficulty) | 10 | 6 | 0 |  |
| v17-528 | CryptoQuant | api | Fees | [/network/fees](https://docs.cryptoquant.com/v2/network/fees) | 14 | 10 | 0 |  |
| v17-529 | CryptoQuant | api | Fees per Transaction | [/network/fees-transaction](https://docs.cryptoquant.com/v2/network/fees-transaction) | 13 | 9 | 0 |  |
| v17-530 | CryptoQuant | api | Hashrate | [/network/hashrate](https://docs.cryptoquant.com/v2/network/hashrate) | 10 | 6 | 0 |  |
| v17-531 | CryptoQuant | api | Supply | [/network/supply](https://docs.cryptoquant.com/v2/network/supply) | 11 | 7 | 0 |  |
| v17-532 | CryptoQuant | api | Tokens Transferred | [/network/tokens-transferred](https://docs.cryptoquant.com/v2/network/tokens-transferred) | 13 | 9 | 0 |  |
| v17-533 | CryptoQuant | api | Transactions Count | [/network/transactions-count](https://docs.cryptoquant.com/v2/network/transactions-count) | 11 | 7 | 0 |  |
| v17-534 | CryptoQuant | api | UTXO Count | [/network/utxo-count](https://docs.cryptoquant.com/v2/network/utxo-count) | 10 | 6 | 0 |  |
| v17-535 | CryptoQuant | api | Velocity | [/network/velocity](https://docs.cryptoquant.com/v2/network/velocity) | 10 | 6 | 0 |  |
| v17-536 | CryptoQuant | api | Exchange Spot OHLCV | [/market/exchange/spot/ohlcv](https://docs.cryptoquant.com/v2/market/exchange-spot-ohlcv) | 17 | 13 | 0 |  |
| v17-537 | CryptoQuant | api | Exchange Swap OHLCV | [/market/exchange/swap/ohlcv](https://docs.cryptoquant.com/v2/market/exchange-swap-ohlcv) | 18 | 14 | 0 |  |
| v17-538 | CryptoQuant | api | CQ Aggregated Spot OHLCV | [/market/cq/spot/ohlcv](https://docs.cryptoquant.com/v2/market/cq-spot-ohlcv) | 17 | 13 | 0 |  |
| v17-539 | CryptoQuant | api | CQ Aggregated Swap OHLCV | [/market/cq/swap/ohlcv](https://docs.cryptoquant.com/v2/market/cq-swap-ohlcv) | 18 | 14 | 0 |  |
| v17-540 | CryptoQuant | api | Exchange Spot Trade | [/market/exchange/spot/trade](https://docs.cryptoquant.com/v2/market/exchange-spot-trade) | 24 | 20 | 0 |  |
| v17-541 | CryptoQuant | api | Exchange Swap Trade | [/market/exchange/swap/trade](https://docs.cryptoquant.com/v2/market/exchange-swap-trade) | 25 | 21 | 0 |  |
| v17-542 | CryptoQuant | api | CQ Aggregated Spot Trade | [/market/cq/spot/trade](https://docs.cryptoquant.com/v2/market/cq-spot-trade) | 24 | 20 | 0 |  |
| v17-543 | CryptoQuant | api | CQ Aggregated Swap Trade | [/market/cq/swap/trade](https://docs.cryptoquant.com/v2/market/cq-swap-trade) | 25 | 21 | 0 |  |
| v17-544 | CryptoQuant | api | Exchange Swap Funding Rate | [/market/exchange/swap/funding-rate](https://docs.cryptoquant.com/v2/market/exchange-swap-funding-rate) | 13 | 9 | 0 |  |
| v17-545 | CryptoQuant | api | CQ Aggregated Swap Funding Rate | [/market/cq/swap/funding-rate](https://docs.cryptoquant.com/v2/market/cq-swap-funding-rate) | 13 | 9 | 0 |  |
| v17-546 | CryptoQuant | api | Exchange Swap Open Interest | [/market/exchange/swap/open-interest](https://docs.cryptoquant.com/v2/market/exchange-swap-open-interest) | 13 | 9 | 0 |  |
| v17-547 | CryptoQuant | api | CQ Aggregated Swap Open Interest | [/market/cq/swap/open-interest](https://docs.cryptoquant.com/v2/market/cq-swap-open-interest) | 13 | 9 | 0 |  |
| v17-548 | CryptoQuant | api | Exchange Swap Liquidation | [/market/exchange/swap/liquidation](https://docs.cryptoquant.com/v2/market/exchange-swap-liquidation) | 22 | 18 | 0 |  |
| v17-549 | CryptoQuant | api | CQ Aggregated Swap Liquidation | [/market/cq/swap/liquidation](https://docs.cryptoquant.com/v2/market/cq-swap-liquidation) | 22 | 18 | 0 |  |
| v17-550 | CryptoQuant | api | List active exchanges | [/market/info/exchanges](https://docs.cryptoquant.com/v2/market/info-exchanges) | 16 | 6 | 0 |  |
| v17-551 | CryptoQuant | api | List active symbols | [/market/info/symbols](https://docs.cryptoquant.com/v2/market/info-symbols) | 9 | 6 | 0 |  |
| v17-552 | CryptoQuant | api | Retail Activity | [/indicator/top-indicator/retail-activity](https://docs.cryptoquant.com/v2/top-indicator/retail-activity) | 13 | 9 | 0 |  |
| v17-553 | CryptoQuant | api | Average Order Size | [/indicator/top-indicator/avg-order-size](https://docs.cryptoquant.com/v2/top-indicator/avg-order-size) | 12 | 8 | 0 |  |
| v17-554 | CryptoQuant | api | Volume Bubble | [/indicator/top-indicator/volume-bubble](https://docs.cryptoquant.com/v2/top-indicator/volume-bubble) | 12 | 8 | 0 |  |
| v17-555 | CryptoQuant | api | Taker CVD | [/indicator/top-indicator/taker-cvd](https://docs.cryptoquant.com/v2/top-indicator/taker-cvd) | 15 | 11 | 1 |  |
| v17-556 | SiftingIO | x402 | Cross-sectional screener (gzip required) | [/v1/fnd/stocks/screener/{concept}/{period}](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1screener~1{concept}~1{period}/get) | 17 | 1 | 0 | v17-612 |
| v17-557 | SiftingIO | x402 | All market statuses | [/v1/fnd/markets/status](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1markets~1status/get) | 12 | 0 | 0 | v17-630 |
| v17-558 | SiftingIO | x402 | Ticker / company search | [/v1/fnd/stocks/search](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1search/get) | 10 | 1 | 0 | v17-611 |
| v17-559 | SiftingIO | x402 | One filing section | [/v1/fnd/stocks/{ticker}/filings/{accession}/sections/{section}](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1filings~1{accession}~1sections~1{section}/get) | 7 | 0 | 0 | v17-617 |
| v17-560 | SiftingIO | x402 | All filing sections | [/v1/fnd/stocks/{ticker}/filings/{accession}/sections](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1filings~1{accession}~1sections/get) | 9 | 0 | 0 | v17-616 |
| v17-561 | SiftingIO | x402 | Filing detail | [/v1/fnd/stocks/{ticker}/filings/{accession}](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1filings~1{accession}/get) | 14 | 1 | 0 | v17-615 |
| v17-562 | SiftingIO | x402 | One XBRL concept (gzip required) | [/v1/fnd/stocks/{ticker}/financials/{concept}](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1financials~1{concept}/get) | 17 | 0 | 0 | v17-622 |
| v17-563 | SiftingIO | x402 | 13F institutional holdings | [/v1/fnd/filers/{filer}/holdings](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1filers~1{filer}~1holdings/get) | 19 | 1 | 0 | v17-627 |
| v17-564 | SiftingIO | x402 | Market holiday calendar | [/v1/fnd/markets/{market}/calendar](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1markets~1{market}~1calendar/get) | 8 | 0 | 0 | v17-633 |
| v17-565 | SiftingIO | x402 | Market trading hours | [/v1/fnd/markets/{market}/hours](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1markets~1{market}~1hours/get) | 15 | 0 | 0 | v17-632 |
| v17-566 | SiftingIO | x402 | One market status | [/v1/fnd/markets/{market}/status](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1markets~1{market}~1status/get) | 15 | 1 | 0 | v17-631 |
| v17-567 | SiftingIO | x402 | DEF 14A proxy / compensation filings | [/v1/fnd/stocks/{ticker}/compensation](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1compensation/get) | 11 | 1 | 0 | v17-626 |
| v17-568 | SiftingIO | x402 | Earnings releases | [/v1/fnd/stocks/{ticker}/earnings](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1earnings/get) | 12 | 1 | 0 | v17-620 |
| v17-569 | SiftingIO | x402 | 8-K material events | [/v1/fnd/stocks/{ticker}/events](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1events/get) | 12 | 1 | 0 | v17-625 |
| v17-570 | SiftingIO | x402 | SEC filings | [/v1/fnd/stocks/{ticker}/filings](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1filings/get) | 15 | 1 | 0 | v17-614 |
| v17-571 | SiftingIO | x402 | Full XBRL financials (gzip required) | [/v1/fnd/stocks/{ticker}/financials](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1financials/get) | 10 | 0 | 0 | v17-621 |
| v17-572 | SiftingIO | x402 | Insider transactions (Form 3/4/5) | [/v1/fnd/stocks/{ticker}/insiders](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1insiders/get) | 23 | 1 | 0 | v17-623 |
| v17-573 | SiftingIO | x402 | Schedule 13D/13G ownership filings | [/v1/fnd/stocks/{ticker}/ownership](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1ownership/get) | 11 | 1 | 0 | v17-624 |
| v17-574 | SiftingIO | x402 | Company profile | [/v1/fnd/stocks/{ticker}/profile](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1profile/get) | 11 | 1 | 0 | v17-613 |
| v17-575 | SiftingIO | x402 | Fundamental ratios | [/v1/fnd/stocks/{ticker}/ratios](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1ratios/get) | 37 | 0 | 0 | v17-619 |
| v17-576 | SiftingIO | x402 | Year-over-year risk-factor diff | [/v1/fnd/stocks/{ticker}/risk-factors-diff](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1stocks~1{ticker}~1risk-factors-diff/get) | 26 | 0 | 0 | v17-618 |
| v17-577 | SiftingIO | x402 | Historical commodity OHLC bars (gzip required) | [/v1/hist/commodities/{symbol}/bars](https://x402.sifting.io/openapi.json#/paths/~1v1~1hist~1commodities~1{symbol}~1bars/get) | 13 | 0 | 0 | v17-636 |
| v17-578 | SiftingIO | x402 | Historical crypto OHLCV bars (gzip required) | [/v1/hist/crypto/{symbol}/bars](https://x402.sifting.io/openapi.json#/paths/~1v1~1hist~1crypto~1{symbol}~1bars/get) | 13 | 0 | 0 | v17-637 |
| v17-579 | SiftingIO | x402 | Historical forex OHLC bars (gzip required) | [/v1/hist/forex/{pair}/bars](https://x402.sifting.io/openapi.json#/paths/~1v1~1hist~1forex~1{pair}~1bars/get) | 13 | 0 | 0 | v17-635 |
| v17-580 | SiftingIO | x402 | Historical stock OHLCV bars (gzip required) | [/v1/hist/stocks/{ticker}/bars](https://x402.sifting.io/openapi.json#/paths/~1v1~1hist~1stocks~1{ticker}~1bars/get) | 13 | 0 | 0 | v17-634 |
| v17-581 | SiftingIO | x402 | Get instrument details (fundamentals alias) | [/v1/fnd/symbols/{asset_class}/{symbol}](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1symbols~1{asset_class}~1{symbol}/get) | 14 | 7 | 0 | v17-599 |
| v17-582 | SiftingIO | x402 | Previous close | [/v1/last/close/{venue}/{symbol}](https://x402.sifting.io/openapi.json#/paths/~1v1~1last~1close~1{venue}~1{symbol}/get) | 4 | 4 | 0 | v17-603 |
| v17-583 | SiftingIO | x402 | End-of-day bar | [/v1/last/eod/{venue}/{symbol}](https://x402.sifting.io/openapi.json#/paths/~1v1~1last~1eod~1{venue}~1{symbol}/get) | 8 | 8 | 0 | v17-604 |
| v17-584 | SiftingIO | x402 | Top-of-book quote | [/v1/last/quote/{venue}/{symbol}](https://x402.sifting.io/openapi.json#/paths/~1v1~1last~1quote~1{venue}~1{symbol}/get) | 5 | 5 | 0 | v17-602 |
| v17-585 | SiftingIO | x402 | Live technical signal | [/v1/last/signals/{venue}/{symbol}](https://x402.sifting.io/openapi.json#/paths/~1v1~1last~1signals~1{venue}~1{symbol}/get) | 20 | 2 | 0 | v17-606 |
| v17-586 | SiftingIO | x402 | 最新成交价 | [/v1/last/trade/{venue}/{symbol}](https://x402.sifting.io/openapi.json#/paths/~1v1~1last~1trade~1{venue}~1{symbol}/get) | 4 | 4 | 0 | v17-601 |
| v17-587 | SiftingIO | x402 | Most active symbols | [/v1/last/most-active/{venue}](https://x402.sifting.io/openapi.json#/paths/~1v1~1last~1most-active~1{venue}/get) | 14 | 3 | 0 | v17-609 |
| v17-588 | SiftingIO | x402 | Market movers (top gainers and losers) | [/v1/last/movers/{venue}](https://x402.sifting.io/openapi.json#/paths/~1v1~1last~1movers~1{venue}/get) | 9 | 3 | 0 | v17-608 |
| v17-589 | SiftingIO | x402 | US economic calendar | [/v1/fnd/economic-calendar](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1economic-calendar/get) | 15 | 0 | 0 | v17-628 |
| v17-590 | SiftingIO | x402 | List markets | [/v1/fnd/markets](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1markets/get) | 10 | 0 | 0 | v17-629 |
| v17-591 | SiftingIO | x402 | List active instruments (fundamentals alias) | [/v1/fnd/symbols](https://x402.sifting.io/openapi.json#/paths/~1v1~1fnd~1symbols/get) | 17 | 4 | 0 | v17-598 |
| v17-592 | SiftingIO | x402 | Historical technical-signal series | [/v1/hist/{venue}/{symbol}/signals](https://x402.sifting.io/openapi.json#/paths/~1v1~1hist~1{venue}~1{symbol}~1signals/get) | 11 | 0 | 0 | v17-639 |
| v17-593 | SiftingIO | x402 | Convert between forex and crypto at live rates | [/v1/convert/{from}/{to}](https://x402.sifting.io/openapi.json#/paths/~1v1~1convert~1{from}~1{to}/get) | 6 | 6 | 0 | v17-610 |
| v17-594 | SiftingIO | x402 | Full market snapshot (gzip required) | [/v1/snapshot/{venue}](https://x402.sifting.io/openapi.json#/paths/~1v1~1snapshot~1{venue}/get) | 14 | 0 | 0 | v17-607 |
| v17-595 | SiftingIO | api | List active instruments | [/v1/symbols](https://sifting.io/openapi.yaml#/paths/~1v1~1symbols/get) | 17 | 9 | 0 |  |
| v17-596 | SiftingIO | api | Get instrument details | [/v1/symbols/{asset_class}/{symbol}](https://sifting.io/openapi.yaml#/paths/~1v1~1symbols~1{asset_class}~1{symbol}/get) | 14 | 7 | 0 |  |
| v17-597 | SiftingIO | api | Get DEX instrument details | [/v1/symbols/dex/{chain}/{symbol}](https://sifting.io/openapi.yaml#/paths/~1v1~1symbols~1dex~1{chain}~1{symbol}/get) | 14 | 7 | 0 |  |
| v17-598 | SiftingIO | api | List active instruments (fundamentals alias) | [/v1/fnd/symbols](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1symbols/get) | 17 | 9 | 0 | v17-591 |
| v17-599 | SiftingIO | api | Get instrument details (fundamentals alias) | [/v1/fnd/symbols/{asset_class}/{symbol}](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1symbols~1{asset_class}~1{symbol}/get) | 14 | 7 | 0 | v17-581 |
| v17-600 | SiftingIO | api | Get DEX instrument details (fundamentals alias) | [/v1/fnd/symbols/dex/{chain}/{symbol}](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1symbols~1dex~1{chain}~1{symbol}/get) | 14 | 7 | 0 |  |
| v17-601 | SiftingIO | api | 最新成交价 | [/v1/last/trade/{venue}/{symbol}](https://sifting.io/openapi.yaml#/paths/~1v1~1last~1trade~1{venue}~1{symbol}/get) | 4 | 4 | 0 | v17-586 |
| v17-602 | SiftingIO | api | Top-of-book quote | [/v1/last/quote/{venue}/{symbol}](https://sifting.io/openapi.yaml#/paths/~1v1~1last~1quote~1{venue}~1{symbol}/get) | 5 | 5 | 0 | v17-584 |
| v17-603 | SiftingIO | api | Previous close | [/v1/last/close/{venue}/{symbol}](https://sifting.io/openapi.yaml#/paths/~1v1~1last~1close~1{venue}~1{symbol}/get) | 4 | 4 | 0 | v17-582 |
| v17-604 | SiftingIO | api | End-of-day bar | [/v1/last/eod/{venue}/{symbol}](https://sifting.io/openapi.yaml#/paths/~1v1~1last~1eod~1{venue}~1{symbol}/get) | 8 | 8 | 0 | v17-583 |
| v17-605 | SiftingIO | api | Aggregated DEX pool TVL | [/v1/last/tvl/{chain}/{pair}](https://sifting.io/openapi.yaml#/paths/~1v1~1last~1tvl~1{chain}~1{pair}/get) | 8 | 3 | 0 |  |
| v17-606 | SiftingIO | api | Live technical signal | [/v1/last/signals/{venue}/{symbol}](https://sifting.io/openapi.yaml#/paths/~1v1~1last~1signals~1{venue}~1{symbol}/get) | 37 | 22 | 0 | v17-585 |
| v17-607 | SiftingIO | api | Full market snapshot (gzip required) | [/v1/snapshot/{venue}](https://sifting.io/openapi.yaml#/paths/~1v1~1snapshot~1{venue}/get) | 14 | 8 | 0 | v17-594 |
| v17-608 | SiftingIO | api | Market movers (top gainers and losers) | [/v1/last/movers/{venue}](https://sifting.io/openapi.yaml#/paths/~1v1~1last~1movers~1{venue}/get) | 23 | 15 | 0 | v17-588 |
| v17-609 | SiftingIO | api | Most active symbols | [/v1/last/most-active/{venue}](https://sifting.io/openapi.yaml#/paths/~1v1~1last~1most-active~1{venue}/get) | 14 | 9 | 0 | v17-587 |
| v17-610 | SiftingIO | api | Convert between forex and crypto at live rates | [/v1/convert/{from}/{to}](https://sifting.io/openapi.yaml#/paths/~1v1~1convert~1{from}~1{to}/get) | 6 | 6 | 0 | v17-593 |
| v17-611 | SiftingIO | api | Ticker / company search | [/v1/fnd/stocks/search](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1search/get) | 10 | 1 | 0 | v17-558 |
| v17-612 | SiftingIO | api | Cross-sectional screener (gzip required) | [/v1/fnd/stocks/screener/{concept}/{period}](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1screener~1{concept}~1{period}/get) | 17 | 1 | 0 | v17-556 |
| v17-613 | SiftingIO | api | Company profile | [/v1/fnd/stocks/{ticker}/profile](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1profile/get) | 11 | 1 | 0 | v17-574 |
| v17-614 | SiftingIO | api | SEC filings | [/v1/fnd/stocks/{ticker}/filings](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1filings/get) | 15 | 2 | 0 | v17-570 |
| v17-615 | SiftingIO | api | Filing detail | [/v1/fnd/stocks/{ticker}/filings/{accession}](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1filings~1{accession}/get) | 14 | 1 | 0 | v17-561 |
| v17-616 | SiftingIO | api | All filing sections | [/v1/fnd/stocks/{ticker}/filings/{accession}/sections](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1filings~1{accession}~1sections/get) | 9 | 0 | 0 | v17-560 |
| v17-617 | SiftingIO | api | One filing section | [/v1/fnd/stocks/{ticker}/filings/{accession}/sections/{section}](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1filings~1{accession}~1sections~1{section}/get) | 7 | 0 | 0 | v17-559 |
| v17-618 | SiftingIO | api | Year-over-year risk-factor diff | [/v1/fnd/stocks/{ticker}/risk-factors-diff](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1risk-factors-diff/get) | 28 | 0 | 0 | v17-576 |
| v17-619 | SiftingIO | api | Fundamental ratios | [/v1/fnd/stocks/{ticker}/ratios](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1ratios/get) | 37 | 0 | 0 | v17-575 |
| v17-620 | SiftingIO | api | Earnings releases | [/v1/fnd/stocks/{ticker}/earnings](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1earnings/get) | 13 | 1 | 0 | v17-568 |
| v17-621 | SiftingIO | api | Full XBRL financials (gzip required) | [/v1/fnd/stocks/{ticker}/financials](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1financials/get) | 20 | 0 | 0 | v17-571 |
| v17-622 | SiftingIO | api | One XBRL concept (gzip required) | [/v1/fnd/stocks/{ticker}/financials/{concept}](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1financials~1{concept}/get) | 17 | 0 | 0 | v17-562 |
| v17-623 | SiftingIO | api | Insider transactions (Form 3/4/5) | [/v1/fnd/stocks/{ticker}/insiders](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1insiders/get) | 24 | 3 | 0 | v17-572 |
| v17-624 | SiftingIO | api | Schedule 13D/13G ownership filings | [/v1/fnd/stocks/{ticker}/ownership](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1ownership/get) | 11 | 1 | 0 | v17-573 |
| v17-625 | SiftingIO | api | 8-K material events | [/v1/fnd/stocks/{ticker}/events](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1events/get) | 13 | 1 | 0 | v17-569 |
| v17-626 | SiftingIO | api | DEF 14A proxy / compensation filings | [/v1/fnd/stocks/{ticker}/compensation](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1stocks~1{ticker}~1compensation/get) | 11 | 1 | 0 | v17-567 |
| v17-627 | SiftingIO | api | 13F institutional holdings | [/v1/fnd/filers/{filer}/holdings](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1filers~1{filer}~1holdings/get) | 19 | 1 | 0 | v17-563 |
| v17-628 | SiftingIO | api | US economic calendar | [/v1/fnd/economic-calendar](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1economic-calendar/get) | 15 | 0 | 0 | v17-589 |
| v17-629 | SiftingIO | api | List markets | [/v1/fnd/markets](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1markets/get) | 15 | 1 | 0 | v17-590 |
| v17-630 | SiftingIO | api | All market statuses | [/v1/fnd/markets/status](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1markets~1status/get) | 16 | 2 | 0 | v17-557 |
| v17-631 | SiftingIO | api | One market status | [/v1/fnd/markets/{market}/status](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1markets~1{market}~1status/get) | 15 | 2 | 0 | v17-566 |
| v17-632 | SiftingIO | api | Market trading hours | [/v1/fnd/markets/{market}/hours](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1markets~1{market}~1hours/get) | 36 | 7 | 0 | v17-565 |
| v17-633 | SiftingIO | api | Market holiday calendar | [/v1/fnd/markets/{market}/calendar](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1markets~1{market}~1calendar/get) | 8 | 1 | 0 | v17-564 |
| v17-634 | SiftingIO | api | Historical stock OHLCV bars (gzip required) | [/v1/hist/stocks/{ticker}/bars](https://sifting.io/openapi.yaml#/paths/~1v1~1hist~1stocks~1{ticker}~1bars/get) | 13 | 1 | 0 | v17-580 |
| v17-635 | SiftingIO | api | Historical forex OHLC bars (gzip required) | [/v1/hist/forex/{pair}/bars](https://sifting.io/openapi.yaml#/paths/~1v1~1hist~1forex~1{pair}~1bars/get) | 13 | 1 | 0 | v17-579 |
| v17-636 | SiftingIO | api | Historical commodity OHLC bars (gzip required) | [/v1/hist/commodities/{symbol}/bars](https://sifting.io/openapi.yaml#/paths/~1v1~1hist~1commodities~1{symbol}~1bars/get) | 13 | 1 | 0 | v17-577 |
| v17-637 | SiftingIO | api | Historical crypto OHLCV bars (gzip required) | [/v1/hist/crypto/{symbol}/bars](https://sifting.io/openapi.yaml#/paths/~1v1~1hist~1crypto~1{symbol}~1bars/get) | 13 | 1 | 0 | v17-578 |
| v17-638 | SiftingIO | api | Historical DEX OHLCV bars (gzip required) | [/v1/hist/dex/{symbol}/bars](https://sifting.io/openapi.yaml#/paths/~1v1~1hist~1dex~1{symbol}~1bars/get) | 13 | 1 | 0 |  |
| v17-639 | SiftingIO | api | Historical technical-signal series | [/v1/hist/{venue}/{symbol}/signals](https://sifting.io/openapi.yaml#/paths/~1v1~1hist~1{venue}~1{symbol}~1signals/get) | 38 | 23 | 0 | v17-592 |
| v17-640 | SiftingIO | api | Wallet token portfolio | [/v1/fnd/dex/wallet/{chain}/{address}](https://sifting.io/openapi.yaml#/paths/~1v1~1fnd~1dex~1wallet~1{chain}~1{address}/get) | 14 | 3 | 0 |  |
| v17-1171 | CoinAnk | x402 | k线接口 | [/api/v1/coinank/kline/lists](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1kline~1lists/get) | 0 | 0 | 0 | v17-171 |
| v17-1139 | CoinAnk | x402 | 美股BTCETF | [/api/v1/coinank/etf/us-btc](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1etf~1us-btc/get) | 0 | 0 | 0 | v17-139 |
| v17-1140 | CoinAnk | x402 | 美股ETHETF | [/api/v1/coinank/etf/us-eth](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1etf~1us-eth/get) | 0 | 0 | 0 | v17-140 |
| v17-1141 | CoinAnk | x402 | 美股BTC ETF净流入流出 | [/api/v1/coinank/etf/us-btc-inflow](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1etf~1us-btc-inflow/get) | 0 | 0 | 0 | v17-141 |
| v17-1142 | CoinAnk | x402 | 美股ETH ETF净流入流出 | [/api/v1/coinank/etf/us-eth-inflow](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1etf~1us-eth-inflow/get) | 0 | 0 | 0 | v17-142 |
| v17-1143 | CoinAnk | x402 | 港股ETH ETF净流入流出 | [/api/v1/coinank/etf/hk-inflow](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1etf~1hk-inflow/get) | 0 | 0 | 0 | v17-143 |
| v17-1158 | CoinAnk | x402 | 鲸鱼持仓列表 | [/api/v1/coinank/hyper/top-position](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1hyper~1top-position/get) | 0 | 0 | 0 | v17-158 |
| v17-1159 | CoinAnk | x402 | 鲸鱼最新动态 | [/api/v1/coinank/hyper/top-action](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1hyper~1top-action/get) | 0 | 0 | 0 | v17-159 |
| v17-1182 | CoinAnk | x402 | 净多头和净空头 | [/api/v1/coinank/net-positions](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1net-positions/get) | 0 | 0 | 0 | v17-182 |
| v17-1172 | CoinAnk | x402 | 大额市价订单 | [/api/v1/coinank/trades/large](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1trades~1large/get) | 0 | 0 | 0 | v17-172 |
| v17-1173 | CoinAnk | x402 | 大额限价订单 | [/api/v1/coinank/big-order/list](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1big-order~1list/get) | 0 | 0 | 0 | v17-173 |
| v17-1144 | CoinAnk | x402 | 交易对最新价格 | [/api/v1/coinank/price/last](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1price~1last/get) | 0 | 0 | 0 | v17-144 |
| v17-1145 | CoinAnk | x402 | 获取币种市值 | [/api/v1/coinank/coin/market-cap](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1coin~1market-cap/get) | 0 | 0 | 0 | v17-145 |
| v17-1146 | CoinAnk | x402 | 支持的币种 | [/api/v1/coinank/coin/list](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1coin~1list/get) | 0 | 0 | 0 | v17-146 |
| v17-1147 | CoinAnk | x402 | 支持的交易对 | [/api/v1/coinank/coin/symbols](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1coin~1symbols/get) | 0 | 0 | 0 | v17-147 |
| v17-1183 | CoinAnk | x402 | 币种主动买卖多空比 | [/api/v1/coinank/longshort/buy-sell](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1longshort~1buy-sell/get) | 0 | 0 | 0 | v17-183 |
| v17-1184 | CoinAnk | x402 | 交易所实时多空比 | [/api/v1/coinank/longshort/realtime](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1longshort~1realtime/get) | 0 | 0 | 0 | v17-184 |
| v17-1185 | CoinAnk | x402 | 多空持仓人数比 | [/api/v1/coinank/longshort/person](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1longshort~1person/get) | 0 | 0 | 0 | v17-185 |
| v17-1186 | CoinAnk | x402 | 大户多空比(持仓量) | [/api/v1/coinank/longshort/position](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1longshort~1position/get) | 0 | 0 | 0 | v17-186 |
| v17-1187 | CoinAnk | x402 | 大户多空比 (账户数) | [/api/v1/coinank/longshort/account](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1longshort~1account/get) | 0 | 0 | 0 | v17-187 |
| v17-1188 | CoinAnk | x402 | 多空比K线 | [/api/v1/coinank/longshort/kline](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1longshort~1kline/get) | 0 | 0 | 0 | v17-188 |
| v17-1189 | CoinAnk | x402 | CVD Kline | [/api/v1/coinank/market-order/cvd](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1market-order~1cvd/get) | 0 | 0 | 0 | v17-189 |
| v17-1190 | CoinAnk | x402 | 主动买卖笔数 | [/api/v1/coinank/market-order/buy-sell-count](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1market-order~1buy-sell-count/get) | 0 | 0 | 0 | v17-190 |
| v17-1191 | CoinAnk | x402 | 主动买卖额 | [/api/v1/coinank/market-order/buy-sell-value](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1market-order~1buy-sell-value/get) | 0 | 0 | 0 | v17-191 |
| v17-1192 | CoinAnk | x402 | 主动买卖量 | [/api/v1/coinank/market-order/buy-sell-volume](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1market-order~1buy-sell-volume/get) | 0 | 0 | 0 | v17-192 |
| v17-1193 | CoinAnk | x402 | 聚合CVD数据 | [/api/v1/coinank/market-order/agg-cvd](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1market-order~1agg-cvd/get) | 0 | 0 | 0 | v17-193 |
| v17-1194 | CoinAnk | x402 | 聚合主动买卖笔数 | [/api/v1/coinank/market-order/agg-buy-sell-count](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1market-order~1agg-buy-sell-count/get) | 0 | 0 | 0 | v17-194 |
| v17-1195 | CoinAnk | x402 | 聚合主动买卖额 | [/api/v1/coinank/market-order/agg-buy-sell-value](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1market-order~1agg-buy-sell-value/get) | 0 | 0 | 0 | v17-195 |
| v17-1196 | CoinAnk | x402 | 聚合主动买卖量 | [/api/v1/coinank/market-order/agg-buy-sell-volume](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1market-order~1agg-buy-sell-volume/get) | 0 | 0 | 0 | v17-196 |
| v17-1197 | CoinAnk | x402 | 新闻列表 | [/api/v1/coinank/news/list](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1news~1list/get) | 0 | 0 | 0 | v17-197 |
| v17-1198 | CoinAnk | x402 | 新闻详情 | [/api/v1/coinank/news/detail](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1news~1detail/get) | 0 | 0 | 0 | v17-198 |
| v17-1160 | CoinAnk | x402 | 两年MA乘数 | [/api/v1/coinank/indicator/btc-multiplier](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1btc-multiplier/get) | 0 | 0 | 0 | v17-160 |
| v17-1161 | CoinAnk | x402 | 贪婪恐惧指数 | [/api/v1/coinank/indicator/fear-greed](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1fear-greed/get) | 0 | 0 | 0 | v17-161 |
| v17-1162 | CoinAnk | x402 | ahr999指标 | [/api/v1/coinank/indicator/ahr999](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1ahr999/get) | 0 | 0 | 0 | v17-162 |
| v17-1164 | CoinAnk | x402 | 普尔系数 | [/api/v1/coinank/indicator/puell-multiple](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1puell-multiple/get) | 0 | 0 | 0 | v17-164 |
| v17-1165 | CoinAnk | x402 | pi循环 | [/api/v1/coinank/indicator/btc-pi](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1btc-pi/get) | 0 | 0 | 0 | v17-165 |
| v17-1166 | CoinAnk | x402 | 200周移动热力图 | [/api/v1/coinank/indicator/ma-heatmap](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1ma-heatmap/get) | 0 | 0 | 0 | v17-166 |
| v17-1168 | CoinAnk | x402 | 山寨指数 | [/api/v1/coinank/indicator/altcoin-season](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1altcoin-season/get) | 0 | 0 | 0 | v17-168 |
| v17-1163 | CoinAnk | x402 | BTC市值占比 | [/api/v1/coinank/indicator/market-cap-rank](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1market-cap-rank/get) | 0 | 0 | 0 | v17-163 |
| v17-1167 | CoinAnk | x402 | 灰度持仓 | [/api/v1/coinank/indicator/grayscale](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1grayscale/get) | 0 | 0 | 0 | v17-167 |
| v17-1169 | CoinAnk | x402 | 特色指标数据 | [/api/v1/coinank/indicator/charts](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1charts/get) | 0 | 0 | 0 | v17-169 |
| v17-1199 | CoinAnk | x402 | 持仓列表（按交易所排序） | [/api/v1/coinank/oi/all](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1oi~1all/get) | 0 | 0 | 0 | v17-199 |
| v17-1200 | CoinAnk | x402 | 币种聚合持仓历史 | [/api/v1/coinank/oi/agg-chart](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1oi~1agg-chart/get) | 0 | 0 | 0 | v17-200 |
| v17-1201 | CoinAnk | x402 | 交易对持仓历史 | [/api/v1/coinank/oi/symbol-chart](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1oi~1symbol-chart/get) | 0 | 0 | 0 | v17-201 |
| v17-1202 | CoinAnk | x402 | 交易对持仓K线 | [/api/v1/coinank/oi/kline](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1oi~1kline/get) | 0 | 0 | 0 | v17-202 |
| v17-1203 | CoinAnk | x402 | 聚合持仓k线 | [/api/v1/coinank/oi/agg-kline](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1oi~1agg-kline/get) | 0 | 0 | 0 | v17-203 |
| v17-1204 | CoinAnk | x402 | 实时持仓（币种） | [/api/v1/coinank/oi/by-exchange](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1oi~1by-exchange/get) | 0 | 0 | 0 | v17-204 |
| v17-1205 | CoinAnk | x402 | 历史持仓市值比 | [/api/v1/coinank/oi/vs-market-cap-hist](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1oi~1vs-market-cap-hist/get) | 0 | 0 | 0 | v17-205 |
| v17-1212 | CoinAnk | x402 | 视觉筛选器 | [/api/v1/coinank/rank/screener](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1rank~1screener/get) | 0 | 0 | 0 | v17-212 |
| v17-1211 | CoinAnk | x402 | 持仓/市值 | [/api/v1/coinank/rank/oi-vs-market-cap](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1rank~1oi-vs-market-cap/get) | 0 | 0 | 0 | v17-211 |
| v17-1213 | CoinAnk | x402 | 多空持仓人数比排行榜 | [/api/v1/coinank/rank/long-short](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1rank~1long-short/get) | 0 | 0 | 0 | v17-213 |
| v17-1214 | CoinAnk | x402 | 持仓排行榜 | [/api/v1/coinank/rank/oi](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1rank~1oi/get) | 0 | 0 | 0 | v17-214 |
| v17-1215 | CoinAnk | x402 | 交易笔数排行榜 | [/api/v1/coinank/rank/trade-count](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1rank~1trade-count/get) | 0 | 0 | 0 | v17-215 |
| v17-1216 | CoinAnk | x402 | 爆仓排行榜 | [/api/v1/coinank/rank/liquidation](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1rank~1liquidation/get) | 0 | 0 | 0 | v17-216 |
| v17-1217 | CoinAnk | x402 | 价格变化排行榜 | [/api/v1/coinank/rank/price](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1rank~1price/get) | 0 | 0 | 0 | v17-217 |
| v17-1218 | CoinAnk | x402 | 交易量变化排行榜 | [/api/v1/coinank/rank/volume](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1rank~1volume/get) | 0 | 0 | 0 | v17-218 |
| v17-1174 | CoinAnk | x402 | 币种爆仓实时统计 | [/api/v1/coinank/liquidation/intervals](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1liquidation~1intervals/get) | 0 | 0 | 0 | v17-174 |
| v17-1175 | CoinAnk | x402 | 币种爆仓聚合历史 | [/api/v1/coinank/liquidation/agg-history](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1liquidation~1agg-history/get) | 0 | 0 | 0 | v17-175 |
| v17-1176 | CoinAnk | x402 | 交易对爆仓统计历史 | [/api/v1/coinank/liquidation/history](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1liquidation~1history/get) | 0 | 0 | 0 | v17-176 |
| v17-1177 | CoinAnk | x402 | 爆仓订单 | [/api/v1/coinank/liquidation/orders](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1liquidation~1orders/get) | 0 | 0 | 0 | v17-177 |
| v17-1178 | CoinAnk | x402 | 清算地图 | [/api/v1/coinank/liquidation/liq-map](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1liquidation~1liq-map/get) | 0 | 0 | 0 | v17-178 |
| v17-1179 | CoinAnk | x402 | 聚合清算地图 | [/api/v1/coinank/liquidation/agg-liq-map](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1liquidation~1agg-liq-map/get) | 0 | 0 | 0 | v17-179 |
| v17-1180 | CoinAnk | x402 | 清算热力图 | [/api/v1/coinank/liquidation/heat-map](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1liquidation~1heat-map/get) | 0 | 0 | 0 | v17-180 |
| v17-1181 | CoinAnk | x402 | 清算热图支持的交易对 | [/api/v1/coinank/liquidation/heat-map-symbols](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1liquidation~1heat-map-symbols/get) | 0 | 0 | 0 | v17-181 |
| v17-1207 | CoinAnk | x402 | 交易对差值列表 | [/api/v1/coinank/orderbook/by-symbol](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1orderbook~1by-symbol/get) | 0 | 0 | 0 | v17-207 |
| v17-1208 | CoinAnk | x402 | 交易所聚合差值列表 | [/api/v1/coinank/orderbook/by-exchange](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1orderbook~1by-exchange/get) | 0 | 0 | 0 | v17-208 |
| v17-1209 | CoinAnk | x402 | 挂单流动性热力图 | [/api/v1/coinank/orderbook/heatmap](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1orderbook~1heatmap/get) | 0 | 0 | 0 | v17-209 |
| v17-1149 | CoinAnk | x402 | 实时资金流入流出 | [/api/v1/coinank/fund/realtime](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1fund~1realtime/get) | 0 | 0 | 0 | v17-149 |
| v17-1150 | CoinAnk | x402 | 历史资金流入流出 | [/api/v1/coinank/fund/history](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1fund~1history/get) | 0 | 0 | 0 | v17-150 |
| v17-1206 | CoinAnk | x402 | 订单流列表 | [/api/v1/coinank/order-flow/lists](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1order-flow~1lists/get) | 0 | 0 | 0 | v17-206 |
| v17-1151 | CoinAnk | x402 | 历史结算资金费率 | [/api/v1/coinank/funding-rate/hist](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1funding-rate~1hist/get) | 0 | 0 | 0 | v17-151 |
| v17-1152 | CoinAnk | x402 | 实时资金费率 | [/api/v1/coinank/funding-rate/current](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1funding-rate~1current/get) | 0 | 0 | 0 | v17-152 |
| v17-1153 | CoinAnk | x402 | 累计资金费率 | [/api/v1/coinank/funding-rate/accumulated](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1funding-rate~1accumulated/get) | 0 | 0 | 0 | v17-153 |
| v17-1154 | CoinAnk | x402 | 交易对资金费率历史 | [/api/v1/coinank/funding-rate/indicator](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1funding-rate~1indicator/get) | 0 | 0 | 0 | v17-154 |
| v17-1155 | CoinAnk | x402 | 交易对资金费率k线 | [/api/v1/coinank/funding-rate/kline](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1funding-rate~1kline/get) | 0 | 0 | 0 | v17-155 |
| v17-1156 | CoinAnk | x402 | 加权资金费率 | [/api/v1/coinank/funding-rate/weighted](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1funding-rate~1weighted/get) | 0 | 0 | 0 | v17-156 |
| v17-1157 | CoinAnk | x402 | 资金费率热力图 | [/api/v1/coinank/funding-rate/heatmap](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1funding-rate~1heatmap/get) | 0 | 0 | 0 | v17-157 |
| v17-1170 | CoinAnk | x402 | SMC指标 | [/api/v1/coinank/indicator/smc](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1indicator~1smc/get) | 0 | 0 | 0 | v17-170 |
| v17-1210 | CoinAnk | x402 | RSI | [/api/v1/coinank/rsi/list](https://claw402.ai/openapi.json#/paths/~1api~1v1~1coinank~1rsi~1list/get) | 0 | 0 | 0 | v17-210 |
