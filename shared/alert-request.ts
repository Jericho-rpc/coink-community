import type { AlertClause } from './types.ts';
import { requestedChartScopes } from './chart-request.ts';
import { alertConsistencyIssue } from './alert-consistency.ts';

export type AlertRequest = { kind: 'none' } | { kind: 'issue'; message: string } | { kind: 'draft'; conditions: AlertClause[] };
const alertWord = /预警|提醒|通知|\b(?:alerts?|notify|remind)\b/i;
const declined = /不要|不用|无需|不必|不需要|不想|不是|不(?:设置|设定|创建|新建|提醒|通知)|请勿|禁止|别|取消|删除|关闭|停止|没有(?:收到|触发|出现)?(?:提醒|通知|预警)|\b(?:do\s+not|don['’]t|never|no|cancel|delete|disable|stop)\b/i;
const explanatory = /如何|怎么|怎样|为什么|机制|区别|解释|分析|\b(?:how|why|explain|analy[sz]e)\b/i;
const imperative = /(?:设置|设定|创建|新建|新增|添加|开启|设个|设一个|帮我设|给我设).*?(?:预警|提醒|通知)|(?:提醒|通知)(?:我|一下|下|吧)|\b(?:set|create|add|enable)\b.*?\balerts?\b|\b(?:alert|notify|remind)\s+me\b/i;
const numberText = String.raw`[+-]?(?:\d[\d,]*(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?`;
const operatorText = String.raw`大于等于|小于等于|>=|<=|≥|≤|上破|下破|突破|跌破|上穿|下穿|高于|低于|大于|小于|超过|cross(?:es)?\s+(?:above|below)|above|below|>|<`;
const comparisons = new RegExp(String.raw`(RSI(?:\s*\(\s*\d+\s*\)|\s*\d+)?|(?:24\s*(?:h|小时)\s*)?(?:涨幅|涨跌幅|change)|价格|币价|price)?\s*(${operatorText})\s*[$¥]?\s*(${numberText})(\s*(?:%|USDT\b|USD\b|美元|美金))?`, 'gi');
const macdCross = /\b(?:MACD|DIF)\s*(金叉|死叉|(?:上穿|下穿)\s*(?:DEA|信号线)|cross(?:es)?\s+(?:above|below)\s+(?:DEA|signal(?:\s+line)?))/gi;
const volumeBreakout = /(?:收盘量|成交量|量能|\bvolume)\s*(?:大于|超过|>|above)\s*(?:前\s*3\s*根|previous\s*3\s*bars?)\s*(?:最大(?:成交)?量|最大值|max(?:imum)?(?:\s+volume)?)/gi;
const thresholdNumber = (text: string) => {
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)
    && !/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text)) return NaN;
  return Number(text.replaceAll(',', ''));
};

