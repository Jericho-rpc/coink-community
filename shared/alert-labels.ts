export const ALERT_LABELS:Record<string,string>={above:'价格高于',below:'价格低于',cross_above:'价格向上穿越',cross_below:'价格向下穿越',rsi_above:'RSI 高于',rsi_below:'RSI 低于',change_above:'24h 涨幅大于 (%)',macd_cross_above:'MACD 上穿信号线',macd_cross_below:'MACD 下穿信号线',volume_breakout:'收盘量大于前 3 根最大值',trendline_cross_above:'价格上穿趋势线',trendline_cross_below:'价格下穿趋势线'};
export const needsValue=(condition:string)=>!['macd_cross_above','macd_cross_below','volume_breakout','trendline_cross_above','trendline_cross_below'].includes(condition);
const thresholdFormatter = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 21 });
// A threshold is a comparison boundary. Its label must preserve the stored number.
export const formatAlertValue = (value: number) => !Number.isFinite(value) ? '—'
  : value !== 0 && (Math.abs(value) < 1e-12 || Math.abs(value) >= 1e21) ? String(value) : thresholdFormatter.format(value);
export function formatAlertAnchor(point:{time:number;price:number}) {
  const date=new Date(point.time*1000);
  return `${Number.isFinite(date.getTime())&&point.time>0?date.toISOString().replace('T',' ').replace('Z',' UTC'):'时间待填写'} / ${formatAlertValue(point.price)}`;
}
export function alertSamplingDescription(condition:string,line?:LineGeometry):string {
  if(condition.startsWith('rsi_'))return 'RSI(14) 使用当前K线窗口，包含未收盘K线，会随行情变化；不是收盘确认。';
  if(condition.startsWith('macd_'))return 'MACD 12/26/9 只使用已收盘K线，比较主线与信号线之差；不累计之前的穿越事件。';
  if(condition==='volume_breakout')return '只使用已收盘K线；本根成交量严格大于前3根最大成交量，不含等于。';
  if(condition==='change_above')return '使用交易所滚动24小时涨跌幅，单位为百分比；统计不可用时暂停，不用K线样本涨幅代替。';
  if(condition.startsWith('trendline_'))return '使用所选交易所的公开现货报价，按报价时刻与趋势线比较，不是K线收盘确认。'+(line ? lineGeometryDescription(line,'infinite')+'。' : '按保存的几何类型和有效区间判断。')+'区间外不触发；首次有效样本及进入区间后的首个样本只建立基线。复制两个时间/价格锚点；之后编辑或删除原图线不会修改这条预警。';
  return '使用所选交易所的公开现货报价，不是K线收盘确认；高于/低于为严格比较，穿越须从另一侧达到或越过阈值。';
}
export function describeAlert(x:{conditions?:{condition:string;value?:number;trendline?:LineGeometry}[];condition?:string;value?:number;trendline?:LineGeometry}):string {
  const rows=x.conditions?.length?x.conditions:[{condition:x.condition??'',value:x.value,trendline:x.trendline}];
  return rows.map(c=>(ALERT_LABELS[c.condition]??c.condition)+(needsValue(c.condition)
    ? c.value===undefined||!Number.isFinite(c.value)?'（待填写）':' '+formatAlertValue(c.value) : c.condition.startsWith('trendline_')&&c.trendline?`（${formatAlertAnchor(c.trendline.start)} → ${formatAlertAnchor(c.trendline.end)}；${lineGeometryDescription(c.trendline,'infinite')}）`:'')).join(' 且 ');
}
import { lineGeometryDescription, type LineGeometry } from './line-geometry';
