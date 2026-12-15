import { requestedAnalysisMethod } from './analysis-method.ts';
import { resolveChartRequest } from './chart-request.ts';
import { isChartEditRequest, isChartExplanationRequest } from './chart-edit.ts';
import { isChartHistoryRequest } from './chart-history.ts';
import { z } from 'zod';
import { strategyRequest, readTradeRequest } from './trade-request.ts';
import { normalizeRequestLanguage } from './request-language.ts';
import { planAnalysisTasks } from './analysis-tasks.ts';
import { isChartCorrectionRequest } from './chart-correction.ts';

export const analysisRequestScopeSchema = z.object({
  schema: z.literal(1), purpose: z.enum(['teaching', 'market', 'plan', 'position', 'drawing', 'saved-chart']),
  symbol: z.string().min(3), interval: z.string().min(1), method: z.string().min(1),
  noDrawing: z.boolean(), horizons: z.array(z.object({ kind: z.enum(['observation', 'holding']), text: z.string().min(1) }).strict()).max(20),
  notices: z.array(z.string()),
}).strict();
export type AnalysisRequestScope = z.infer<typeof analysisRequestScopeSchema>;
export const teachingResultSchema = z.object({ requestId: z.string().uuid(), scope: analysisRequestScopeSchema,
  mode: z.enum(['local', 'model', 'local-fallback']), model: z.string().optional(), notice: z.string() }).strict();
export type TeachingResult = z.infer<typeof teachingResultSchema>;

