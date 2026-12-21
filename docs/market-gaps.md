# 数据市场 · 补证及回放差异

2026-12-22 · [端点总表](market-evidence.md) 保留原始公开规范口径。本次按端点另记公开补证与脱敏结构，不包含真实回执、地址或签名。

## 仍缺少对应通道的业务样本（5 个端点，3 个业务问题）

- 鲸鱼最新动态 v17-159 / v17-1159：同一业务，CLI 展示部分字段。HTTP 401、402 或空报价均不作为成功样本。
- 聚合清算地图 v17-179 / v17-1179：同一业务，缺聚合价格分箱、数量及单位；不借用单所示例。
- SMC v17-1170：未证实与 v17-170 的上游路径和响应一致，暂不套用。

## 原 177 个缺口复核

8 个已有脱敏回执结构，76 个有上游路由与直连参考，88 个有公开结构示例（86 个 Bazaar、2 个报价附带）。余下 5 个如上。端点档案 evidence.refs 记录补证链接；示例、CLI 和用户观察均不替代官方定义。

| 编号 | 来源 | 通道 | 名称 | 依据状态 |
|---|---|---|---|---|
| v17-1 | Vergex | x402 | 牛熊雷达当前状态 | 实测结构；单位与计算规则待核实 |
| v17-2 | Vergex | x402 | 牛熊雷达历史 | 实测结构；单位与计算规则待核实 |
| v17-3 | Vergex | x402 | 巨鲸异动列表 | 实测结构；单位与计算规则待核实 |
| v17-4 | Vergex | x402 | 巨鲸异动详情 | 实测结构；单位与计算规则待核实 |
| v17-12 | NOFXOS | x402 | AI500 整体指数统计数据 | 实测结构；单位与计算规则待核实 |
| v17-14 | NOFXOS | x402 | AI300 模型统计（按信号强度分布） | 实测结构；单位与计算规则待核实 |
| v17-25 | NOFXOS | x402 | Upbit 净流入排行 | 实测结构；单位与计算规则待核实 |
| v17-26 | NOFXOS | x402 | Upbit 净流出排行 | 实测结构；单位与计算规则待核实 |
| v17-29 | x402 Financial Data | x402 | 技术指标 | 公开示例；非实盘契约 |
| v17-30 | x402 Financial Data | x402 | 财报 | 公开示例；非实盘契约 |
| v17-31 | x402 Financial Data | x402 | Get Analyst | 公开示例；非实盘契约 |
| v17-32 | x402 Financial Data | x402 | 历史行情 | 公开示例；非实盘契约 |
| v17-33 | x402 Financial Data | x402 | 宏观日历 | 公开示例；非实盘契约 |
| v17-34 | x402 Financial Data | x402 | 收益率曲线 | 公开示例；非实盘契约 |
| v17-35 | x402 Financial Data | x402 | Get Economic Indicators | 公开示例；非实盘契约 |
| v17-36 | x402 Financial Data | x402 | Get Market Risk Sentiment | 公开示例；非实盘契约 |
| v17-37 | x402 Financial Data | x402 | Get Jobless Claims | 公开示例；非实盘契约 |
| v17-38 | x402 Financial Data | x402 | 美股报价 | 公开示例；非实盘契约 |
| v17-39 | x402 Financial Data | x402 | Get Options | 公开示例；非实盘契约 |
| v17-40 | x402 Financial Data | x402 | Get News | 公开示例；非实盘契约 |
| v17-41 | x402 Financial Data | x402 | Get Movers | 公开示例；非实盘契约 |
| v17-42 | x402 Financial Data | x402 | Get Insider Activity | 公开示例；非实盘契约 |
| v17-43 | x402 Financial Data | x402 | Get Dividends | 公开示例；非实盘契约 |
| v17-44 | x402 Financial Data | x402 | 恐惧与贪婪指数 | 公开示例；非实盘契约 |
| v17-45 | x402 Financial Data | x402 | Get Prediction Markets | 公开示例；非实盘契约 |
| v17-46 | x402 Financial Data | x402 | 加密货币批量报价 | 公开示例；非实盘契约 |
| v17-47 | x402 Financial Data | x402 | 加密货币汇率 | 公开示例；非实盘契约 |
| v17-48 | x402 Financial Data | x402 | Get Crypto Leverage | 公开示例；非实盘契约 |
| v17-49 | x402 Financial Data | x402 | Get Wallet Balance | 公开示例；非实盘契约 |
| v17-50 | x402 Financial Data | x402 | Get Wallet Transactions | 公开示例；非实盘契约 |
| v17-51 | x402 Financial Data | x402 | Get Internal Transactions Route | 公开示例；非实盘契约 |
| v17-52 | x402 Financial Data | x402 | Get Token Transfers Route | 公开示例；非实盘契约 |
| v17-53 | x402 Financial Data | x402 | Get Token Balance Route | 公开示例；非实盘契约 |
| v17-55 | x402 Financial Data | x402 | Get Gas Oracle Route | 公开示例；非实盘契约 |
| v17-56 | x402 Financial Data | x402 | Get Nft Transfers Route | 公开示例；非实盘契约 |
| v17-57 | x402 Financial Data | x402 | Get Eth Supply Route | 公开示例；非实盘契约 |
| v17-58 | x402 Financial Data | x402 | Get Block By Timestamp Route | 公开示例；非实盘契约 |
| v17-59 | x402 Financial Data | x402 | Get Transaction Status Route | 公开示例；非实盘契约 |
| v17-60 | x402 Financial Data | x402 | Get Contract Creator Route | 公开示例；非实盘契约 |
| v17-61 | x402 Financial Data | x402 | Get Multi Balance Route | 公开示例；非实盘契约 |
| v17-62 | x402 Financial Data | x402 | Get Token Supply Route | 公开示例；非实盘契约 |
| v17-63 | x402 Financial Data | x402 | Get Eth Price Route | 公开示例；非实盘契约 |
| v17-64 | x402 Financial Data | x402 | Get Housing Market | 公开示例；非实盘契约 |
| v17-65 | x402 Financial Data | x402 | Get Transaction Count Route | 公开示例；非实盘契约 |
| v17-66 | x402 Financial Data | x402 | Get Financials | 公开示例；非实盘契约 |
| v17-67 | x402 Financial Data | x402 | Get Labor Market | 公开示例；非实盘契约 |
| v17-68 | x402 Financial Data | x402 | Get Prediction Market Detail | 公开示例；非实盘契约 |
| v17-69 | x402 Financial Data | x402 | Get Money Supply | 公开示例；非实盘契约 |
| v17-70 | x402 Financial Data | x402 | Get Company Profile | 公开示例；非实盘契约 |
| v17-71 | x402 Financial Data | x402 | Get Volatility | 公开示例；非实盘契约 |
| v17-72 | x402 Financial Data | x402 | Get Wallet Overview | 公开示例；非实盘契约 |
| v17-73 | x402 Financial Data | x402 | Get Defi Protocol | 公开示例；非实盘契约 |
| v17-74 | x402 Financial Data | x402 | Get Stablecoins | 公开示例；非实盘契约 |
| v17-75 | x402 Financial Data | x402 | Get Defi Yields | 公开示例；非实盘契约 |
| v17-76 | x402 Financial Data | x402 | Get Sec Filings | 公开示例；非实盘契约 |
| v17-77 | x402 Financial Data | x402 | Get Congress Trades | 公开示例；非实盘契约 |
| v17-78 | x402 Financial Data | x402 | Get Trending Markets | 公开示例；非实盘契约 |
| v17-79 | x402 Financial Data | x402 | Get Producer Prices | 公开示例；非实盘契约 |
| v17-80 | x402 Financial Data | x402 | Get Crypto Market Overview | 公开示例；非实盘契约 |
| v17-81 | x402 Financial Data | x402 | 加密货币历史价格 | 公开示例；非实盘契约 |
| v17-82 | x402 Financial Data | x402 | 加密货币涨跌排行 | 公开示例；非实盘契约 |
| v17-83 | x402 Financial Data | x402 | Get Defi Dex Volume | 公开示例；非实盘契约 |
| v17-84 | x402 Financial Data | x402 | Get Prediction Market Series | 公开示例；非实盘契约 |
| v17-85 | x402 Financial Data | x402 | Get Prediction Market Event | 公开示例；非实盘契约 |
| v17-86 | x402 Financial Data | x402 | Get Crypto Correlation | 公开示例；非实盘契约 |
| v17-92 | x402 Financial Data | x402 | Get Token Price | 公开示例；非实盘契约 |
| v17-93 | x402 Financial Data | x402 | Get Options Max Pain | 公开示例；非实盘契约 |
| v17-94 | x402 Financial Data | x402 | Get Fred Series | 公开示例；非实盘契约 |
| v17-95 | x402 Financial Data | x402 | Get Prediction Market History | 公开示例；非实盘契约 |
| v17-97 | x402 Financial Data | x402 | Get Stock Verdict | 公开示例；非实盘契约 |
| v17-98 | x402 Financial Data | x402 | Get Token Verdict | 公开示例；非实盘契约 |
| v17-99 | x402 Financial Data | x402 | Get Market Brief | 公开示例；非实盘契约 |
| v17-100 | x402 Financial Data | x402 | Get Base Balance | 公开示例；非实盘契约 |
| v17-101 | x402 Financial Data | x402 | Get Base Block Number | 公开示例；非实盘契约 |
| v17-102 | x402 Financial Data | x402 | Get Base Gas | 公开示例；非实盘契约 |
| v17-103 | x402 Financial Data | x402 | Get Base Token Balance | 公开示例；非实盘契约 |
| v17-104 | x402 Financial Data | x402 | Get Base Tx | 公开示例；非实盘契约 |
| v17-107 | x402 Financial Data | x402 | Get Base Token Transfers | 公开示例；非实盘契约 |
| v17-108 | x402 Financial Data | x402 | Get Base Chain Info | 公开示例；非实盘契约 |
| v17-117 | x402 Financial Data | x402 | Get 13F | 公开示例；非实盘契约 |
| v17-118 | x402 Financial Data | x402 | Get Sec Xbrl | 公开示例；非实盘契约 |
| v17-119 | x402 Financial Data | x402 | Get Prediction Market Movers | 公开示例；非实盘契约 |
| v17-120 | x402 Financial Data | x402 | Get Prediction Market Arb | 公开示例；非实盘契约 |
| v17-121 | x402 Financial Data | x402 | 永续合约资金费率 | 公开示例；非实盘契约 |
| v17-122 | x402 Financial Data | x402 | Get Hyperliquid Positions | 公开示例；非实盘契约 |
| v17-123 | x402 Financial Data | x402 | Get Hyperliquid Whale Flow | 公开示例；非实盘契约 |
| v17-124 | x402 Financial Data | x402 | Get Trending Tokens | 公开示例；非实盘契约 |
| v17-125 | x402 Financial Data | x402 | Get Token Safety | 公开示例；非实盘契约 |
| v17-126 | x402 Financial Data | x402 | Get Watchlist Verdict | 公开示例；非实盘契约 |
| v17-127 | x402 Financial Data | x402 | Get Multi Quote | 公开示例；非实盘契约 |
| v17-129 | x402 Financial Data | x402 | Get Perp Verdict | 公开示例；非实盘契约 |
| v17-130 | x402 Financial Data | x402 | Get New Pairs Verdict | 公开示例；非实盘契约 |
| v17-131 | x402 Financial Data | x402 | Get Options Signal | 公开示例；非实盘契约 |
| v17-132 | x402 Financial Data | x402 | Get Defi Yield Verdict | 公开示例；非实盘契约 |
| v17-133 | x402 Financial Data | x402 | Get Crypto Dip | 公开示例；非实盘契约 |
| v17-134 | x402 Financial Data | x402 | Get Earnings Verdict | 公开示例；非实盘契约 |
| v17-159 | CoinAnk | api | 鲸鱼最新动态 | 供应商 CLI 部分字段；完整结构未验证 |
| v17-179 | CoinAnk | api | 聚合清算地图 | 待核实 |
| v17-1171 | CoinAnk | x402 | k线接口 | 直连结构参考；网关外层未验证 |
| v17-1139 | CoinAnk | x402 | 美股BTCETF | 直连结构参考；网关外层未验证 |
| v17-1140 | CoinAnk | x402 | 美股ETHETF | 直连结构参考；网关外层未验证 |
| v17-1141 | CoinAnk | x402 | 美股BTC ETF净流入流出 | 直连结构参考；网关外层未验证 |
| v17-1142 | CoinAnk | x402 | 美股ETH ETF净流入流出 | 直连结构参考；网关外层未验证 |
| v17-1143 | CoinAnk | x402 | 港股ETH ETF净流入流出 | 直连结构参考；网关外层未验证 |
| v17-1158 | CoinAnk | x402 | 鲸鱼持仓列表 | 直连结构参考；网关外层未验证 |
| v17-1159 | CoinAnk | x402 | 鲸鱼最新动态 | 供应商 CLI 部分字段；完整结构未验证 |
| v17-1182 | CoinAnk | x402 | 净多头和净空头 | 直连结构参考；网关外层未验证 |
| v17-1172 | CoinAnk | x402 | 大额市价订单 | 直连结构参考；网关外层未验证 |
| v17-1173 | CoinAnk | x402 | 大额限价订单 | 直连结构参考；网关外层未验证 |
| v17-1144 | CoinAnk | x402 | 交易对最新价格 | 直连结构参考；网关外层未验证 |
| v17-1145 | CoinAnk | x402 | 获取币种市值 | 直连结构参考；网关外层未验证 |
| v17-1146 | CoinAnk | x402 | 支持的币种 | 直连结构参考；网关外层未验证 |
| v17-1147 | CoinAnk | x402 | 支持的交易对 | 直连结构参考；网关外层未验证 |
| v17-1183 | CoinAnk | x402 | 币种主动买卖多空比 | 直连结构参考；网关外层未验证 |
| v17-1184 | CoinAnk | x402 | 交易所实时多空比 | 直连结构参考；网关外层未验证 |
| v17-1185 | CoinAnk | x402 | 多空持仓人数比 | 直连结构参考；网关外层未验证 |
| v17-1186 | CoinAnk | x402 | 大户多空比(持仓量) | 直连结构参考；网关外层未验证 |
| v17-1187 | CoinAnk | x402 | 大户多空比 (账户数) | 直连结构参考；网关外层未验证 |
| v17-1188 | CoinAnk | x402 | 多空比K线 | 直连结构参考；网关外层未验证 |
| v17-1189 | CoinAnk | x402 | CVD Kline | 直连结构参考；网关外层未验证 |
| v17-1190 | CoinAnk | x402 | 主动买卖笔数 | 直连结构参考；网关外层未验证 |
| v17-1191 | CoinAnk | x402 | 主动买卖额 | 直连结构参考；网关外层未验证 |
| v17-1192 | CoinAnk | x402 | 主动买卖量 | 直连结构参考；网关外层未验证 |
| v17-1193 | CoinAnk | x402 | 聚合CVD数据 | 直连结构参考；网关外层未验证 |
| v17-1194 | CoinAnk | x402 | 聚合主动买卖笔数 | 直连结构参考；网关外层未验证 |
| v17-1195 | CoinAnk | x402 | 聚合主动买卖额 | 直连结构参考；网关外层未验证 |
| v17-1196 | CoinAnk | x402 | 聚合主动买卖量 | 直连结构参考；网关外层未验证 |
| v17-1197 | CoinAnk | x402 | 新闻列表 | 直连结构参考；网关外层未验证 |
| v17-1198 | CoinAnk | x402 | 新闻详情 | 直连结构参考；网关外层未验证 |
| v17-1160 | CoinAnk | x402 | 两年MA乘数 | 直连结构参考；网关外层未验证 |
| v17-1161 | CoinAnk | x402 | 贪婪恐惧指数 | 直连结构参考；网关外层未验证 |
| v17-1162 | CoinAnk | x402 | ahr999指标 | 直连结构参考；网关外层未验证 |
| v17-1164 | CoinAnk | x402 | 普尔系数 | 直连结构参考；网关外层未验证 |
| v17-1165 | CoinAnk | x402 | pi循环 | 直连结构参考；网关外层未验证 |
| v17-1166 | CoinAnk | x402 | 200周移动热力图 | 直连结构参考；网关外层未验证 |
| v17-1168 | CoinAnk | x402 | 山寨指数 | 直连结构参考；网关外层未验证 |
| v17-1163 | CoinAnk | x402 | BTC市值占比 | 直连结构参考；网关外层未验证 |
| v17-1167 | CoinAnk | x402 | 灰度持仓 | 直连结构参考；网关外层未验证 |
| v17-1169 | CoinAnk | x402 | 特色指标数据 | 直连结构参考；网关外层未验证 |
| v17-1199 | CoinAnk | x402 | 持仓列表（按交易所排序） | 直连结构参考；网关外层未验证 |
| v17-1200 | CoinAnk | x402 | 币种聚合持仓历史 | 直连结构参考；网关外层未验证 |
| v17-1201 | CoinAnk | x402 | 交易对持仓历史 | 直连结构参考；网关外层未验证 |
| v17-1202 | CoinAnk | x402 | 交易对持仓K线 | 直连结构参考；网关外层未验证 |
| v17-1203 | CoinAnk | x402 | 聚合持仓k线 | 直连结构参考；网关外层未验证 |
| v17-1204 | CoinAnk | x402 | 实时持仓（币种） | 直连结构参考；网关外层未验证 |
| v17-1205 | CoinAnk | x402 | 历史持仓市值比 | 直连结构参考；网关外层未验证 |
| v17-1212 | CoinAnk | x402 | 视觉筛选器 | 直连结构参考；网关外层未验证 |
| v17-1211 | CoinAnk | x402 | 持仓/市值 | 直连结构参考；网关外层未验证 |
| v17-1213 | CoinAnk | x402 | 多空持仓人数比排行榜 | 直连结构参考；网关外层未验证 |
| v17-1214 | CoinAnk | x402 | 持仓排行榜 | 直连结构参考；网关外层未验证 |
| v17-1215 | CoinAnk | x402 | 交易笔数排行榜 | 直连结构参考；网关外层未验证 |
| v17-1216 | CoinAnk | x402 | 爆仓排行榜 | 直连结构参考；网关外层未验证 |
| v17-1217 | CoinAnk | x402 | 价格变化排行榜 | 直连结构参考；网关外层未验证 |
| v17-1218 | CoinAnk | x402 | 交易量变化排行榜 | 直连结构参考；网关外层未验证 |
| v17-1174 | CoinAnk | x402 | 币种爆仓实时统计 | 直连结构参考；网关外层未验证 |
| v17-1175 | CoinAnk | x402 | 币种爆仓聚合历史 | 直连结构参考；网关外层未验证 |
| v17-1176 | CoinAnk | x402 | 交易对爆仓统计历史 | 直连结构参考；网关外层未验证 |
| v17-1177 | CoinAnk | x402 | 爆仓订单 | 直连结构参考；网关外层未验证 |
| v17-1178 | CoinAnk | x402 | 清算地图 | 直连结构参考；网关外层未验证 |
| v17-1179 | CoinAnk | x402 | 聚合清算地图 | 待核实 |
| v17-1180 | CoinAnk | x402 | 清算热力图 | 直连结构参考；网关外层未验证 |
| v17-1181 | CoinAnk | x402 | 清算热图支持的交易对 | 直连结构参考；网关外层未验证 |
| v17-1207 | CoinAnk | x402 | 交易对差值列表 | 直连结构参考；网关外层未验证 |
| v17-1208 | CoinAnk | x402 | 交易所聚合差值列表 | 直连结构参考；网关外层未验证 |
| v17-1209 | CoinAnk | x402 | 挂单流动性热力图 | 直连结构参考；网关外层未验证 |
| v17-1149 | CoinAnk | x402 | 实时资金流入流出 | 直连结构参考；网关外层未验证 |
| v17-1150 | CoinAnk | x402 | 历史资金流入流出 | 直连结构参考；网关外层未验证 |
| v17-1206 | CoinAnk | x402 | 订单流列表 | 直连结构参考；网关外层未验证 |
| v17-1151 | CoinAnk | x402 | 历史结算资金费率 | 直连结构参考；网关外层未验证 |
| v17-1152 | CoinAnk | x402 | 实时资金费率 | 直连结构参考；网关外层未验证 |
| v17-1153 | CoinAnk | x402 | 累计资金费率 | 直连结构参考；网关外层未验证 |
| v17-1154 | CoinAnk | x402 | 交易对资金费率历史 | 直连结构参考；网关外层未验证 |
| v17-1155 | CoinAnk | x402 | 交易对资金费率k线 | 直连结构参考；网关外层未验证 |
| v17-1156 | CoinAnk | x402 | 加权资金费率 | 直连结构参考；网关外层未验证 |
| v17-1157 | CoinAnk | x402 | 资金费率热力图 | 直连结构参考；网关外层未验证 |
| v17-1170 | CoinAnk | x402 | SMC指标 | 待核实 |
| v17-1210 | CoinAnk | x402 | RSI | 直连结构参考；网关外层未验证 |

