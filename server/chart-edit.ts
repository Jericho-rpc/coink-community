import { matchesChanCenterRequest, matchesChanSegmentRequest, matchesHarmonicRequest, requestedStructureKinds, matchesChartPatternRequest, matchesElliottRequest, matchesChanRequest, unsupportedChanRequests, unsupportedDrawingRequests, matchesSupportedDrawingRequest } from '../shared/chart-request.ts';
import type { AiDrawing, ChartEditStep, ChartEvidence, ChartOperation } from '../shared/chart.ts';
import { chartEditClauses, startsDrawingRequest, preservationSelectionRequest, preservesDrawingLayer, isChartPreservationRequest } from '../shared/chart-edit.ts';
import { readExplicitChartPrices, withoutExplicitChartPrices } from '../shared/chart-price.ts';
import { stripDrawingQuotes } from '../shared/free-drawing-request.ts';
export { chartEditClauses } from '../shared/chart-edit.ts';

const deletion = /删除|删掉|去掉|移除|清空|\b(?:remove|delete|clear)\b/i;
const keep = /只保留|仅保留|\bkeep\s+only\b/i;
const hiding = /隐藏|\bhide\b/i;
const showing = /显示|\bshow\b/i;
const exactIdIn = (command: string, id: string) => new RegExp(`(?<![\\w:-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w:-])`, 'u').test(command);
const globalTarget = (command: string) => command
  .replace(/(?:线宽|line\s*width)\s*(?:(?:改|设|调)(?:为|成|到)|设置为|[为是:：=])?\s*\d+(?:\.\d+)?/gi, '')
  .replace(/(?:改成|改为|换成|换为|设为|设置为|改)(?:红色?|蓝色?|绿色?|紫色?|虚线|实线)/g, '')
  .replace(/\b(?:please|remove|delete|clear|hide|show|all|everything|ai|drawings?|annotations?|lines?)\b/gi, '')
  .replace(/请|帮我|麻烦|把|将|当前会话|当前|全部|所有|图形|标注|画线|绘图|线条|线|删除|删掉|去掉|移除|清空|隐藏|显示|的|都|AI/gi, '')
  .replace(/[\s\p{P}]/gu, '') === '';

