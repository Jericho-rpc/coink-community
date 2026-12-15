import {z} from 'zod';
import type {Analysis,ChatMessage} from './types.ts';
import {nextCandleTime} from './market-intervals.ts';
const text=z.string(),time=z.number().finite().positive(),count=z.number().int().nonnegative();
const stamp=z.object({symbol:text,interval:text,method:text,bias:z.enum(['bullish','bearish','neutral']),summary:text,price:z.number().positive(),source:text,isDemo:z.boolean(),snapshotId:text.nullable(),capturedAt:time.nullable(),runId:text.nullable()}).strict();
export const analysisEvolutionSchema=z.object({schema:z.literal(1),rule:z.enum(['same-session-frozen-diff-v1','snapshot-facts-v2']),status:z.enum(['first','history-excluded','not-comparable','compared']),current:stamp,
  previous:stamp.extend({messageId:text,savedAt:time}).nullable(),
  bars:z.object({available:z.boolean(),added:z.array(time),removed:z.array(time),revised:z.array(time),newlyClosed:z.array(time)}).strict(),
  structures:z.object({available:z.boolean(),added:z.array(text),missing:z.array(text),changed:z.array(text)}).strict(),
  sourceChanged:z.boolean(),preferencesChanged:z.boolean(),changedPreferenceFields:z.array(text),
  directionChanged:z.boolean(),explanation:text,limitations:z.array(text),
}).strict();
export type AnalysisEvolution=z.infer<typeof analysisEvolutionSchema>;
export const ordered=(value:unknown):string=>Array.isArray(value)?'['+value.map(ordered).join(',')+']':value&&typeof value==='object'?'{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+ordered(v)).join(',')+'}':JSON.stringify(value)??'undefined';
const projection=(a:Analysis)=>({symbol:a.symbol,interval:a.interval,method:a.method,bias:a.bias,summary:a.summary,price:a.price,source:a.dataSource,isDemo:a.isDemo,snapshotId:a.chart?.snapshotId??null,capturedAt:a.chart?.snapshot.capturedAt??a.observation?.capturedAt??null,runId:a.chart?.runId??null});
const fullAnalysis=(m:ChatMessage)=>m.role==='assistant'&&m.analysis&&m.analysis.requestScope?.purpose!=='drawing'&&m.analysis.requestScope?.purpose!=='saved-chart'&&!m.analysis.chart?.editedFromRunId&&!m.analysis.chart?.explainedFromRunId&&!m.analysis.chart?.restoredFromRunId&&!m.analysis.chart?.undoneRunId;
const preferenceFields=(a:Analysis)=>({confirmed:a.context?.researchMemory?.preferencesConfirmed??false,preferences:a.context?.researchMemory?.preferences??null,account:a.context?.account??null});
const marketIdentity=(a:Analysis)=>({source:a.dataSource,isDemo:a.isDemo,market:a.chart?.snapshot.market??null});
const catalog=(a:Analysis)=>new Map([...(a.detectedStructures??[]),...(a.referenceLevels??[]),...(a.chart?.structures??[])].map(s=>[s.id,s]));
export function createAnalysisEvolution(current:Analysis,messages:readonly ChatMessage[],historyAllowed=true,rule:AnalysisEvolution['rule']='snapshot-facts-v2'):AnalysisEvolution {
  const previousMessage=historyAllowed?[...messages].reverse().find(fullAnalysis):undefined,previous=previousMessage?.analysis;
  const comparable=previous&&previous.symbol===current.symbol&&previous.interval===current.interval&&previous.method===current.method;
  const result:AnalysisEvolution={schema:1,rule,status:!historyAllowed?'history-excluded':!previous?'first':!comparable?'not-comparable':'compared',current:projection(current),previous:previous&&previousMessage?{...projection(previous),messageId:previousMessage.id,savedAt:previousMessage.createdAt}:null,
    bars:{available:false,added:[],removed:[],revised:[],newlyClosed:[]},structures:{available:false,added:[],missing:[],changed:[]},sourceChanged:false,preferencesChanged:false,changedPreferenceFields:[],directionChanged:false,explanation:'',limitations:['差异说明只对照两次保存的冻结资料，不是连续监控，也不能证明变化与未来行情的因果关系。','结构未在新目录出现只说明本次未匹配，不能自动认定结构失效。']};
  if(!comparable){result.explanation=!historyAllowed?'本轮排除了历史或已保存个人资料，未读取上次分析作对照。':!previous?'本会话尚无可比较的上次完整市场分析。':'上次分析的交易对、周期或方法不同，保留两次结论但不把它们作同口径方向变化。';return result;}
  const before=previous.chart?.snapshot.candles,after=current.chart?.snapshot.candles;
  if(before&&after){const old=new Map(before.map(c=>[c.time,c])),now=new Map(after.map(c=>[c.time,c]));result.bars={available:true,added:after.filter(c=>!old.has(c.time)).map(c=>c.time),removed:before.filter(c=>!now.has(c.time)).map(c=>c.time),revised:after.filter(c=>old.has(c.time)&&ordered(c)!==ordered(old.get(c.time))).map(c=>c.time),newlyClosed:after.filter(c=>nextCandleTime(c.time,current.interval)<=current.chart!.snapshot.capturedAt&&(!old.has(c.time)||nextCandleTime(c.time,previous.interval)>previous.chart!.snapshot.capturedAt)).map(c=>c.time)};}
  else result.limitations.push('至少一份记录缺少原始K线副本，新增、修订和收盘变化无法逐根核对。');
  const old=catalog(previous),now=catalog(current);
  result.structures={available:Boolean(previous.chart?.structures&&current.chart?.structures),added:[...now.keys()].filter(id=>!old.has(id)),missing:[...old.keys()].filter(id=>!now.has(id)),changed:[...now.keys()].filter(id=>old.has(id)&&ordered(old.get(id))!==ordered(now.get(id)))};
  result.sourceChanged=ordered(marketIdentity(previous))!==ordered(marketIdentity(current));
  const oldPreferences=preferenceFields(previous),newPreferences=preferenceFields(current);
  result.changedPreferenceFields=Object.keys(newPreferences).filter(key=>ordered(oldPreferences[key as keyof typeof oldPreferences])!==ordered(newPreferences[key as keyof typeof newPreferences]));
  result.preferencesChanged=result.changedPreferenceFields.length>0;
  const changes=[result.bars.available?`K线新纳入${result.bars.added.length}根、移出${result.bars.removed.length}根、同时间修订${result.bars.revised.length}根、新收盘${result.bars.newlyClosed.length}根`:'K线变化未知',`结构新增${result.structures.added.length}项、未匹配${result.structures.missing.length}项、同编号变化${result.structures.changed.length}项`,result.sourceChanged?'来源或市场身份变化':'来源与市场身份未变',result.preferencesChanged?'授权偏好或预算范围变化':'授权偏好与预算范围未变'];
  if(rule==='same-session-frozen-diff-v1'){
    // Reconstruct the original record only when validating an older archive.
    result.directionChanged=previous.bias!==current.bias;
    const label=(bias:Analysis['bias'])=>bias==='bullish'?'规则偏多':bias==='bearish'?'规则偏空':'中性观察';
    const substantive=result.bars.added.length||result.bars.removed.length||result.bars.revised.length||result.bars.newlyClosed.length||result.structures.added.length||result.structures.missing.length||result.structures.changed.length||result.sourceChanged||result.preferencesChanged;
    result.explanation=`上次${label(previous.bias)}，本次${label(current.bias)}。${changes.join('；')}。${result.directionChanged?substantive?'方向差异对应以上资料与规则结果变化，请对照两次原始依据；偏好变化只影响研究范围或风控，不能独立证明方向。':'未检出足以解释方向变化的已保存资料差异，需复核规则结果，不能把这次翻转当成已验证的新观点。':'当前规则方向未变，新增资料不等于方向已经确认。'}`;
  }else result.explanation=changes.join('；')+'。仅比较冻结的价格与结构，不推定观点发生变化。';
  return result;
}
export function analysisEvolutionIssue(a:Analysis,messages?:readonly ChatMessage[]):string|undefined {
  if(a.evolution===undefined)return;
  try{const p=analysisEvolutionSchema.safeParse(a.evolution);if(!p.success||ordered(p.data.current)!==ordered(projection(a)))return '分析变化记录与当前快照不一致';
    const scope=a.scopedInstructions;if(!scope)return '分析变化记录缺少本轮历史使用范围';
    const historyAllowed=!scope.historyExcluded&&scope.sessionStatus!=='excluded'&&(!a.memoryLineage||!a.historyContext||a.historyContext.scope==='recent-history');
    if((p.data.status==='history-excluded')===historyAllowed)return '分析变化记录与本轮历史使用范围不一致';
    if(messages&&ordered(p.data)!==ordered(createAnalysisEvolution(a,messages,historyAllowed,p.data.rule)))return '分析变化记录与上次保存结果不一致';
  }catch{return '分析变化记录不能核对';}
}
export function analysisEvolutionMarkdown(e:AnalysisEvolution):string {
  return `### 与上次分析相比\n${e.explanation}\n\n${e.previous?`上次：${e.previous.summary}\n上次保存 ${new Date(e.previous.savedAt*1000).toISOString()}；快照 ${e.previous.capturedAt?new Date(e.previous.capturedAt*1000).toISOString():'未知'}；记录 ${e.previous.messageId}。\n\n`:''}本次：${e.current.summary}\n本次快照 ${e.current.capturedAt?new Date(e.current.capturedAt*1000).toISOString():'未知'}。\n\n${e.limitations.join('\n')}`;
}
