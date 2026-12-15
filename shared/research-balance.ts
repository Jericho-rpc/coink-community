import { z } from 'zod';
import type { Analysis } from './types.ts';
import { formatPrice } from './price-format.ts';
import { certaintyClaimIssues } from './certainty-claims.ts';

const text = z.string().trim().min(1).max(12000);
const item = z.object({id:text,kind:z.enum(['method','indicator','reference','timeframe','data']),detail:text,source:text,priority:z.number().int().min(1).max(4)}).strict();
export const evidenceBalanceSchema = z.object({
  schema:z.literal(1),rule:z.literal('frozen-evidence-balance-v1'),
  symbol:text,interval:text,method:text,source:text,isDemo:z.boolean(),price:z.number().positive(),
  snapshotId:z.string().nullable(),capturedAt:z.number().int().positive().nullable(),
  bias:z.enum(['bullish','bearish','neutral']),conclusion:text,
  supporting:z.array(item),opposing:z.array(item),strongestOppositionId:text.nullable(),
  missing:z.array(text),conflictHandling:text,whyThisInclination:text,
  uncertainty:z.literal('未校准方向概率，不能保证涨跌、收益或胜率。'),
}).strict();
export type EvidenceBalance=z.infer<typeof evidenceBalanceSchema>;
const ordered=(value:unknown):string=>Array.isArray(value)?'['+value.map(ordered).join(',')+']':value&&typeof value==='object'?'{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+ordered(v)).join(',')+'}':JSON.stringify(value)??'undefined';
const biasLabel=(bias:Analysis['bias'])=>bias==='bullish'?'规则偏多':bias==='bearish'?'规则偏空':'中性观察';

/** No preference, user stance, or model text changes this comparison. The order
 * is an explicit review convention, not a statistical strength or probability. */
