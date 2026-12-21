// Structural observations are not vendor specifications. These notes never
// qualify as verified units, formulas or permissions and never replace data.
type Entry = [string,string,string];
type Glossary = Record<string, Entry>;
const common: Glossary = {
  success:['查询成功标志','只描述供应商查询，不表示钱包已扣款。','Query outcome, not a payment receipt.'],
  data:['返回数据','本次收到的业务内容。','Payload delivered by the provider.'],
  symbol:['交易代码','供应商用于标识本条记录的市场或资产代码。','Instrument or asset in this record.'],
  statistics:['总体统计','供应商的统计范围可能大于返回的明细，不用所列样本重算。','Provider population; may exceed the listed rows.'],
  total_count:['统计总数','供应商统计的对象数，不是明细行数。','Population size, not necessarily the number of rows delivered.'],
};
const radar: Glossary = {
  source:['信号来源','供应商标识的信号版本，不从名称反推确认规则。','Signal identifier; the confirmation rule is not inferred from its name.'],
  direction:['市场方向','本次快照的方向信号，并非涨跌概率。','Snapshot signal, not a probability.'],
  new_bias:['变化后方向','本次方向状态，可能包括中性。','Resulting bias, including neutral.'],
  prev_bias:['变化前方向','该次变化之前的方向。','Bias preceding this event.'],
  stable_since_at:['稳定起点','当前方向开始保持稳定的时间，区别于确认时间。','Start of the stable period, distinct from confirmation.'],
  occurred_at:['发生时间','本次事件发生时点。','Event occurrence time.'],
  effective_at:['生效时间','本次信号生效时点。','When this signal takes effect.'],
  confirmed_at:['确认时间','供应商确认本次信号的时间；复盘时不能提前当作已确认。','Signal confirmation, not necessarily the occurrence time.'],
  mark_price:['标记价格','所在快照或事件的标记价，不是用户成交价。','Mark for this snapshot or event, not an execution price.'],
  factor_as_of:['因子截至时间','五因子数据的时间标记，不等于信号发生时间。','As-of time of factor inputs.'],
  reason:['本次因子明细','分别查看五项因子的方向和附加标签。','Direction and qualifiers for each factor.'],
  prev_reason:['上次因子明细','变化前的因子记录。空值不从相邻事件补齐。','Previous factors; missing values are not inferred.'],
  latest_reversal:['最近方向变化','独立的历史事件，价格和因子可能不同于当前快照。','Historical event with its own price and factors.'],
  is_reversal:['方向变化标记','供应商的变化标记，也可能涉及中性状态。','Provider change flag, including transitions involving neutral.'],
  next_mark_price:['下一事件标记价','仅在提供时显示，不用当前价格代替。','Next event mark, when supplied.'],
  next_occurred_at:['下一事件发生时间','不根据下一次生效时间推算。','Next event occurrence, not inferred from its effective time.'],
  next_effective_at:['下一事件生效时间','即使返回该时间，其他下一事件字段也可能为空。','Next effective time; other next-event fields may still be null.'],
  readiness:['数据准备状态','描述供应商的数据处理进度。','Provider data preparation metadata.'],
  generation:['生成批次','区分数据处理批次，不表示记录数量。','Processing generation, not a row count.'],
  cutoff_at:['截点时间','本批数据的截止标记。','Batch cutoff marker.'],
  watermark_at:['处理进度时间','供应商报告的处理进度，不保证无缺口。','Processing watermark, not a guarantee of complete coverage.'],
  symbol_count:['覆盖代码数','供应商处理的代码数量，不代表本次交付行数。','Instrument coverage, not the number of delivered rows.'],
  items:['方向变化记录','按原顺序展示本页全部事件。','All events on this page in their original order.'],
  pagination:['分页信息','翻页是否另需付款以新报价为准，不自动购买。','Additional pages are not purchased automatically.'],
  current_page:['当前页','本次返回的页码。','Returned page number.'],page_size:['每页条数','每页容量，最后一页可能不足。','Page capacity, not actual row count.'],
  total_pages:['总页数','供应商报告的可查询页数。','Available pages reported by the provider.'],total_items:['事件总数','全部匹配事件数，不是已交付条数。','Total matching events across pages.'],
};
const flashes: Glossary = {
  id:['事件编号','可用于定位同一条详情，不是钱包地址。','Event identifier, not a wallet address.'],
  family:['事件大类','供应商分组，例如持仓活动。','Provider event family.'],variant:['事件子类','同一大类下的事件形式。','Provider event variant.'],
  displayKind:['交易类别','大额买卖不能单独判断开仓、平仓或反手，请对照正文。','Buy or sell alone does not establish opening, closing or reversal.'],
  symbols:['相关资产','事件涉及的全部交易代码。','All symbols mentioned by the event.'],addresses:['相关地址','事件涉及的全部地址；同一地址可有多次事件。','All addresses reported for this event.'],
  headline:['原始标题','供应商提供的标题，完整说明见正文。','Provider headline; see body for context.'],body:['事件原文','成交、仓位与盈亏描述保留原文，注意文中的币种和数量级。','Original narrative; check currency and scale in the text.'],
  occurredAt:['发生时间','事件实际发生时点，区别于发布时间。','When the event occurred.'],publishedAt:['发布时间','供应商发布事件的时点，可能晚于实际发生时间。','Publication may lag the event.'],
  page:['分页','本次页码和供应商声明的分页范围。','Page or pagination metadata.'],pageSize:['每页条数','供应商设置的单页容量。','Page capacity.'],total:['匹配总数','跨页统计，未交付的页不包含在本次结果中。','Total matches, including pages not delivered.'],hasMore:['是否还有下一页','有下一页并不代表已购买；不会自动发起新查询。','More pages do not imply entitlement. No automatic purchase.'],
};
const stats: Glossary = {
  top_coins:['高分组','供应商列出的高分交易对，按返回顺序展示。','Higher scoring group, in provider order.'],bottom_coins:['低分组','低分组不表示价格跌幅最大。','Lower scores, not necessarily the largest price declines.'],
  pair:['交易对','本条评分对应的交易对。','Pair being scored.'],score:['当前评分','供应商信号评分，不是上涨概率。','Signal score, not probability.'],
  start_time:['起始时间','本条记录的起始时点。','Start of this observation.'],start_price:['起始价','与记录起始时间对应的价格。','Price at the start of tracking.'],current_price:['当前价','供应商快照中的价格，不是实时成交承诺。','Price in this snapshot.'],
  last_score:['上次评分','用于和当前评分对照，间隔未声明。','Previous score; interval unspecified.'],max_score:['最高评分','所在交易对或统计范围内的最高评分。','Peak score within the enclosing record or statistics.'],min_score:['最低评分','供应商统计范围内的最低评分。','Minimum score for the reported population.'],
  max_price:['最高价','供应商报告的最高价，统计窗口未声明。','Provider peak; window unspecified.'],increase_percent:['供应商涨幅','保留原始百分数，不再乘 100。不可当作当前价相对起始价的收益率。','Reported percentage, not rescaled or treated as current return.'],
  average_increase:['平均涨幅','总体涨幅统计；权重与计算窗口未公布。','Population statistic; weights and window unconfirmed.'],average_score:['平均评分','供应商总体平均分，不限于两组明细。','Population average, not just the two groups shown.'],
  level_distribution:['等级分布','按等级列出对象数量，评级阈值未核实。','Counts by level; thresholds unconfirmed.'],
  exchange:['交易所','本次排名覆盖的交易所。','Venue covered by this ranking.'],count:['记录数','供应商在本次排名中报告的数量。','Count reported for this ranking.'],
  netflows:['净流量明细','交易所资金指标，不代表实际链上转账。','Venue flow indicator, not proof of on-chain transfers.'],rank:['名次','沿用供应商的排名顺序。','Rank as returned.'],rank_type:['排行类型','top 为净流入榜，low 为净流出榜。','top: inflows; low: outflows.'],
  amount:['净流量','按返回正负号显示；单位未声明，不按美元或币数换算。','Signed flow; no currency or token unit assumed.'],price:['参考价','计价币未声明；0 是原值，不推断为资产价值为零。','Quote currency unspecified; a zero does not establish zero value.'],time_range:['统计时段','例如 1h 表示一小时，不自行推算起止时间。','For example 1h means one hour, without inferred boundaries.'],
};
const whale: Glossary = {
  ts:['记录时间','CLI 作为时间处理，具体单位未核实。','CLI timestamp; unit unconfirmed.'],address:['地址','该行关联的地址。','Address for this record.'],baseCoin:['基础币','交易的基础资产代码。','Base asset code.'],side:['方向','供应商方向值，不能单独推断开平仓。','Side, not sufficient to determine position changes.'],preSize:['变动前规模','变动前的规模，单位未确认。','Prior size; units unconfirmed.'],price:['价格','该条记录的价格，计价币未确认。','Price; quote currency unconfirmed.'],unrealizedPnl:['未实现盈亏','持仓浮动盈亏，不代表已结算收益。','Open profit or loss, not realized proceeds.'],
};
const reference: Glossary = {
  as_of:['数据截至时间','供应商快照的时间，区别于订单提交时间。','Snapshot time, not the time of purchase.'],
  ticker:['证券代码','证券或合约的查询标识。','Instrument lookup symbol.'],
  exchangeName:['交易所','该记录对应的交易场所。','Trading venue for this record.'],
  code:['查询状态码','数据服务的响应码，不能判断支付是否成功。','Query status, not proof of payment.'],
  fundingRate:['资金费率','先确认结算周期与费率类型，不自动年化。','Check settlement interval and rate type. No annualization.'],
  realizedRate:['已结算费率','对应历史结算，不是下一次预测。','Historical settlement rate, not a prediction.'],
  estimatedRate:['预估费率','结算前可能改变，不代表实际已扣金额。','Estimate before settlement, subject to change.'],
  fundingTime:['费率时间','对应资金费率记录的结算时点。','Time associated with the funding settlement.'],
  nextFundingTime:['下次结算时间','下一次计划结算，不代表已经扣款。','Next scheduled settlement.'],
  longRatio:['多头占比','先核对分母是账户数还是仓位，二者不可混用。','Check whether the denominator counts accounts or positions.'],
  shortRatio:['空头占比','核对统计群体和分母后再比较。','Check the population and denominator before comparing.'],
  baseCoin:['基础币','对应市场的基础资产，不代表计价币。','Base asset, not the quote currency.'],
  open_interest:['未平仓量','仍未平仓的规模，不代表单边净持仓。','Open positions, not net directional exposure.'],
  implied_volatility:['隐含波动率','期权价格反映的波动预期，不表示涨跌方向。','Option-implied volatility, not a directional forecast.'],
  strike:['行权价','合同约定的执行价格，不是标的最新价。','Option exercise price, not the latest underlying price.'],
  expiration:['到期日','与标的、行权价和方向共同区分期权。','Option expiry, used with strike and side.'],
  put_call_volume_ratio:['看跌与看涨成交量比','比较成交量，不代表未平仓量比。','Compares put and call volumes, not open interest.'],
  bid:['买方报价','买方挂出的价格，不代表成交。','Bid, not an execution.'],ask:['卖方报价','卖方挂出的价格，不代表成交。','Ask, not an execution.'],
  price_usd:['美元价格','以美元计价，未转换为稳定币。','USD quote, not converted to a stablecoin.'],
  volume_24h_usd:['24 小时美元成交额','按供应商近 24 小时覆盖统计，不是净流量。','24-hour USD volume, not net flow.'],
  balance_wei:['余额（wei）','保留最小单位原值，避免丢失精度。','Balance in wei, without conversion.'],
  value_wei:['转移金额（wei）','原生资产的最小单位数值，不含代币价格换算。','Native value in wei, not a token valuation.'],
  gas_price_gwei:['Gas 单价（gwei）','每单位 Gas 的价格，不是总手续费。','Gas unit price, not total fee.'],
  tvl_usd:['美元锁仓价值','锁定资产的估值，不代表新增资金。','Locked value in USD, not new deposits.'],
  period_end:['期间结束日','报表覆盖期末，不等于披露日。','Period end, not publication date.'],
  verdict:['供应商判断','原始判断应与理由和限制一同阅读，不代表获利概率。','Provider view, not a probability of profit.'],
  reasons:['判断依据','供应商列出的理由，保留原有顺序。','Reasons in provider order.'],
  score:['供应商评分','不同模型的评分不直接比较，不按胜率解释。','Model-specific rating, not a win rate.'],
  failed_series:['未取得的序列','这些序列不可用，不代表数值为零。','Unavailable series, not zero values.'],
  disclaimer:['免责声明','供应商对数据和判断的使用限制。','Provider limitations on data and interpretation.'],
  published_at:['发布时间','内容发布时点，不一定是事件发生时点。','Publication time, not necessarily the event time.'],
};
const directions: Record<string,string> = {bullish:'偏多',bearish:'偏空',neutral:'中性',large_buy:'大额买入',large_sell:'大额卖出',position_activity:'持仓活动',top:'净流入榜',low:'净流出榜'};
function own<T>(obj:Record<string,T>,key:string){return Object.hasOwn(obj,key)?obj[key]:undefined}
export function observation(id:string,key:string,value:unknown,zh:boolean){
  const name=key.split('.').at(-1)!;
  const source=['v17-1','v17-2'].includes(id)?radar:['v17-3','v17-4'].includes(id)?flashes:
    ['v17-159','v17-1159'].includes(id)?whale:['v17-12','v17-14','v17-25','v17-26'].includes(id)?stats:reference;
  let entry=own(source,name)??own(common,name),display:string|undefined;
  if(name==='*'){
    if(source===flashes && key.endsWith('.symbols.*'))entry=common.symbol;
    else if(source===flashes && key.endsWith('.addresses.*'))entry=['相关地址','该事件涉及的地址，不等于已识别的个人身份。','Address involved in this event, not an identified person.'];
    else if(id==='v17-3' && key==='data.*')entry=['巨鲸动态','一次供应商报道的活动，请结合标题与正文确认仓位变化。','One activity report. Read the headline and text for position changes.'];
    else if(id==='v17-2' && key==='items.*')entry=['方向变化事件','同一事件内对照前后方向和确认时间。','Compare the previous and new bias at confirmation.'];
    else if(id==='v17-12' && ['data.top_coins.*','data.bottom_coins.*'].includes(key))entry=['交易对评分记录','对照同一交易对的当前、上次与最高评分。','Current, previous and peak scores for one pair.'];
    else if(source===stats && key==='data.netflows.*')entry=['资金流排名记录','本统计窗口内单个资产的名次、净流量及价格。','Rank, net flow and price for one asset in this window.'];
  }
  const factor=source===radar && /(?:^|[.])(?:prev_)?reason[.](cgo|lfa|skw|vap|wp)$/.test(key);
  if(factor)entry=[name.toUpperCase()+' 因子','斜线前为方向，后为附加标签；因子算法和分级标准未核实。','Direction before slash, qualifier after it. Formula and thresholds unverified.'];
  if(source===stats&&key.startsWith('data.level_distribution.'))entry=[name+' 级数量','本等级的对象数量，不代表分数。','Count for this level, not a score.'];
  const flow=/^(avg|max|total)_(future|spot)_flow$/.exec(name);
  if(source===stats && flow)entry=[(flow[2]==='future'?'合约':'现货')+({avg:'平均',max:'最大',total:'总'}[flow[1]]??'')+'流量','按供应商统计范围列示，单位、方向口径和统计时段未声明。','Reported flow statistic. Unit, direction convention and window unspecified.'];
  if(zh && typeof value==='string' && (factor||['prev_bias','new_bias','direction','displayKind','family','rank_type'].includes(name))){
    const [direction,...tags]=value.split('/');
    const label=own(directions,direction);
    if(label)display=[label,...tags].join(' / ');
  }
  const raw=String(value);
  const instant=source===radar && /(_at|_as_of)$/.test(name) && /^\d{13}$/.test(raw)?Number(raw):
    id==='v17-12' && name==='start_time' && /^\d{10}$/.test(raw)?Number(raw)*1000:
    source===flashes && /^(occurredAt|publishedAt)$/.test(name) && raw.endsWith('Z')?Date.parse(raw):NaN;
  if(Number.isFinite(instant))display=new Date(instant).toISOString().replace('T',' ').replace('Z',' UTC')+
    (source===flashes?'':zh?'（按样本时间单位换算）':' (sample-based unit)');
  if(!entry)return;
  return {label:zh?entry[0]:undefined,description:entry[zh?1:2],display};
}