export function planChartEdits(message: string, method: string, initial: AiDrawing[], evidence: ChartEvidence[], price: number, lastTouched?: string, recentTargetIds?: readonly string[]): { handled: boolean; editOnly: boolean; operations: ChartOperation[]; notices: string[]; steps: ChartEditStep[]; rejected?: boolean } {
  const parsed = chartEditClauses(message), commands = parsed.commands;
  const notices: string[] = [], operations: ChartOperation[] = [];
  const instructions = parsed.allClauses.filter(clause => parsed.commands.includes(clause) || parsed.preservations.includes(clause) || parsed.negations.includes(clause));
  const steps: ChartEditStep[] = instructions.map(command => ({ command, status: parsed.negations.includes(command) ? 'declined' : 'not-executed', targetIds: [], operationCount: 0,
    ...(parsed.negations.includes(command) ? { note: '按否定要求跳过，未执行。' } : {}) }));
  let current = Math.max(0, steps.findIndex(step => step.status === 'not-executed'));
  const fail = (notice: string) => ({ handled: true, editOnly: true, operations: [] as ChartOperation[], notices: [notice + ' 本轮未改变图形。'], rejected: true,
    steps: steps.map((step, index) => index === current ? { ...step, status: 'failed' as const, note: notice }
      : step.status === 'prepared' ? { ...step, status: 'cancelled' as const, note: '整组取消，未提交此步。' } : step) });
  const preservationOnly = isChartPreservationRequest(message);
  if (!commands.length && !preservationOnly) return { handled: parsed.declined, editOnly: false, operations, notices: parsed.declined ? ['已保留现有AI图形，没有执行否定的编辑指令。'] : notices, steps };
  if (commands.some(startsDrawingRequest)) return fail('无法确定同一分句中编辑与新绘图的范围，请用逗号分开写明每项操作及其目标。');
  if (!initial.length) return fail('当前会话还没有可修改的AI图形；手绘图形不会被修改。');
  const protectedIds = new Set<string>();
  for (const preservation of parsed.preservations) {
    current = instructions.findIndex((clause, index) => clause === preservation && steps[index].status === 'not-executed');
    if (preservesDrawingLayer(preservation)) { initial.forEach(drawing => protectedIds.add(drawing.id)); steps[current] = { ...steps[current], status: 'protected', targetIds: initial.map(d => d.id) }; continue; }
    // A plain preservation clause protects its whole named category. A
    // demonstrative, count or recent reference still needs an exact target.
    const scopedPreservation = preservationSelectionRequest(stripDrawingQuotes(preservation));
    const preserveCategory = !/(?:这|那|该)|刚才|最近|最后|(?:一|两|二|\d+)\s*(?:条|根|个)|\b(?:this|that|these|those|last|latest|recent|one|two|\d+)\b/i.test(preservation);
    const selection = planChartEdits(preserveCategory ? scopedPreservation.replace('只保留', '只保留所有') : scopedPreservation, method, initial, evidence, price, lastTouched, recentTargetIds);
    if (selection.notices.length) return fail('无法确定要保留的图形：' + selection.notices.join(' '));
    const excluded = new Set(selection.operations.flatMap(operation => operation.action === 'remove' ? [operation.id] : []));
    const protectedDrawings = initial.filter(drawing => !excluded.has(drawing.id));
    protectedDrawings.forEach(drawing => protectedIds.add(drawing.id));
    steps[current] = { ...steps[current], status: 'protected', targetIds: protectedDrawings.map(d => d.id) };
  }
  if (preservationOnly) return { handled: true, editOnly: true, operations, steps, notices: ['现有AI图形保持原样；没有新增、移除或重新计算图形。'] };
  let objects = structuredClone(initial);
  let touchedIds = [...new Set(recentTargetIds ?? (lastTouched ? [lastTouched] : []))];
  const ambiguous = () => fail('无法唯一确定要修改的图形。请点击图上标注或在图形列表中选择目标，在“图形依据”中准备删除指令；也可以给出完整图形ID。批量操作请明确写“所有”及类别。');
  for (const originalCommand of commands) {
    const command = stripDrawingQuotes(originalCommand);
    current = instructions.findIndex((clause, index) => clause === originalCommand && steps[index].status === 'not-executed');
    if (/手绘|手动(?:画|绘)|\bmanual(?:ly)?\b/i.test(command)) return fail('聊天图形编辑仅支持当前会话AI图形；手绘请在图表手绘管理中点选，未用AI图形替代该目标。');
    if (/(?<!只|仅)保留|保持|\b(?:keep(?!\s+only\b)|preserve|retain)\b/i.test(command)) return fail('请用逗号分开编辑目标和保留要求，以免混淆操作范围。');
    const unsupported = unsupportedDrawingRequests(command, method);
    if (unsupported.length && !initial.some(d => matchesSupportedDrawingRequest(d, command, method))) return fail(`尚未实现所请求的${unsupported.join('、')}，未把其他图形当作该目标修改。`);
    const unsupportedChan = method === '缠论' ? unsupportedChanRequests(command) : [];
    if (unsupportedChan.length && !initial.some(d => d.category?.startsWith('chan-') && matchesChanRequest(d, command))) return fail(`尚未实现所请求的${unsupportedChan.join('、')}，不能把现有图形当作该目标修改。`);
    const actions = [deletion, keep, hiding, showing].filter(pattern => pattern.test(command));
    if (actions.length > 1) return fail('同一句包含不同图形操作，请用逗号分开写明每项操作及其目标。');
    const kinds = requestedStructureKinds(command, method);
    const byIds = objects.filter(drawing => exactIdIn(command, drawing.id));
    const explicitIds = command.match(/\b(?:ai|plan):[\w:-]+|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}[\w:-]*/gi) ?? [];
    if (explicitIds.some(id => !objects.some(drawing => drawing.id === id))) return fail('指定的图形ID不在当前会话图形中，请重新点选目标并核对完整ID。');
    const textTarget = /文字|文本|\btexts?\b/i.test(stripDrawingQuotes(command));
    if (textTarget && kinds.length && !byIds.length) return fail('文字对象与结构类别的范围不明确，请用逗号分开或提供完整图形ID。');
    if (textTarget && byIds.some(drawing => drawing.type !== 'text')) return fail('指定ID不是独立文字对象，未将线条上的标签当作文字删除。');
    let named = textTarget ? objects.filter(drawing => drawing.type === 'text')
      : kinds.length ? objects.filter(drawing => drawing.category && kinds.includes(drawing.category))
      : /支撑/.test(command) ? objects.filter(drawing => /支撑/.test(drawing.label))
      : /阻力|压力/.test(command) ? objects.filter(drawing => /阻力|压力/.test(drawing.label))
      : /水平线/.test(command) ? objects.filter(drawing => drawing.type === 'horizontal')
      : /趋势线/.test(command) ? objects.filter(drawing => drawing.type === 'trend') : [];
    const specified = textTarget || kinds.length > 0 || /支撑|阻力|压力|水平线|趋势线/.test(command);
    named = named.filter(drawing => matchesChanCenterRequest(drawing, command) && matchesChanSegmentRequest(drawing, command) && matchesHarmonicRequest(drawing, command) && matchesChartPatternRequest(drawing, command) && matchesElliottRequest(drawing, command) && matchesChanRequest(drawing, command));
    named = named.filter(drawing => matchesSupportedDrawingRequest(drawing, command, method));
    // An explicit ID-only visibility/delete command names an existing object, not a new school pattern.
    const exactOperation = byIds.length === 1 && !unsupported.length && !specified && actions.length === 1 && !keep.test(command)
      && globalTarget(command.replace(byIds[0].id, ''));
    if (!exactOperation && byIds.some(drawing => !matchesSupportedDrawingRequest(drawing, command, method))) return fail('图形ID不属于已支持的独立请求，未用它替代尚未实现的功能。');
    if (byIds.some(drawing => !matchesChanRequest(drawing, command))) return fail('图形ID与指定的缠论功能不一致，不能冒称背驰、买卖点或走势类型。');
    if (byIds.some(drawing => !matchesElliottRequest(drawing, command))) return fail('图形ID与指定的波浪类型不一致，不能将外层候选冒称其他浪型。');
    if (byIds.some(drawing => !matchesChartPatternRequest(drawing, command))) return fail('图形ID与指定或排除的图表形态不一致，请明确选择目标。');
    if (byIds.some(drawing => !matchesChanCenterRequest(drawing, command) || !matchesChanSegmentRequest(drawing, command))) return fail('图形ID与指定的缠论层级不一致，请明确选择目标。');
    if (byIds.some(drawing => !matchesHarmonicRequest(drawing, command))) return fail('图形ID与指定的谐波类型不一致，请明确选择目标。');
    const all = /全部|所有|清空|\b(?:all|everything|clear)\b/i.test(command);
    if (all && !specified && !byIds.length && !globalTarget(command)) return fail('无法确定“所有”限定的图形范围，请明确类别或图形ID。');
    const statusFilter = command.replace(/(?:递归)?走势(?:类型)?候选/g, '走势结构');
    if (/上方|下方|大于|小于|高于|低于|失效|无效|已确认|待确认|候选/.test(statusFilter)) return fail('当前编辑不支持按价格位置或确认状态筛选，请指定类别或图形ID。');
    const sourceColor = command.replace(/(?:改|换|设|调)(?:为|成|到|置为)?[红绿蓝紫]色?/g, '');
    if (/[红绿蓝紫]|\b(?:red|green|blue|purple)\b/i.test(sourceColor)) return fail('当前编辑不支持按颜色筛选，请点选图形，在“图形依据”中准备删除指令，或指定完整图形ID。');
    const top = /顶分型|顶部(?:的)?分型/.test(command), bottom = /底分型|底部(?:的)?分型/.test(command);
    if (top !== bottom && !/顶底|底顶/.test(command)) named = named.filter(drawing => drawing.category !== 'chan-fractal' || (drawing.fractalKind ?? (/顶/.test(drawing.label) ? 'high' : /底/.test(drawing.label) ? 'low' : undefined)) === (top ? 'high' : 'low'));
    const recent = /刚才|最近|最后|\b(?:last|latest|recent)\b/i.test(command);
    // An unrecognized named target is never permission to edit the last
    // unrelated drawing. Only a generic recent-reference can use that fallback.
    const genericRecent = withoutExplicitChartPrices(command)
      .replace(/刚才|最近|最后|那|这|(?:一|两|二|[12])\s*(?:条|根|个)|条|根|个/g, '')
      .replace(/\b(?:last|latest|recent|most|the|that|this|one|two|[12])\b/gi, '');
    if (recent && !specified && !byIds.length && !globalTarget(genericRecent)) return fail('无法匹配指定的图形名称，未将最近的其他图形当作目标。');
    const pool = byIds.length ? byIds : specified ? named : objects;
    // Anchor times describe market evidence, not when an object was edited.
    // The caller supplies the whole latest edit group; its array order is not
    // permission to choose one member of a batch.
    const touched = pool.filter(drawing => touchedIds.includes(drawing.id));
    let targets = byIds.length ? byIds : recent ? touched : specified ? named : all ? objects : [];
    steps[current].targetIds = targets.map(d => d.id);
    const count = /(?<!\d)(?:两|二|2)\s*(?:条|根|个)|\b(?:two|2)\s+(?:lines?|drawings?|levels?)\b|\bkeep\s+only\s+(?:two|2)(?![\d.,])/i.test(command) ? 2
      : /(?<!\d)(?:一|1)\s*(?:条|根|个)|\b(?:one|1)\s+(?:lines?|drawings?|levels?)\b|\bkeep\s+only\s+(?:one|1)(?![\d.,])/i.test(command) ? 1 : 0;
    const singular = /(?:这|那|该)(?:一)?(?:条|根|个|张|幅)|(?:这|那|该)(?:支撑|阻力|压力|水平|趋势)线|\b(?:this|that)\b/i.test(command);
    const pluralReference = /(?:这|那)些|\b(?:these|those)\b/i.test(command);
    if (singular && !specified && !byIds.length && !recent) {
      const genericTarget = genericRecent.replace(/该|只保留|仅保留|移动(?:到)?|移到|移至|调整到|价位|价格|到|\b(?:keep\s+only|move|to|at|price)\b/gi, '');
      if (!globalTarget(genericTarget)) return fail('无法匹配指定的图形名称，未将其他AI图形当作该目标。请点选图形或提供完整图形ID。');
      targets = pool;
    }
    if (pluralReference && !all && !byIds.length) return ambiguous();
    if (singular && (all || count === 2 || byIds.length > 1)) return ambiguous();
    if (recent && !byIds.length && targets.length !== (count || 1)) return ambiguous();
    if (singular && targets.length !== 1) return ambiguous();
    if (targets.length > 1 && !all && !byIds.length && !count) return ambiguous();
    if (keep.test(command)) {
      if (count) {
        targets = recent || singular ? targets : specified || byIds.length ? pool : objects.filter(drawing => drawing.type === 'horizontal');
        if (targets.length > count) return ambiguous();
        if (targets.length < count) return fail('当前符合目标的图形数量不足，请先标出所需结构。');
      } else if (!specified && !byIds.length) return fail('请明确要保留的图形类别、ID，或一条/两条关键水平线。');
      if (!targets.length) return fail('当前没有符合保留条件的图形，已保留其他图形。');
      const removed = objects.filter(drawing => !protectedIds.has(drawing.id) && !targets.some(target => target.id === drawing.id));
      steps[current] = { ...steps[current], status: removed.length ? 'prepared' : 'unchanged', targetIds: [...new Set([...targets, ...removed].map(d => d.id))], operationCount: removed.length, note: '仅移除保留范围以外且未受保护的对象。' };
      operations.push(...removed.map(drawing => ({ action: 'remove' as const, id: drawing.id })));
      objects = objects.filter(drawing => !removed.includes(drawing));
      if (removed.length) touchedIds = [];
      continue;
    }
    if (count) {
      if (targets.length !== count) return fail('指定数量与可确定的目标不一致，请加上“最近”或给出图形ID。');
    }
    if (!targets.length) return fail(specified || byIds.length ? '当前没有符合指定条件的AI图形。' : '目标不明确，请指定图形类别、ID或“刚才那条线”。');
    steps[current].targetIds = targets.map(d => d.id);
    const protectedCount = targets.filter(drawing => protectedIds.has(drawing.id)).length;
    targets = targets.filter(drawing => !protectedIds.has(drawing.id));
    if (!targets.length) { notices.push('指定目标已按保留要求维持原状态。'); steps[current].status = 'protected'; steps[current].note = '目标已受保留要求保护，未修改。'; continue; }
    steps[current].status = 'prepared'; steps[current].operationCount = targets.length;
    if (protectedCount) steps[current].note = `${protectedCount} 个目标受保留要求保护，保持原样。`;
    if (deletion.test(command)) {
      operations.push(...targets.map(drawing => ({ action: 'remove' as const, id: drawing.id })));
      objects = objects.filter(drawing => !targets.some(target => target.id === drawing.id));
      touchedIds = [];
      continue;
    }
    const hidden = hiding.test(command) ? true : showing.test(command) ? false : undefined;
    const color = /红/.test(command) ? '#d95868' : /绿/.test(command) ? '#209d82' : /蓝/.test(command) ? '#5277d5' : /紫/.test(command) ? '#9a74c2' : undefined;
    const lineStyle = /虚线/.test(command) ? 'dashed' as const : /实线/.test(command) ? 'solid' as const : undefined;
    const unresolvedChange = command
      .replace(/(?:改(?:为|成)?|换(?:为|成)|改用|设为|设置为)(?:[红绿蓝紫]色?|虚线|实线)/g, '')
      .replace(/(?:线宽|line\s*width)\s*(?:(?:改|设|调)(?:为|成|到)|设置为|[为是:：=])?\s*\d+(?:\.\d+)?/gi, '');
    if (/改|修改|设置|换|加粗|加细|变粗|变细|透明|字号|字体|点线|点划线/.test(unresolvedChange)) return fail('本步包含尚不支持或不明确的属性修改；请只指定颜色、虚实线、线宽、显隐或水平线价位。');
    const widthMatch = command.match(/(?:线宽|line\s*width)\s*(?:(?:改|设|调)(?:为|成|到)|设置为|[为是:：=])?\s*(\d+(?:\.\d+)?)/i);
    const lineWidth = widthMatch ? Number(widthMatch[1]) : undefined;
    if (lineWidth !== undefined && (!Number.isInteger(lineWidth) || lineWidth < 1 || lineWidth > 4)) return fail('线宽只支持1至4的整数。');
    const moving = /移动|移到|移至|移动到|调整到|\bmove\b/i.test(command);
    const prices = moving ? readExplicitChartPrices(command) : undefined;
    if (prices?.issue) return fail(prices.issue);
    const values = [...new Set(prices?.prices.map(price => price.value))];
    if (values.length > 1) return fail('一次移动操作请指定一个新价位；不同价位请分句写明对应图形。');
    const priceAnchor = values.length === 1 ? evidence.find(item => item.kind === 'user' && item.point.price === values[0]) : undefined;
    if (moving && !priceAnchor) return fail('请为移动操作提供明确的新价位。');
    if (priceAnchor && targets.some(drawing => drawing.type !== 'horizontal')) return fail('移动到价位目前只支持水平线；趋势线需要两个明确端点。');
    if (priceAnchor) notices.push('移动后的水平线是用户指定价位的辅助线；原结构判定、确认状态和评分已撤下。');
    if (!priceAnchor && !color && !lineStyle && lineWidth === undefined && hidden === undefined) return fail('请给出明确的新价位、颜色、虚实线、线宽或隐藏状态。');
    const updates: ChartOperation[] = targets.map(drawing => ({ action: 'update', id: drawing.id,
      ...(priceAnchor ? { anchors: [priceAnchor.id], label: '用户调整价位' } : {}), ...(color ? { color } : {}),
      ...(lineStyle ? { lineStyle } : {}), ...(lineWidth !== undefined ? { lineWidth } : {}), ...(hidden !== undefined ? { hidden } : {}) }));
    operations.push(...updates);
    touchedIds = targets.map(drawing => drawing.id);
    objects = objects.map(drawing => {
      const update = updates.find(operation => 'id' in operation && operation.id === drawing.id);
      if (update?.action !== 'update') return drawing;
      const next: AiDrawing = priceAnchor ? { id: drawing.id, type: drawing.type, points: [{ ...priceAnchor.point }], label: '用户调整价位', color: drawing.color,
        evidenceIds: [priceAnchor.id], originRunId: drawing.originRunId, updatedRunId: drawing.updatedRunId,
        lineStyle: drawing.lineStyle, lineWidth: drawing.lineWidth, hidden: drawing.hidden } : drawing;
      return { ...next, ...(update.hidden !== undefined ? { hidden: update.hidden } : {}), ...(color ? { color } : {}),
        ...(lineStyle ? { lineStyle } : {}), ...(lineWidth !== undefined ? { lineWidth } : {}) };
    });
  }
  if (operations.length > 80) return fail('本轮图形操作超过80项，请分批操作。');
  return { handled: true, editOnly: true, operations, notices, steps };
}
