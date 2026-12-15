import { z } from 'zod';
import { nextCandleTime, isCandleTimeAligned } from './market-intervals.ts';
import { formatPrice } from './price-format.ts';
import { splitMarketSymbol } from './market-symbol.ts';
import { forecastClaimIssues } from './forecast-claims.ts';
import type { Candle, MarketData } from './types.ts';
import type { ChartStructure } from './chart.ts';

const unix=z.number().int().positive().max(1e11),price=z.number().finite().positive();
const interval=z.enum(['1m','5m','15m','1h','4h','1d','1w','1M']);
const referenceSchema=z.object({id:z.string().min(1),kind:z.enum(['support','resistance']),price,
  anchor:z.object({time:unix,price}).strict(),observedAt:unix}).strict();
export const scenarioContextSchema=z.object({
  schema:z.literal(1),rule:z.literal('generic-reference-close-v1'),snapshotId:z.string().regex(/^[0-9a-f]{64}$/).optional(),
  symbol:z.string().min(1),interval,method:z.string().min(1),source:z.enum(['binance','okx','bybit','demo']),isDemo:z.boolean(),quote:z.string().min(1).nullable(),
  capturedAt:unix,snapshotPrice:price,priceBasis:z.literal('snapshot-last-close-may-be-open'),
  sample:z.object({firstOpenAt:unix,lastOpenAt:unix,lastCloseAt:unix,count:z.number().int().min(50),lastClose:price}).strict(),
  monitoring:z.literal('not-started'),references:z.object({support:referenceSchema.nullable(),resistance:referenceSchema.nullable()}).strict(),
}).strict();
const conditionRule=z.object({relation:z.enum(['above','below','inside-inclusive','outside-strict']),referenceIds:z.array(z.string().min(1)).min(1).max(2)}).strict();
export const scenarioObservationSchema=z.object({branch:z.enum(['up','down','wait']),state:z.literal('untracked'),
  trigger:conditionRule.nullable(),exit:conditionRule.nullable(),unavailableReason:z.string().nullable()}).strict();
export const conditionalScenarioSchema=z.object({label:z.string(),description:z.string(),observation:scenarioObservationSchema.optional()}).strict();
export type ScenarioContext=z.infer<typeof scenarioContextSchema>;
export type ConditionalScenario=z.infer<typeof conditionalScenarioSchema>;
type Reference=z.infer<typeof referenceSchema>;

/** Public reference definitions only. No later samples are inspected or monitored. */
export function referenceScenarios(context:ScenarioContext):ConditionalScenario[] {
  const {support:s,resistance:r}=context.references,unit=context.quote??'报价单位未知';
  const level=(v:Reference)=>`${formatPrice(v.price)} ${unit}`;
  const observation=(branch:'up'|'down'|'wait',trigger:z.infer<typeof conditionRule>|null,exit:z.infer<typeof conditionRule>|null,unavailableReason:string|null)=>({branch,state:'untracked' as const,trigger,exit,unavailableReason});
  const missingUp='缺少快照价上方可核对的通用阻力，不能给出向上观察阈值。',missingDown='缺少快照价下方可核对的通用支撑，不能给出向下观察阈值。',missingWait='缺少双侧通用参考位，不能界定双侧观察区间，也不补造盘整边界。';
  return [
    {label:'向上参考位观察',description:r?`采集之后完成的${context.interval} K线收盘严格高于通用阻力 ${level(r)}，才符合本分支的价格观察条件；等值或仅影线越过不计。此后若同周期收盘严格低于该价位，退出该观察分支并重新分析；等值不算反向退出。`:missingUp,
      observation:observation('up',r?{relation:'above',referenceIds:[r.id]}:null,r?{relation:'below',referenceIds:[r.id]}:null,r?null:missingUp)},
    {label:'向下参考位观察',description:s?`采集之后完成的${context.interval} K线收盘严格低于通用支撑 ${level(s)}，才符合本分支的价格观察条件；等值或仅影线越过不计。此后若同周期收盘严格高于该价位，退出该观察分支并重新分析；等值不算反向退出。`:missingDown,
      observation:observation('down',s?{relation:'below',referenceIds:[s.id]}:null,s?{relation:'above',referenceIds:[s.id]}:null,s?null:missingDown)},
    {label:'区间内继续观察',description:s&&r?`采集之后完成的${context.interval} K线收盘在通用参考 ${level(s)} — ${level(r)} 之间（含等值）时继续观察；严格收在区间外即退出本分支。该参考区间不确认盘整，也不确认其他方向或入场。`:missingWait,
      observation:observation('wait',s&&r?{relation:'inside-inclusive',referenceIds:[s.id,r.id]}:null,s&&r?{relation:'outside-strict',referenceIds:[s.id,r.id]}:null,s&&r?null:missingWait)},
  ];
}

