import type { AiDrawing, ChartState } from '../shared/chart.ts';
import { formatPrice } from '../shared/price-format.ts';
import { requestedStructureKinds, unsupportedDrawingRequests, matchesSupportedDrawingRequest, matchesChanRequest, matchesChanCenterRequest, matchesChanSegmentRequest, matchesHarmonicRequest, matchesChartPatternRequest, matchesElliottRequest } from '../shared/chart-request.ts';

const completedDrawing = /已(?:经)?(?:成功)?(?:在图(?:表)?上)?(?:绘制|画出|画了|标注|标出|新增|添加|补画|准备)|(?:本轮|这次|我)(?:已)?(?:绘制了|画出了|标注了|新增了|补画了)|\b(?:have|has)\s+(?:drawn|plotted|annotated|added)\b|\b(?:drew|plotted|annotated|added)\b/i;
const hypothetical = /如果|假如|若|一旦|待到|需要|可以|建议|不应|不能|不得|不要|未能|尚未|没有|并未|并非|不是|尚不|不(?:意味着?|表示|代表|等于|说明|证明)|\b(?:if|would|could|should|not|never)\b/i;
const normalized = (value: string) => value.replace(/[*_`]/g, '').trim();
const uncertainTheory = /如果|假如|假设|若|一旦|待到|等待|需要|必须|尚需|可能|或许|疑似|候选|待确认|有待|尚未|未能|没有|并未|并非|不是|不能|不得|不应|不要|不构成|不满足|不属于|未形成|未出现|未确认|未实现|尚不|\b(?:if|unless|would|could|might|may|candidate|pending|unconfirmed|not|never|requires?|needs?|unsupported)\b/i;

/** A definition or a conditional scenario can discuss an unsupported theory.
 * A present-tense claim that this analysis has established it cannot. */
function assertsUnsupportedTheory(clause: string, method: string) {
  if (!unsupportedDrawingRequests(clause, method).length || uncertainTheory.test(clause)) return false;
  return /(?:已(?:经)?|现已|明确|成功)(?:经|被|得到|可以|能够|为|是|构成|判定为|识别为|检测到|[\s:：]){0,6}(?:确认|定型|成立|形成|出现|识别|检测|构成|满足|完成)|(?:当前|目前|现在|本轮|本次|本图|图中|图上|这里|此处|这(?:个|种)?(?:结构|信号|走势|位置)?|该(?:结构|信号|走势|位置))[^。！？!?；;\n]{0,24}(?:就是|属于|构成|满足|形成|出现|具备|成立|确认为|判定为|判为|识别为|是)|(?:确认|定型|成立|形成)(?:了|完成|无误|有效|成功)(?:[\s。！!]|$)|(?:依据|根据|按照|利用|按)[^。！？!?；;\n]{0,30}(?:入场|开仓|做多|做空)|\b(?:(?:have|has|is|are|was|were)\s+(?:(?:now|already|fully|successfully|been)\s+)*(?:confirmed|identified|detected|established|completed)|(?:this|that|it)\s+is\b|(?:currently|now)\b[^.;!?\n]{0,60}\b(?:forms?|confirms?|constitutes?|shows?|is|are)\b)/i.test(clause);
}
function count(value: string) {
  if (/^\d+$/.test(value)) return Number(value);
  const digits: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  let total = 0, digit = 0;
  for (const character of value) {
    if (character in digits) digit = digits[character];
    else { total += (digit || 1) * (character === '百' ? 100 : 10); digit = 0; }
  }
  return total + digit;
}
const matches = (object: AiDrawing, text: string, method: string) => matchesSupportedDrawingRequest(object, text, method)
  && matchesChanRequest(object, text) && matchesChanCenterRequest(object, text) && matchesChanSegmentRequest(object, text)
  && matchesHarmonicRequest(object, text) && matchesChartPatternRequest(object, text) && matchesElliottRequest(object, text);
function names(object: AiDrawing) {
  const primary = normalized(object.label).split(/[·↑↓]/)[0].trim();
  return [primary, ...(/末笔/.test(primary) ? ['末笔'] : []), ...(/线段末段/.test(primary) ? ['线段末段', '待确认末段'] : [])].filter(Boolean);
}

// Only compare an explicit fixed line price with fixed lines of the named kind.
// A trend projection, target, zone, ratio or conditional price is not a fixed
// drawing coordinate. Rounded quotes are compared at their stated precision.
function fixedLinePriceIssues(assertion: string, scope: AiDrawing[]) {
  const issues: string[] = [];
  const stated = /(支撑(?:线|位)?|阻力(?:线|位)?|水平线)(?:的)?(?:价格|价位)?\s*(?:为|是|在|位于|设在|[:：=])\s*\$?([\d,]+(?:\.\d+)?(?:e[+-]?\d+)?)/gi;
  for (const match of assertion.matchAll(stated)) {
    const before = assertion.slice(0, match.index), after = assertion.slice(match.index! + match[0].length);
    if (hypothetical.test(before) || /(?:约|大约|大概|附近|左右|一带|区间|区域)/.test(match[0])
      || /^\s*(?:[%％]|倍|附近|左右|一带|[-–—~～至到])/i.test(after)) continue;
    const kind = match[1].startsWith('支撑') ? 'support' : match[1].startsWith('阻力') ? 'resistance' : undefined;
    const candidates = scope.filter(object => object.type === 'horizontal' && (!kind || object.category === kind));
    if (!candidates.length) continue; // Missing structures are checked separately.
    const subject = before + match[1];
    const references = candidates.flatMap(object => names(object).filter(name => name.length > 2 && subject.includes(name))
      .map(name => ({ object, end: subject.lastIndexOf(name) + name.length })));
    const nearest = Math.max(0, ...references.map(reference => reference.end));
    const matched = references.length ? references.filter(reference => reference.end === nearest).map(reference => reference.object) : candidates;
    const token = match[2].replaceAll(',', ''), value = Number(token);
    const [coefficient, exponent = '0'] = token.toLowerCase().split('e');
    const quantum = 10 ** (Number(exponent) - (coefficient.split('.')[1]?.length ?? 0));
    const matchesPrice = (price: number) => {
      const displayed = Number(formatPrice(price).replaceAll(',', ''));
      const rounded = Math.round(price / quantum) * quantum;
      return [price, displayed, rounded].some(actual => Number.isFinite(actual)
        && Math.abs(actual - value) <= Number.EPSILON * Math.max(Math.abs(actual), Math.abs(value)) * 8);
    };
    if (Number.isFinite(value) && !matched.some(object => object.points.length === 1 && matchesPrice(object.points[0].price)))
      issues.push('回答声称画出的水平价位与该类实际图形坐标不符；请引用图形中的真实价位，不能为迎合文字移动图形。');
  }
  return issues;
}

/** Check explicit chart operations and unsupported theory assertions. This is a
 * contradiction guard, not a semantic proof of every sentence in an answer. */
export function chartNarrativeIssues(content: string, state: ChartState, options: { explaining: boolean; focused: boolean }) {
  const method = state.drawingMethod?.school ?? '', issues = new Set<string>();
  const current = options.explaining ? state.objects : state.objects.filter(object => object.updatedRunId === state.runId);
  const created = state.objects.filter(object => state.changes.some(change => change.action === 'create' && change.id === object.id));
  const clauses = content.replace(/```(?:markdown|md|text|txt|json|javascript|js|typescript|ts)?[ \t]*(?:\r?\n)?/gi, '')
    .split(/[。！？!?；;\n]|[，,](?!\d)|但(?:是)?|\bbut\b/i).map(normalized).filter(Boolean);
  for (const original of clauses) {
    if (/^[“「"].*[”」"](?:是|属于)(?:一个)?错误(?:示例|说法)$/.test(original)) continue;
    const clause = original.replace(/[“”「」"]/g, '');
    if (method === '裸K分析') {
      const qualified = /如果|假如|假设|一旦|若|不能|不得|不应|不要|尚未|未确认|没有|并未|不是|不(?:代表|等于|表示|确认|意味着)|\b(?:if|unless|not|never|cannot|unconfirmed)\b/i.test(clause);
      if (!qualified && /(?:确认|确立|证实|confirm(?:ed|s)?|established).{0,14}(?:反转|reversal)|(?:反转|reversal).{0,14}(?:已(?:经)?确认|得到确认|confirmed|established)/i.test(clause))
        issues.add('裸K几何候选和本地收盘跟随不确认趋势反转，回答不能改写为已确认反转。');
      if (!qualified && /(?:立即|直接|立刻|马上|\bimmediate(?:ly)?\b|\bright now\b).{0,12}(?:入场|开仓|买入|卖出|\benter\b|\bbuy\b|\bsell\b)|(?:入场|开仓|\bentry\b|\benter\b|\bbuy\b|\bsell\b).{0,12}(?:已确认|已触发|confirmed|triggered|immediate(?:ly)?|right now)/i.test(clause))
        issues.add('本轮裸K证据没有确认入场，不能给出已触发或立即入场的断言。');
    }
    if (assertsUnsupportedTheory(clause, method)) issues.add('回答把当前尚未实现或尚未核验的理论结构说成了本次分析已成立，不能据此给出入场依据。');
    const completion = clause.match(completedDrawing);
    if (completion && !hypothetical.test(clause.slice(0, completion.index))) {
      const assertion = clause.slice(completion.index), scope = /图中|图上|已有|之前|原来|原图/.test(clause.slice(0, completion.index)) ? state.objects : current;
      if (options.explaining) issues.add('本轮仅解释原图，没有新增或重画图形。');
      for (const issue of fixedLinePriceIssues(assertion, scope)) issues.add(issue);
      if (unsupportedDrawingRequests(assertion, method).length) issues.add('回答声称画出了当前尚未实现的结构。');
      for (const kind of requestedStructureKinds(assertion, method)) if (!scope.some(object => object.category === kind && matches(object, assertion, method)))
        issues.add('回答声称画出的结构或子类型不在本轮实际图形中。');
      for (const match of assertion.matchAll(/([\d零一二两三四五六七八九十百]+)\s*(?:项|个)\s*(?:AI\s*)?(?:图形|标注|绘图对象)/gi)) {
        const expected = /新增|补画|添加|\badded\b/i.test(assertion.slice(0, match.index)) ? created.length : scope.length;
        if (count(match[1]) !== expected) issues.add(`回答中的图形数量与实际结果不符；本轮准备${current.length}项，其中新增${created.length}项。`);
      }
    }
    if (!options.focused) continue;
    if (/^(?:全部|所有|这些|上述)(?:的)?(?:AI\s*)?(?:图形|结构|标注)(?:[\s:：]|目前|现在|均|都|已经|已|全部){0,8}确认|^(?:all|these)\s+(?:ai\s+)?(?:drawings|structures|annotations)\s+(?:are|have been)\s+(?:(?:now|fully)\s+)*confirmed/i.test(clause)
      && current.some(object => object.status === 'tentative')) issues.add('本轮仍有候选或待确认图形，不能声称全部已确认。');
    const references = current.flatMap(object => names(object).filter(name => clause.includes(name)).map(name => ({ object, name })));
    const longest = Math.max(0, ...references.map(reference => reference.name.length));
    for (const { object, name } of references.filter(reference => reference.name.length === longest && reference.object.status === 'tentative')) {
      const index = clause.indexOf(name), before = clause.slice(Math.max(0, index - 16), index), after = clause.slice(index + name.length);
      const positiveAfter = /^(?:[\s:：·（）()]|当前|现在|目前|现|已|经|都|均|被|完全|确实|为|是){0,8}(?:确认(?:完成|成立|了)?|定型)/.test(after);
      const positiveBefore = /已(?:经)?(?:完全)?(?:确认|定型)(?:的)?\s*$/.test(before);
      if ((positiveAfter || positiveBefore) && !hypothetical.test(before)) issues.add(`${object.label}仍为候选或待确认，不能改写为已确认或已定型。`);
    }
  }
  return [...issues];
}
