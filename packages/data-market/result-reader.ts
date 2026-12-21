// Presentation only: never replace the licensed payload or the narrower AI sample.
export type Row = Record<string, unknown>;
type Text = (zh: string, en: string) => string;
const containers = ['items', 'rows', 'list', 'records', 'results', 'data', 'result', 'payload'];
export const isRow = (value: unknown): value is Row =>
  !!value && typeof value === 'object' && !Array.isArray(value);

// Map only fields with a known meaning. In particular, prices are not necessarily
// USD and a ratio isn't necessarily quoted as a percentage.
const fields: Record<string, [string, string]> = {
  market: ['市场', 'Market'], symbol: ['交易对', 'Symbol'], asset: ['资产', 'Asset'],
  exchange: ['交易所', 'Exchange'], source: ['来源', 'Source'], unit: ['单位', 'Unit'],
  currency: ['币种', 'Currency'], price: ['价格', 'Price'], markPrice: ['标记价格', 'Mark price'],
  volume: ['成交量', 'Volume'], open: ['开盘', 'Open'], close: ['收盘', 'Close'],
  low: ['最低', 'Low'], high: ['最高', 'High'], value: ['数值', 'Value'],
  time: ['时间', 'Time'], date: ['日期', 'Date'], timestamp: ['时间', 'Timestamp'],
  asOf: ['数据截至', 'As of'], rank: ['排名', 'Rank'], oiRank: ['持仓量排名', 'OI rank'],
  fundingRate: ['资金费率', 'Funding rate'], openInterest: ['持仓量', 'Open interest'],
  band: ['分组范围', 'Band'], universeSize: ['覆盖市场数', 'Universe size'], rankBy: ['排名依据', 'Ranked by'],
  oi: ['持仓量 (OI)', 'Open interest (OI)'], OI: ['持仓量 (OI)', 'Open interest (OI)'],
  directionScore: ['方向分数', 'Direction score'], bias: ['方向', 'Bias'],
  factorDirections: ['因子方向', 'Factor directions'], factorAsOf: ['因子时间', 'Factor time'],
  bullishCount: ['偏多数量', 'Bullish count'], bearishCount: ['偏空数量', 'Bearish count'],
  neutralCount: ['中性数量', 'Neutral count'], marketType: ['市场类型', 'Market type'],
  marketId: ['市场编号', 'Market ID'], netInflow: ['净流入', 'Net inflow'],
  inflow: ['流入', 'Inflow'], outflow: ['流出', 'Outflow'],
  position: ['持仓', 'Position'], positionSize: ['持仓规模', 'Position size'],
  positionSide: ['持仓方向', 'Position side'], side: ['方向', 'Side'],
  long: ['多头', 'Long'], short: ['空头', 'Short'], longShortRatio: ['多空比', 'Long/short ratio'],
  longUsd: ['多头金额（美元）', 'Long (USD)'], shortUsd: ['空头金额（美元）', 'Short (USD)'],
  longLiquidation: ['多头强平', 'Long liquidations'], shortLiquidation: ['空头强平', 'Short liquidations'],
  liquidationPrice: ['强平价', 'Liquidation price'], openInterestUsd: ['持仓金额（美元）', 'Open interest (USD)'],
  longLiquidationUsd: ['多头强平金额（美元）', 'Long liquidations (USD)'],
  shortLiquidationUsd: ['空头强平金额（美元）', 'Short liquidations (USD)'],
  amount: ['数量或金额', 'Amount'], quantity: ['数量', 'Quantity'], qty: ['数量', 'Quantity'],
  usd: ['美元金额', 'USD amount'], aum: ['管理资产规模', 'Assets under management'],
  netFlow: ['净流量', 'Net flow'], buyVolume: ['买入量', 'Buy volume'], sellVolume: ['卖出量', 'Sell volume'],
  interval: ['时间间隔', 'Interval'], period: ['周期', 'Period'], startTime: ['开始时间', 'Start time'],
  endTime: ['结束时间', 'End time'], updatedAt: ['更新时间', 'Updated at'], createdAt: ['创建时间', 'Created at'],
  eventTime: ['事件时间', 'Event time'], changedAt: ['变化时间', 'Changed at'], occurredAt: ['发生时间', 'Occurred at'],
  direction: ['方向', 'Direction'], previousBias: ['之前方向', 'Previous bias'],
  fromBias: ['变化前方向', 'Previous bias'], toBias: ['变化后方向', 'New bias'],
  newBias: ['新方向', 'New bias'], currentBias: ['当前方向', 'Current bias'],
  fromDirection: ['变化前方向', 'Previous direction'], toDirection: ['变化后方向', 'New direction'],
  previousDirection: ['之前方向', 'Previous direction'], newDirection: ['新方向', 'New direction'],
  page: ['页码', 'Page'], pageSize: ['每页条数', 'Page size'], totalPages: ['总页数', 'Total pages'],
  total: ['总计', 'Total'], count: ['数量', 'Count'], totalCount: ['总数量', 'Total count'],
  limit: ['条数上限', 'Limit'], offset: ['偏移量', 'Offset'], hasMore: ['还有更多', 'Has more'],
  nextCursor: ['下一页游标', 'Next cursor'], pagination: ['分页信息', 'Pagination'],
};
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
export function label(key: string, t: Text) {
  const name = camel(key);
  return Object.hasOwn(fields, name) ? t(...fields[name]) : key;
}