const unquoted = (message: string) => message.normalize('NFKC').replace(/“[^”]*”|「[^」]*」|"[^"\n]*"|`[^`\n]*`/g, '');
export function teachingRequest(message: string): boolean {
  const text = unquoted(message);
  return /只(?:讲|谈|做|要)?(?:概念|教学|科普)|只解释[^，,。；;]{0,30}概念|什么是|何谓|(?:解释|讲解|介绍)[^，,。；;]{0,35}(?:原理|定义|概念|怎么计算|如何计算)|\b(?:what\s+is|teach\s+me|concept\s+only|educational\s+only|explain\s+the\s+concept)\b/i.test(text);
}
export function declinesRequestDrawings(message: string): boolean {
  message = unquoted(message);
  // Only a blanket refusal disables the chart tools. Named exclusions are
  // enforced by the structure selectors and must leave other drawings usable.
  if (/(?:不要|不用|无需|别|不必|不需要|禁止|避免|不)\s*(?:新增|添加|调用|使用)\s*(?:(?:任何|所有|全部|新的?|额外的?|自动的?)\s*)*(?:图表标注|图表绘图|图形|图表|标注|绘图工具|画图工具|绘图|画图|画线|线条)(?=\s*(?:或|和|及|与|、|[，,。；;！？!?\n]|$))/.test(message)) return true;
  const chinese = /(?:不要|不用|无需|别|不必|不需要|禁止|避免|不)(?:(?:再|继续|自动|帮我|给我|进行)|在(?:这张)?(?:图表|图|K线)(?:上|中))*\s*(?:画|绘制|标注|绘图)([^，,。；;！？!?\n]*)/gi;
  for (const match of message.matchAll(chinese)) {
    const target = match[1].trim();
    if (/^(?:(?:任何|所有|全部|新的?|额外的?|自动的?|一条|一个)\s*)*(?:图|图表|图形|线条?|标记|注释|说明文字)?(?:了|吧|即可|就行|谢谢)*$/.test(target)) return true;
  }
  const english = /\b(?:do\s+not|don['’]t|without|no\s+need\s+to|avoid|never|stop)\s+(?:(?:automatically|please)\s+)*(?:draw(?:ing)?|plot(?:ting)?|annotat(?:e|ing))\b([^,.;!?\n]*)/gi;
  for (const match of message.matchAll(english)) {
    const target = match[1].trim().replace(/\s*\b(?:on|in|to)\s+(?:(?:my|the|this)\s+)?(?:price\s+)?(?:chart|graph)\b\s*/gi, ' ')
      .replace(/\s*\b(?:at all|please)\s*$/i, '').trim();
    if (/^(?:(?:any|all|new|additional|extra|automatic|the)\s+)*(?:anything|charts?|graphs?|lines?|shapes?|drawings?|annotations?|marks?)?$/i.test(target)) return true;
  }
  return /\b(?:no|without)\s+(?:(?:new|chart)\s+)*(?:drawings|annotations)\s*(?:please)?(?=[,.;!?\n]|$)/i.test(message);
}

export function resolveAnalysisRequest(message: string, current: { symbol: string; interval: string; method: string; marketType?:'spot'|'perpetual' }) {
  const text = unquoted(message), teaching = teachingRequest(message);
  if(isChartCorrectionRequest(message)){
    const method=requestedAnalysisMethod(message,current.method),selection=resolveChartRequest(message,current);
    if(method.issue)return {issue:method.issue,code:'ambiguous_analysis_method'} as const;
    if(selection.issue)return {issue:selection.issue,code:'ambiguous_analysis_target'} as const;
    return {scope:{schema:1,purpose:'saved-chart',...selection.target,method:method.method,noDrawing:false,horizons:selection.horizons,notices:['核对原图错误，沿用原快照、原流派与冻结计划前提；说明接受或拒绝的依据，接受后重核图形、文字、情景及参考计划。']} satisfies AnalysisRequestScope,normalizedMessage:message,taskPlan:undefined} as const;
  }
  const affirmative = text.split(/[，,。；;！？!?\n]|但是|而是|\bbut\b/i).filter(clause => !/(?:不要|不用|无需|不需要|不必|别|禁止|不(?:结合|评估|分析|计算|生成|给出|读取|使用|提供)|\bdo\s+not\b|\bdon['’]t\b)/i.test(clause)).join('，');
  const plan = strategyRequest(affirmative);
  const liveTeachingConflict = teaching && (plan || /(?:结合|根据|分析|评估)[^，,。；;]{0,20}(?:当前行情|我的持仓|我的仓位)|\banaly[sz]e\s+my\s+position\b/i.test(affirmative));
  if (liveTeachingConflict) return { issue: '本轮同时要求概念教学和实际行情或交易计划，请选择本次目的。可先问概念，再另发行情或计划请求；尚未读取行情、个人资料或调用模型。', code: 'analysis_purpose_conflict' } as const;
  if (teaching) return { scope: { schema: 1, purpose: 'teaching', symbol:current.symbol,interval:current.interval,method:current.method,noDrawing: true, horizons: [],
    notices: ['仅解释概念；不读取行情、账户、持仓、个人记忆或历史对话，不生成交易参数或修改图形。'] } satisfies AnalysisRequestScope, normalizedMessage:message,taskPlan:undefined } as const;
  const language=normalizeRequestLanguage(message,current);
  if(language.assetIssue)return {issue:language.assetIssue,code:'ambiguous_request_language'} as const;
  const taskPlan=planAnalysisTasks(language.message,current);
  if(taskPlan?.issue)return {issue:taskPlan.issue,code:'analysis_task_limit'} as const;
  if(taskPlan){
    const allTargets=resolveChartRequest(language.message,current);
    if(allTargets.issue&&!allTargets.issue.startsWith('本轮指定了多个K线周期'))return {issue:allTargets.issue,code:'ambiguous_analysis_target'} as const;
    if(allTargets.symbols.length===1)taskPlan.message+='，分析'+allTargets.target.symbol;
  }
  const execution=normalizeRequestLanguage(taskPlan?.message??language.message,current);
  if(execution.issue)return {issue:execution.issue,code:'ambiguous_request_language'} as const;
  message=execution.message;
  const scopedAffirmative=unquoted(message).split(/[，,。；;！？!?\n]|但是|而是|\bbut\b/i).filter(clause=>!/(?:不要|不用|无需|不需要|不必|别|禁止|\bdo\s+not\b|\bdon['’]t\b)/i.test(clause)).join('，');
  const tradeRequest = readTradeRequest(message);
  if (tradeRequest.issue) return { issue: tradeRequest.issue, code: 'ambiguous_trade_parameters' } as const;
  const method = requestedAnalysisMethod(message, current.method);
  if (method.issue) return { issue: method.issue, code: 'ambiguous_analysis_method' } as const;
  const selection = resolveChartRequest(message, current);
  if (selection.issue) return { issue: selection.issue, code: 'ambiguous_analysis_target' } as const;
  const perp=/永续|合约|期货|\b(?:perpetual|perps?|futures?|derivatives?|swap)\b/i.test(scopedAffirmative),spot=/现货|\bspot\b/i.test(scopedAffirmative);
  if(/交割|杠杆市场|季度合约/.test(scopedAffirmative)||perp!==spot&&current.marketType&&perp!==(current.marketType==='perpetual'))
    return { issue: '请先选择对应的现货或永续市场，未替换行情来源。 / Select the matching spot or perpetual chart.', code: 'analysis_market_type_unsupported' } as const;
  const saved = isChartEditRequest(message) || isChartExplanationRequest(message) || isChartHistoryRequest(message);
  const position = /持仓(?!量|变化|增|减)|仓位|台账|敞口|浮盈亏|\b(?:position|exposure)\b/i.test(scopedAffirmative);
  const drawing = /(?:只|仅)(?:需|需要|要)?(?:画|绘制|标注|标出)|\bonly\s+(?:draw|plot|mark|annotate)\b/i.test(scopedAffirmative);
  const scope: AnalysisRequestScope = { schema: 1, purpose: saved ? 'saved-chart' : strategyRequest(message) ? 'plan' : position ? 'position' : drawing ? 'drawing' : 'market',
    ...selection.target, method: method.method, noDrawing: declinesRequestDrawings(message), horizons: selection.horizons,
    notices: [...language.notices,...(taskPlan?[`本轮识别 ${taskPlan.tasks.length} 个子任务；结果将分别列出已完成、待确认及不支持项，提醒须另行确认保存。`]:[]),...(selection.horizons.length ? ['已记录观察或持有期限；本轮仍是冻结行情的结构研究，尚未完成该期限的到期预测、持续跟踪或概率校准。'] : [])] };
  return { scope,normalizedMessage:message,taskPlan } as const;
}
export function analysisRequestSummary(scope: AnalysisRequestScope): string {
  if (scope.purpose === 'teaching') return '概念教学 · 不使用行情与个人资料 · 不画图';
  const purpose = { market: '行情研究', plan: '条件交易计划', position: '手工持仓复盘', drawing: '图形研究', 'saved-chart': '原图操作' }[scope.purpose];
  return `${purpose} · ${scope.symbol} · ${scope.interval} K线 · ${scope.method}${scope.horizons.length ? ' · ' + scope.horizons.map(item => item.text).join(' / ') : ''}${scope.noDrawing ? ' · 不新增画线' : ''}`;
}
export function requestScopeMarkdown(scope: AnalysisRequestScope): string {
  return '> 本轮范围：' + analysisRequestSummary(scope) + (scope.notices.length ? '\n> ' + scope.notices.join(' ') : '');
}
