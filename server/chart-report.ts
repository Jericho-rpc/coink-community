import type { ChartState } from '../shared/chart.ts';
import { unsupportedDrawingRequests } from '../shared/chart-request.ts';
import { formatPrice } from '../shared/price-format.ts';
import { drawingSources, drawingSourceNotices, drawingSnapshotNote } from '../shared/drawing-provenance.ts';
import { chanMovementPartName } from '../shared/chan-movement.ts';
import { formatMarketTime, marketTimeZoneLabel } from '../shared/market-time.ts';
import { priceActionFacts } from '../shared/price-action.ts';
import { chartSelectionReceiptsSchema } from '../shared/chart-selection.ts';
import { drawingLineGeometry, lineGeometryDescription } from '../shared/line-geometry.ts';
import { regionBoundaryFacts } from '../shared/region-geometry.ts';
import { smcEventFacts } from '../shared/smc-structure.ts';

/** A short supplied justification is a record, not a claim about internal reasoning. */
export function chartSelectionMarkdown(state: ChartState): string {
  if (state.selectionReceipts === undefined) return state.objects.length ? '图形选择记录：此旧记录未保存选择来源与理由，不能从规则形成说明补推模型选择过程。' : '';
  const parsed = chartSelectionReceiptsSchema.safeParse(state.selectionReceipts);
  if (!parsed.success) return '图形选择记录不完整，选择来源与理由尚未确认；未补造历史回执。';
  return parsed.data.map(receipt => {
    const origin = receipt.runId === state.runId ? '本轮' : '原分析';
    const actor = receipt.source === 'model' ? '模型' : '本地规则';
    const reason = receipt.reasonStatus === 'not-provided' ? '模型未提供单独选择理由；规则形成说明不代表模型选择过程。'
      : (receipt.source === 'model' ? '模型提供的选择说明：' : '本地选择策略：') + receipt.reason;
    return `### ${origin}${actor}选择记录\n${receipt.selectedIds.length ? '选择结构：' + receipt.selectedIds.join('、') + '。' : '已评估该方法的候选，本次没有选择结构；这不等于行情数据缺失。'}\n\n${reason}${origin === '原分析' ? '\n\n此为保留的原选择记录，本轮编辑或解释未重新作出该选择。' : ''}`;
  }).join('\n\n');
}

/** Keep general scan conventions available in the evidence drawer. Operational
 * notices (missing targets, retained layers, etc.) still belong in the answer. */
export function chartOperationNotices(state: ChartState) {
  const conventions = new Set(state.drawingMethod?.notices ?? []);
  return [...new Set([...state.notices.filter(notice => !conventions.has(notice) || notice.startsWith('道氏结构观察：')), ...drawingSourceNotices(state)])];
}

/** Report saved user auxiliary anchors even when the main answer is a market
 * analysis or an edit summary. Model prose cannot replace this numeric receipt. */
export function userPriceReportMarkdown(state: ChartState): string {
  const changed = new Set(state.changes.filter(change => change.action !== 'remove').map(change => change.id));
  const prices = state.objects.filter(object => changed.has(object.id) && object.updatedRunId === state.runId
    && !object.structureId
    && (object.explanation?.startsWith('按用户明确请求创建的辅助图形') || object.label === '用户指定价位' || object.label === '用户调整价位' || object.label.startsWith('用户指定几何') || object.label.startsWith('用户指定向右') || object.label.startsWith('用户指定无限')));
  return prices.length ? `### 指定价位核对\n${prices.map(object => {
    const line = drawingLineGeometry(object);
    return `- ${object.label}：${object.points.map(p => `${formatPrice(p.price)}（UTC秒 ${p.time}）`).join(' → ')}。${object.type === 'horizontal' ? '无限水平线，向时间两侧延伸。' : line ? lineGeometryDescription(line) + '。' : ''}`;
  }).join('\n')}\n\n以上为用户指定的辅助标注，不是计算确认的支撑、阻力或交易信号。` : '';
}

/** The drawing plan has already applied category, subtype, direction, exclusions
 * and budgets. A focused answer does not need the rest of the school's catalog. */