export function formatValue(key: string, value: unknown, t: Text): string {
  if (value == null) return '—';
  if (typeof value === 'boolean') return value ? t('是', 'Yes') : t('否', 'No');
  if (camel(key) === 'rankBy' && typeof value === 'string') return label(value, t);
  if (['side','positionSide','factorDirections'].includes(camel(key)) || /^(?:bias|direction)$|(?:Bias|Direction)$/.test(camel(key))) {
    const side = String(value).toLowerCase();
    if (side === 'bullish') return t('偏多', 'Bullish');
    if (side === 'bearish') return t('偏空', 'Bearish');
    if (side === 'neutral') return t('中性', 'Neutral');
    if (side === 'long') return t('多头', 'Long');
    if (side === 'short') return t('空头', 'Short');
    if (side === 'buy') return t('买入', 'Buy');
    if (side === 'sell') return t('卖出', 'Sell');
  }
  if (['time','timestamp','asOf','factorAsOf','startTime','endTime','updatedAt','createdAt','eventTime','changedAt','occurredAt']
      .includes(camel(key)) && /^[0-9]{10}(?:[0-9]{3})?$/.test(String(value))) {
    const n = Number(value);
    return new Date(n < 1e10 ? n * 1000 : n).toISOString().slice(0, 19).replace('T',' ') + ' UTC';
  }
  return String(value);
}

// A single unnamed list of objects may be a provider's main record set. Never
// pick between datasets by key order, or promote annotations to observations.
const ancillary = /^(?:tags?|meta(?:data)?|labels?|columns?|fields?|links?|sources?|warnings?|errors?|notes?|aliases|headers?|attributes?|annotations?|permissions?|units?|symbols?|filters?)$/i;
function collection(node: Row) {
  const keys = Object.keys(node).filter(k => !ancillary.test(k) && (
    Array.isArray(node[k]) || (containers.includes(k) && isRow(node[k]))
  ));
  if (keys.length !== 1) return { ambiguous: keys.length > 1 };
  const key = keys[0];
  if (containers.includes(key)) return { key, ambiguous: false };
  const items = node[key];
  if (!Array.isArray(items) || !items.every(isRow)) return { ambiguous: false };
  if (!items.length) return { ambiguous: true };
  return { key, ambiguous: false };
}

