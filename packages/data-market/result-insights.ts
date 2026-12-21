import { isRow, label } from './result-reader.ts';

type Text = (zh: string, en: string) => string;

const labels: Record<string, string> = {
  start: '开始日期',
  from: '起始时间',
  to: '截止时间',
  window: '时间粒度',
  format: '格式',
  miner: '矿工',
  asset: '资产',
  ticker: '代码',
  tickers: '代码列表',
  symbols: '币种列表',
  address: '地址',
  chain: '网络',
  timestamp: '时间戳',
  period: '周期',
  source: '来源',
  base: '基础币',
  quote: '计价币',
  type: '类型',
  side: '方向',
  sortBy: '排序字段',
  sortType: '排序方向',
  pageSize: '每页数量',
  exchanges: '交易所列表',
  market: '市场',
  token: '代币',
  venue: '市场',
  startTimeMs: '开始时间',
  cursor: '游标',
  end: '结束日期',
  country: '国家',
  region: '地区',
  order: '排序',
  pair: '交易对',
  direction: '方向',
  amount: '数量',
  keyword: '关键词',
  days: '天数',
  contract: '合约',
  from_exchange: '来源交易所',
  to_exchange: '目标交易所',
  from_miner: '来源矿工',
  to_miner: '目标矿工',
  asset_class: '资产类别',
  category: '类别',
  q: '搜索',
  granularity: '粒度',
  unit: '单位',
  metric: '指标',
  event_id: '事件编号',
  BarStart: '起始时间',
  BarEnd: '结束时间',
  BarStartRequired: '起始时间',
  BarInterval: '周期',
  BarOrder: '排序',
  prompt: '提示词',
  max_tokens: '最大输出 Token',
  input: '输入文本',
  query: '关键词',
  contract_address: '合约地址',
  page: '页码',
  page_size: '每页数量',
  project_id: '项目 ID',
  startTime: '起始时间（毫秒）',
  limit: '数量上限',
  'K-Line': 'K 线',
  Liquidation: '爆仓',
  Indicators: '指标',
  'Funding Rate': '资金费率',
  'Order Book': '订单簿',
  'Open Interest': '持仓量',
  'Long/Short': '多空比',
  'Order Flow': '订单流',
  'Fund Flow': '资金流',
  'Market Orders': '市价单',
  'Large Trades': '大额成交',
  News: '新闻',
  Rankings: '排行榜',
  'Coin Info': '币种',
  symbol: '交易对',
  exchange: '交易所',
  interval: '周期',
  size: '数量',
  endTime: '截止时间（毫秒）',
  productType: '市场类型',
  baseCoin: '币种',
  exchangeType: '交易所类型',
};

export function fieldCaption(key: string, keys: string[], zh: boolean) {
  if (!zh) return key;
  const translate = (name: string) => Object.hasOwn(labels, name) ? labels[name] : Object.hasOwn(labels, name.toLowerCase()) ? labels[name.toLowerCase()] : name;
  const name = translate(key);
  const ambiguous = keys.some((other) => other !== key && translate(other) === name);
  return ambiguous ? `${name} (${key})` : name;
}

export function formatParameters(raw: unknown, t: Text): string {
  let params = raw;
  if (typeof raw === 'string') {
    try { params = JSON.parse(raw); } catch { return raw; }
  }
  if (!isRow(params)) return String(raw ?? '');
  const keys = Object.keys(params);
  if (!keys.length) return t('无额外参数', 'No additional parameters');
  const zh = t('zh', 'en') === 'zh';
  return keys.map(key => {
    const name = fieldCaption(key, keys, zh);
    const v = params[key];
    const text = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '—');
    return (name === key ? label(key,t) : name) + t('：', ': ') + text;
  }).join(' · ');
}
