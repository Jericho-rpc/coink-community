// Definitions are matched only on their own route and response path. A client
// or dashboard documents what it reads, not guaranteed completeness at runtime.
// Examples, observed keys and vendor descriptions without a schema are marked.
type Note = {zh:string; en:string; url:string; unit?:string; verified?:boolean};
type Fields = Record<string,Note>;
export const supplemental: Record<string,Fields> = {};

function source(url:string, verified = true) {
  return (zh:string, en:string, unit?:string):Note => ({zh,en,url,...(unit ? {unit} : {}),...(verified ? {} : {verified:false})});
}
function add(id:number, prefix:string, fields:Fields) {
  const entry = supplemental['v17-' + id] ??= {};
  for (const [key, note] of Object.entries(fields)) entry[prefix + key] = note;
}

// Version-pinned NOFX provider adapters. Paths are the wire format, not the
// normalized analysis objects. Claw402 route mapping: provider/nofxos/claw402.go.
const upstream = 'https://github.com/NoFxAiOS/nofx/blob/90c7c1eaf9d0a1c239f5c034784f3b56c430d239/provider/';
const radar = source(upstream + 'vergex/client.go#L450-L478');
const item = source(upstream + 'vergex/client.go#L1308-L1355');
const catalog = source('https://claw402.ai/api/v1/marketplace/providers/vergex',false);
const example = source(upstream + 'vergex/client_test.go#L60-L63',false);
add(0,'',{
  band:catalog('榜单分组参数，未公布分组算法。','Leaderboard band; the grouping formula is undocumented.'),
  universeSize:radar('本次排名覆盖的市场数量。','Number of markets in the ranking universe.'),
  rankBy:radar('榜单的排序依据，可能与持仓量排名不同。','Ranking metric, which can differ from open interest rank.'),
  asOf:radar('榜单数据截至时间，非查询付款时间。','As-of time for the leaderboard, not the purchase time.'),
  items:radar('逐市场的排名记录。','Ranked market records.'),
});
add(0,'items.*.',{
  market:item('所列市场的信息。','Market information for this entry.'),
  'market.marketType':item('供应商标注的市场类型。','Market type reported by the provider.'),
  'market.symbol':item('市场内的原始交易标识。','Original instrument symbol within the market.'),
  'market.marketId':catalog('回执中的市场标识，编码规则未公布。','Market identifier observed in the receipt; encoding is undocumented.'),
  symbol:item('该排名记录对应的交易标识。','Instrument symbol for this ranked entry.'),
  bias:item('供应商给出的稳定方向，非交易指令。','Provider’s stable directional bias, not a trade instruction.'),
  directionScore:item('衡量方向的分数，非涨跌概率。','Directional score, not a probability of a price move.'),
  bullishCount:item('偏多因子的数量。','Number of bullish factors.'),
  bearishCount:item('偏空因子的数量。','Number of bearish factors.'),
  neutralCount:item('中性因子的数量。','Number of neutral factors.'),
  markPrice:item('该市场的标记价格，非实际成交价格。','Mark price for the market, not an executed trade price.'),
  rank:item('依榜单排序依据得到的名次。','Position under the specified ranking metric.'),
  oiRank:item('未平仓合约量（OI）排名，不是方向分数排名。','Open interest rank, distinct from the directional score rank.'),
  factorAsOf:catalog('回执中的因子时间，更新周期未公布。','Factor timestamp observed in the receipt; refresh interval unspecified.'),
  factorDirections:catalog('五个因子各自的方向。目录说明用途，未公布各因子公式。',
    'Directions of five individual factors. The catalog does not define their formulas.'),
});
// Observed in a leaderboard receipt; the catalog establishes the five-factor
// concept only. Do not import definitions from the separate Signal Lab route.
for (const code of ['cgo','lfa','skw','vap','wp']) {
  add(0,'items.*.factorDirections.',{[code]:catalog(code+' 因子的方向。缩写与计算方法未核实。',
    'Direction of factor '+code+'. Expansion and formula unverified.')});
}
add(1,'',{
  symbol:example('示例中的交易标识。','Instrument symbol in a client example.'),
  direction:example('示例中的市场方向。','Market direction in a client example.'),
});
add(2,'',{
  items:example('示例中的方向变化记录列表。','Example list of direction changes.'),
  pagination:example('示例中的分页信息。','Example pagination information.'),
  'pagination.current_page':example('当前页码。','Current page.'),
  'pagination.page_size':example('每页记录数。','Page size.'),
  'pagination.total_pages':example('记录总页数。','Total pages.'),
  'pagination.total_items':example('记录总条数。','Total records.'),
});