export function readResult(value: unknown, route?: string, base: string[] = []) {
  let data = value;
  let ambiguous = false;
  const metadata: [string, unknown][] = [];
  const metadataPaths: string[][] = [];
  const groups: {path: string[]; value: unknown}[] = [];
  let path = base;
  for (let depth = 0; depth < 6 && isRow(data); depth++) {
    const node = data;
    const found = collection(node);
    const key = found.key;
    ambiguous = found.ambiguous;
    if (!key) break;
    for (const [k, v] of Object.entries(node)) {
      if (k === key) continue;
      metadata.push([k, v]);
      metadataPaths.push([...path, k]);
    }
    path = [...path, key];
    data = node[key];
    groups.push({path, value: data});
  }
  const list = Array.isArray(data) ? data : data == null ? [] : [data];
  const names = metadata.findLast(([key]) => key === 'columns')?.[1];
  const headers = Array.isArray(names) && names.every(x => typeof x === 'string' && x.trim()) &&
    new Set(names).size === names.length ? names : [];
  const rows: Row[] = list.map(row => {
    if (isRow(row)) return row;
    if (!Array.isArray(row)) return { value: row };
    return Object.fromEntries(row.map((cell, i) => [headers.length === row.length ? headers[i] : '#' + (i + 1), cell]));
  });
  const all = new Set<string>();
  for (const row of rows) for (const k of Object.keys(row)) all.add(k);
  const radar = route ? route === 'v17-0' || route === 'v17-1'
    : all.has('directionScore') && all.has('factorDirections') && all.has('bias');
  const history = route === 'v17-2';
  const priority = history
    ? ['market','symbol','eventTime','changedAt','occurredAt','timestamp','time','fromBias','toBias','fromDirection','toDirection','markPrice','price']
    : radar
    ? ['market','symbol','bias','directionScore','markPrice','rank','oiRank','bullishCount','bearishCount','neutralCount','factorDirections']
    : ['symbol','market','asset','time','timestamp','date'];
  const keys = [...new Set([...priority.filter(k => all.has(k)), ...all])];
  function fieldPath(index: number, key: string) {
    const row = list[index];
    const at = Array.isArray(data) ? [...path, String(index)] : path;
    if (isRow(row)) return [...at, key];
    if (!Array.isArray(row)) return at;
    const column = headers.length === row.length ? headers.indexOf(key) : Number(key.slice(1)) - 1;
    return [...at, String(column)];
  }
  return { rows, keys, metadata, total: list.length, columns: all.size, radar, history, ambiguous,
    path, data, groups, metadataPaths, fieldPath };
}

export function describe(result: ReturnType<typeof readResult>, t: Text): string {
  const { rows, total, radar } = result;
  if (result.ambiguous) return t('分组数据 · 选择字段查看各组内容。', 'Grouped data · select a field to view its contents.');
  if (!total) return t('本组 0 条记录', 'No records in this group');
  if (!Array.isArray(result.data)) return isRow(result.data)
    ? t('共 ' + result.columns + ' 个字段', result.columns + ' fields') : t('供应商原文', 'Provider response');
  const lead = t('共 ' + total + ' 条记录', total + ' records');
  if (!radar) return lead;
  const counts = ['bullish','bearish','neutral'].map(key => rows.filter(row =>
    typeof row.bias === 'string' && row.bias.toLowerCase() === key,
  ).length);
  const other = rows.length - counts.reduce((a, b) => a + b, 0);
  if (other === rows.length) return lead;
  return lead + t('：偏多 ' + counts[0] + '，偏空 ' + counts[1] + '，中性 ' + counts[2],
    ': ' + counts[0] + ' bullish, ' + counts[1] + ' bearish, ' + counts[2] + ' neutral') +
    (other ? t('，其他或未标明 ' + other, ', ' + other + ' other or missing') : '');
}

export type ReadResult = ReturnType<typeof readResult>;
export function pointer(path: string[]) {
  return path.map(k => '/' + k.replaceAll('~','~0').replaceAll('/','~1')).join('');
}

// Quote CSV cells including names, and neutralize spreadsheet formulas. The
// original file remains the source of truth for applications inferring types.
function cell(value: unknown) {
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  const guard = /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(text);
  return '"' + (guard ? "'" : '') + text.replaceAll('"','""') + '"';
}

export function tableCsv({rows,keys}: ReadResult) {
  const lines = [keys.map(cell).join(',')];
  for (const row of rows) {
    lines.push(keys.map(key => Object.hasOwn(row,key) ? cell(row[key]) : '').join(','));
  }
  return lines.join('\r\n');
}

// All fields including envelope metadata and sibling datasets. Paths follow
// RFC 6901; container rows distinguish empty objects, arrays and missing values.
export function fullCsv(value: unknown) {
  const lines = ['path,kind,value'];
  const stack = [{path:'', value}];
  while (stack.length) {
    const {path, value: item} = stack.pop()!;
    const kind = item === null ? 'null' : Array.isArray(item) ? 'array' : typeof item;
    const container = isRow(item) || Array.isArray(item);
    lines.push([cell(path), kind, container ? '' : cell(item)].join(','));
    if (container) {
      const fields = Object.entries(item);
      for (let i = fields.length - 1; i >= 0; i--) {
        const [key, child] = fields[i];
        stack.push({path: path + pointer([key]), value: child});
      }
    }
  }
  return lines.join('\r\n');
}

export function chartFields({keys, rows}: ReadResult) {
  if (rows.length < 2) return [];
  return keys.filter(k => rows.every(row => {
    const v = row[k];
    return typeof v === 'number' ? Number.isFinite(v)
      : typeof v === 'string' && /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v) && Number.isFinite(Number(v));
  }));
}
