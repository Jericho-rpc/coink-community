import { observation } from './observations.ts';
import manifest from './manifest.json' with {type:'json'};
import type { EndpointInterpretationRule, ProviderResponseSchema, FieldDefinition } from './types.ts';
import { label } from '../result-reader.ts';
import { supplemental } from './supplemental.ts';

const providers = {
  sosovalue: () => import('./providers/sosovalue.json'),
  vergex: () => import('./providers/vergex.json'), nofxos: () => import('./providers/nofxos.json'),
  sifting: () => import('./providers/sifting.json'), coinank: () => import('./providers/coinank.json'),
  cryptoquant: () => import('./providers/cryptoquant.json'), 'financial-data': () => import('./providers/financial-data.json'),
};
type Language = 'zh'|'en';
const sosoLabels:Record<string,string>={
  currency_id:'币种 ID',sector:'所属板块',contracts:'合约地址',first_issue_time:'首次发行时间',explorers:'区块浏览器',significant_events:'重要事件',
  change_pct_24h:'24 小时涨跌幅',turnover_24h:'24 小时成交额',turnover_rate:'换手率',marketcap:'市值',fdv:'完全稀释估值',
  ath:'历史最高价',ath_date:'历史高点时间',down_from_ath:'距历史高点跌幅',cycle_low:'周期低点',cycle_low_date:'周期低点时间',up_from_cycle_low:'自周期低点涨幅',marketcap_rank:'市值排名',
  token_allocation:'代币分配',token_unlock:'代币解锁',unlocked:'已解锁',total_locked:'锁定总量',unlock_timeline:'解锁时间表',vestings:'分批解锁',
  page:'当前页',page_size:'每页条数',total:'可查总数',list:'本页记录',cost_to_move_up_usd:'上推 2% 所需金额',cost_to_move_down_usd:'下压 2% 所需金额',marketcap_dom:'市值占比',spotlight:'热点',
  project_id:'项目 ID',fundraising_rounds:'融资轮次',round_id:'轮次 ID',valuation:'估值',investors:'投资方',is_lead_investor:'是否领投',investment_stats:'投资统计',portfolio:'投资组合',
  total_net_inflow:'当日合计净流入',total_value_traded:'合计成交额',total_net_assets:'合计净资产',cum_net_inflow:'累计净流入',sponsor_fee:'管理费',net_inflow:'当日净流入',cum_inflow:'累计流入',net_assets:'净资产',mkt_price:'市场价格',prem_dsc:'溢折价',value_traded:'成交额',
  weight:'权重',roi_7d:'7 日回报率',roi_1m:'1 个月回报率',roi_3m:'3 个月回报率',roi_1y:'1 年回报率',ytd:'年初至今回报率',mkt_status:'市场状态',circulating_marketcap:'流通市值',total_marketcap:'总市值',total_shares:'总股本',circulating_shares:'流通股数',pe_ttm:'滚动市盈率',pb:'市净率',
  list_location:'上市地点',btc_holding:'比特币持有量',btc_acq:'比特币购入量',acq_cost:'购入成本',avg_btc_cost:'每枚比特币平均成本',
  release_time:'发布时间',impression_count:'展示次数',like_count:'点赞数',reply_count:'回复数',retweet_count:'转发数',matched_currencies:'关联币种',media_info:'媒体附件',quote_info:'引用内容',episodes:'单集',multilanguageContent:'多语言内容',transcript:'文字稿',
  latest_date:'最近发布日期',latest_value:'最近公布值',released_at:'发布时间',rate_ranges:'目标利率区间（基点）',meetings:'未来会议',meeting_date:'会议日期',probabilities:'对应区间的隐含概率',as_of:'生成时间',chart_name:'图表名称',time_field:'时间列',
  total_market_cap:'加密资产总市值',total_market_cap_change_pct:'总市值 24 小时涨跌幅',total_volume_24h:'24 小时总成交额',eth_gas_gwei:'以太坊 Gas 建议价（低档）',btc_gas_sat_vb:'比特币建议费率中位数',
};
const zhTerms:Record<string,string> = {
  status:'处理状态',code:'状态码',message:'供应商信息',result:'查询结果',data:'数据',window:'统计窗口',
  datetime:'数据时间',blockheight:'区块高度',reserve:'储备量',reserve_usd:'储备美元价值',
  inflow_total:'总流入量',inflow_mean:'平均每笔流入',inflow_top10:'最大十笔流入总量',
  outflow_total:'总流出量',outflow_mean:'平均每笔流出',outflow_top10:'最大十笔流出总量',
  netflow_total:'净流量',market_cap:'市值',realized_cap:'已实现市值',transactions_count_total:'交易总笔数',
  addresses_count_active:'活跃地址数',transactions_count_inflow:'流入交易笔数',transactions_count_outflow:'流出交易笔数',
  addresses_count_inflow:'流入地址数',addresses_count_outflow:'流出地址数',supply_total:'供应总量',
  price_usd:'美元价格',quote_volume:'计价资产成交量',volume_usd:'美元成交额',asset_class:'资产类别',
  base:'基础资产',quote:'计价资产',liquidation:'清算',mark_price:'标记价格',meta:'元数据',
  ts:'时间戳',success:'请求状态',details:'明细',exchangeName:'交易所',lastPrice:'最新价格',
  realizedRate:'已结算费率',baseCoin:'基础币',quoteCoin:'计价币',ticker:'证券代码',
  mvrv:'市值与已实现市值比',sopr:'已花费输出利润率',realized_price:'已实现价格',
  apparent_demand:'30 日表观需求',apparent_demand_1y:'1 年表观需求',estimated_leverage_ratio:'估算杠杆率',
  o:'开盘价',h:'最高价',l:'最低价',c:'收盘价',v:'成交量',t:'时间',p:'成交价',P:'成交规模',s:'交易代码',
};
const concepts:Record<string,string> = {
  'netflow':'统计窗口内流入量减去流出量；正数表示净流入，负数表示净流出。',
  'inflow':'统计窗口内转入目标实体的资产数量。总量、每笔均值与最大十笔合计是不同指标。',
  'outflow':'统计窗口内从目标实体转出的资产数量，按供应商标记的地址范围统计。',
  'reserve':'统计时点由目标实体相关地址持有的余额，和期间净流量分开计算。',
  'mvrv':'市场总市值除以已实现市值，结果为比值，不是涨跌百分比。',
  'bitcoin-mvrv-z-score':'MVRV 与其历史均值的差异，以标准差为单位。',
  'bitcoin-apparent-demand':'以一年以上未移动的比特币供应变化和每日区块奖励为基础，分别统计 30 日与一年滚动需求。',
  'sopr-ratio':'长期持有者 SOPR 除以短期持有者 SOPR。',
  'sopr':'已花费输出在花费时的价值与创建时的价值之比。',
  'exchange-whale-ratio':'流入交易所的最大十笔金额之和占总流入金额的比例。',
  'estimated-leverage-ratio':'按供应商口径比较交易所未平仓量与储备量。该比值不是单个账户的杠杆倍数。',
  'nvt':'网络价值与链上转移量之比，分子和分母必须采用相同计价口径。',
  'funding-rates':'永续合约的资金费率，按返回的交易所及时间窗口区分，不作年化换算。',
  'open-interest':'统计时点仍未平仓的合约规模，不表示净多头或净空头。',
  'ohlcv':'每个统计窗口的开盘、最高、最低、收盘价格及成交量。',
};
const own = <T>(map:Record<string,T>, k:string):T|undefined => Object.hasOwn(map,k)?map[k]:undefined;
export async function loadRule(id?:string, lang:Language='zh'):Promise<EndpointInterpretationRule|undefined>{
  const index=id && own<string[]>(manifest,id);
  if(!id || !index)return;
  const [provider,path]=index;
  const file=await providers[provider as keyof typeof providers]();
  const record=(file.default as unknown as Record<string,ProviderResponseSchema>)[id];
  if(!record)return;
  const zh=lang==='zh';
  const concept=provider==='cryptoquant' && own(concepts,path.split('/').at(-1)!);
  const detail=zh && (record.zh || concept) || record.definition;
  const title=zh && record.zh ? record.zh.split('：')[0] : record.name;
  const scoped=!!Object.keys(record.fields).length || !!supplemental[id];
  const origin=record.evidence?.origin;
  const status=origin==='observed'?(zh?'按实测结构说明，未核实的业务口径标 ?':'Observed structure; ? marks unverified meanings'):
    origin==='mapped'?(zh?'参考上游直连字段，网关结构和单位未独立核实':'Direct API reference; gateway shape and units unconfirmed'):
    origin==='cli'?(zh?'仅参考供应商客户端读取的字段，非完整字典':'Partial provider CLI reference, not a complete schema'):
    origin==='gap'?(zh?'暂无对应通道的有效样本，仅展示原始结构':'No matching sample. Original structure only.'):
    origin==='example'?(zh?'依据公开示例辅助阅读，实际字段以本次返回为准':'Public example only. Actual response takes precedence.'):
    record.demo ? (zh?'官方演示，实盘结构待核实':'Demo only; production schema unconfirmed') : scoped ?
    (zh?'按字段核实，未确认项保留原值':'Checked per field; unconfirmed values retained') :
    (zh?'官方只提供了接口说明，字段待核实':'Endpoint description only; fields unconfirmed');
  return {...record,provider,path,title,id,description:detail===title?'':detail,status};
}