## 定义内部冲突（不计入上述 177 个）

- CryptoQuant v17-321、387、407：inflow_top10 字段名表示流入，字段描述写的是 flowing out；方向不作判定。
- CryptoQuant v17-434 至 437：XRP 分组用 or 描述上下界，且 range_100001_to_1000000 的描述为 1000 到 100000。中间三档保留原值及原文，待确认边界。

## 官方示例与规范的差异

仅记录结构，不包含样例数据。287 份响应、31560 个末级值。缺失项按各份样例合并数组索引；条件字段不一定在每个窗口都出现，不能由此认定供应商错误。

| 编号 | 类型/枚举差异 | 未观察到的必填路径 |
|---|---|---|
| v17-152 | data.*.cmap.Bitget.fundingRate、data.*.cmap.Bitget.fr |  |
| v17-170 | data.sweepHighs.*.price、data.breakerBearish.*.h、data.breakerBearish.*.l、data.breakerBullish.*.c、data.bearishOB.*.h、data.bearishOB.*.l、data.bullishOB.*.c、data.fvgData.*.high、data.swingHighs.*.price |  |
| v17-172 |  | data.*.tradeTurnover、data.*.ts |
| v17-176 | data.*.shortTurnover |  |
| v17-231 |  | result.type |
| v17-255 | result.data.*.block_bytes |  |
| v17-257 | result.data.*.block_interval |  |
| v17-312 |  | result.data.*.supply_ratio |
| v17-313 |  | result.data.*.supply_ratio |
| v17-316 |  | result.data.*.date、result.data.*.network_capacity、result.data.*.network_capacity_usd、result.data.*.capacity_per_channel_mean、result.data.*.capacity_per_channel_mean_usd、result.data.*.capacity_per_node_mean、result.data.*.capacity_per_node_mean_usd、result.data.*.number_of_node、result.data.*.number_of_channel、result.data.*.channel_per_node_mean、result.data.*.node_age_days、result.data.*.channel_age_days、result.data.*.base_fee_median、result.data.*.base_fee_median_usd、result.data.*.fee_rate_median、result.data.*.fee_rate_median_usd |
| v17-318 |  | result.type |
| v17-331 |  | result.data.*.supply_ratio |
| v17-357 | result.data.*.block_bytes |  |
| v17-359 | result.data.*.block_interval |  |
| v17-376 |  | result.type |
| v17-402 |  | result.data.*.supply_ratio |
| v17-404 |  | result.type |
| v17-418 |  | result.data.*.supply_ratio |
| v17-433 |  | result.data.*.transaction_counts |
| v17-439 |  | result.data.*.recieving_account |
| v17-442 | result.data.*.xrp_burnt |  |
| v17-449 |  | result.data.*.name、result.data.*.is_validated、result.data.*.market_type |
| v17-452 |  | result.data.*.liquidity |
| v17-453 |  | result.data.*.dex_price_usd |
| v17-474 | plan | period、granularity、count、data、method、window_calls、no_data、bullish_analysts、bearish_analysts |
| v17-474 |  | asset_name、asset_class、date、consensus_index、consensus_index_30d_ma、z_score、bullish_percent、consensus_index_7d_ma、z_score_7d、bullish_percent_7d、total_analysts、plan、page_url、cite_as、data_by、as_of、window_calls、no_data、bullish_analysts、bearish_analysts |
| v17-474 |  | asset_name、asset_class、page_url、cite_as、data_by、as_of、period、granularity、count、data |
| v17-479 |  | track_record.unranked.reason、track_record.unranked.data_days |
| v17-480 |  | date、plan |
| v17-480 |  | period、count、data |
