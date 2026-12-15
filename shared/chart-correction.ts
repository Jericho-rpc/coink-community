import {z} from 'zod';
import {ordered} from './analysis-evolution.ts';
import {scenarioContextSchema,conditionalScenarioSchema} from './analysis-scenarios.ts';
import {analysisTradeSchema} from './plan-record.ts';
import {executionPolicySchema} from './preferences.ts';
import {continuousClosedCandles} from './market-observation.ts';
import {nextCandleTime} from './market-intervals.ts';
import {normalizeMethod} from './analysis-method.ts';
import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex,utf8ToBytes} from '@noble/hashes/utils.js';
import type {Analysis} from './types.ts';

const unquoted=(value:string)=>value.normalize('NFKC').replace(/“[^”]*”|「[^」]*」|"[^"\n]*"|`[^`\n]*`/g,'');
/** A challenge to a saved anchor must never silently become fresh market research. */
export function isChartCorrectionRequest(message:string):boolean {
  const text=unquoted(message);
  if(/(?:只|仅)(?:讲|谈|做|要|解释)?(?:概念|教学|科普)|\b(?:concept\s+only|educational\s+only|explain\s+the\s+concept)\b/i.test(text))return false;
  return text.split(/[，,。；;！？!?\n]/).some(clause=>{
    if(/(?:不要|不用|无需|不必|别|禁止|请勿).{0,5}(?:纠错|纠正|修正|更正)|\b(?:do\s+not|don['’]t|never)\s+(?:correct|fix)\b/i.test(clause))return false;
    return /纠错/.test(clause)||/(?:拐点|锚点|端点|趋势线|这条线|原图|图形|交易计划|原(?:来)?(?:计划|结论|情景)|ai:|(?:这|那|该)(?:个)?点)/i.test(clause)
      && /选错|画错|不对|错误|纠正|修正|更正|\b(?:wrong|incorrect|correct|fix)\b/i.test(clause);
  });
}

export function readChartCorrection(message:string) {
  const text=unquoted(message),ids=[...new Set(text.match(/ai:[a-z0-9_-]+/gi)??[])];
  const match=text.match(/第\s*([一二1-9]|\d{2})\s*(?:个)?\s*(?:锚点|端点|拐点)/);
  if([...text.matchAll(/第\s*([一二1-9]|\d{2})\s*(?:个)?\s*(?:锚点|端点|拐点)/g)].length>1)return {issue:'一次纠错请只指定一个端点，避免将多项修改混为一次核对。'};
  const anchorIndex=match?({'一':0,'二':1}[match[1]]??Number(match[1])-1):undefined;
  const stamps=[...text.matchAll(/(?:时间戳|timestamp)\s*[:：=]?\s*(\d{10,11})(?!\d)/gi)].map(match=>Number(match[1]));
  for(const match of text.matchAll(/(?:UTC\s*)?(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(?:Z|\s*UTC)?/gi)){
    if(/^[+-]\d{2}:?\d{2}/.test(text.slice(match.index!+match[0].length))||!/^UTC\s|Z$|UTC$/i.test(match[0]))return {issue:'请将正确锚点时刻明确转换为UTC（标注UTC或Z），或提供10位时间戳；未猜测本地时区。'};
    const iso=match[1]+'T'+match[2]+(match[2].length===5?':00':'')+'Z',time=Date.parse(iso)/1000;
    if(!Number.isFinite(time)||new Date(time*1000).toISOString().slice(0,19)!==iso.slice(0,19))return {issue:'纠错时间无效；请给出原快照内的UTC开盘时刻或10位时间戳。'};
    stamps.push(time);
  }
  const times=[...new Set(stamps)];
  const candidateIds=[...new Set([...text.matchAll(/候选(?:结构)?\s*[:：=]?\s*([a-f0-9]{18})(?![a-f0-9])/gi)].map(match=>match[1]))],candidate=candidateIds[0];
  if(candidateIds.length>1)return {issue:'一次纠错请只指定一个候选结构。'};
  if(/(?:预算|余额|风险比例|风险百分比|风险率|入场价?|止损价?|止盈价?|杠杆|仓位|数量)\s*(?:改成|改为|设为|设置为|=|：|:)?\s*\d/i.test(text))return {issue:'纠错沿用原记录的预算、风险及计划假设；如需设置新条件，请在核对纠错结果后另做计划。'};
  if(/删除|删掉|隐藏|显示|移动|\b(?:delete|hide|show|move)\b/i.test(text))return {issue:'纠错与删除、显隐、移动操作请分开发送，避免部分修改。'};
  if(ids.length!==1)return {issue:'请指定一个原图AI图形ID，并给出第几个锚点及正确的UTC时刻；也可指定下列原快照候选结构。'};
  if(times.length>1)return {issue:'一次纠错只核对一个锚点时刻，请将多个锚点的修改分开发送。',targetId:ids[0]};
  if(times.length&&anchorIndex===undefined)return {issue:'请说明要纠正第1个还是第2个锚点；尚未修改原图。',targetId:ids[0]};
  if(anchorIndex!==undefined&&![0,1].includes(anchorIndex))return {issue:'当前纠错一次核对趋势线的第1或第2个端点。',targetId:ids[0]};
  if(!times.length&&!candidate&&!/重核|核对|重新计算|重算|恢复(?:原|正确)(?:始)?(?:锚点|拐点|端点)/.test(text))return {issue:'请提供正确锚点的UTC时刻或时间戳，或明确要求按原快照重核原结构。',targetId:ids[0]};
  return {targetId:ids[0],anchorIndex,replacementTime:times[0],candidateId:candidate};
}

const id=z.string().min(1).max(200),point=z.object({time:z.number().int().positive().max(1e11),price:z.number().finite().positive()}).strict();
const drawing=z.object({id,type:z.enum(['horizontal','trend','rectangle','arrow','text','path']),points:z.array(point).min(1).max(64),label:z.string(),color:z.string(),evidenceIds:z.array(id),originRunId:id,updatedRunId:id}).passthrough();
const conclusion=z.object({bias:z.enum(['bullish','bearish','neutral']),summary:z.string(),evidence:z.array(z.string()),support:z.array(z.number().finite()),resistance:z.array(z.number().finite())}).strict();
const policy=z.object({source:z.literal('user-confirmed-execution-policy'),policy:executionPolicySchema,status:z.enum(['within_limits','not_recommended']),riskBudgetUsdt:z.number().finite(),unitCostUsdt:z.number().finite(),unitRiskUsdt:z.number().finite(),targetNetRiskRewards:z.array(z.number().finite()),netRiskReward:z.number().finite(),breakEven:z.object({triggerR:z.number().finite(),triggerPrice:z.number().finite(),stopPrice:z.number().finite(),advisoryOnly:z.literal(true)}).strict().nullable(),checks:z.array(z.object({code:z.string(),label:z.string(),status:z.enum(['passed','failed','unknown']),detail:z.string()}).strict())}).strict();
const dependencies=z.object({conclusion,scenarios:z.array(conditionalScenarioSchema.extend({probability:z.number().optional()})),scenarioContext:scenarioContextSchema.nullable(),trade:analysisTradeSchema.nullable(),policy:policy.nullable()}).strict();
const candidate=z.object({id,label:z.string(),points:z.array(point).min(1).max(64),confirmedAt:z.number().int().positive(),explanation:z.string()}).strict();
export const chartCorrectionSchema=z.object({schema:z.literal(1),rule:z.literal('saved-snapshot-structure-recheck-v1'),requestId:id,
  sourceRunId:id,sourceRevision:z.number().int().positive(),snapshotId:id,status:z.enum(['accepted','rejected','unchanged']),reason:z.string().min(1),targetId:id.nullable(),
  anchorIndex:z.number().int().min(0).max(1).nullable(),replacementTime:z.number().int().positive().nullable(),candidateId:id.nullable(),candidates:z.array(candidate).max(48),
  beforeObject:drawing.nullable(),afterObject:drawing.nullable(),before:dependencies,after:dependencies,
  revalidation:z.array(z.object({part:z.enum(['geometry','conclusion','scenarios','plan']),status:z.enum(['changed','checked-unchanged','preserved-rejection','unavailable']),detail:z.string().min(1)}).strict()).length(4),
  affectedPlanIds:z.array(id),planNotice:z.string(),
}).strict();
export type ChartCorrection=z.infer<typeof chartCorrectionSchema>;
export const correctionProjection=(analysis:Pick<Analysis,'bias'|'summary'|'evidence'|'support'|'resistance'|'scenarios'|'scenarioContext'|'trade'|'policyEvaluation'>)=>({conclusion:{bias:analysis.bias,summary:analysis.summary,evidence:structuredClone(analysis.evidence),support:[...analysis.support],resistance:[...analysis.resistance]},scenarios:structuredClone(analysis.scenarios),scenarioContext:structuredClone(analysis.scenarioContext??null),trade:structuredClone(analysis.trade??null),policy:structuredClone(analysis.policyEvaluation??null)});
export function chartCorrectionIssue(analysis:Analysis,source?:Analysis):string|undefined {
  if(analysis.correction===undefined)return;
  const parsed=chartCorrectionSchema.safeParse(analysis.correction);if(!parsed.success)return '原图纠错回执格式不完整。';
  const r=parsed.data,c=analysis.chart;
  if(!c||r.requestId!==c.runId||r.sourceRunId!==c.editedFromRunId||r.sourceRevision>=c.revision||r.snapshotId!==c.snapshotId||ordered(r.after)!==ordered(correctionProjection(analysis)))return '纠错回执与保存的分析或版本不一致。';
  const after=r.targetId?c.objects.find(object=>object.id===r.targetId)??null:null;
  if(ordered(after)!==ordered(r.afterObject)||new Set(r.revalidation.map(check=>check.part)).size!==4)return '纠错回执与图形或依赖核对项不一致。';
  if(source){
    if(source.chart?.runId!==r.sourceRunId||source.chart.revision!==r.sourceRevision||source.chart.snapshotId!==r.snapshotId||ordered(correctionProjection(source))!==ordered(r.before)
      ||ordered(r.targetId?source.chart.objects.find(object=>object.id===r.targetId)??null:null)!==ordered(r.beforeObject))return '纠错回执的原始依据与历史记录不一致。';
    if(r.status==='rejected'&&ordered(c.objects)!==ordered(source.chart.objects))return '被拒绝的纠错不能更改原图对象或来源。';
    if(ordered(c.snapshot)!==ordered(source.chart.snapshot)||ordered(c.objects.filter(object=>object.id!==r.targetId))!==ordered(source.chart.objects.filter(object=>object.id!==r.targetId)))return '纠错不能替换原快照或改动其他对象。';
  }
  if(r.status==='rejected'){
    if(c.changes.length||ordered(r.before)!==ordered(r.after)||r.revalidation.some(check=>check.status!=='preserved-rejection')||r.affectedPlanIds.length)return '被拒绝的纠错不能改写结论、情景或计划前提。';
  }else {
    const selected=r.candidates.find(candidate=>candidate.id===r.candidateId);
    if(!selected||!after||ordered(after.points)!==ordered(selected.points)||after.structureId!==selected.id||r.beforeObject?.structureId!==selected.id)return '纠正后的图形没有绑定已核对的原快照原结构；不能把另一结构替换成原锚点纠错。';
    const structure=(source?.chart??c).structures?.find(candidate=>candidate.id===selected.id);
    if(!structure||structure.type!=='trend'||structure.status!=='confirmed'||!structure.basis||normalizeMethod(structure.basis.method)!==normalizeMethod(analysis.method)
      ||ordered({id:structure.id,label:structure.label,points:structure.points,confirmedAt:structure.confirmedAt,explanation:structure.explanation})!==ordered(selected)
      ||after.category!==structure.kind||after.evidenceSnapshot?.snapshotId!==c.snapshotId||after.evidenceSnapshot?.capturedAt!==c.snapshot.capturedAt)return '纠正图形的原始结构、流派或证据快照不一致。';
    const excluded=new Set(['id','kind','score','confirmedAt','color']),objectExcluded=new Set(['id','structureId','category','color','lineStyle','lineWidth','lineExtent','hidden','originRunId','updatedRunId','evidenceSnapshot']);
    const geometry=Object.fromEntries(Object.entries(structure).filter(([key])=>!excluded.has(key))),actual=Object.fromEntries(Object.entries(after).filter(([key])=>!objectExcluded.has(key)));
    if(ordered(geometry)!==ordered(actual))return '纠正后的对象未完整采用原快照结构依据。';
    // Independently read raw closed candles for the Dow controlled-anchor case;
    // changing every current response copy cannot turn a made-up point into a pivot.
    if(normalizeMethod(analysis.method)===normalizeMethod('道氏理论')&&structure.kind==='swing'){
      const bars=continuousClosedCandles({candles:c.snapshot.candles??[],interval:analysis.interval,updatedAt:c.snapshot.capturedAt});
      const valid=(['high','low'] as const).some(field=>{
        const turns=bars.flatMap((bar,index)=>index>=2&&index<bars.length-2&&[-2,-1,1,2].every(offset=>field==='high'?bar.high>bars[index+offset].high:bar.low<bars[index+offset].low)?[{index,point:{time:bar.time,price:bar[field]}}]:[]).slice(-2);
        if(turns.length!==2)return false;
        const points=turns.map(turn=>turn.point),side=field==='high'?'高':'低',expectedId=bytesToHex(sha256(utf8ToBytes(JSON.stringify(['dow-pivot-v1',analysis.symbol,analysis.interval,side,points])))).slice(0,18);
        return selected.id===expectedId&&ordered(points)===ordered(after.points)&&nextCandleTime(bars[turns[1].index+2].time,analysis.interval)===structure.confirmedAt
          &&structure.label===`道氏确认${side}点连接`&&ordered(structure.pointLabels)===ordered([`前一确认${side}点`,`最近确认${side}点`])&&ordered(structure.evidenceIds)===ordered(points.map((_,index)=>`structure:${expectedId}:${index}`));
      });
      if(!valid)return '道氏纠正端点、结构编号、高低侧或确认时间没有匹配原始已收盘K线的最近两个确认拐点。';
    }
    const changed=ordered(r.beforeObject?.points)!==ordered(after.points);
    if((r.status==='accepted')!==changed||r.status==='accepted'&&(after.updatedRunId!==c.runId||c.changes.length!==1))return '纠错接受状态与实际几何修改不一致。';
    if(r.status==='unchanged'&&(c.changes.length||ordered(r.beforeObject)!==ordered(r.afterObject)))return '无须修改的锚点不能改写对象或来源。';
    const checks={geometry:changed,conclusion:ordered(r.before.conclusion)!==ordered(r.after.conclusion),scenarios:ordered([r.before.scenarios,r.before.scenarioContext])!==ordered([r.after.scenarios,r.after.scenarioContext]),plan:ordered([r.before.trade,r.before.policy])!==ordered([r.after.trade,r.after.policy])};
    if(r.revalidation.some(check=>check.status!==(check.part==='plan'&&!r.after.trade?'unavailable':checks[check.part]?'changed':'checked-unchanged')))return '纠错依赖核对状态与改前改后结果不一致。';
  }
}

export function chartCorrectionMarkdown(r:ChartCorrection):string {
  const coordinates=(value:ChartCorrection['beforeObject'])=>value?value.points.map((p,i)=>`${i+1}：${new Date(p.time*1000).toISOString()} / ${p.price}`).join('；'):'未唯一选定';
  return ['### 原图纠错核对',`结果：${r.status==='accepted'?'接受并修改':r.status==='unchanged'?'已重核，锚点无须修改':'未接受，原图保留'}。${r.reason}`,
    `原版本：R${r.sourceRevision}，${r.sourceRunId}；本轮：${r.requestId}。沿用原快照 ${r.snapshotId}，未读取当前行情或调用模型。`,
    `图形：${r.targetId??'待指定'}。改前端点：${coordinates(r.beforeObject)}。改后端点：${coordinates(r.afterObject)}。`,
    ...r.revalidation.map(check=>`- ${{geometry:'图形',conclusion:'文字与方向',scenarios:'条件情景',plan:'计划前提'}[check.part]}：${check.detail}`),r.planNotice,
    ...(r.status==='rejected'&&r.candidates.length?['可核对的原快照候选：',...r.candidates.map(candidate=>`- 候选 ${candidate.id} ${candidate.label}：${candidate.points.map((p,i)=>`第${i+1}点 ${new Date(p.time*1000).toISOString()} / ${p.price}`).join('；')}。${candidate.explanation}`)]:[]),
  ].join('\n\n');
}
