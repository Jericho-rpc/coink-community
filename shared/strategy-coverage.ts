/** A syntax coverage receipt, not a claim that arbitrary prose was understood. */
export type StrategyClauseCoverage = { index: number; start: number; end: number; text: string; recognized: string[]; remainder: string; truncated: boolean };
const ma = String.raw`(?:\b(?:EMA|SMA|MA)\s*\(?\s*\d+\s*\)?|(?<!\d)\d+\s*(?:日|根|周期)?均线)`;
const comparison = String.raw`(?:上穿|下穿|向上突破|向下突破|跌破|高于|大于|低于|小于|上方|下方|站上|cross(?:es)?\s+(?:above|over|below)|above|below|[<>])`;
const patterns = [
 new RegExp(ma+String.raw`\s*`+comparison+String.raw`\s*`+ma,'gi'),
 new RegExp(String.raw`(?:收盘价?|价格)?\s*`+comparison+String.raw`\s*`+ma,'gi'),
 /RSI\s*(?:\(\s*\d+\s*\)|\d+)?\s*(?:高于|大于|低于|小于|above|below|[<>])\s*\d+(?:\.\d+)?/gi,
 /(?:突破|break(?:s)?\s+above)\s*(?:过去|此前|前|previous)?\s*\d+\s*(?:根|日|周期|bars?)?\s*(?:新高|最高|高点|high)/gi,
 /(?:跌破|break(?:s)?\s+below)\s*(?:过去|此前|前|previous)?\s*\d+\s*(?:根|日|周期|bars?)?\s*(?:新低|最低|低点|low)/gi,
 /(?:成交量|volume)\s*(?:至少达到|达到|超过|大于|高于|above|>)\s*(?:此前|过去|前|previous)?\s*\d+\s*(?:根|日|周期|bars?)\s*(?:均量|平均量|平均成交量|均值|average\s*volume)\s*(?:的)?\s*\d+(?:\.\d+)?\s*(?:倍|x)/gi,
 /(?:止损|stop\s*loss)\s*[:：]?\s*\d+(?:\.\d+)?\s*%/gi,
 /(?:止盈|take\s*profit)\s*[:：]?\s*\d+(?:\.\d+)?\s*%/gi,
 /(?:最长持仓|最多持有|持仓|持有|max\s*hold)\s*\d+\s*(?:根|周期|bars?)/gi,
 /做多|做空|多头|空头|买入|卖空|\blong\b|\bshort\b|\bbuy\b/gi,
];
export function strategyTextCoverage(text:string){
 const clauses:StrategyClauseCoverage[]=[];
 for(const match of text.matchAll(/[^\n。；;,，]+/g)){
  const original=match[0],start=match.index!,recognized:string[]=[];let remainder=original;
  for(const pattern of patterns)remainder=remainder.replace(pattern,part=>{recognized.push(part.trim());return ' ';});
  // Only grammar scaffolding is ignorable. Restrictive words such as "only",
  // weekdays, price returns, timeframes and unknown qualifiers remain visible.
  remainder=remainder.replace(/入场|开仓|进场|平仓|离场|退出|\bentry\b|\benter\b|\bexit\b|并且|而且|或者|以及|且|或|\band\b|\bor\b/gi,' ')
   .replace(/^[\s:：]*(?:当|若|如果)\s*/,'').replace(/\s*(?:时|则)\s*$/,'').replace(/[\s:：]/g,'').trim();
  if(!original.trim())continue;
  clauses.push({index:clauses.length+1,start,end:start+original.length,text:original.trim().slice(0,500),recognized:recognized.slice(0,24).map(t=>t.slice(0,120)),remainder:remainder.slice(0,500),truncated:original.trim().length>500||remainder.length>500});
 }
 return {version:'clause-coverage-v1' as const,chars:text.length,total:clauses.length,clauses:clauses.slice(0,160),omitted:Math.max(0,clauses.length-160),uncovered:clauses.filter(c=>c.remainder).map(c=>({index:c.index,remainder:c.remainder,text:c.text}))};
}
export const STRATEGY_CAPABILITIES = [
 ['价格与均线','收盘高于、低于、上穿、下穿 SMA / EMA；周期2至500根'],
 ['两条均线','保持书写顺序比较两条SMA / EMA；同侧或交叉，周期2至500根'],
 ['RSI','RSI周期2至500，严格高于或低于0至100的阈值'],
 ['区间突破','收盘严格越过此前2至500根高点或低点，窗口排除本根'],
 ['成交量','本根成交量达到或严格超过此前2至500根均量的1至100倍；规则中分别保留比较方式'],
 ['组合与风控','单一多空方向；入场AND、离场OR；止损(0,50]%、止盈(0,200]%、最长持仓1至1000根'],
 ['尚不支持','任意脚本、跨周期组合、星期或时段、涨幅过滤、含等号/否定、其他指标与未列出的结构条件'],
] as const;
