import { requestedAlert, type AlertRequest } from './alert-request.ts';
import { readTradeRequest } from './trade-request.ts';
import { requestedChartScopes, requestedStructureKinds } from './chart-request.ts';
import { normalizeRequestLanguage } from './request-language.ts';
import type { AlertClause, Analysis, Interval } from './types.ts';
import type { MultiTimeframeReport } from './research.ts';
import { z } from 'zod';
import { alertConsistencyIssue } from './alert-consistency.ts';
import { timeframeReportSchema } from './timeframe-report.ts';
import { protectDrawingQuotes, readFreeDrawingRequest } from './free-drawing-request.ts';
import { orderedLinePoints } from './line-geometry.ts';

export type AnalysisTaskKind='drawing'|'comparison'|'risk'|'alert'|'unsupported'|'research';
export type AnalysisTask={id:string;kind:AnalysisTaskKind;request:string;issue?:string;intervals?:Interval[];alert?:AlertRequest};
export type AnalysisTaskPlan={tasks:AnalysisTask[];message:string;issue?:string};
export type AnalysisTaskResult={id:string;kind:AnalysisTaskKind;request:string;status:'completed'|'pending'|'unsupported';detail:string;drawingIds?:string[];comparison?:MultiTimeframeReport;alertDraft?:{conditions:AlertClause[]}};
const draftClause=z.object({condition:z.enum(['above','below','cross_above','cross_below','rsi_above','rsi_below','change_above','macd_cross_above','macd_cross_below','volume_breakout']),value:z.number().finite().optional()}).strict().refine(clause=>!['above','below','cross_above','cross_below','rsi_above','rsi_below','change_above'].includes(clause.condition)||clause.value!==undefined&&(clause.condition.startsWith('rsi_')?clause.value>=0&&clause.value<=100:clause.condition==='change_above'||clause.value>0));
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const validComparisonReport=(value:unknown)=>timeframeReportSchema.safeParse(value).success;
export const analysisTaskResultsSchema=z.array(z.object({
  id:z.string().regex(/^T\d+$/),kind:z.enum(['drawing','comparison','risk','alert','unsupported','research']),
  request:z.string().min(1).max(20000),status:z.enum(['completed','pending','unsupported']),detail:z.string().min(1),drawingIds:z.array(z.string()).optional(),
  comparison:z.custom<MultiTimeframeReport>(validComparisonReport).optional(),
  alertDraft:z.object({conditions:z.array(draftClause).min(1).max(4).refine(clauses=>!alertConsistencyIssue(clauses))}).strict().optional(),
}).strict()).min(2).max(12);
export function analysisTasksIssue(analysis:{taskResults?:unknown;symbol:string;chart?:{objects:{id:string;hidden?:boolean}[]};trade?:{calculation?:unknown}}):string|undefined {
  if(analysis.taskResults===undefined)return;
  const parsed=analysisTaskResultsSchema.safeParse(analysis.taskResults);
  if(!parsed.success)return '子任务结果不完整';
  for(const [i,task]of parsed.data.entries()){
    if(task.id!=='T'+(i+1)||task.kind==='unsupported'&&task.status!=='unsupported'||task.status==='unsupported'&&task.kind!=='unsupported'
      ||task.kind==='alert'&&task.status!=='pending'||task.alertDraft&&(task.kind!=='alert'||task.status!=='pending')
      ||task.kind==='risk'&&task.status==='completed'&&!analysis.trade?.calculation
      ||task.kind==='drawing'&&task.status==='completed'&&(!task.drawingIds||!task.drawingIds.length&&!/未找到|无.*结构|没有.*结构/.test(task.detail))
      ||task.drawingIds&&(task.kind!=='drawing'||new Set(task.drawingIds).size!==task.drawingIds.length||task.drawingIds.some(id=>!analysis.chart?.objects.some(o=>o.id===id&&!o.hidden)))
      ||task.comparison&&(task.kind!=='comparison'||task.comparison.symbol!==analysis.symbol)
      ||task.kind==='comparison'&&task.status==='completed'&&(!task.comparison||task.comparison.comparison==='unavailable'))return '子任务结果与实际记录不一致';
  }
}
const declined=/^(?:(?:请|本轮|本次|这次)\s*)*(?:不要|不用|无需|不必|不需要|别|禁止|取消|不(?:新增|添加|调用|使用|再)|\bdo\s+not\b|\bdon['’]t\b)/i;
const action='画|绘制|标注|标出|比较|对比|测算|测风险|计算|评估|添加|设置|创建|自动下单|实盘下单|买入|卖出|导出|发送|draw|compare|calculate|assess|add|set|create|execute|export|send';

/** Split only explicit action clauses. This is one request and at most one
 * model, with deterministic receipts from actual application results. */
export function planAnalysisTasks(input:string,current:{symbol:string;interval:string}):AnalysisTaskPlan|undefined {
  const protectedText=protectDrawingQuotes(input);
  const clauses=protectedText.masked.normalize('NFKC')
    .replace(new RegExp(`(?:并且|同时|然后|以及|并|且|\\band\\b|\\bthen\\b)\\s*(?=(?:请|帮我|给我)?(?:${action}))`,'gi'),'；')
    .split(/[，。；;！？!?\n]|,(?!\d{3}(?:\D|$))/).map(s=>s.trim()).filter(Boolean);
  const tasks:AnalysisTask[]=[],core:string[]=[];let risk:AnalysisTask|undefined;
  for(const clause of clauses){
    if(declined.test(clause)){core.push(clause);continue;}
    let kind:AnalysisTaskKind|undefined;
    if(/自动下单|实盘下单|自动交易|执行交易|\b(?:execute\s+(?:a\s+)?trade|place\s+(?:a\s+)?(?:real|live)\s+order)\b/i.test(clause))kind='unsupported';
    else if(/(?:发送|推送|发到).*(?:邮件|短信|微信|telegram|email|sms)|(?:导出|生成).*(?:视频|MP4)|\b(?:send.*(?:email|sms)|export.*(?:video|mp4))\b/i.test(clause))kind='unsupported';
    else if(/(?:添加|设置|创建|提醒我|通知我).*(?:提醒|预警|通知)|\b(?:add|set|create)\b.*\balerts?\b/i.test(clause))kind='alert';
    else if(/(?:比较|对比|多周期|跨周期)|\bcompare\b/i.test(clause)&&/周期|级别|\b(?:timeframes?|[145]h|15m|1d)\b/i.test(clause))kind='comparison';
    else if(/测风险|测算.*风险|计算.*风险|评估.*风险|交易计划|入场计划|\b(?:calculate|assess)\b.*\brisk\b|\btrade\s+plan\b/i.test(clause))kind='risk';
    else if(/(?:画|绘制|标注|标出)|\b(?:draw|plot|mark|annotate)\b/i.test(clause))kind='drawing';
    else if(/^(?:请|帮我|给我)?(?:分析|研究|解读)|\banaly[sz]e\b/i.test(clause))kind='research';
    if(kind){const task:AnalysisTask={id:'T'+(tasks.length+1),kind,request:clause};tasks.push(task);
      if(kind==='comparison'){task.intervals=requestedChartScopes(clause).intervals;if(task.intervals.some(i=>!['15m','1h','4h','1d'].includes(i)))task.issue='组合研究目前支持15m、1h、4h、1d，请选择其中的周期；未替换成当前周期。';}
      if(kind==='alert')task.alert=requestedAlert(clause);
      if(kind==='risk'){if(risk)task.issue='本轮组合请求只测算一个明确的假设计划；额外计划请确认各自条件后分别测算。';else {risk=task;core.push(clause);}}
      if(kind==='drawing'||kind==='research')core.push(clause);
    }else if(risk&&/入场|止损|止盈|目标|做多|做空|仓位|预算|手续费|滑点|\b(?:entry|stop|target|long|short)\b/i.test(clause)){risk.request+='，'+clause;core.push(clause);}
    else {
      const latest=tasks.at(-1);
      if(latest?.kind==='drawing'&&/^(?:到\s*)?(?:UTC|时间戳|timestamp|价(?:格|位)?|文字|文本|标签|text\b|label\b)/i.test(clause))latest.request+='，'+clause;
      core.push(clause);
    }
  }
  if(tasks.length<2||!tasks.some(t=>['drawing','research','risk'].includes(t.kind)))return;
  if(tasks.length>12)return {tasks,message:'',issue:'一次组合研究最多12项明确子任务，请拆分后再发送；本轮未执行。'};
  let message=core.join('，');
  if(risk){
    const language=normalizeRequestLanguage(risk.request,current),trade=readTradeRequest(language.message,true);
    risk.issue=language.issue??trade.issue??(!trade.direction||trade.entry===undefined||trade.stopLoss===undefined?'风险测算请补充一个假设方向、明确入场价和绝对止损价；未使用默认方向、价格或仓位代替。':(trade.direction==='long'?trade.stopLoss>=trade.entry:trade.stopLoss<=trade.entry)?'假设止损须位于亏损方向，请核对入场价、止损价及方向。':undefined);
    if(risk.issue){for(const part of risk.request.split('，'))message=message.replace(part,'');}
    else message='给出交易计划，'+message;
  }
  // A compound alert/comparison cannot donate its price, timeframe or action to
  // the chart/plan. Asset mentions still pass the shared target guard separately.
  return {tasks:tasks.map(task=>({...task,request:protectedText.restore(task.request)})),message:protectedText.restore(message.replace(/^[，\s]+|[，\s]+$/g,'')||'分析当前行情，不新增画线')};
}

export function finishAnalysisTasks(plan:AnalysisTaskPlan,analysis:Analysis,comparison?:MultiTimeframeReport):AnalysisTaskResult[]{
  return plan.tasks.map(task=>{
    const base={id:task.id,kind:task.kind,request:task.request};
    if(task.issue)return {...base,status:'pending',detail:task.issue};
    if(task.kind==='unsupported')return {...base,status:'unsupported',detail:'此项当前不支持；没有执行真实交易、外部发送或视频导出。其他已完成子任务见各自结果。'};
    if(task.kind==='alert')return {...base,status:'pending',detail:task.alert?.kind==='draft'?'提醒条件已整理为草稿，请点击“核对提醒草稿”确认市场、周期和条件后保存；尚未创建或启用提醒。':task.alert?.kind==='issue'?task.alert.message:'请补充提醒条件和阈值；尚未创建或启用提醒。',...(task.alert?.kind==='draft'?{alertDraft:{conditions:task.alert.conditions}}:{})};
    if(task.kind==='comparison'){
      const selected=task.intervals?.length?task.intervals:['15m','1h','4h','1d'],rows=comparison?.rows.filter(r=>selected.includes(r.interval));
      const complete=!!comparison&&comparison.comparison!=='unavailable'&&rows?.length===selected.length&&rows.every(r=>r.status==='available');
      return {...base,status:complete?'completed':'pending',detail:rows?.map(row=>row.interval+'：'+(row.status==='available'?`${row.trend==='bullish'?'偏多':row.trend==='bearish'?'偏空':'混合'}，EMA20=${row.ema20}，EMA50=${row.ema50}，观察点 ${row.asOf}`:row.error)).join('；')+(complete?'。来自同来源四周期模块的共同观察点；方向不是发生概率。':'。'+(comparison?.comparisonReason??'周期资料暂不可用；未猜测比较结论。')),...(comparison?{comparison}:{})};
    }
    if(task.kind==='risk'){
      const trade=analysis.trade,c=trade?.calculation;
      return {...base,status:c?'completed':'pending',detail:c&&trade?`假设${trade.direction==='long'?'做多':'做空'}，入场 ${trade.entry}，止损 ${trade.stopLoss}；参考数量 ${trade.quantity}；毛风险 ${c.grossRisk} USDT；${c.netRisk===null?'费用和滑点缺失，净风险未知':'含成本风险 '+c.netRisk+' USDT'}。基于已保存预算与风险规则的条件测算，未执行交易。`:'本轮没有可验证的风险计算结果；请核对资料和计划条件。'};
    }
    if(task.kind==='drawing'){
      if(analysis.requestScope?.noDrawing)return {...base,status:'pending',detail:'本轮明确要求不新增绘图，未执行此绘图步骤，也未将已有图形计为本步骤完成。'};
      let auxiliary:ReturnType<typeof readFreeDrawingRequest>;
      try { auxiliary=readFreeDrawingRequest(task.request,analysis.method,analysis.chart?.snapshot.lastTime); }
      catch { return {...base,status:'pending',detail:'本步骤的图形或锚点不完整，未用其他步骤的图形冒充完成。'}; }
      if(auxiliary){
        const request=auxiliary,points=request.points,expected=request.type==='trend'&&points?orderedLinePoints(points[0],points[1]):points;
        const matches=analysis.chart?.objects.filter(object=>!object.hidden&&!object.structureId&&object.updatedRunId===analysis.chart!.runId
          &&object.type===request.type&&object.label===request.label
          &&(request.type!=='horizontal'&&request.type!=='trend'||(object.lineExtent??(request.type==='horizontal'?'infinite':'segment'))===request.lineExtent)
          &&(!expected||request.type==='horizontal'?(!expected||object.points.length===1&&expected.some(point=>point.time===object.points[0].time&&point.price===object.points[0].price)):JSON.stringify(object.points)===JSON.stringify(expected)))??[];
        const complete=matches.length>0&&(request.type!=='horizontal'||expected!.every(point=>matches.some(object=>object.points[0].time===point.time&&object.points[0].price===point.price)));
        const ids=matches.map(object=>object.id);
        return {...base,status:complete?'completed':'pending',detail:complete?`本步骤已准备 ${ids.length} 个指定图形，编号：${ids.join('、')}；坐标和文字见图形依据。`:'本步骤的指定图形未完整保存，未以其他步骤的图形代替。',drawingIds:ids};
      }
      const kinds=requestedStructureKinds(task.request,analysis.method);
      const ids=analysis.chart?.objects.filter(o=>!o.hidden&&(!kinds.length||kinds.includes(o.category!))).map(o=>o.id)??[];
      return {...base,status:'completed',detail:ids.length?`本轮已准备 ${ids.length} 个可见图形，编号：${ids.join('、')}；图形依据与限制见本轮图表。`:'已核对本轮样本，未找到满足规则的可绘结构；本轮没有新增图形。',drawingIds:ids};
    }
    return {...base,status:'completed',detail:'已生成当前市场的冻结研究结果，证据、条件和限制见本轮正文。'};
  });
}
export function analysisTasksMarkdown(results:AnalysisTaskResult[]):string {
  return '### 本次各项结果\n\n'+results.map(task=>`- **${task.id} ${task.status==='completed'?'已完成':task.status==='pending'?'待确认':'不支持'}** · ${task.request.replace(/[\r\n]/g,' ')}\n\n  ${task.detail}`).join('\n\n');
}
