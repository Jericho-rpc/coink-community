import {ordered} from '../shared/analysis-evolution.ts';
import {readChartCorrection,correctionProjection,chartCorrectionIssue,chartCorrectionMarkdown,type ChartCorrection} from '../shared/chart-correction.ts';
import {savedChartMarket} from '../shared/chart-snapshot.ts';
import {chartEditObjects} from '../shared/chart-edit-receipt.ts';
import {chartSelectionReceiptSchema,chartSelectionReceiptsSchema} from '../shared/chart-selection.ts';
import {scenarioContextIssue} from '../shared/analysis-scenarios.ts';
import {analysisTradeIssue,analysisTradeSchema} from '../shared/plan-record.ts';
import {normalizeMethod} from '../shared/analysis-method.ts';
import {analyzeMarket} from './engine.ts';
import {schoolDrawingPlan} from './chart-schools.ts';
import {applyTradeRequest} from './trade-plan.ts';
import {applyExecutionPreferences} from './analysis-preferences.ts';
import {RuntimeError} from './runtime-error.ts';
import type {Analysis,Plan,Session} from '../shared/types.ts';
import type {AiDrawing,ChartStructure} from '../shared/chart.ts';

/** Deterministic repair, separate from cosmetic edits and model tool permissions. */
export function correctSavedChart(source:Analysis,session:Session,runId:string,message:string,plans:readonly Plan[]) {
  const original=source.chart,market=original&&savedChartMarket(original);
  if(!original||!market)throw new RuntimeError(409,'chart_correction_snapshot_missing','原图快照不完整，未使用当前行情补造纠错依据。');
  const request=readChartCorrection(message),target=request.targetId?original.objects.find(object=>object.id===request.targetId):undefined;
  const analysis=structuredClone(source),chart=structuredClone(original);
  chart.runId=runId;chart.revision=Math.max(original.revision,...session.messages.flatMap(row=>row.analysis?.chart?.symbol===source.symbol&&row.analysis.chart.interval===source.interval?[row.analysis.chart.revision]:[]))+1;
  chart.editedFromRunId=original.runId;delete chart.explainedFromRunId;delete chart.restoredFromRunId;delete chart.undoneRunId;delete chart.historyReceipt;delete chart.editReceipt;delete chart.researchAppendFrom;
  chart.changes=[];analysis.chart=chart;delete analysis.correction;delete analysis.modelProvider;delete analysis.modelFallback;
  delete analysis.taskResults;delete analysis.evidenceBalance;delete analysis.evolution;delete analysis.authority;delete analysis.attachmentReceipt;
  const before=correctionProjection(source);
  let fresh:Analysis|undefined,candidates:ChartStructure[]=[],selected:ChartStructure|undefined;
  let reason=request.issue;
  const account=source.context?.account,risk=account?.riskSelection;
  const settings=account?{accountBalance:account.balanceUsdt,riskPercent:risk?.settingsRiskPercent??account.riskPercent,revision:risk?.settingsRevision??undefined,budgetConfirmed:risk?.settingsConfirmed===true}:null;
  // These schools need additional frozen inputs, not a freshly fetched substitute.
  if(['订单流','SMT背离','江恩理论'].includes(source.method))reason??='该流派需要完整成交、参考资产或原坐标配置；当前原图未保存足够的独立重算输入，不能只移动锚点冒充重核。请保留原图并另做资料齐备的研究。';
  else {
    fresh=analyzeMarket(market,source.method,settings,undefined,undefined,source.trade?.directionSource==='user-request'?source.trade.direction:undefined);
    candidates=schoolDrawingPlan(market,fresh,'',[]).structures.filter(candidate=>candidate.type==='trend'&&candidate.points.length===2&&candidate.status==='confirmed').slice(0,48);
  }
  if(!target)reason??='未找到唯一的原图AI对象，请核对图形ID；手绘和其他版本对象不会被修改。';
  else if(target.type!=='trend'||target.points.length!==2||!target.structureId||target.planLevel)reason??='本轮纠错核对已有计算趋势结构的两个端点；辅助线、计划线与其他图形不能被改称已验证结构。';
  if((original.selectionReceipts?.length??0)>=80)reason??='原图选择记录已达保存上限，本轮未修改图形或计划；请保留原记录并重新建立独立研究。';
  if(!reason&&target){
    const category=original.structures?.find(candidate=>candidate.id===target.structureId)?.kind??target.category;
    let eligible=candidates.filter(candidate=>candidate.kind===category&&(!candidate.basis||normalizeMethod(candidate.basis.method)===normalizeMethod(source.method)));
    eligible=eligible.filter(candidate=>candidate.id===target.structureId&&(!request.candidateId||candidate.id===request.candidateId));
    if(request.replacementTime!==undefined)eligible=eligible.filter(candidate=>candidate.points[request.anchorIndex!]?.time===request.replacementTime);
    if(eligible.length!==1)reason='指定锚点未唯一匹配原快照按当前流派重算的同类确认结构。未按用户文字补造价格、把未确认K线当拐点，或任意重组已计算端点。请核对下列候选与原结构规则。';
    else selected=eligible[0];
  }
  if(!reason&&fresh){
    try {
      if(source.trade&&!analysisTradeSchema.safeParse(source.trade).success)throw new Error('原计划假设或计算记录不完整');
      if(source.trade&&!settings)throw new Error('原计划缺少冻结预算和风险来源');
      fresh.intent=source.intent??'general';fresh.context=structuredClone(source.context);
      if(settings){applyTradeRequest(fresh,'',settings,source.trade?.assumptions);applyExecutionPreferences(fresh,settings);}
      if(fresh.scenarioContext)fresh.scenarioContext.snapshotId=original.snapshotId;
      if(scenarioContextIssue({...fresh,chart})||analysisTradeIssue(fresh))throw new Error('重算情景或计划没有通过一致性检查');
    }catch(error){reason='原冻结计划前提无法完整重核，整项纠错未提交：'+(error instanceof Error?error.message:'资料不足')+'。未采用当前设置替换原条件。';}
  }
  let status:ChartCorrection['status']='rejected';
  if(!reason&&fresh&&selected&&target){
    const changed=ordered(target.points)!==ordered(selected.points);
    status=changed?'accepted':'unchanged';
    if(changed){
      const {id:_structureId,kind:_kind,score:_score,confirmedAt:_confirmedAt,...geometry}=structuredClone(selected);
      const next:AiDrawing={...geometry,id:target.id,color:target.color,lineStyle:target.lineStyle,lineWidth:target.lineWidth,lineExtent:target.lineExtent,hidden:target.hidden,type:selected.type,points:structuredClone(selected.points),label:selected.label,evidenceIds:[...selected.evidenceIds],structureId:selected.id,
        category:selected.kind,explanation:selected.explanation,status:selected.status,basis:structuredClone(selected.basis),assessment:structuredClone(selected.assessment),
        trendLine:structuredClone(selected.trendLine),pointLabels:structuredClone(selected.pointLabels),evidenceSnapshot:{snapshotId:original.snapshotId,capturedAt:original.snapshot.capturedAt},originRunId:runId,updatedRunId:runId};
      chart.objects=chart.objects.map(object=>object.id===target.id?next:object);
      chart.changes=[{action:'update',id:target.id,label:next.label}];
      chart.structures=[...(chart.structures??[]).filter(candidate=>candidate.id!==selected!.id),structuredClone(selected)];
      chart.selectionReceipts=chartSelectionReceiptsSchema.parse([...(chart.selectionReceipts??[]),chartSelectionReceiptSchema.parse({schema:1,runId,snapshotId:original.snapshotId,source:'local-rule',method:source.method,selectedIds:[selected.id],replace:false,objectIds:[target.id],reasonStatus:'rule-policy',reason:'按原快照及原流派重新计算并唯一核对用户指出的端点；未授权模型任意移动计算结构。'})]);
    }
    delete analysis.trade;delete analysis.policyEvaluation;
    Object.assign(analysis,fresh,{chart});
    reason=changed?'原端点与原快照重算的确认结构不一致，已用真实确认端点修复；其余对象保持原样。':'指定端点与原快照重算结果一致，图形没有修改；已独立重核相关分析，不因用户提出异议而改写行情事实。';
  }
  const after=correctionProjection(analysis),dependenciesChanged=ordered(before)!==ordered(after),affectedPlanIds=status!=='rejected'&&(status==='accepted'||dependenciesChanged)?plans.filter(plan=>plan.analysisReference?.requestId===original.runId||Boolean(target&&plan.analysisReference?.chart?.snapshotId===original.snapshotId&&plan.analysisReference.chart.objects.some(object=>object.id===target.id&&ordered(object.points)===ordered(target.points))&&(status==='accepted'||plan.analysisReference.chart.runId===original.runId))).map(plan=>plan.id):[];
  const changed=(left:unknown,right:unknown)=>ordered(left)!==ordered(right);
  const preserved=status==='rejected';
  const receipt:ChartCorrection={schema:1,rule:'saved-snapshot-structure-recheck-v1',requestId:runId,sourceRunId:original.runId,sourceRevision:original.revision,snapshotId:original.snapshotId,status,reason:reason!,targetId:target?.id??null,
    anchorIndex:request.anchorIndex??null,replacementTime:request.replacementTime??null,candidateId:selected?.id??null,candidates:candidates.map(candidate=>({id:candidate.id,label:candidate.label,points:structuredClone(candidate.points),confirmedAt:candidate.confirmedAt,explanation:candidate.explanation})),
    beforeObject:structuredClone(target??null),afterObject:structuredClone(target?chart.objects.find(object=>object.id===target.id)??null:null),before,after,
    revalidation:[
      {part:'geometry',status:preserved?'preserved-rejection':status==='accepted'?'changed':'checked-unchanged',detail:preserved?'未修改原对象、坐标及来源。':reason!},
      {part:'conclusion',status:preserved?'preserved-rejection':changed(before.conclusion,after.conclusion)?'changed':'checked-unchanged',detail:preserved?'原文字与方向保留，未宣称接受纠错。':'按原冻结行情重新运行流派规则、方向、结构依据和参考位；'+(changed(before.conclusion,after.conclusion)?'结论或依据已更新。':'结果与原结构化结论一致。')},
      {part:'scenarios',status:preserved?'preserved-rejection':changed([before.scenarios,before.scenarioContext],[after.scenarios,after.scenarioContext])?'changed':'checked-unchanged',detail:preserved?'原情景保留，未宣称重算。':'按同一已收盘样本重算通用参考位、条件及退出阈值；'+(changed([before.scenarios,before.scenarioContext],[after.scenarios,after.scenarioContext])?'相关条件已更新。':'阈值相同，已核对而非直接复制；趋势线纠错不自动改变独立通用参考位。')},
      {part:'plan',status:preserved?'preserved-rejection':!after.trade?'unavailable':changed([before.trade,before.policy],[after.trade,after.policy])?'changed':'checked-unchanged',detail:preserved?'原假设计划保留，未宣称重新确认。':settings?'使用原记录预算、风险政策和用户明确价位假设重算方向、止损、目标、数量与规则；'+(!after.trade?'当前规则不再支持原计划，未续用原数值。':changed([before.trade,before.policy],[after.trade,after.policy])?'参考测算或政策核对已更新。':'数值与政策结果一致，仍未确认入场。'):'原记录缺少冻结预算及风险来源，未生成新个人仓位；原计划不能作为已重核的计划沿用。'},
    ],affectedPlanIds,planNotice:preserved?'本轮未接受修改，已保存计划及实际台账保持原样。':`本轮只更新研究版本。${affectedPlanIds.length}份引用原分析的已保存计划须核对新版本后另建；原计划数值和既有成交不改写。旧提醒未保存图形来源关系，无法据此自动定位或修改，请自行核对相关条件。`};
  analysis.correction=receipt;
  chart.editReceipt={schema:1,status:preserved?'rejected':'prepared',steps:[{command:message,status:preserved?'failed':status==='accepted'?'prepared':'unchanged',targetIds:target?[target.id]:[],operationCount:chart.changes.length,note:reason}],before:{runId:original.runId,revision:original.revision,objects:chartEditObjects(original.objects)},after:{runId,revision:chart.revision,objects:chartEditObjects(chart.objects)}};
  const notice='本轮为原图纠错核对，沿用原行情及流派；原记录保留，未调用模型或行情服务。';
  chart.notices=[notice];analysis.limitations=[...analysis.limitations,notice];
  // Revalidation projection deliberately omits operational notices and context delivery.
  const issue=chartCorrectionIssue(analysis,source);if(issue)throw new RuntimeError(500,'invalid_chart_correction',issue);
  return {analysis,content:chartCorrectionMarkdown(receipt),affectedPlanIds};
}

/** Also catches stale explanations, cosmetic branches and an explicit undo to
 * the old geometry; a new run ID alone cannot rehabilitate corrected evidence. */
export function correctionAgainstPlanSource(source:Analysis,sessions:readonly Session[]):ChartCorrection|undefined {
  const chart=source.chart;if(!chart)return;
  return sessions.flatMap(session=>session.messages).map(message=>message.analysis?.correction).find(receipt=>receipt&&receipt.status!=='rejected'&&(receipt.status==='accepted'||ordered(receipt.before)!==ordered(receipt.after))&&receipt.snapshotId===chart.snapshotId&&chart.objects.some(object=>object.id===receipt.targetId&&ordered(object.points)===ordered(receipt.beforeObject?.points))&&(receipt.status==='accepted'||ordered(correctionProjection(source))===ordered(receipt.before)));
}