export function closedScenarioBars(market:Pick<MarketData,'candles'|'interval'|'updatedAt'>):Candle[] {
  const bars=market.candles.filter(c=>nextCandleTime(c.time,market.interval)<=market.updatedAt);let start=0;
  for(let i=1;i<bars.length;i++)if(bars[i].time!==nextCandleTime(bars[i-1].time,market.interval))start=i;
  return bars.slice(start);
}
const projectedReference=(s:ChartStructure):Reference=>({id:s.id,kind:s.kind as Reference['kind'],price:s.points[0].price,anchor:{...s.points[0]},observedAt:s.confirmedAt});
export function createScenarioContext(market:MarketData,method:string,levels:readonly ChartStructure[],closed:readonly Candle[]):ScenarioContext {
  const latest=market.candles.at(-1)!,last=closed.at(-1)!;
  const valid=(s:ChartStructure)=>s.status==='confirmed'&&s.type==='horizontal'&&s.points.length===1&&Number.isFinite(s.points[0].price)&&s.points[0].price>0&&s.confirmedAt<=nextCandleTime(last.time,market.interval)
    &&closed.some(c=>c.time===s.points[0].time&&(s.kind==='support'?c.low:c.high)===s.points[0].price);
  const support=levels.filter(s=>s.kind==='support'&&s.points[0]?.price<latest.close&&valid(s)).sort((a,b)=>b.points[0].price-a.points[0].price)[0];
  const resistance=levels.filter(s=>s.kind==='resistance'&&s.points[0]?.price>latest.close&&valid(s)).sort((a,b)=>a.points[0].price-b.points[0].price)[0];
  return scenarioContextSchema.parse({schema:1,rule:'generic-reference-close-v1',symbol:market.symbol,interval:market.interval,method,source:market.source,isDemo:market.isDemo,quote:market.market?.quote??splitMarketSymbol(market.symbol)?.quote??null,
    capturedAt:market.updatedAt,snapshotPrice:latest.close,priceBasis:'snapshot-last-close-may-be-open',sample:{firstOpenAt:closed[0].time,lastOpenAt:last.time,lastCloseAt:nextCandleTime(last.time,market.interval),count:closed.length,lastClose:last.close},monitoring:'not-started',references:{support:support?projectedReference(support):null,resistance:resistance?projectedReference(resistance):null}});
}

const ordered=(value:unknown):string=>Array.isArray(value)?'['+value.map(ordered).join(',')+']':value&&typeof value==='object'?'{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+ordered(v)).join(',')+'}':JSON.stringify(value)??'undefined';
const candleSchema=z.object({time:unix,open:price,high:price,low:price,close:price,volume:z.number().finite().nonnegative()});
/** Consistency with saved public evidence, not authentication of the whole snapshot. */
export function scenarioContextIssue(analysis:unknown):string|undefined {
  if(!analysis||typeof analysis!=='object')return '情景分析对象缺失';
  const a=analysis as Record<string,any>,scenarios=Array.isArray(a.scenarios)?a.scenarios:[];
  if(a.scenarioContext===undefined)return scenarios.some(s=>s&&s.observation!==undefined)?'情景条件缺少冻结上下文':undefined;
  const parsed=scenarioContextSchema.safeParse(a.scenarioContext);if(!parsed.success)return '情景冻结上下文无效';const c=parsed.data;
  if(c.symbol!==a.symbol||c.interval!==a.interval||c.method!==a.method||c.source!==a.dataSource||c.isDemo!==a.isDemo||c.snapshotPrice!==a.price||c.isDemo!==(c.source==='demo')
    ||c.sample.lastCloseAt!==nextCandleTime(c.sample.lastOpenAt,c.interval)||c.sample.lastCloseAt>c.capturedAt||c.sample.firstOpenAt>c.sample.lastOpenAt)return '情景与市场、周期或截止不一致';
  if(scenarios.some(s=>s?.probability!==undefined)||ordered(scenarios)!==ordered(referenceScenarios(c)))return '情景条件或说明与冻结规则不一致';
  if(!Array.isArray(a.referenceLevels))return '缺少情景原参考位目录';
  for(const [kind,ref]of Object.entries(c.references) as ['support'|'resistance',Reference|null][]){
    if(!ref)continue;const actual=a.referenceLevels.find((s:any)=>s?.id===ref.id);
    if(ref.kind!==kind||ref.anchor.price!==ref.price||ref.observedAt>c.sample.lastCloseAt||!(kind==='support'?ref.price<c.snapshotPrice:ref.price>c.snapshotPrice)
      ||!actual||actual.kind!==kind||actual.status!=='confirmed'||actual.type!=='horizontal'||actual.points?.length!==1||ordered(projectedReference(actual))!==ordered(ref))return '情景参考位与原目录不一致';
  }
  const chart=a.chart;
  if(chart){
    const snap=chart.snapshot;
    if(!snap||c.snapshotId!==chart.snapshotId||c.symbol!==chart.symbol||c.interval!==chart.interval||c.source!==snap.source||c.isDemo!==snap.isDemo||c.capturedAt!==snap.capturedAt
      ||c.quote!==(snap.market?.quote??splitMarketSymbol(c.symbol)?.quote??null))return '情景与本记录图表快照不一致';
    if(snap.candles!==undefined){
      const series=z.array(candleSchema).min(1).safeParse(snap.candles);if(!series.success)return '情景原K线序列无效';const candles=series.data;
      if(candles.some((bar,i)=>!isCandleTimeAligned(bar.time,c.interval)||bar.high<Math.max(bar.open,bar.close)||bar.low>Math.min(bar.open,bar.close)||i>0&&bar.time<=candles[i-1].time))return '情景原K线顺序或价格无效';
      const closed=closedScenarioBars({candles,interval:c.interval,updatedAt:c.capturedAt}),last=closed.at(-1);
      if(!last||closed.length!==c.sample.count||closed[0].time!==c.sample.firstOpenAt||last.time!==c.sample.lastOpenAt||last.close!==c.sample.lastClose||candles.at(-1)!.close!==c.snapshotPrice)return '情景已收盘样本与原序列不一致';
      for(const ref of Object.values(c.references))if(ref&&!closed.some(bar=>bar.time===ref.anchor.time&&(ref.kind==='support'?bar.low:bar.high)===ref.price))return '情景参考锚点没有对应原K线';
      try {
        const expected=createScenarioContext({symbol:c.symbol,interval:c.interval,source:c.source,isDemo:c.isDemo,updatedAt:c.capturedAt,candles,market:snap.market} as MarketData,c.method,a.referenceLevels,closed);
        if(ordered({...expected,snapshotId:c.snapshotId})!==ordered(c))return '情景未使用原目录中最近可用的同侧参考位';
      } catch { return '情景原参考目录不能核对'; }
    }
  }
  return undefined;
}