export function focusedChartContext(state: ChartState) {
  const ids = new Set(state.drawingMethod?.recommendedIds ?? []);
  const structures = state.structures?.filter(structure => ids.has(structure.id));
  const objects = state.objects.filter(object => object.updatedRunId === state.runId || object.structureId && ids.has(object.structureId));
  const { candles: _candles, ...snapshot } = state.snapshot;
  return { ...state, snapshot, structures,
    objects, drawingSources: drawingSources(state, objects),
    drawingMethod: state.drawingMethod ? { ...state.drawingMethod, notices: undefined } : undefined,
    notices: chartOperationNotices(state) };
}

export function drawingReportMarkdown(state: ChartState, message: string, details = true, mode: 'prepared' | 'explanation' | 'created' = 'prepared') {
  const explaining = mode === 'explanation';
  const current = explaining ? state.objects : state.objects.filter(object => mode === 'created'
    ? state.changes.some(change => change.action === 'create' && change.id === object.id)
    : object.updatedRunId === state.runId);
  const unsupported = unsupportedDrawingRequests(message, state.drawingMethod?.school ?? '');
  const sections = [explaining
    ? `本轮解释原分析快照中的 ${current.length} 项 AI 图形，保留原有锚点与显示状态；没有重新获取行情或修改图形。${current.length > 1 ? '图中有多项标注，请按图形名称对应依据；如需解释某一项，请提供其名称或 ID。' : current.length ? '' : '原图没有 AI 标注，无法据此解释手绘对象。'}`
    : current.length
    ? `本轮准备了 ${current.length} 项图形：${current.map(object => object.label || object.type).join('、')}。实际显示结果见图表状态。`
    : state.objects.length ? '本轮没有准备新的匹配图形，现有 AI 图层保留；不代表所请求的结构已找到。'
      : '当前样本没有符合本次要求的可绘制结构，未补造图形。'];
  if (details) {
    const described = new Set<string>();
    for (const object of current) {
      const number = formatPrice;
      const trend = object.category === 'trend' && object.type === 'trend';
      const anchorPoints = object.trendLine?.anchors ?? object.points;
      const anchors = anchorPoints.map((point, index) => `${object.pointLabels?.[index] ?? (anchorPoints.length === 1 ? '价位' : `点${index + 1}`)} ${number(point.price)}${object.trendLine ? `（${formatMarketTime(point.time, 'candle')} ${marketTimeZoneLabel}）` : ''}`).join(' → ');
      const subdivisions = object.elliott?.subdivisions;
      const matched = subdivisions?.legs.filter(leg => leg.state === 'matched').length ?? 0;
      const facts = [...new Set([
        explaining ? `图形 ID：${object.id}；当前${object.hidden ? '隐藏' : '显示'}。` : undefined,
        `${trend ? object.trendLine ? '真实拐点锚点' : '绘制端点' : '实际锚点'}：${anchors}。`,
        object.trendLine ? `两个拐点各经左右 ${object.trendLine.pivotWidth} 根已收盘K线确认，${formatMarketTime(object.trendLine.observedAt, 'snapshot')} ${marketTimeZoneLabel} 后可观测；绘图右端 ${number(object.points.at(-1)!.price)} 是按斜率延伸的位置，不是第二拐点或预测目标。` : trend ? '此旧记录未分别保存真实拐点锚点与确认宽度，绘制端点不能当作两个真实拐点。' : undefined,
        ...(object.priceAction ? priceActionFacts(object.priceAction) : []),
        ...(object.region ? regionBoundaryFacts(object.region) : []),
        ...(object.smc ? smcEventFacts(object.smc) : []),
        ...(object.category === 'price-action' && !object.priceAction ? ['此旧记录没有裸K形态几何与语境，不能用当前行情补造。'] : []),
        drawingSnapshotNote(state, object),
        object.chanCandleCenter ? `最低观察级别为${object.chanCandleCenter.interval}；三根连续已收盘原始K线的交集为 ${number(object.chanCandleCenter.low)}–${number(object.chanCandleCenter.high)}，第三根收盘后（${formatMarketTime(object.chanCandleCenter.formedAt, 'snapshot')} ${marketTimeZoneLabel}）可观测。只记录初始三根，未推断走势终结。` : undefined,
        object.chanCenter?.detail?.previous?.expansion ? (() => {
          const expansion = object.chanCenter.detail.previous.expansion, overlap = expansion.first.overlap;
          return `本层中枢扩张数值关系在本次划分中首次可观测于${new Date(expansion.observedAt * 1000).toISOString()}；${overlap ? overlap.low === overlap.high ? `当步波动仅接触 ${number(overlap.low)}` : `当步波动交叠 ${number(overlap.low)}–${number(overlap.high)}` : ''}。此交叠不是高级别中枢核心，不确认完整走势终结。`;
        })() : undefined,
        object.chanMovement?.expansionClusters?.length ? `候选内部存在${object.chanMovement.expansionClusters.length}组相邻中枢扩张数值关系；按各对中枢的首次可观测证据连接。不能继续视为同层单向趋势，也不把两两交叠区合并成高级别核心。` : undefined,
        object.chanMovement?.decomposition ? (() => {
          const { parts, lastCenter } = object.chanMovement.decomposition;
          const order = parts.map(part => `${chanMovementPartName(part)}（输入${part.inputStart + 1}–${part.inputEnd + 1}）`).join(' → ');
          const macd = lastCenter?.comparison.macd;
          return `连续组成：${order}。${lastCenter ? `最后中枢两侧比较${chanMovementPartName(parts[lastCenter.beforePartIndex])}与${chanMovementPartName(parts[lastCenter.afterPartIndex])}；${macd?.status === 'available' ? `同向MACD面积 ${number(macd.area.earlier)} → ${number(macd.area.later)}` : 'MACD预热不足'}。` : '最后中枢两侧暂无完整可比较的已确认同向组成。'}这些区间尚未确认为完整走势类型，不确认走势终结或背驰。`;
        })() : undefined,
        object.chanExcursion ? (() => {
          const { attempt } = object.chanExcursion;
          return attempt.retest ? `首次回试实际${attempt.direction === 'up' ? '最低' : '最高'} ${number(attempt.retest.extreme.price)}，${attempt.retest.state === 'returned' ? '已触及固定核心（边界相等计入）' : '当次实际范围保持在核心外'}；${formatMarketTime(attempt.retest.observedAt, 'snapshot')} ${marketTimeZoneLabel} 后可观测。菱形为实际极值，连线为结构端点。${attempt.laterReturn ? `后续已确认单位又触及核心，${formatMarketTime(attempt.laterReturn.observedAt, 'snapshot')} ${marketTimeZoneLabel} 后可观测；不抹除原回试在外记录。` : ''}尚未验证完整次级别走势，不确认第三类买卖点。`
            : '紧接回试尚未确认，本轮只画已确认的端点越界单位；没有补画回试路径或买卖点。';
        })() : undefined,
        object.basis?.factors[0] ?? object.explanation ?? (explaining ? '原图未保存形成依据，无法补充判定规则；以上坐标仅说明这项标注的位置。' : undefined),
        object.elliott?.ratios.length ? `实测比例：${object.elliott.ratios.map(ratio => `${ratio.name}=${number(ratio.value)}`).join('，')}。` : undefined,
        object.elliott?.truncatedFifth ? `截短依据：第3浪终点 ${number(object.elliott.truncatedFifth.thirdEnd.price)}，第5浪终点 ${number(object.elliott.truncatedFifth.fifthEnd.price)}；不足价差 ${number(object.elliott.truncatedFifth.shortfall)}。第5腿内部五段必要条件匹配，仍不确认完整浪型或反转。` : undefined,
        subdivisions ? `一级子浪 ${subdivisions.expected.join('-')}：${matched}/${subdivisions.legs.length} 腿满足一级必要价格条件；${subdivisions.state === 'matched' ? '不等于完整递归浪型或调整结束已确认' : '其余腿尚未解析，不等于浪型必然无效'}。` : undefined,
        object.basis?.invalidation,
      ].filter((value): value is string => Boolean(value)))];
      const key = facts.join('\n');
      if (!key || described.has(key)) continue;
      described.add(key);
      sections.push(`### ${object.label || '图形依据'}\n${facts.map(fact => `- ${fact}`).join('\n')}`);
    }
  }
  if (unsupported.length) sections.push(`尚未实现所请求的${unsupported.join('、')}；本轮未用其他图形替代这些功能。`);
  sections.push(...chartOperationNotices(state));
  const selection = chartSelectionMarkdown(state);
  if (selection) sections.push(selection);
  const source = state.snapshot.isDemo ? '演示行情' : `${state.snapshot.source} 图表快照`;
  sections.push(`数据：${state.symbol} · ${state.interval} · ${source}，采集于 ${formatMarketTime(state.snapshot.capturedAt, 'snapshot')} ${marketTimeZoneLabel}。完整规则与核验明细见“AI 图形”。`);
  return sections.join('\n\n');
}