const docs = (section:string) => source('https://nofxos.ai/api-docs#' + section);
const dashboard = source('https://nofxos.ai/static/js/dashboard-logic.js');
const ai500 = source(upstream+'nofxos/ai500.go#L11-L30');
const oi = source(upstream+'nofxos/oi.go#L11-L38');
const flow = source(upstream+'nofxos/netflow.go#L11-L31');
const price = source(upstream+'nofxos/price.go#L11-L38');
const symbol = dashboard('币种代码。','Asset symbol.');
const rank = dashboard('供应商给出的榜单名次。','Rank reported by the provider.');
const success = dashboard('供应商报告的请求成功标志，不表示样本完整。','Provider success flag; does not indicate sample completeness.');
const pair = ai500('交易对代码。','Trading pair symbol.');
add(11,'',{success,'data.coins':ai500('AI500 入选币种。','AI500 coin list.'),'data.count':ai500('币种数量。','Coin count.')});
add(11,'data.coins.*.',{
  pair, score:ai500('当前 AI 评分，范围 0 至 100。','Current AI score, from 0 to 100.'),
  start_time:ai500('起始时间，Unix 时间戳。','Start time as a Unix timestamp.'),
  start_price:ai500('起始价格。','Starting price.'),
  last_score:ai500('供应商记录的最新分数。','Latest score recorded by the provider.'),
  max_score:ai500('最高分数。','Highest score.'), max_price:ai500('最高价格。','Highest price.'),
  increase_percent:ai500('涨幅已按百分数返回，勿再乘 100。','Increase as a percentage; do not multiply again.','%'),
});
const ai300 = docs('ai300-list');
add(13,'',{success,'data.coins':dashboard('AI300 排名记录。','AI300 ranking entries.')});
add(13,'data.coins.*.',{
  symbol, future_flow:ai300('近一小时合约净流量。','One-hour futures net flow.','USDT'),
  spot_flow:ai300('近一小时现货净流量。','One-hour spot net flow.','USDT'),
  level:ai300('信号强度等级，不代表获利概率。','Signal strength level, not a probability of profit.'),
});
for (const id of [15,16]) {
  add(id,'',{
    success,code:oi('供应商状态码。','Provider status code.'),
    'data.positions':oi('未平仓合约量变化排行。','Open interest change rankings.'),
    'data.count':oi('排名记录数量。','Number of ranked entries.'),
    'data.exchange':oi('行情对应的交易所。','Exchange for this ranking.'),
    'data.time_range':oi('统计时段。','Measurement window.'),
    'data.time_range_param':oi('时段参数原值。','Original time range parameter.'),
    'data.rank_type':oi('增仓或减仓排行类型。','Open interest increase or decrease ranking type.'),
    'data.limit':oi('返回条数限制。','Result limit.'),
  });
  add(id,'data.positions.*.',{
    symbol,rank,price:oi('该币种的价格。','Asset price.'),
    current_oi:docs('oi-top')('当前未平仓合约数量。','Current open interest in contracts.'),
    oi_delta:docs('oi-top')('未平仓合约数量变化。','Change in the number of open contracts.'),
    oi_delta_value:oi('未平仓合约价值的变化，不表示资金净流入。','Change in open interest value, not a net fund flow.','USDT'),
    oi_delta_percent:oi('持仓量变化百分比，5 即 5%。','Open interest change in percent: 5 means 5%.','%'),
    price_delta_percent:oi('价格变化百分比，5 即 5%。','Price change in percent: 5 means 5%.','%'),
    net_long:oi('净多头持仓。','Net long positions.'),net_short:oi('净空头持仓。','Net short positions.'),
  });
}
for (const id of [17,18]) {
  add(id,'',{
    success,'data.netflows':flow('资金净流量排名记录。','Net flow ranking entries.'),
    'data.count':flow('排名记录数量。','Number of ranked entries.'),
    'data.type':flow('机构或个人资金分类。','Institutional or retail flow category.'),
    'data.trade':flow('合约或现货市场。','Futures or spot market.'),
    'data.time_range':flow('统计时段。','Measurement window.'),
    'data.rank_type':flow('净流入或净流出排行类型。','Net inflow or outflow ranking type.'),
    'data.limit':flow('返回条数限制。','Result limit.'),
  });
  add(id,'data.netflows.*.',{
    rank,symbol,amount:flow('净流量：正值表示流入，负值表示流出。','Net flow: positive for inflows, negative for outflows.','USDT'),
    price:docs('netflow-top')('当前价格。','Current price.','USDT'),
  });
}
const move = docs('price');
add(19,'',{
  success,'data.durations':price('供应商返回的统计周期。','Measurement windows returned by the provider.'),
  'data.limit':price('返回条数限制。','Result limit.'),
  'data.data':price('按周期分组的涨跌幅排行。','Price movement rankings by time window.'),
});
for (const period of ['1h','4h','24h']) {
  const path = 'data.data.'+period+'.';
  add(19,path,{top:price('涨幅排行。','Top gainers.'),low:price('跌幅排行。','Top losers.')});
  for (const side of ['top','low']) add(19,path+side+'.*.',{
    pair:price('交易对代码。','Trading pair symbol.'),symbol,
    price_delta:move('涨跌幅以小数表示，0.05 即 5%。','Price change as a decimal ratio: 0.05 means 5%.'),
    price:move('当前价格。','Current price.','USDT'),
    future_flow:move('合约资金流量。','Futures fund flow.','USDT'),
    spot_flow:move('现货资金流量。','Spot fund flow.','USDT'),
    oi:move('当前未平仓合约数量。','Current open interest in contracts.'),
    oi_delta:move('未平仓合约数量变化。','Change in the number of open contracts.'),
    oi_delta_value:move('未平仓合约价值变化。','Change in open interest value.','USDT'),
  });
}
// These three sections list field names, not the envelope. Match a row in
// data[] only if it actually exists; never assume a named collection.
const ratio = docs('long-short-list');
add(20,'data.*.',{
  ratio:ratio('多空比。','Long/short ratio.'),score:ratio('信号出现时的 AI500 分数。','AI500 score at signal time.'),
  start_price:ratio('触发信号时的价格。','Price at signal time.'),
  price_change:ratio('信号出现后的价格变化，文档未说明缩放方式。','Price change since the signal; scaling not specified.'),
});
const oiCap = docs('oi-cap-ranking');
add(23,'data.*.',{
  oi:oiCap('未平仓合约数量。','Open interest in contracts.'),oi_value:oiCap('用于排名的未平仓合约价值。','Open interest value used for ranking.','USDT'),
  net_long:oiCap('净多头持仓。','Net long positions.'),net_short:oiCap('净空头持仓。','Net short positions.'),
});
const upbit = docs('upbit-hot');
add(24,'data.*.',{
  price:upbit('以韩元计价的价格。','Price in Korean won.','KRW'),price_usd:upbit('以美元计价的价格。','Price in US dollars.','USD'),
  volume:upbit('24 小时成交的代币数量。','24-hour volume in coins.'),vol:upbit('24 小时成交金额。','24-hour traded value.','KRW'),
  liquidity:upbit('流动性金额。','Liquidity value.','USD'),
});
const funding = docs('funding-rate-top');
for (const id of [21,22]) {
  add(id,'',{success,'data.rates':dashboard('资金费率排名记录。','Funding rate ranking entries.')});
  add(id,'data.rates.*.',{
    rank,symbol,funding_rate:funding('已按百分数返回，0.01 即 0.01%。','Already in percent: 0.01 means 0.01%.','%'),
    mark_price:funding('标记价格。','Mark price.','USDT'),
  });
}
add(21,'data.rates.*.',{next_funding_time:funding('下次资金费结算时间，Unix 时间戳。','Next funding settlement time, Unix timestamp.')});
add(27,'',{success,'data.heatmaps':dashboard('订单簿热力图概览记录。','Order book heatmap overview entries.')});
add(27,'data.heatmaps.*.',{
  rank,symbol,delta:dashboard('买卖挂单差值，概览页未标明单位。','Bid-ask delta; unit not specified in the overview.'),
  bid_volume:dashboard('买侧挂单量。','Bid volume.'),ask_volume:dashboard('卖侧挂单量。','Ask volume.'),
});
add(28,'',{success,'data.rankings':dashboard('当日查询排行。','Daily query rankings.')});
add(28,'data.rankings.*.',{
  symbol,query_count:docs('query-rank-list')('当日查询次数。','Number of queries today.'),
  future_flow:docs('query-rank-list')('一小时合约资金流量。','One-hour futures fund flow.','USDT'),
});

