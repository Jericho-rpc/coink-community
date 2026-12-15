import type { AnalysisIntent } from '../shared/types.ts';
import { drawingRequestBody, startsDrawingRequest } from '../shared/chart-edit.ts';
import { teachingRequest, declinesRequestDrawings } from '../shared/analysis-request.ts';
import { strategyRequest, readTradeRequest } from '../shared/trade-request.ts';

// Explicit UI actions take priority. Ambiguous text stays general so a market
// question does not implicitly become a new entry plan.
export function analysisIntent(message: string, requested?: AnalysisIntent): AnalysisIntent {
  if (teachingRequest(message)) return 'general';
  if (requested) return requested;
  const commentary = affirmativeCommentary(message);
  const position = /持仓|仓位|台账|敞口|浮盈亏|position|exposure/i.test(commentary);
  if (strategyRequest(commentary)) return 'strategy';
  return position ? 'position' : 'general';
}

export const declinesChartAnnotations = declinesRequestDrawings;

function affirmativeCommentary(message: string): string {
  return message
    .replace(/裸\s*k(?:线)?分析/gi, '裸K')
    .replace(/(?:但是?|而是|不过|然后请|同时请|并且请|并请|还要)(?=(?:请|帮我|给我|再|继续|还要)?(?:分析|解读|解释|判断|评估|预测|建议|说明))/g, '，')
    .replace(/\b(?:but|then\s+please|and\s+please)\s+(?=(?:please\s+)?(?:analy[sz]e|explain|assess|forecast|predict|recommend|describe)\b)/gi, ',')
    .split(/[，,。；;！？!?\n]/)
    .map(clause => clause
      .replace(/(?:不要|不用|无需|不需要|不必|别|请勿|禁止|避免)\s*(?:(?:再|继续|给我|帮我|提供|生成|给出|任何)\s*)*(?:交易计划|入场计划|做单卡|开仓方案|新入场方案).*$/i, '')
      .replace(/\b(?:without|no\s+need\s+(?:for|to)|do\s+not|don['’]t|no)\s+(?:(?:give\s+me|provide|generate|any|a|an)\s+)*(?:trade|trading|entry)\s+plans?\b.*$/i, '')
      .replace(/(?:不要|不用|无需|不需要|不必|别|请勿|禁止|避免|不)\s*(?:再|继续|给我|帮我|进行)?\s*(?:分析|解读|解释|判断|评估|预测|建议|说明).*$/i, '')
      .replace(/\b(?:without|no\s+need\s+(?:for|to)|do\s+not|don['’]t|no)\s+(?:any\s+)?(?:analy[sz](?:e|ing)|analysis|explain(?:ing)?|explanations?|assess(?:ing|ment)?|forecasts?|forecasting|predict(?:ing|ions?)?|recommend(?:ing|ations?)?|describ(?:e|ing)|descriptions?)\b.*$/i, ''))
    .join('，');
}

/** An explicit drawing-only request should not turn into a full market report. */
export function drawingOnlyRequest(message: string, intent: AnalysisIntent = analysisIntent(message)): boolean {
  if (intent !== 'general' || declinesChartAnnotations(message)) return false;
  // "Only draw strokes" limits the chart's contents; it does not cancel a
  // separate request to explain the evidence or assess the market.
  const questions = affirmativeCommentary(message);
  if (/分析|解读|解释|判断|评估|建议|预测|说明|为何|为什么|是否|怎么样|怎么看|怎么(?:做|交易|操作)|如何(?:交易|操作)|会不会|会涨|会跌|能涨|能跌|看多|看空|做多|做空|上涨空间|下跌空间|目标价|后市|(?:后续|接下来|后面)[^，,。；;\n]{0,12}(?:涨|跌|走势|方向)|\b(?:analy[sz]e|analysis|explain|why|assess|forecast|predict|recommend|describe|should|outlook)\b|\b(?:will|can|could|would)\b[^,.;!?\n]{0,30}\b(?:rise|fall|rally|drop|up|down)\b/i.test(questions)) return false;
  const expression = /(?:只|仅)(?:需要|需|要)?(?:绘制|画|标注|标出)|\bonly\s+(?:draw|plot|mark|annotate)\b/gi;
  for (const match of message.matchAll(expression)) {
    const before = message.slice(Math.max(0, match.index! - 12), match.index);
    if (!/(?:不|不要|不用|不必|不需要|无需|别|禁止|避免|\bnot|\bdon['’]t)\s*$/i.test(before)) return true;
  }
  const text = drawingRequestBody(message);
  return startsDrawingRequest(text);
}

/** Explaining selected drawings needs their evidence, while an outlook needs
 * the full market context. Do not turn a request for anchors into a catalog. */
export function drawingFocusedRequest(message: string, intent: AnalysisIntent = analysisIntent(message)): boolean {
  if (drawingOnlyRequest(message, intent)) return true;
  if (intent !== 'general' || declinesChartAnnotations(message)) return false;
  const text = affirmativeCommentary(message);
  const commentary = /解释|说明|为何|为什么|分析|解读|判断|评估|建议|预测|\b(?:explain|why|describe|analy[sz]e|analysis|assess|forecast|predict|recommend)\b/i.exec(text);
  if (!commentary) return false;
  const detail = text.slice(commentary.index);
  if (/行情|后市|走势|趋势|方向|交易|操作|入场|止损|止盈|风险|建议|预测|做多|做空|看多|看空|上涨|下跌|反转|突破|会涨|会跌|能涨|能跌|会不会|目标价|后续|接下来|后面|\b(?:market|outlook|trend|price|rise|fall|rally|drop|bullish|bearish|trade|trading|risk|forecast|predict|recommend|next|future|up|down)\b/i.test(detail)) return false;
  if (/分析|解读|判断|评估|\b(?:analy[sz]e|analysis|assess)\b/i.test(detail)
    && !/依据|锚点|端点|规则|形成|细分|\b(?:evidence|anchors?|endpoints?|rules?|formation|subdivisions?)\b/i.test(detail)) return false;
  const drawing = text.slice(0, commentary.index).replace(/(?:并|且|再|同时|一并|然后|\band\b|\bthen\b)\s*$/i, '');
  return drawingOnlyRequest(drawing, intent);
}

// Only an unambiguous requested plan side can override a method's direction.
// Mentions in a market question or a position review are not a new-plan request.
export function requestedTradeDirection(message: string, intent: AnalysisIntent): 'long' | 'short' | undefined {
  if (intent !== 'strategy') return undefined;
  const request = readTradeRequest(message, true);
  return request.issue ? undefined : request.direction;
}