export function createEvidenceBalance(a:Analysis):EvidenceBalance {
  const supporting:EvidenceBalance['supporting']=[],opposing:EvidenceBalance['opposing']=[],missing:string[]=[];
  const add=(side:'supporting'|'opposing',id:string,kind:z.infer<typeof item>['kind'],detail:string,source:string,priority:number)=>
    (side==='supporting'?supporting:opposing).push({id,kind,detail,source,priority});
  const directional=a.bias!=='neutral',up=a.bias==='bullish';
  for(const [index,detail]of a.evidence.entries()) add('supporting','M'+(index+1),'method',detail,'本流派本次冻结规则依据',4);
  if(!a.evidence.length)missing.push('本记录没有流派结论依据，不能补造支持理由。');
  const indicator=(id:string,label:string,value:number|null,sign:number)=>{
    if(value===null||!Number.isFinite(value)){missing.push(label+'未知。');return;}
    const side=directional&&sign!==0&&(sign>0)!==up?'opposing':'supporting';
    add(side,id,'indicator',label+'：'+formatPrice(value)+(sign===0?'，持平，不支持单向延续。':'，仅为同份已收盘样本的辅助观察，不是独立验证。'),'analysis.indicators；最近连续已收盘窗口',3);
  };
  const i=a.indicators;
  if(i.ema20!==null&&i.ema50!==null)indicator('EMA','EMA20−EMA50',i.ema20-i.ema50,Math.sign(i.ema20-i.ema50));
  else missing.push('EMA20/50样本不足或数值未知。');
  indicator('MACD','MACD柱',i.macdHistogram,i.macdHistogram===null?0:Math.sign(i.macdHistogram));
  if(directional&&i.rsi!==null&&(up&&i.rsi>=70||!up&&i.rsi<=30))add('opposing','RSI','indicator',`RSI14 ${formatPrice(i.rsi)}，达到本地${up?'70以上':'30以下'}观察区，限制追随当前倾向；不单独确认反转。`,'analysis.indicators.rsi',3);
  if(directional){
    const levels=(a.referenceLevels??[]).filter(s=>s.status==='confirmed'&&s.type==='horizontal'&&s.points.length===1&&s.kind===(up?'resistance':'support')&&(up?s.points[0].price>a.price:s.points[0].price<a.price))
      .sort((x,y)=>Math.abs(x.points[0].price-a.price)-Math.abs(y.points[0].price-a.price));
    if(levels[0]){const s=levels[0];add('opposing','R:'+s.id,'reference',`当前参考价${up?'上方通用阻力':'下方通用支撑'} ${formatPrice(s.points[0].price)}，限制单向外推；尚未观察采集之后是否突破或失守，不能当作反向确认。`,`${s.id}；锚点 ${s.points[0].time}；最早可观测 ${s.confirmedAt}`,2);}
    else missing.push(`未取得可核对的${up?'上方阻力':'下方支撑'}；没有参考位不表示前方无阻力或下方无支撑。`);
  }
  for(const task of a.taskResults??[]){
    const c=task.comparison;if(!c)continue;
    if(c.comparison==='unavailable'||c.alignment.status!=='aligned'){missing.push('周期比较未建立同源共同截止：'+c.comparisonReason);continue;}
    const directions=new Set(c.rows.flatMap(row=>row.status==='available'&&row.trend!=='mixed'?[row.trend]:[]));
    if(directions.has('bullish')&&directions.has('bearish'))add('opposing','TF:CONFLICT','timeframe','已采集周期同时存在偏多与偏空排列，不能合并成一致方向；即使主流派保持中性，也必须保留这项冲突。',`${c.symbol}；共同截止 ${c.alignment.commonAt}；${c.rows.filter(row=>row.status==='available').map(row=>row.interval).join('/')}`,1);
    for(const row of c.rows){
      if(row.status==='unavailable'){missing.push(row.interval+'周期不可用：'+row.error);continue;}
      if(row.interval===a.interval)continue;
      const against=directional&&row.trend!=='mixed'&&(row.trend==='bullish')!==up;
      add(against?'opposing':'supporting','TF:'+row.interval,'timeframe',`${row.interval} 已收盘均线规则为${row.trend==='bullish'?'偏多':row.trend==='bearish'?'偏空':'混合'}，收盘 ${formatPrice(row.price)}、EMA20 ${formatPrice(row.ema20)}、EMA50 ${formatPrice(row.ema50)}；周期差异不等于当前流派结论被验证。`,`${row.source}；共同截止 ${row.asOf}；本周期收盘 ${row.closedAt}`,1);
    }
  }
  const o=a.observation;
  if(!o)missing.push('本记录没有结构化采样质量，不能证明样本完整。');
  if(o?.gaps.length)add('opposing','DATA:GAPS','data',`原窗口有 ${o.gaps.reduce((sum,g)=>sum+g.missingBars,0)} 根采样缺口，只使用缺口后连续段；不能把窗口当成完整走势。`,'analysis.observation.gaps',1);
  if(o&&o.closed.bars<50)add('opposing','DATA:SHORT','data',`连续已收盘样本仅 ${o.closed.bars} 根，未满足完整结构分析的50根最低样本。`,'analysis.observation.closed',1);
  if(o?.volume.status==='missing')add('opposing','DATA:VOLUME','data','成交量有缺失，量价与VWAP依据不能完整核对。','analysis.observation.volume',1);
  if(a.isDemo)add('opposing','DATA:DEMO','data','本次为演示行情，不能据此形成当前真实市场的方向判断。','analysis.isDemo',1);
  if(o&&!o.reference.closed)missing.push('快照末根尚未收盘，不是收盘确认。');
  if(!a.taskResults?.some(t=>t.comparison))missing.push('本轮未采集其他周期，不推断高周期一致或冲突。');
  opposing.sort((x,y)=>x.priority-y.priority||x.id.localeCompare(y.id));
  const strongest=opposing[0];
  return {
    schema:1,rule:'frozen-evidence-balance-v1',symbol:a.symbol,interval:a.interval,method:a.method,source:a.dataSource,isDemo:a.isDemo,price:a.price,
    snapshotId:a.chart?.snapshotId??a.scenarioContext?.snapshotId??null,capturedAt:a.observation?.capturedAt??a.context?.evaluatedAt??null,
    bias:a.bias,conclusion:a.summary,supporting,opposing,strongestOppositionId:strongest?.id??null,missing,
    conflictHandling:strongest?`优先核对 ${strongest.id}。本地对照先看数据完整性与周期冲突，再看邻近反向参考位，最后看辅助指标；同级按证据编号稳定排列。这个顺序不代表统计强度，也不把缺失资料当成相反趋势。当前结论只在原样本与流派规则内保留，不能由同向证据数量抵消该限制。`:'本轮已采集项目未检出明确反向证据；未采集或未知项目不等于没有反证，不补造对立观点或保证方向。',
    whyThisInclination:`${biasLabel(a.bias)}来自原流派规则与上列原始依据，用户立场及假设交易方向不参与计算；此处不重新投票改变原bias。${directional?'保留的是有限规则倾向，不确认入场或未来结果。':'保持中性，不强行选择上涨或下跌。'}`,
    uncertainty:'未校准方向概率，不能保证涨跌、收益或胜率。'
  };
}
export function evidenceBalanceIssue(a:Analysis):string|undefined {
  if(a.evidenceBalance===undefined)return;
  const parsed=evidenceBalanceSchema.safeParse(a.evidenceBalance);
  try {if(parsed.success&&ordered(parsed.data)===ordered(createEvidenceBalance(a)))return;}
  catch { /* Malformed response inputs are not frozen evidence. */ }
  return '证据对照与本记录冻结依据不一致';
}
export function evidenceBalanceMarkdown(b:EvidenceBalance):string {
  const show=(row:EvidenceBalance['supporting'][number])=>`- [${row.id}] ${row.detail}\n  依据：${row.source}`;
  const strongest=b.opposing.find(row=>row.id===b.strongestOppositionId);
  return `### 主结论与反证\n${b.conclusion}\n\n${b.uncertainty}\n\n**支持当前观察的依据**\n${b.supporting.length?b.supporting.map(show).join('\n'):'未取得支持依据。'}\n\n**最强反证或限制**\n${strongest?show(strongest):'本轮已采集项目未检出明确反向证据，不代表反证不存在。'}\n${b.opposing.filter(row=>row!==strongest).map(show).join('\n')}\n\n**冲突如何处理**\n${b.conflictHandling}\n\n**为何当前保留这一倾向**\n${b.whyThisInclination}\n\n**尚缺什么**\n${b.missing.length?b.missing.map(detail=>'- '+detail).join('\n'):'以上仅限本次已采集资料。'}`;
}
export const reportArgumentSchema=z.object({
  bias:z.enum(['bullish','bearish','neutral']),supportingIds:z.array(text).min(1).max(30),opposingIds:z.array(text).max(30),
  strongestOpposingId:text.nullable(),supportReason:text,oppositionReason:text,conflictHandling:text,whyThisInclination:text,
}).strict();
export type ReportArgument=z.infer<typeof reportArgumentSchema>;
export function reportArgumentIssue(argument:ReportArgument,evidence:{id:string;detail:string}[],required=false):string|undefined {
  if(!argument)return required?'新报告缺少支持、反对与冲突处理':undefined;
  const parsed=reportArgumentSchema.safeParse(argument);if(!parsed.success)return '报告证据对照格式不完整';
  const a=parsed.data,ids=new Set(evidence.map(row=>row.id));
  if(!a.opposingIds.length&&!/未|未知|缺|不足|没有.{0,8}(?:取得|提供|采集)|资料|范围|边界/.test(a.oppositionReason))return '未取得反向证据时必须说明未知或资料边界';
  if([...a.supportingIds,...a.opposingIds].some(id=>!ids.has(id))||new Set(a.supportingIds).size!==a.supportingIds.length||new Set(a.opposingIds).size!==a.opposingIds.length
    ||(a.opposingIds.length? !a.strongestOpposingId||!a.opposingIds.includes(a.strongestOpposingId):a.strongestOpposingId!==null))return '报告反证编号与本次资料不一致';
  // These labels are emitted by the server's existing timeframeEvidence, never
  // inferred from user focus or arbitrary news text.
  if(a.bias!=='neutral')for(const row of evidence){const trend=/；规则排列：(bullish|bearish|mixed)。/.exec(row.detail)?.[1];if(trend&&trend!=='mixed'&&(trend==='bullish')!==(a.bias==='bullish')&&!a.opposingIds.includes(row.id))return '报告遗漏本次方向相反的周期证据';}
  // Numeric statistics need the report kind and cited source records. The
  // factual-claim validator handles calibrated claims versus manual history.
  if(certaintyClaimIssues(Object.values(a).join('\n')).length)return '报告证据对照包含未经支持的确定性';
}
export function reportArgumentMarkdown(a:ReportArgument|undefined):string {
  if(!a)return '';
  return `## 支持与最强反证\n\n支持：${a.supportReason} ${a.supportingIds.map(id=>'['+id+']').join(' ')}\n\n最强反证或资料限制：${a.oppositionReason} ${a.strongestOpposingId?'['+a.strongestOpposingId+']':'（未引用反向证据，不能据此断言没有反证）'}\n\n其他反对依据：${a.opposingIds.map(id=>'['+id+']').join(' ')||'本次未列出'}\n\n冲突处理：${a.conflictHandling}\n\n当前倾向理由：${a.whyThisInclination}`;
}
