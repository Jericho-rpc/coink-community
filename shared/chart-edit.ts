import { normalizeChanLevelLists, requestedStructureKinds } from './chart-request.ts';
import { readExplicitChartPrices } from './chart-price.ts';
import { isChartHistoryRequest } from './chart-history.ts';
import {protectDrawingQuotes,stripDrawingQuotes} from './free-drawing-request.ts';
import {withoutAnalysisMethodNames} from './analysis-method.ts';
import {isChartCorrectionRequest} from './chart-correction.ts';

const editing = /删除|删掉|去掉|移除|清空|只保留|仅保留|移动|移到|移至|调整到|改[红绿蓝紫]|改(?:虚线|实线)|隐藏|显示|(?:改为|改成|换成|改用|设为|设置为).*(?:色|虚线|实线|线宽)|线宽|\bline\s*width\b|\b(?:remove|delete|clear|keep\s+only|hide|show|move)\b/i;
const negative = /不要|不用|不必|无需|不需要|请勿|禁止|避免|不能|不准|不(?:再)?(?:删除|删掉|去掉|移除|清空|隐藏|显示|移动|修改|改动|改变|操作)|(?<![级类性差识区])别|\b(?:do\s+not|don['’]t|never|without)\b/i;

function editingClause(clause: string): boolean {
  clause=stripDrawingQuotes(clause);
  // "Show me the market" and descriptions containing "shows" do not ask to
  // unhide a saved drawing. Other edit verbs retain their existing semantics.
  if (editing.test(clause.replace(/显示|\bshow\b/gi, ''))) return true;
  const command = clause.trim().replace(/^(?:(?:请|帮我|麻烦|先|再|也|然后|同时)\s*)+/, '');
  if (/^(?:改|修改|改动|调整|设置|换|加粗|加细|变粗|变细)/.test(command)) return true;
  // An unsupported change is still an edit attempt. Keep it as a step so the
  // planner can reject the batch instead of silently merging it into a keep.
  if (/^(?:把|将).{1,100}(?:改|调整|设置|换)/.test(command)
    && (requestedStructureKinds(command).length > 0 || /图形|图层|标注|文字|文本|线条?|ai:|plan:/i.test(command))) return true;
  if (!/^(?:(?:重新|恢复)?显示|(?:把|将).{1,100}显示)|^(?:(?:please|can you|could you|would you)\s+)*show\b/i.test(command)) return false;
  const savedReference = /ai:|(?:这|那|该|刚才|之前|已有|现有|原有|隐藏|全部|所有).{0,10}(?:线|图形|图层|标注)|\b(?:this|that|these|those|existing|hidden|saved|previous|last|latest|all)\b/i.test(command);
  if (!savedReference && (/\bshow\s+me\b/i.test(command)
    || /\b(?:BTC|ETH|SOL|BNB|XRP|DOGE|AVAX|LINK|SUI|TON)(?:USDT)?\b|均线|指标|状态|趋势(?!线)|\b(?:market|outlook|indicators?|ema|sma|rsi|macd)\b/i.test(command))) return false;
  return /ai:|图形|图层|标注|文字|文本|线条|(?:这|那|该|全部|所有|最后|最近)(?:一|两)?(?:条|根)?线|\b(?:drawings?|annotations?|layers?|lines?|texts?)\b/i.test(command)
    || /^(?:显示(?:全部|所有)|(?:please\s+)?show\s+(?:all|everything))$/i.test(command)
    || requestedStructureKinds(command).length > 0;
}

const layerTarget = '(?:(?:全部|所有|现有|已有|原有|原来|之前|旧)(?:的)?)?(?:AI\\s*)?(?:图层|图形|标注|线条?)';
const layerPrefix = '(?:(?:请|先|继续|帮我|麻烦)\\s*)*';
const keepLayer = new RegExp(`^${layerPrefix}保留${layerTarget}(?:不变|原样|即可|就行)?$`, 'i');
const leaveLayer = new RegExp(`^${layerPrefix}(?:不要|不用|无需|不必|不需要|请勿|别|不)(?:清空|删除|替换|改动|修改)(?:${layerTarget})?$`, 'i');
const keepEnglishLayer = /^(?:please\s+)?(?:keep|preserve|retain)\s+(?:(?:the|all|existing|old|previous|current|ai)\s+)*(?:drawings?|annotations?|layers?)(?:\s+(?:unchanged|intact))?$/i;
const preservationPrefix = /^(?:(?:请|帮我|麻烦|同时|然后|也|先|并|另外)\s*)*(?:保留|保持)|^(?:(?:please|also|then)\s+)*(?:keep(?!\s+only\b)|preserve|retain)\b/i;
const preservationClause = (clause: string) => preservationPrefix.test(clause)
  && (requestedStructureKinds(clause).length > 0 || /图层|图形|标注|文字|文本|线条?|结构|ai:|\b(?:drawings?|annotations?|layers?|lines?|structures?|texts?)\b/i.test(clause));

// Reuse the normal target selector on a copy; this does not remove real drawings.
export const preservationSelectionRequest = (clause: string) => clause.replace(preservationPrefix, '只保留');

/** Complete preservation clauses are chart instructions, not market questions.
 * Keep the remaining request intact so outlooks and negations retain scope. */
export function drawingRequestBody(message: string): string {
  const clauses = scopedClauses(message);
  const drawing = clauses.some(clause => !negative.test(stripDrawingQuotes(clause)) && startsDrawingRequest(clause));
  return clauses.filter(clause => !preservationClause(clause)
    && ![keepLayer, leaveLayer, keepEnglishLayer].some(pattern => pattern.test(clause))
    && !(drawing && !negative.test(stripDrawingQuotes(clause)) && editingClause(clause) && !startsDrawingRequest(clause))).join('，');
}

export const preservesDrawingLayer = (message: string) =>
  scopedClauses(message).some(clause => [keepLayer, leaveLayer, keepEnglishLayer].some(pattern => pattern.test(clause)));

export const startsDrawingRequest = (message: string) => /^(?:(?:请|帮我|给我|麻烦|能不能|能否|可以|再|重新|继续|先|同时|然后|并|另外|也|只|仅|需要|要)\s*)*(?:(?:按(?:照)?|用|使用|采用)[^，,。；;\n]{1,20}?)?(?:绘制|画(?:出)?|标注|标出|补画|加上|增加|连接)|^(?:(?:请|帮我|给我)\s*)*(?:(?:在\s*(?:(?:价位|价格)\s*)?|价位|价格)\s*\$?[\d,.]+|(?:把|将)[^，,。；;\n]{1,20})(?:[^，,。；;\n]{0,12})(?:画|绘制|标注|标出)|^(?:(?:please|can you|could you|would you|only|then|also)\s+)*(?:draw|plot|mark|annotate|add|connect)\b/i.test(message.trim());

/** Shared by the composer and server so an edit always targets the same chart. */
function scopedClauses(message: string) {
  const protectedText=protectDrawingQuotes(normalizeChanLevelLists(message));
  const parts = protectedText.masked
    .replace(/(?:并且|并|同时|然后)(?=(?:(?:请|也|再)\s*)*(?:保留|保持|画|绘制|标注|标出|补画|加上|增加|删除|删掉|去掉|移除|清空|隐藏|显示|移动|移到|调整|把|将|改))/g, '，')
    .replace(/\b(?:and|then)\s+(?=(?:(?:please|also|then)\s+)*(?:keep(?!\s+only\b)|preserve|retain|draw|plot|mark|annotate|add|remove|delete|clear|hide|show|move)\b)/gi, ',')
    .split(/，|,(?!\d)|。|；|;|\n|但(?:是)?|而是|\bbut\b/i);
  const clauses: string[] = [];
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if(clauses.length&&startsDrawingRequest(clauses.at(-1)!)&&/^(?:到\s*)?(?:UTC|时间戳|timestamp|价(?:格|位)?|文字|文本|标签|text\b|label\b)/i.test(part)&&!editingClause(part))clauses[clauses.length-1]+='，'+part;
    else if (!negative.test(part) && !editingClause(part) && !preservationPrefix.test(part) && !startsDrawingRequest(part) && clauses.length && !negative.test(clauses.at(-1)!) && requestedStructureKinds(part).length && !/分析|解释|为什么|如何|情况|比较|对比|compare|explain|analy/i.test(part)) clauses[clauses.length - 1] += '、' + part;
    else clauses.push(part);
  }
  return clauses.map(protectedText.restore);
}

export function chartEditClauses(message: string) {
  const allClauses = scopedClauses(message);
  const clauses: string[] = [];
  const negations: string[] = [];
  let declined = false;
  for (const part of allClauses) {
    if (negative.test(stripDrawingQuotes(part))) { negations.push(part); declined ||= editingClause(part.replace(negative, '')) || /(?:改动|修改|改变|操作).{0,10}(?:图|标注|线)/.test(part); continue; }
    clauses.push(part);
  }
  return { allClauses, clauses, negations, declined, commands: clauses.filter(editingClause), preservations: clauses.filter(part => preservationClause(part) && !editingClause(part)), drawings: clauses.filter(startsDrawingRequest) };
}

export function chartPriceRequestIssue(message: string): string | undefined {
  const parsed = chartEditClauses(message);
  return readExplicitChartPrices(stripDrawingQuotes(parsed.clauses.filter(clause => !parsed.preservations.includes(clause)).join('，'))).issue;
}

export const isChartPreservationRequest = (message: string) => {
  const clauses = scopedClauses(message);
  return clauses.length > 0 && clauses.every(clause => preservationClause(clause)
    || [keepLayer, leaveLayer, keepEnglishLayer].some(pattern => pattern.test(clause)));
};

export const isChartEditRequest = (message: string) => isChartCorrectionRequest(message) || isChartHistoryRequest(message) || chartEditClauses(message).commands.length > 0 || isChartPreservationRequest(message);

/** A reference to a displayed drawing asks about that saved evidence. Generic
 * theory questions and new market analyses do not select an archived chart. */
export function isChartExplanationRequest(message: string): boolean {
  if (isChartEditRequest(message)) return false;
  const text = message.replace(/“[^”]*”|「[^」]*」|"[^"\n]*"|`[^`\n]*`/g, '');
  const first = chartEditClauses(drawingRequestBody(text)).clauses[0] ?? '';
  // "Draw support and explain this line" remains a new drawing request.
  // "Why did you draw this line?" refers to the existing chart instead.
  if (startsDrawingRequest(first)) return false;
  return text.split(/[，,。；;！？!?\n]/).some(clause => {
    if (/(?:不要|不用|无需|别|不必|不需要|请勿|禁止|避免)\s*(?:再|继续)?\s*(?:解释|说明|解读)|\b(?:do\s+not|don['’]t|never)\s+(?:explain|describe|interpret)\b/i.test(clause)) return false;
    const referenceText = withoutAnalysisMethodNames(clause);
    const reference = /(?:这|那|该)(?:一)?(?:条|根|些|个|张|幅)?\s*(?:的\s*)?(?:(?:上升|下降|支撑|阻力|压力|水平|趋势)\s*)*(?:线|图(?:表|形)?|标注|中枢|分型|笔|线段|形态)|(?:当前|目前|现有)(?:的)?\s*(?:图形|图表|标注|线条|趋势线)|(?:刚才|之前|上次|已画|已有|当前图上|图上|图中|图里).{0,14}(?:线|图|标注|中枢|分型|笔|线段|形态)|\b(?:this|that|these|those|previous|saved|existing)\s+(?:(?:rising|falling|upward|downward|trend|support|resistance|horizontal)\s+)*(?:chart|drawing|annotation|line|pattern|mark)s?\b/i.test(referenceText);
    return reference && /解释|说明|解读|为什么|为何|什么意思|怎么(?:画|来)|依据|\b(?:explain|describe|interpret|why|meaning|basis)\b/i.test(clause);
  });
}

export function chartExplanationConflict(message: string): string | undefined {
  if (!isChartExplanationRequest(message)) return;
  const clauses = chartEditClauses(message).clauses;
  if (clauses.some(clause => /重新(?:分析|画|绘制|标注)|分析(?:一下)?(?:当前|最新|实时)|(?:当前|最新|实时)(?:行情|走势).{0,8}分析|\b(?:reanaly[sz]e|redraw|analy[sz]e\s+(?:the\s+)?(?:current|latest|live))\b/i.test(clause)
    || /^(?:(?:再|另外|然后|并|也|帮我|请|给我)\s*)*(?:画|绘制|补画|标注|标出|增加|加上)|(?:并|然后|再)\s*(?:画|绘制|补画|标注|标出)|\b(?:and|then)\s+(?:draw|plot|mark|annotate)\b/i.test(clause)))
    return '图形解释沿用原分析快照；请将解释与重新分析或画线分开发送。';
}

export function chartEditConflict(message: string) {
  const parsed = chartEditClauses(message);
  return parsed.commands.length && parsed.clauses.some(part => /重新分析|分析(?:一下)?(?:当前|最新|实时)|(?:当前|最新|实时)(?:行情|走势).{0,8}分析|\b(?:reanaly[sz]e|analy[sz]e\s+(?:the\s+)?(?:current|latest|live))\b/i.test(part))
    ? '图形编辑沿用原分析快照；请将编辑与最新行情分析分开发送。' : undefined;
}