export function normalized(path:string[]){
  return path.map(k=>/^\d+$/.test(k)?'*':k.replaceAll('.','%2E')).join('.');
}
export function compatible(field:FieldDefinition|undefined,value:unknown){
  if(!field || value==null)return true;
  return field.type.split('|').some(type=>{
    if(type==='unknown')return true;
    if(type==='integer'||type==='number')return (typeof value==='number'||typeof value==='string') &&
      (type==='integer'?/^-?\d+$/:/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/).test(String(value));
    if(type==='array')return Array.isArray(value);
    return typeof value===type && !Array.isArray(value);
  });
}
// These labels supplement the original definition. Scope distribution fields by
// route: the same band can denote volume, counts, price or realized value.
const bands: Record<string,string> = {
  'v17-283':'按存续天数加权的币龄分布', 'v17-289':'未花费输出供应量',
  'v17-290':'按创建时价格计量的未花费输出价值', 'v17-291':'未花费输出个数',
  'v17-292':'已花费输出总额', 'v17-293':'未花费输出供应量',
  'v17-294':'按创建时价格计量的未花费输出价值', 'v17-295':'未花费输出个数',
  'v17-296':'已花费输出总额', 'v17-303':'未花费输出已实现价格',
  'v17-309':'转入交易所的已花费输出总额', 'v17-310':'转入交易所的已花费输出总额',
};
function rangeLabel(id:string,name:string,definition:string){
  const metric=own(bands,id);
  if(!metric || !name.startsWith('range_'))return;
  // Read decimal boundaries from the documentation, never the encoded key.
  const amount=definition.match(/balance (between [$.0-9Mk]+ and [$.0-9Mk]+|over [$.0-9Mk]+)/i)?.[1];
  const age=definition.match(/(?:ages |alive time is )(between |over |less than |more than )([\d ]+(?:day|week|month|year)s?(?: (?:to|and less than) \d+ (?:day|week|month|year)s?)?)/i);
  const band=amount?'余额 '+amount.replace(/\.$/,'').replace('between ','').replace(' and ','–').replace('over ','超过 '):
    age?'币龄 '+(age[1]==='between '?'':age[1]==='less than '?'小于 ':'超过 ')+age[2].replace(/ days?/g,'天').replace(/ weeks?/g,'周').replace(/ months?/g,'个月').replace(/ years?/g,'年').replace(' to ','–').replace(' and less than ','且小于 '):'';
  if (band) return band+' · '+metric+(name.endsWith('_percent')?'占比':'');
}
const statusLabels:Record<string,[string,string]>={
  '1':['成功','Success'],'0':['系统错误','System error'],'-2':['请求过于频繁','Rate limit reached'],
  '-3':['API 密钥无效','Invalid API key'],'-4':['未订阅或套餐过期','Subscription missing or expired'],
  '-5':['未授权该时间级别','Interval unavailable on this plan'],'-6':['未授权该接口','Endpoint not included'],
  '-7':['超过允许的时间范围','Requested range exceeds plan limits'],
};
// SiftingIO's SEC and XBRL definitions apply only to documented properties of
// these filings, never to like-named fields in quotes or economic releases.
const filings:Record<string,[string,string,string]>={
  cik:['申报主体编号','SEC 注册主体标识，用于区分同名公司。','SEC identifier of the reporting entity.'],
  accession:['申报编号','对应一份 SEC 申报文件，可用于查询该次申报的详情。','SEC accession number identifying a particular filing.'],
  form:['申报表类型','按 SEC 的表格类型区分年报、季报及临时公告等。','SEC filing form type, such as 10-K, 10-Q or 8-K.'],
  filed_at:['申报日期','该文件向 SEC 申报的日期，不是财报的会计期末。','Filing date, not the end of the reported period.'],
  period_end:['报告期末','该次披露对应的报告期截止日，不代表消息首次可见时间。','End of the reported period, not the publication date.'],
  primary_document_url:['申报文件原文','该次申报的主要文件地址。','URL of the primary filing document.'],
  archive_url:['原始档案目录','该次申报在 EDGAR 的归档目录。','EDGAR archive for this filing.'],
  section:['章节','供应商提取的申报文件章节标识。','Section of the filing extracted by the provider.'],
  content:['章节正文','供应商从申报文件提取的文字，其他章节可能另行返回。','Text extracted from the selected filing section.'],
  taxonomy:['分类标准','用于区分不同 XBRL 报告标准中的同名科目。','XBRL taxonomy identifying the reporting vocabulary.'],
  concept:['财务科目','XBRL 科目标识；比较时需同时核对报告期和计量单位。','XBRL concept. Compare only after checking period and unit.'],
  unit:['申报单位','该项申报数值的单位，不统一换算为美元。','Measurement unit as filed; no currency conversion.'],
  fiscal_year:['财年','申报所采用的财务年度，可能与自然年不同。','Fiscal year of the filing; not necessarily the calendar year.'],
  fiscal_period:['财务期间','公司申报使用的会计期间标记。','Fiscal period designation used in the filing.'],
};
const metricNotes: Record<string,string> = {
  netflow_total:'本窗口流入总量减去流出总量。',datetime:'按供应商的 UTC 时间标记。',blockheight:'该笔观测对应的区块高度。',
  inflow_top10:'本窗口金额最大的十笔流入之和。',outflow_top10:'本窗口金额最大的十笔流出之和。',
  inflow_mean:'每笔流入的平均数量。',outflow_mean:'每笔流出的平均数量。',
  taker_buy_ratio:'主动买入量占主动买卖总量的比例。',taker_sell_ratio:'主动卖出量占主动买卖总量的比例。',
  taker_buy_sell_ratio:'主动买入量除以主动卖出量。',fees_reward_percent:'手续费占总区块奖励的比例，原值范围 0 到 1。',
  funding_rates:'指定交易所、期间的资金费率，单位为百分比，不作年化换算。',
  fees_transaction_mean:'每笔交易的平均费用，按原生资产计。',fees_transaction_median:'每笔交易费用的中位数，按原生资产计。',
};
const bars:Record<string,[string,string]>={
  stocks:['整股成交量','Whole shares traded'],crypto:['基础资产成交量，允许小数','Volume in units of the base asset'],
  forex:['可比来源成交量的平均值；没有数据时也可能为 0。','Mean of comparable volumes; 0 may indicate unavailable data.'],
  commodities:['可比来源成交量的平均值','Average across comparable sources'],dex:['实际兑换的基础资产数量','Base asset volume swapped'],
};
function sift(path:string,name:string,zh:boolean){
  const group=own(bars,path.split('/')[3]);
  if(path.startsWith('/v1/hist/') && path.endsWith('/bars') && group){
    if(name==='v')return group[zh?0:1];
    if(name==='t')return zh?'该交易时段的起始时间，Unix 毫秒。':'Start of this bar in Unix milliseconds.';
    const prices:Record<string,string>={o:'开盘价',h:'最高成交价',l:'最低成交价',c:'收盘价'};
    if(own(prices,name))return zh?'该时段的'+prices[name]:({o:'Open',h:'High',l:'Low',c:'Close'} as Record<string,string>)[name]+' for this bar';
  }
  if(path.startsWith('/v1/last/trade/') && zh)return own({s:'交易代码',t:'行情引擎生成价格时的 Unix 毫秒时间。',p:'最近成交的价格。',P:'最近一笔的成交数量。'},name);
}
export function describeField(rule:EndpointInterpretationRule|undefined,path:string[],value:unknown,lang:Language){
  const zh=lang==='zh',key=normalized(path),name=path.at(-1)||'';
  const def=rule && own(rule.fields,key);
  const extra=rule && supplemental[rule.id];
  const note=extra && (own(extra,key)??own(extra,key.startsWith('data.')?key.slice(5):'data.'+key));
  const fits=compatible(def,value);
  const unknownEnum=def?.enum && value!=null && !def.enum.some(v=>String(v)===String(value));
  const known=!!def && !rule?.demo && fits;
  let title=label(name,(a,b)=>zh?a:b);
  let description='',unit:string|undefined,display:string|undefined;
  if(known && zh && own(zhTerms,name) && (name.length>1 || rule?.provider==='sifting' && sift(rule.path,name,true)))title=zhTerms[name];
  if(known){
    if(zh && rule?.provider==='sosovalue'){
      title=own(sosoLabels,name) ?? title;
      if(name==='code' && key!=='code')title='指标代码';
    }
    description=def.definition||'';
    unit=def.unit;
    if(rule?.provider==='sifting')description=sift(rule.path,name,zh)||description;
    if(rule?.provider==='coinank' && rule.url.startsWith('https://api-cn.doc.coinank.com/') && key==='code'){
      const meaning=own(statusLabels,String(value));
      if(value!=null && !meaning)return {label:title,description:zh?'未收录的响应码，保留原值。':'Unlisted response code.',display:undefined,unit:undefined,verified:false};
      description=(zh?'供应商请求结果，非付款状态。':'Request status, not payment status. ')+Object.entries(statusLabels).map(([k,v])=>k+': '+v[zh?0:1]).join(' · ');
      display=meaning?.[zh?0:1];
    }
    if(rule?.provider==='sifting' && (rule.path.startsWith('/v1/fnd/stocks/') || rule.path.startsWith('/v1/fnd/filers/'))){
      const field=own(filings,name);
      if(field){if(zh)title=field[0];if(!description)description=field[zh?1:2];}
    }
    if(rule?.provider==='cryptoquant' && !description){
      if(key==='result.window' && rule.params.window?.definition)
        description=(zh?'本次查询使用的时间窗口。':'Time window for this response. ')+rule.params.window.definition;
      if(key.startsWith('result.data.*.')){
        if(rule.id==='v17-219' && ['apparent_demand','apparent_demand_1y'].includes(name)){
          unit='BTC';description=(zh?'一年以上未移动的供应变化，经区块奖励调整后滚动求和。':'')+rule.definition;
        }
        if(rule.id==='v17-221' && name==='mvrv_ratio_zscore'){
          if(zh)title='MVRV 标准分数';description=zh?concepts['bitcoin-mvrv-z-score']:rule.definition;
        }
        if(rule.id==='v17-222' && name.startsWith('realized_price_') || rule.id==='v17-224' && name==='nupl_1m_3m' ||
           rule.id==='v17-226' && name==='amount_null_data' || rule.id==='v17-228' && name==='pnl_index' ||
           rule.id==='v17-229' && name==='bull_bear_indicator')description=rule.definition;
      }
    }
    if(zh && rule?.provider==='coinank' && /^[\p{Script=Han}0-9A-Za-z%（）() ]{2,14}$/u.test(description) && /[\p{Script=Han}]/u.test(description))title=description;
    if(rule?.provider==='cryptoquant' && def.definition){
      const contradiction=name==='inflow_top10' && description.includes('flowing out') ||
        /^v17-43[4-7]$/.test(rule.id) && /^range_\d+_to_/.test(name);
      if(contradiction)return {label:name,description:(zh?'官方字段名与方向或区间说明有冲突，暂不解读。':'Conflicting direction or band definition. ')+description,unit:undefined,display:undefined,verified:false};
      if(zh){
        const band=rangeLabel(rule.id,name,description);
        const explanation=band || own(metricNotes,name);
        if(band)title=band;
        if(explanation)description=explanation+' '+description;
      }
    }
  }
  if(note && fits){description=note[lang];unit=note.unit||unit;}
  const evidence=rule?.evidence?.origin;
  if(rule && def && fits && !unknownEnum && evidence && evidence!=='gap'){
    const observed=observation(rule.id,key,value,zh);
    if(observed && (!description || evidence==='observed' || evidence==='cli')){
      description=observed.description;
      title=observed.label??title;
      display=observed.display;
    }
    // Do not transfer units or settlement codes from a different channel.
    if(evidence==='mapped')unit=undefined;
  }
  const verified=!evidence && !!description && fits && !unknownEnum && (!note || !('verified' in note) || note.verified!==false);
  if(!fits || unknownEnum){description=zh?'格式或枚举与公开说明不一致，显示原值。':'Unexpected format or enum. Original value retained.';unit=undefined;display=String(value);}
  else if(!description)description=zh?'此字段的业务口径尚未核实，保留原始值。':'No verified business definition; original value retained.';
  if(known && def.enum?.length)description+=' · '+(zh?'可选值：':'Values: ')+def.enum.join(' / ');
  if(verified && /^\d{13}$/.test(String(value)) && (unit==='ms'||/毫秒|millisecond/i.test(description)) && (rule?.provider==='sosovalue' || /time|stamp|asOf|^t$|^ts$|At$/i.test(name))){
    display=new Date(Number(value)).toLocaleString(zh?'zh-CN':'en',{timeZoneName:'short',fractionalSecondDigits:3,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  }
  return {label:title,description,unit,display,verified:!!verified};
}
