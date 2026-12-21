import { createHash } from 'node:crypto';
import { analyzeChan, chanConvention } from './chan.ts';
import { chartStructures } from './chart-structures.ts';
import { chooseStructures, drawingMethod, kindNames } from './chart-evidence.ts';
import { drawingSchool } from '../shared/drawing-schools.ts';
import { harmonicNames } from '../shared/harmonic.ts';
import { matchesChanCenterRequest, matchesChanSegmentRequest, matchesHarmonicRequest, requestedHarmonicFamilies, requestedChanCenterLevels, requestedChanSegmentLevels, chanSegmentLevel, requestedStructureKinds, unsupportedWyckoffRequests, matchesWyckoffRequest, matchesChartPatternRequest, unsupportedChartPatternRequests, matchesElliottRequest, unsupportedElliottRequests, matchesChanRequest, unsupportedChanRequests, matchesSupportedDrawingRequest, unsupportedDrawingRequests } from '../shared/chart-request.ts';
import type { Analysis, MarketData } from '../shared/types.ts';
import type { ChartStructure, ChartState, StructureKind } from '../shared/chart.ts';
import { recentPatternStructures } from '../shared/pattern-groups.ts';
import { dowStructures } from './dow.ts';
import { smcConvention } from '../shared/smc-structure.ts';