/** Parse a request into the existing confirmation form; never create a monitor here. */
export function requestedAlert(message: string): AlertRequest {
  const parts = message.normalize('NFKC').split(/[，。；;\n]|(?<!\d),(?!\d)|但是|\bbut\b/i).map(s => s.trim()).filter(Boolean);
  // A negated alert clause cannot donate its price or direction to a later request.
  const active = parts.filter(part => !(alertWord.test(part) && declined.test(part))
    && !/^(?:不要|不用|无需|不必|不需要|请勿|别)(?:分析|画图|画线|绘图|标注)[!！。.]?$/.test(part));
  const text = active.join('，');
  const commands = active.filter(part => alertWord.test(part) && !explanatory.test(part)
    && (imperative.test(part) || /(?:预警|提醒|通知|\balert)\s*[!！。.]?$/i.test(part) && new RegExp(`${operatorText}|金叉|死叉|成交量|收盘量|量能|volume`, 'i').test(part)));
  if (!commands.length) return { kind: 'none' };
  const issue = (message: string): AlertRequest => ({ kind: 'issue', message });
  const scopes = requestedChartScopes(text);
  if (scopes.symbols.length > 1 || scopes.intervals.length > 1) return issue('一条预警对应一个交易对和一个监控周期，请将不同品种或周期分开设置。');
  if (explanatory.test(text)) return issue('预警设置和行情分析请分开发送，避免漏掉其中一项要求。');
  if (/或|\bor\b|\|\|/i.test(text)) return issue('当前组合预警使用“且”（AND）；“或”（OR）条件请分别创建。');
  if (/趋势线|通道|支撑|阻力|\btrend\s*line\b/i.test(text)) return issue('趋势线预警需要图上两个锚点，请使用图表的“将最近趋势线设为预警”，或填写明确价格条件。');
  const found: { index: number; clause: AlertClause }[] = [];
  let remaining = text, error: string | undefined;
  remaining = remaining.replace(macdCross, (raw, cross: string, index: number) => {
    found.push({ index, clause: { condition: /死叉|下穿|below/i.test(cross) ? 'macd_cross_below' : 'macd_cross_above' } });
    return ' '.repeat(raw.length);
  });
  remaining = remaining.replace(volumeBreakout, (raw, index: number) => {
    found.push({ index, clause: { condition: 'volume_breakout' } });
    return ' '.repeat(raw.length);
  });
  remaining = remaining.replace(comparisons, (raw, subject: string | undefined, op: string, valueText: string, unit: string | undefined, index: number) => {
    const value = thresholdNumber(valueText), down = /下破|跌破|下穿|低于|小于|below|</i.test(op), crossing = /上破|下破|突破|跌破|上穿|下穿|cross/i.test(op);
    if (!Number.isFinite(value) || /^(?:[a-z\d.,]|万|亿|千)/i.test(remaining.slice(index + raw.length))) error = '请填写完整的数字阈值，千分位须按三位分组，不使用缩写单位。';
    else if (/等于|=|≥|≤/.test(op)) error = '当前表单的高于／低于为严格比较；请明确选择高于、低于或价格穿越条件。';
    else if (/^RSI/i.test(subject ?? '')) {
      const period = subject!.match(/\d+/)?.[0];
      if (period && Number(period) !== 14) error = '当前 RSI 预警采用 14 周期，请使用 RSI(14)。';
      else if (crossing) error = '当前 RSI 预警支持高于／低于条件，请按表单中的条件明确设置。';
      else if (value < 0 || value > 100 || unit?.trim() && unit.trim() !== '%') error = 'RSI 阈值须为 0–100。';
      else found.push({ index, clause: { condition: down ? 'rsi_below' : 'rsi_above', value } });
    } else if (/涨幅|涨跌幅|change/i.test(subject ?? '')) {
      if (!/24\s*(?:h|小时)/i.test(subject!)) error = '涨幅预警采用滚动 24 小时，请明确写出“24h 涨幅高于 …%”。';
      else if (down || crossing || unit?.trim() && unit.trim() !== '%') error = '当前 24h 涨幅预警支持“高于”百分比阈值。';
      else found.push({ index, clause: { condition: 'change_above', value } });
    } else if (value <= 0 || unit?.trim() === '%') error = '价格预警需要大于 0 的明确价格，不能使用百分比。';
    else found.push({ index, clause: { condition: crossing ? down ? 'cross_below' : 'cross_above' : down ? 'below' : 'above', value } });
    return ' '.repeat(raw.length);
  });
  if (error) return issue(error);
  // Do not silently drop an unparsed condition, period, delay or price suffix.
  remaining = remaining.replace(/\b(?:BTC|ETH|SOL|BNB|XRP|DOGE|AVAX|LINK|SUI|TON)(?:\s*[/\-]?\s*USDT)?\b/gi, '')
    .replace(/(?:一个|1个|一条|1条)/g, '')
    .replace(/(?<!\d)(?:1m|5m|15m|1h|4h|1d|(?:1|一|5|五|15|十五)分钟|(?:1|一|4|四)小时|1日|日线|日图|日级别|日周期)(?:图|周期|级别)?/gi, '');
  if (/\d|[%<>≥≤]|\b(?:RSI|MACD|DIF|DEA|EMA|SMA|ATR|VWAP|BOLL|KDJ|CCI|ADX|volume|change|close|closing|cross)\b|成交量|量能|涨幅|涨跌幅|收盘|连续|持续|分钟|小时|万|亿|千|金叉|死叉|突破|跌破|上穿|下穿|高于|低于|大于|小于/i.test(remaining)) {
    return issue('部分预警条件尚未识别，请写明价格高于／低于／穿越、RSI(14)、MACD 穿越信号线、24h 涨幅高于，或收盘量大于前 3 根最大值。');
  }
  const unparsed = remaining
    .replace(/并且|以及|同时|帮我|给我|麻烦|创建|新建|设置|设定|新增|添加|开启|设个|预警|提醒|通知|时候|一下|当前|价格|币价|条件|周期|一个|一条|请|我|吧|的|当|若|如果|则|就|时|后|在|且|并|和|个|条/g, '')
    .replace(/\b(?:please|set|create|add|enable|a|an|the|alerts?|me|notify|remind|when|if|then|once|and|for|on|at|price|one|only|after)\b/gi, '')
    .replace(/[\s\p{P}]/gu, '');
  if (unparsed) return issue('还有未识别的预警要求，请使用明确条件；定时、生效期限及其他附加限制请在支持这些功能后设置。');
  if (!found.length) return issue('请填写明确的预警条件和阈值，不会用当前价格代填。');
  if (found.length > 4) return issue('一条组合预警最多包含 4 个 AND 条件，请拆分设置。');
  if (found.length > 1 && !/且|并|同时|和|以及|\band\b|&&/i.test(text)) return issue('多个条件请用“且”（AND）连接，或分别创建预警。');
  const conditions = found.sort((a, b) => a.index - b.index).map(item => item.clause);
  const consistency = alertConsistencyIssue(conditions);
  return consistency ? issue(consistency) : { kind: 'draft', conditions };
}