/** Old records remain untouched; unsafe legacy prose is not fresh scenario evidence. */
export function conditionalScenarios(scenarios:readonly (ConditionalScenario&{probability?:number})[]):ConditionalScenario[] {
  return scenarios.map(({label,description,observation})=>forecastClaimIssues(label+'\n'+description).length
    ? {label:forecastClaimIssues(label).length?'历史情景（未核验）':label,description:'原情景说明含未经校准的数值预测，未作为本轮条件依据；原记录保留，不能复用为当前预测。'}
    : {label,description,...(observation?{observation:structuredClone(observation)}:{})});
}
export function legacyScenarioHistoryNotice(scenarios:readonly (ConditionalScenario&{probability?:number})[]=[]):string {
  return scenarios.some(s=>s.probability!==undefined||forecastClaimIssues(s.label+'\n'+s.description).length)
    ? '此历史回答含未经校准的情景百分比或数值预测，不是本轮证据，不得复用为当前概率、胜率或条件。原正文只供核对。' : '';
}
export const scenarioNotice='以下为条件情景，未进行发生概率校准，也不代表已触发交易。';
export const scenarioTrackingNotice='后续行情未跟踪，触发及退出状态均未检查；未设置有效期，不能据此认为现在仍有效。';
export const scenarioMethodNotice='仅使用冻结的通用参考位观察价格，不确认本流派突破、反转、结构失效或入场。';
export function scenarioConditionsMarkdown(analysis:{scenarios:readonly ConditionalScenario[];scenarioContext?:ScenarioContext;observation?:{closed:{bars:number}}}):string {
  if(analysis.observation&&analysis.observation.closed.bars<50)return '### 条件情景\n连续已收盘样本不足50根，本轮仅作局部行情观察，不生成结构情景或触发条件。';
  const c=analysis.scenarioContext;
  if(!c)return `### 条件情景\n${scenarioNotice}\n本记录缺少结构化条件与原截止，不自动重建或确认当前效力。\n\n${conditionalScenarios(analysis.scenarios).map(s=>`- **${s.label}**：${s.description}`).join('\n')}`;
  const scope=`${c.symbol} · ${c.interval} · ${c.method} · ${c.source}${c.isDemo?'（演示）':''} · 计价 ${c.quote??'未知'}。快照采集 ${new Date(c.capturedAt*1000).toISOString()}；连续已收盘截止 ${new Date(c.sample.lastCloseAt*1000).toISOString()}，${c.sample.count} 根。`;
  return `### 规则条件观察\n${scope}\n\n${scenarioNotice}${scenarioMethodNotice}\n\n${scenarioTrackingNotice}\n\n${referenceScenarios(c).map(s=>`- **${s.label}**：${s.description}`).join('\n')}\n\n${c.snapshotId?'条件对应本记录图表快照：`'+c.snapshotId+'`。':'本记录尚未关联图表快照标识。'}`;
}