export function schoolDrawingPlan(market: MarketData, analysis: Analysis, message: string, priorIds: string[]) {
  const method = analysis.method, requested = requestedStructureKinds(message, method), profile = drawingSchool(method), notices: string[] = [];
  if(analysis.observation && analysis.observation.closed.bars<50) {
    const notices=['连续已收盘样本不足50根，仅保留局部行情观察；本轮未扫描或生成流派结构，已有图层不代表重新确认。'];
    return {structures:[] as ChartStructure[],drawing:{id:'coink-school-v1' as const,name:'Coink 局部行情观察',description:notices[0],school:method,maxDrawings:0,recommendedIds:[] as string[],notices},notices,preserveExisting:true};
  }
  let structures: ChartStructure[], selected: ChartStructure[], maxDrawings = requested.length ? 10 : 6;
  let preserveExisting = false;
  let specification: Pick<NonNullable<ChartState['drawingMethod']>, 'id' | 'name' | 'description'>;
  if (method === '缠论') {
    const chan = analyzeChan(market);
    if (!requested.length && chan.segments.length) maxDrawings = 8;
    structures = chan.structures;
    const candidates = (requested.length ? structures.filter(s => requested.includes(s.kind)) : structures)
      .filter(s => s.kind !== 'chan-candle-center' || requested.includes('chan-candle-center'))
      .filter(s => s.kind !== 'chan-movement' || requested.includes('chan-movement'))
      .filter(s => s.kind !== 'chan-excursion' || requested.includes('chan-excursion'))
      .filter(s => matchesChanCenterRequest(s, message, 1) && matchesChanSegmentRequest(s, message) && matchesChanRequest(s, message));
    const centers = candidates.filter(s => s.kind === 'chan-center');
    const chosenCenters = requested.includes('chan-center') ? centers.slice(-maxDrawings)
      : centers.slice(-2);
    selected = [
      ...candidates.filter(s => s.kind === 'chan-stroke'),
      ...candidates.filter(s => s.kind === 'chan-segment').slice(0, requested.includes('chan-segment') ? maxDrawings : 2),
      ...chosenCenters,
      ...candidates.filter(s => s.kind === 'chan-candle-center').slice(-maxDrawings),
      ...candidates.filter(s => s.kind === 'chan-movement').slice(-maxDrawings),
      ...candidates.filter(s => s.kind === 'chan-excursion').sort((a,b) => a.confirmedAt-b.confirmedAt).slice(-maxDrawings),
      ...candidates.filter(s => s.kind === 'chan-fractal').slice(requested.includes('chan-fractal') ? -6 : -2),
    ].slice(0, maxDrawings);
    const unsupported = unsupportedChanRequests(message);
    if (unsupported.length) {
      preserveExisting = !selected.length;
      notices.push(`尚未实现所请求的${unsupported.join('、')}；未以笔、线段、中枢或普通MACD背离替代，支持的独立请求另行处理。`);
    }
    specification = { id: 'coink-chan-v3', name: 'Coink 缠论画线 v3', description: chanConvention + '默认只取第一层线段中枢；笔级重叠仅在明确请求笔中枢时作对照。更高层线段重叠不等于走势类型递归中枢。走势类型分解、背驰和一二三类买卖点尚未实现。' };
    notices.push(`缠论规则：${chan.bars.length}根连续已收盘K线 → ${chan.merged.length}根合并K线 → ${chan.fractals.length}个分型、${chan.strokes.length}笔、${chan.segments.filter(s => !s.tentative).length}条已确认线段、${chan.segments.filter(s => s.tentative).length}条待确认末段、${chan.centers.length}个笔级中枢、${chan.segmentCenterLevels.flat().length}个线段结构中枢。末笔和待确认末段用虚线；当前同周期线段递归${chan.segmentLevels.length}层，不表示跨周期级别。`);
    if (requested.includes('chan-candle-center')) notices.push('K线中枢将当前图表周期明确设为最低观察级别，逐组三根连续已收盘原始K线取正宽交集；矩形只覆盖这三根，不合并相邻重叠组，也不宣称走势完成或上层递归中枢。');
    if (requested.includes('chan-movement')) notices.push('递归走势候选逐层保留连续子结构和边界内中枢，只提供必要结构分类。一个中枢为盘整候选；多个中枢须同向且DD/GG严格分离，接触或重叠不算分离；所有候选保持虚线，不确认完整走势终结、背驰或买卖点。');
    if (requested.includes('chan-excursion')) notices.push('离开与首次回试路径仅连接同层已确认结构端点；菱形另标回试实际区间极值，端点在外不代表整个区间在外。边界相等计入触及。未确认回试不补画，回试在外不直接确认第三类买卖点。');
    if (!requestedChanCenterLevels(message).length) notices.push('中枢默认采用已确认的第一层线段；笔中枢仅作可单独请求的对照，不以笔级重叠补足线段中枢。');
    if (requested.includes('chan-center') && requestedChanCenterLevels(message).length && !centers.length) notices.push('当前样本没有所请求层级的已确认中枢；未改用其他层级，未将待确认末端计入中枢。');
    if (requested.includes('chan-excursion') && !candidates.some(s => s.kind === 'chan-excursion')) notices.push('当前样本没有符合所请求层级和方向的已确认端点越界记录；未改用其他层级或方向，未补画待确认回试。');
    for (const level of requestedChanSegmentLevels(message)) if (!candidates.some(s => s.kind === 'chan-segment' && chanSegmentLevel(s) === level)) {
      notices.push(Number.isSafeInteger(level) ? `当前样本没有所请求的第${level}层线段；未改用其他层级，也未用普通连线代替。`
        : '线段层级须为从1开始的整数；本轮未猜测层级或替换为其他层线段。');
    }
    if (!chan.strokes.length) notices.push('当前样本未形成符合本版本规则的笔，不以普通摆动线代替。');
    else if (!chan.segments.length) notices.push('当前笔序列不足以形成符合规则的线段，未用普通连线代替。');
  } else if (method === '道氏理论' || method === '道氏') {
    const dow = dowStructures(market), allowed: StructureKind[] = ['swing', 'support', 'resistance', 'trend'];
    structures = [...dow.structures, ...(analysis.detectedStructures !== undefined ? structuredClone(analysis.detectedStructures) : chartStructures(market)).filter(s => s.kind !== 'swing' && allowed.includes(s.kind))];
    const eligible = structures.filter(s => (!requested.length || requested.includes(s.kind)) && matchesSupportedDrawingRequest(s, message, method));
    const connections = eligible.filter(s => s.kind === 'swing');
    const choice = chooseStructures(eligible.filter(s => s.kind !== 'swing'), (requested.length ? requested : allowed).filter(kind => kind !== 'swing'), priorIds, analysis.referenceLevels?.map(s => s.id));
    maxDrawings = requested.length ? 10 : 6;
    selected = [...connections, ...choice.structures].slice(0, maxDrawings);
    notices.push(dow.summary);
    specification = { id: 'coink-school-v1', name: 'Coink 道氏价格结构画线', description: '分别连接最近两个确认高点和最近两个确认低点；左右各2根连续已收盘K线确认，真实端点不延伸。局部高低点方向不等于完整道氏主要趋势确认。支撑阻力和延伸趋势线是独立参考类别。' };
  } else if (method === '裸K分析') {
    const allowed: StructureKind[] = ['price-action', 'method-pattern', 'support', 'resistance', 'trend'];
    structures = structuredClone(analysis.detectedStructures ?? []).filter(s => allowed.includes(s.kind));
    const eligible = structures.filter(s => matchesSupportedDrawingRequest(s, message, method));
    const isPattern=(s:ChartStructure)=>s.kind==='price-action'||s.kind==='method-pattern';
    const patterns = eligible.filter(isPattern).sort((a, b) => a.confirmedAt - b.confirmedAt || a.id.localeCompare(b.id));
    const references = chooseStructures(eligible.filter(s => !isPattern(s)), requested.filter(k => k !== 'price-action' && k !== 'method-pattern'), priorIds, analysis.referenceLevels?.map(s => s.id)).structures;
    maxDrawings = 10;
    selected = [...patterns.slice(-6), ...references.slice(0, patterns.length ? 4 : maxDrawings)].slice(0, maxDrawings);
    preserveExisting = !selected.length;
    notices.push(analysis.evidence[0]);
    if (patterns.length > 6) notices.push(`当前符合请求的形态${patterns.length}个，本轮图层最多选择最近6个；更早匹配未显示，不作失效判断。`);
    if (!selected.length) notices.push('当前扫描范围内没有符合请求的可绘制形态或参考位；原AI图层保留，未用其他形态或通用线条替代。');
    const unsupported = unsupportedDrawingRequests(message, method);
    if (unsupported.length) notices.push(`尚未实现所请求的${unsupported.join('、')}；只处理已支持的独立请求，未用吞没、Pin Bar或支撑阻力替代未支持形态。`);
    specification = { id: 'coink-school-v1', name: 'Coink 裸K形态与语境 v1', description: profile.hint + '；每个priceAction对象保留原K线几何、前序局部语境、当时参考位和独立后续收盘事件。几何候选与收盘跟随均不确认反转或入场。' };
  } else if (method === 'ICT-SMC') {
    const allowed: StructureKind[] = ['fvg', 'order-block', 'structure-break', 'bos', 'choch', 'liquidity-sweep','method-pattern'];
    structures = (analysis.detectedStructures !== undefined ? structuredClone(analysis.detectedStructures) : chartStructures(market)).filter(s => allowed.includes(s.kind));
    const eligible = structures.filter(s => matchesSupportedDrawingRequest(s, message, method));
    const choice = chooseStructures(eligible, requested.length ? requested : allowed, priorIds, analysis.referenceLevels?.map(s => s.id));
    maxDrawings = requested.length ? choice.maxDrawings : 6;
    selected = choice.structures.slice(0, maxDrawings);
    if(requested.includes('method-pattern'))selected=[...new Set([...selected,...eligible.filter(s=>s.kind==='method-pattern')])].slice(0,maxDrawings);
    preserveExisting = !selected.length;
    notices.push(smcConvention,...analysis.evidence.filter(e=>e.includes('纽约')||e.startsWith('前日')));
    const unsupported = unsupportedDrawingRequests(message, method);
    if(unsupported.length)notices.push(`尚未实现所请求的${unsupported.join('、')}；未用FVG、订单块或局部突破替代。`);
    if(!selected.length)notices.push('当前没有符合本次请求的ICT-SMC结构；已有图层保留，不表示请求已经完成。');
    specification = { ...drawingMethod, name: `Coink ${method}证据画线`, description: `${profile.hint}；仅选择当前流派结构。${drawingMethod.description}` };
  } else if (method === '江恩理论' && analysis.detectedStructures !== undefined) {
    structures = structuredClone(analysis.detectedStructures);
    maxDrawings = 12;
    selected = requested.length ? structures.filter(s => requested.includes(s.kind)) : structures.filter(s => s.gannBox || s.gannSquareNine || s.gannTimeCycles || s.gann && [0.5, 1, 2].includes(s.gann.ratio.price / s.gann.ratio.time));
    const toolRequest = message.replace(/(?:不要|不使用|不绘制|禁止|避免)[^，,。；;\n]*/g, '');
    const ratios = [...toolRequest.matchAll(/\b([1-8])\s*[x×:：]\s*([1-8])\b/ig)].map(match => `${match[1]}:${match[2]}`);
    if (ratios.length) {
      selected = (requested.length ? structures.filter(s => requested.includes(s.kind)) : structures).filter(s => s.gann ? ratios.includes(`${s.gann.ratio.price}:${s.gann.ratio.time}`) : requested.includes(s.kind));
      if (!selected.length) notices.push('当前只支持1:8、1:4、1:3、1:2、1:1、2:1、3:1、4:1、8:1扇形比例，未猜测其他比例。');
    }
    if (unsupportedDrawingRequests(message, method).length) {
      selected = selected.filter(s => matchesSupportedDrawingRequest(s, message, method));
      preserveExisting = !selected.length;
      notices.push('未来时间转折预测尚未实现；九方图价位和时间计数只计算固定参数参考，不能用数值到达冒称转折预测成立。');
    }
    specification = { id: 'coink-school-v1', name: 'Coink 江恩数学参考', description: '扇形按冻结单位绘制价格:时间比例，江恩箱分别等分价格和时间，九方图计算固定锚点平方根价位，时间计数按明确根数或UTC间隔计算。各工具单位独立，不由屏幕角度、穿线或时间到达确认转折。' };
    if (structures.some(s => s.gann)) notices.push('江恩扇形比例为价格:时间，2×1是每根2个价格单位；单位与标定端点见图形依据。普通问答展示1×2、1×1、2×1，可请求“完整江恩扇形”展示9条。未来延伸只为数学参考，不是价格目标。');
    if (structures.some(s => s.gannBox)) notices.push('江恩箱从所选起点0到终点1分别等分算术价格和时间；格线与坐标值见依据表，时间格线可位于两根K线之间，不是未来转折预测。');
    if (structures.some(s => s.gannSquareNine)) notices.push('九方图价位使用U×(√(P/U)±θ/180)²，各角度独立从同一锚点计算；下方根不大于0时省略。单位影响结果，不能当作必达价格目标。');
    if (structures.some(s => s.gannTimeCycles)) notices.push('时间计数从固定起点记0，重合时刻合并；K线根数和UTC日历单位分别设置。视窗外时刻可在依据表查阅，未验证转折或概率。');
    if (!structures.length) notices.push(analysis.evidence[0] || '当前没有可计算的江恩图形。');
  } else if (analysis.detectedStructures !== undefined && ['谐波形态', '图表形态学', '波浪理论', '波浪', '威科夫', 'SMT背离'].includes(method)) {
    structures = structuredClone(analysis.detectedStructures);
    let eligible = (requested.length ? structures.filter(s => requested.includes(s.kind)) : structures.filter(s => s.kind !== 'swing'))
      .filter(s => matchesHarmonicRequest(s, message) && matchesWyckoffRequest(s, message) && matchesChartPatternRequest(s, message) && matchesElliottRequest(s, message) && matchesSupportedDrawingRequest(s, message, method));
    // Where the independent zigzag and contextual ABC describe the exact same
    // path, default to the richer verified path. Explicit contextual requests
    // still retain their original parent and saved-era metadata.
    const zigzags = new Map(structures.filter(s => s.kind === 'elliott-zigzag').map(s => [JSON.stringify(s.points), s]));
    if (!/接续\s*abc/i.test(message)) eligible = eligible.filter(s => {
      if (s.kind === 'elliott-correction') return !eligible.some(z => z.kind === 'elliott-zigzag' && JSON.stringify(z.points) === JSON.stringify(s.points));
      if (s.elliottSubdivision?.parentKind !== 'abc-outer') return true;
      const parent = structures.find(p => p.id === s.elliottSubdivision!.parentId);
      const replacement = parent && zigzags.get(JSON.stringify(parent.points));
      return !replacement || !eligible.some(z => z.elliottSubdivision?.parentId === replacement.id && z.elliottSubdivision.wave === s.elliottSubdivision!.wave);
    });
    // A triple's suffix can also be counted as a double. Avoid overlapping
    // alternative labels by default; explicit multiple-count requests retain both.
    if (!requested.length) eligible = eligible.filter(s => s.elliott?.multipleZigzag?.count !== 2 || !eligible.some(other =>
      other.elliott?.multipleZigzag?.count === 3 && JSON.stringify(s.points) === JSON.stringify(other.points.slice(-4))));
    // A pennant can also pass the generic symmetrical-triangle scanner.
    // In the default view keep its pole evidence without drawing both pairs
    // of identical edges. Explicit requests can still inspect either family.
    const sameEdges = (a: { upper: unknown; lower: unknown }, b: { upper: unknown; lower: unknown }) => JSON.stringify([a.upper, a.lower]) === JSON.stringify([b.upper, b.lower]);
    const patternCandidates = requested.length ? eligible : eligible.filter(s => !s.triangle || !eligible.some(f => f.flag && sameEdges(s.triangle!, f.flag)));
    selected = method === '图表形态学' ? recentPatternStructures(patternCandidates, maxDrawings) : eligible.slice(-maxDrawings);
    specification = { id: 'coink-school-v1', name: `Coink ${method}${method.endsWith('形态') ? '' : '形态'}画线`, description: `${profile.hint}。报告与图形共用同一份已收盘检测结果；候选、突破确认和失效条件使用basis说明，不以模型自由连线代替。` };
    if (!structures.length) notices.push(`${method}当前没有满足全部检测条件且仍有效的形态，未补造图形。`);
    if (method === '谐波形态') {
      const candidates = structures.filter(s => matchesHarmonicRequest(s, message) && (!requested.length || requested.includes(s.kind)));
      const representatives = [...new Map(candidates.map(s => [`${s.harmonic?.family}:${s.harmonic?.alternateAbcd?.projection.abMultiple ?? ''}`, s])).values()];
      selected = [...representatives, ...candidates.filter(s => !representatives.includes(s)).reverse()].slice(0, maxDrawings)
        .sort((a, b) => structures.indexOf(a) - structures.indexOf(b));
      for (const family of requestedHarmonicFamilies(message)) {
        if (!(family in harmonicNames)) {
          preserveExisting ||= !selected.length;
          notices.push(`尚未支持 ${family} 比例候选；未改画其他谐波类型。`);
        }
        else if (!selected.some(s => s.harmonic?.family === family)) notices.push(`当前样本没有满足全部条件的 ${family} 比例候选；未改画其他谐波类型。`);
      }
      const unsupportedMultiples = unsupportedDrawingRequests(message, method).filter(name => name.startsWith('扩展AB=CD倍数'));
      if (unsupportedMultiples.length) notices.push(`尚未支持${unsupportedMultiples.join('、')}；当前仅支持1.27与1.618，不自动替换倍数。`);
      notices.push('谐波图形始终是比例候选；终点右侧两根收盘后才可观测，Shark终点C、三驱动终点3，其余终点D。Gartley/Bat/Cypher以触及X撤下，五点扩展型使用各自冻结XA容差外沿；Cypher以CD/XC计算D回撤。标准AB=CD为四点，CD已等长且最多超出5%；扩展AB=CD需已达到1.27/1.618AB，并与1.618/2.24BC投射在本地5%容差内接近，三项比例同时满足。两者完成区间均只是数学交集，各按自身AB投射外沿撤下，不表示反转区已验证。Shark按harmonic.shark读取0-X-A-B-C五点，终点C；AB/XA 1.13–1.618、BC/AB 1.618–2.24、XC/0X 0.886–1.13同时满足，完成区为0X回撤与AB投射交集，不用0C/0X代替。5-0按harmonic.fiveZero读取XABCD；B越X、C越A，AB/XA 1.13–1.618、BC/AB 1.618–2.24、CD/BC 0.5相对±5%；halfRetracement和reciprocalPrice分列，confluence.terminalInside为false时不能称完成区共位，不强制CD/AB等于1。三驱动按harmonic.threeDrives读取0-1-A-2-B-3六点；两次投射同时接近同一1.13/1.27/1.618倍相对±5%，驱动与修正的价格及时间四组最大/最小均不超过本地1.25倍。三类均为候选、方向保持中性，不生成目标或胜率；按各自evidence.invalidation冻结边界撤下，不能套用X边界或终点D命名。实际比例、允许范围与撤下边界见依据。');
    }
    if (!requested.length && ['波浪理论', '波浪'].includes(method) && !selected.length) notices.push('当前没有满足本地条件的1–5、ABC、简单锯齿、平台、三角调整、对角线、截短第五浪或双重/三重简单锯齿候选，未强行编号；可另行请求确认摆动连线。');
    if (method === '波浪理论' || method === '波浪') {
      if (selected.some(s => s.elliott?.multipleZigzag || s.elliott?.multipleZigzagPart || s.elliottSubdivision?.multipleZigzagPart)) notices.push('双重/三重锯齿的全部组成分别核验真实ABC与一级5-3-5；当前X仅支持简单锯齿。W/Y/Z与反向X保持原归属，X₁/X₂分别保存；未确认更大浪级位置或调整终结。');
      const unsupported = unsupportedElliottRequests(message);
      if (unsupported.length) {
        preserveExisting = !selected.length;
        notices.push(`尚未完整识别所请求的${unsupported.join('、')}；未用1–5/ABC外层候选或普通摆动冒充，支持的明确请求另行处理。`);
      }
      notices.push('截短第五浪只在第5腿内部五段必要条件匹配时输出，3/5价差与其余腿核验见依据；不确认终结或反转。波浪图形保持候选；确认时间只表示几何可观测，不是浪型或反转确认。独立简单锯齿只有一级5-3-5三腿均匹配时才输出，不要求前置1–5；仍不确认完整递归或C浪终结。其他外层依据包含一级5-3-5-3-5、5-3-5或平台3-3-5逐段核验；普通/扩散/奔走按各自端点关系分类，B/A最小0.9是本地口径，平台调整位置未确认，三角调整另行检查一级3-3-3-3-3，区分收敛/障碍/扩张与奔走属性，方向只指A腿，E可不足或越过A-C连线，不确认更大级别位置或后续突破；匹配子路径可另行请求“画出内部子浪”；未解析不判为必然无效，更深递归未知。端点与ATR按外层首次可观测前缀冻结；ABC保留原1–5上下文。');
    }
    if (method === '图表形态学') {
      notices.push('扩散须有双侧交替接触；钻石须有先扩散、后收敛的完整四边。候选不预判方向，收盘突破只确认价格条件；前趋势和量能可在图形依据中查看。');
      const unsupported = unsupportedChartPatternRequests(message);
      if (unsupported.length) {
        if (!requested.length) selected = [];
        preserveExisting = !selected.length;
        notices.push(`尚未支持所请求的${unsupported.join('、')}；未用其他图表形态替代，已支持的明确请求另行处理。`);
      }
      notices.push('当前支持双顶双底、三重顶底、头肩顶底、上升/下降/对称三角、上升/下降楔形、看涨/看跌旗形、三角旗、矩形整理、正倒杯柄、圆弧顶底、经典双侧扩散与四边钻石局部价格结构；候选虚线、收盘价格突破实线。三重顶底使用水平颈线：两次回落最低或两次反弹最高，五点路径与颈线成对绘制；突破前保持中性且无目标，突破后按完整高度测算。形成缩量仅指前后两段均量比较，与前趋势和突破量分开；点数图三重突破未实现。双顶双底、三重顶底与头肩的ATR在形态首次可观测时冻结，突破不早于该时点；前趋势和量扩张独立核验。三角边界形成后冻结，不延伸穿过交点，形成缩量与突破量分别列明；对称型不预判方向。楔形为两条同向收敛边界，上升型偏空、下降型偏多；实际突破方向独立记录，下降型上破还需检查量扩张；无统一楔形目标。旗形与三角旗要求先有突破此前区间的急速旗杆，再有整理，三根图形分别绘制旗杆和两边沿；旗杆放量、整理缩量、突破放量分列，缺失量未知。候选无测算目标，顺旗杆方向收盘突破后才以当根边沿加减冻结旗杆高度测算；反向破位撤下，不改写方向。矩形整理按双侧水平接触识别，首次可观测时冻结边界与ATR，候选中性且无目标；后续收盘突破才按完整高度测算，突破量独立观察，不要求统一形成缩量。上沿下沿成对绘制，未核验前趋势不称延续或反转。杯柄要求局部前涨势、圆钝底部与浅柄，轮廓和较高杯沿成对绘制；候选无目标，上破后按右沿至杯底高度测算，量能独立观察。倒杯柄以右杯沿低价为支撑，柄部最高点可随已收盘行情更新，首次收盘下破后冻结；测算用右沿减柄高，不用整杯高度。圆弧底须有前跌势、圆钝底和恢复收盘，不需要柄；轮廓与起跌高点阻力成对绘制，后续上破起点高价才确认价格突破，形成量与突破量独立，无统一目标价，不以局部根数冒称周线长期底部。圆弧顶需前涨势、圆钝顶和回落收盘，轮廓与起涨低点支撑成对绘制；随后收盘跌破才确认价格条件。形成量与突破量分列，突破后选用支撑减完整高度的等幅参考，非正目标缺省；触及仅从下一根记录。不把突破或测算触及直接认定为趋势反转或收益保证。');
    }
    if (method === '威科夫') notices.push('威科夫图层与报告共用冻结区间和已收盘事件：Spring/Upthrust、区间突破型SOS/SOW及突破后LPS/LPSY均需区分候选与后续收盘跟随；量价比率和冻结边界见依据。UTAD 候选须有上冲放量、缩量回测和收盘弱势跟随，通过仅指本地条件成立，不确认吸筹派发阶段或UTAD，不覆盖所有区间内部强弱事件。');
    if (method === '威科夫') {
      const unsupported = unsupportedWyckoffRequests(message);
      if (unsupported.length) {
        if (!requested.length) selected = [];
        preserveExisting = !selected.length;
        notices.push(`尚未支持所请求的${unsupported.join('、')}；未用其他威科夫事件替代，已支持的明确请求另行处理。`);
      }
    }
    if (method === 'SMT背离') notices.push('SMT主图只画本币配对拐点和收盘跟随门槛；参考币实际价位、时间与相关性见图形依据对照表。虚线为候选，实线只表示本地收盘跟随成立，不确认反转；参考不足不补画单币结构。');
  } else {
    // Preserve the evidence produced by the chosen school. An absent implementation is not permission to substitute ICT drawings.
    structures = (analysis.chartPatterns ?? []).map((p, index) => {
      const id = createHash('sha256').update(JSON.stringify([market.symbol, market.interval, method, p.label, p.first, p.second])).digest('hex').slice(0, 18);
      return { id, kind: method === '波浪理论' || method === '波浪' ? 'swing' : 'method-pattern', label: p.label ?? `${method}候选${index + 1}`, type: p.type, points: [p.first, p.second], color: p.color ?? '#687fce', status: 'tentative', score: 0, confirmedAt: market.updatedAt,
        explanation: analysis.evidence.join('；'), evidenceIds: [0, 1].map(n => `structure:${id}:${n}`),
        basis: { method, convention: analysis.limitations.find(s => s.includes(method.replace('理论', ''))) ?? profile.hint, factors: analysis.evidence, invalidation: '当前仅为本流派规则候选；条件不再匹配后不继续推荐，不代表已确认反转。' } } satisfies ChartStructure;
    });
    selected = requested.length ? structures.filter(s => requested.includes(s.kind)).slice(-maxDrawings) : structures.slice(-maxDrawings);
    specification = { id: 'coink-school-v1', name: `Coink ${method}画线`, description: `${profile.hint}。只使用当前流派已有计算结果；未实现的结构不以其他流派替代，不使用通用ATR评分。` };
    if (!structures.length) notices.push(`${method}当前没有可绘制的本流派结构；${analysis.limitations.find(s => s.includes(method.replace('理论', ''))) ?? profile.hint}，本轮不以FVG或通用趋势线替代。`);
  }
  selected = selected.filter(s => matchesSupportedDrawingRequest(s, message, method));
  preserveExisting ||= unsupportedDrawingRequests(message, method).length > 0 && !selected.length;
  for (const kind of requested) if (!structures.some(s => s.kind === kind)) notices.push(`所选${method}当前没有可用的${kindNames[kind]}；未补造或混用其他流派图形。`);
  const drawing: NonNullable<ChartState['drawingMethod']> = { ...specification, school: method, maxDrawings, recommendedIds: selected.map(s => s.id), notices };
  return { structures, drawing, notices, preserveExisting };
}