// x402 Financial Data: the public OpenAPI declares additionalProperties, not
// response fields. These five homepage demos are illustrative only.
const demo = source('https://www.x402financialdata.com/',false);
const ticker = demo('演示中的股票代码。','Stock ticker in the demo.');
add(29,'',{
  ticker,rsi_14:demo('14 期相对强弱指标。','14-period Relative Strength Index.'),
  sma_20:demo('20 期简单移动平均值。','20-period simple moving average.'),
  sma_50:demo('50 期简单移动平均值。','50-period simple moving average.'),
  macd:demo('MACD 指标明细。','MACD indicator details.'),'macd.value':demo('MACD 线数值。','MACD line value.'),
  'macd.signal':demo('MACD 信号线。','MACD signal line.'),'macd.histogram':demo('MACD 柱值。','MACD histogram value.'),
  signal:demo('指标综合方向。','Overall indicator direction.'),reasoning:demo('供应商列出的判断依据。','Provider’s reasons for the signal.'),
});
add(30,'',{
  ticker,nextEarningsDate:demo('下次财报日期。','Next earnings date.'),epsEstimate:demo('每股收益预期。','Estimated earnings per share.'),
  revenueEstimate:demo('营收预期。','Estimated revenue.'),lastSurprisePercent:demo('上次财报相对预期的偏差。','Last earnings surprise.'),
});
add(38,'',{
  ticker,price:demo('股票价格。','Stock price.'),change:demo('相对前收盘价的变化。','Change from the previous close.'),
  changePercent:demo('相对前收盘价的变化幅度。','Relative change from the previous close.'),volume:demo('成交量。','Trading volume.'),
  week52High:demo('52 周最高价格。','52-week high.'),week52Low:demo('52 周最低价格。','52-week low.'),
});
add(39,'',{
  ticker,expiration:demo('期权到期日。','Option expiration date.'),putCallRatio:demo('看跌与看涨期权成交量之比。','Put-to-call volume ratio.'),
  atmCallIV:demo('平值看涨期权隐含波动率。','At-the-money call implied volatility.'),
  atmPutIV:demo('平值看跌期权隐含波动率。','At-the-money put implied volatility.'),
});
add(40,'',{
  ticker,count:demo('新闻条数。','Number of news items.'),headlines:demo('新闻标题列表。','List of news headlines.'),
  'headlines.*.title':demo('新闻标题。','News title.'),'headlines.*.publisher':demo('发布机构。','Publisher.'),
  'headlines.*.date':demo('新闻日期。','News date.'),
});
