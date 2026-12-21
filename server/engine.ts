import { computeIndicators, ema, rsi } from '../shared/indicators.ts';
export { computeIndicators, ema, rsi, atr } from '../shared/indicators.ts';
import type { Analysis, Candle, ChartPattern, MarketData, Settings } from '../shared/types.ts';
import { calculatePlan } from '../shared/plan-calculation.ts';
import { sizePlanRisk } from '../shared/plan-figures.ts';
import { analyzeChan, chanConvention } from './chan.ts';
import { closedContinuousBars } from './market-geometry.ts';
import { chartPatterns as scanChartPatterns, harmonicPatterns } from './pattern-analysis.ts';
import { chartStructures } from './chart-structures.ts';
import { elliottPatterns } from './elliott.ts';
import { wyckoffPatterns } from './wyckoff.ts';
import { smtPatterns } from './smt.ts';
import { gannPatterns } from './gann.ts';
import type { GannConfig } from '../shared/gann.ts';
import { METHODS, normalizeMethod } from '../shared/analysis-method.ts';
import { flowEvidence } from './order-flow.ts';
import { createScenarioContext, referenceScenarios } from '../shared/analysis-scenarios.ts';
import { splitMarketSymbol } from '../shared/market-symbol.ts';
import { formatPrice } from '../shared/price-format.ts';
import { dowStructures } from './dow.ts';
import { priceActionStructures } from './price-action.ts';
import { observeMarket } from '../shared/market-observation.ts';
import { sessionEvidence, additionalCandles, responseEvidence } from './structure-evidence.ts';
export { METHODS, normalizeMethod } from '../shared/analysis-method.ts';
export { findPivots, intervalSeconds } from './market-geometry.ts';

const fmt = formatPrice;
export function analyzeMarket(market: MarketData, method: string, settings: Pick<Settings, 'accountBalance' | 'riskPercent'> | null, referenceMarket?: MarketData, gannConfig?: GannConfig, requestedDirection?: 'long' | 'short'): Analysis {
  method = METHODS.find(value => normalizeMethod(value) === normalizeMethod(method)) ?? method;
  const raw = market.candles, p = raw.at(-1)?.close;
  if (!p || !Number.isFinite(p)) throw new Error('当前行情没有有效价格，暂不能生成分析');
  const closed = closedContinuousBars(market), c = closed;
  const observation=observeMarket(market);
  const marketType = market.market?.type === 'perpetual' ? '永续合约' : market.market?.type === 'spot' ? '现货' : '市场';
  const marketInput = market.isDemo ? '使用演示行情' : market.provenance?.verification === 'user-provided' ? `使用用户提供、未经服务端核验的${marketType}快照` : `使用公开${marketType}行情`;
  const i = computeIndicators(closed);
  if (closed.length < 50) {
    const {series:_series,...indicators}=i;
    return {symbol:market.symbol,interval:market.interval,method,bias:'neutral',price:p,observation,
      summary:`${method}局部观察：快照末根参考价 ${fmt(p)}，${observation.reference.closed?'已收盘':'尚未收盘'}；交易所/窗口报价 ${fmt(observation.quote.price)}。连续已收盘样本仅${closed.length}根，未运行完整结构扫描。`,
      support:[],resistance:[],referenceLevels:[],indicators,scenarios:[],drawings:[],chartPatterns:[],detectedStructures:[],dataSource:market.source,isDemo:market.isDemo,
      evidence:[`保留当前报价和已具备预热样本的指标；不足预热的指标保持未知，不以0或现价替代。`],
      limitations:[`${marketInput}。完整${method}结构分析至少需要50根连续已收盘K线，本轮只提供局部行情观察，不生成方向、计划或结构图形。`,'结构不跨K线采样缺口；未补造缺失样本。','未收盘K线不是收盘确认，未校准方向概率。']};
  }
  // Fifty closed bars provide the price-only indicators used below. VWAP may
  // still be null when the known trading volume is zero.
  const atrValue=i.atr!,ema20Value=i.ema20!,ema50Value=i.ema50!;
  const chartPatterns: ChartPattern[] = [];
  const distance = Math.max(atrValue, p * 0.002), genericStructures = chartStructures(market);
  // Price references and drawings share the same clustered, invalidation-filtered
  // structures. An absent level stays absent; ATR is only a risk distance.
  const supportStructures = genericStructures.filter(s => s.kind === 'support' && s.points[0].price < p).sort((a, b) => b.points[0].price - a.points[0].price).slice(0, 3);
  const resistanceStructures = genericStructures.filter(s => s.kind === 'resistance' && s.points[0].price > p).sort((a, b) => a.points[0].price - b.points[0].price).slice(0, 3);
  const referenceLevels = [...supportStructures, ...resistanceStructures];
  const support = supportStructures.map(s => s.points[0].price), resistance = resistanceStructures.map(s => s.points[0].price);
  const trendScore = Math.sign(ema20Value - ema50Value);
  let detectedStructures: Analysis['detectedStructures'];
  let evidence: string[] = [], limitations: string[] = ['技术形态与情景为规则推断，未进行发生概率校准，不提供涨跌概率或收益保证。', `${marketInput}。本轮不含持仓量、资金费率、清算分布与新闻。`, '结构与分析指标使用最近连续已收盘K线；快照最新价可能来自未收盘K线，不作为形态完成的依据。'];
  switch (normalizeMethod(method)) {
    case '道氏': {
      const dow = dowStructures(market);
      evidence = [dow.summary, `已收盘EMA20 ${fmt(ema20Value)} / EMA50 ${fmt(ema50Value)}，均线${trendScore > 0 ? '多头' : trendScore < 0 ? '空头' : '持平'}排列；均线仅作辅助，不替代高低点同步条件。`];
      for (const structure of dow.structures) chartPatterns.push({ type: 'trend', first: structure.points[0], second: structure.points[1], label: structure.label, color: structure.color });
      detectedStructures = [...dow.structures, ...genericStructures.filter(s => s.kind === 'trend' || referenceLevels.some(level => level.id === s.id))];
      break;
    }
    case '缠论': {
      const chan = analyzeChan(market), center = chan.segmentCenterLevels[0]?.at(-1);
      // Location relative to an overlap is not a completed Chan trend or entry signal.
      for (const stroke of chan.strokes.slice(-12)) chartPatterns.push({ type: 'trend', first: stroke.from.point, second: stroke.to.point, label: stroke.tentative ? '缠论末笔 · 可延伸' : '缠论笔', color: stroke.tentative ? '#9b87ca' : '#687fce' });
      for (const segment of chan.segments.slice(-6)) chartPatterns.push({ type: 'trend', first: segment.from, second: segment.to, label: segment.tentative ? '缠论线段末段 · 待确认' : '缠论线段', color: '#a26ca9' });
      for (const zone of (chan.segmentCenterLevels[0] ?? []).slice(-2)) chartPatterns.push({ type: 'rectangle', first: { time: zone.from, price: zone.low }, second: { time: zone.to, price: zone.high }, label: '缠论线段中枢', color: '#9b6b9f' });
      evidence = [`连续已收盘K线${chan.bars.length}根，方向包含处理后${chan.merged.length}根；确认顶底分型${chan.fractals.length}个，符合本版本规则的笔${chan.strokes.length}笔（含可延伸末笔）。`, `特征序列划分得到${chan.segments.filter(s => !s.tentative).length}条已确认线段、${chan.segments.filter(s => s.tentative).length}条待确认末段；同周期结构递归${chan.segmentLevels.length}层，待确认输入不能确认上层结构。`, center ? `最近第一层线段中枢 ZD ${fmt(center.low)}–ZG ${fmt(center.high)}，快照价格${p > center.high ? '在上方' : p < center.low ? '在下方' : '处于核心内'}；位置关系不构成完整趋势或入场信号，本版保持中性结构观察。` : '当前样本尚无连续三根已确认第一层线段的有效重叠中枢；笔级重叠仅供单独请求的对照，不用笔中枢或普通支撑阻力区补足，保持中性结构观察。', ...chan.segmentCenterLevels.map((zones, level) => { const zone = zones.at(-1); return zone ? `第${level + 1}层线段结构中枢${zones.length}个，最近ZD ${fmt(zone.low)}–ZG ${fmt(zone.high)}，覆盖${zone.units}个已确认线段；本次完整范围最早可观测于${new Date(zone.confirmedAt * 1000).toISOString()}。` : `第${level + 1}层当前没有连续三根已确认线段的正宽重叠中枢，未使用待确认末段补足。`; }), chanConvention];
      if (center) {
        const { zWaves, extension, departure, previous } = center.detail;
        const monitor = center.detail.excursions, attempt = monitor?.attempts.at(-1);
        const flankPair = attempt?.strength?.comparison;
        if (flankPair) evidence.push(`中枢前置进入单位与本次越界离开单位同向对照：终点${flankPair.newPriceExtreme ? '创出' : '未创出'}新极值；${flankPair.macd.status === 'available' ? `进入/离开MACD同向面积 ${fmt(flankPair.macd.area.earlier)} / ${fmt(flankPair.macd.area.later)}，同向峰值 ${fmt(flankPair.macd.peak.earlier)} / ${fmt(flankPair.macd.peak.later)}` : '至少一侧MACD预热不足，不作完整力度比较'}；含中枢和延伸依赖，${new Date(flankPair.observedAt * 1000).toISOString()}后可观测。比较对象是初始中枢前一条输入与本次离开输入，不是最近任意两条同向单位；未验证A/B/C完整走势、B段回拉零轴及C段完成，不确认背驰或买卖点。`);
        else if (attempt?.strength && !attempt.strength.entry) evidence.push('该中枢位于样本左边界，没有初始中枢前一条已确认输入，无法比较进入与离开力度；不以中枢内部单位补足。');
        const middle = attempt?.strength?.middle;
        if (middle) {
          const m = middle.macd, precise = (v: number) => v.toLocaleString('en-US', { maximumSignificantDigits: 6 });
          evidence.push(`初始中枢起点至本次离开单位起点的MACD零轴观察（含两端${middle.sample.bars}根已收盘K线）：${m.status === 'available' ? `两线共同最接近零轴的同一K线为${new Date(m.closestTogether.time * 1000).toISOString()}，DIF ${precise(m.closestTogether.dif)} / DEA ${precise(m.closestTogether.dea)}；DIF相邻非零采样变号${m.dif.signChanges}次、精确零值${m.dif.zeroTouches}根，DEA相邻非零采样变号${m.dea.signChanges}次、精确零值${m.dea.zeroTouches}根${m.normalizedTogether ? `；另按进入单位各线最大绝对值归一化后，两线共同最小相对幅度${precise(m.normalizedTogether.maximumFraction)}倍，对应${new Date(m.normalizedTogether.time * 1000).toISOString()}` : '；进入参照为零或比值不可表示，不计算相对幅度'}` : `中间区间有效${middle.sample.validBars}/${middle.sample.bars}根、进入区间有效${middle.reference.validBars}/${middle.reference.bars}根，MACD预热不足，不作完整区间比较`}。时间标记为K线开盘时刻；含结构确认依赖后${new Date(middle.observedAt * 1000).toISOString()}才可观测。此区间尚未确认为完整B走势，原文“零轴附近”无固定量化阈值，不据此确认回拉条件、背驰或买卖点。`);
        }
        if (attempt) evidence.push(`最近中枢反向连接单位端点${attempt.direction === 'up' ? '上越ZG' : '下越ZD'} ${fmt(attempt.boundary)}；${attempt.retest ? `紧接的已确认回试单位实际${attempt.direction === 'up' ? '最低' : '最高'} ${fmt(attempt.retest.extreme.price)}，${attempt.retest.state === 'returned' ? '触及固定核心（边界相等计入）' : '当次实际范围保持在核心外'}，${new Date(attempt.retest.observedAt * 1000).toISOString()}后可观测${attempt.laterReturn ? `；后续已确认单位又触及核心，${new Date(attempt.laterReturn.observedAt * 1000).toISOString()}后可观测` : ''}` : '等待紧接的已确认反向回试，不用待确认末端补足'}。这是本层结构单位记录，未验证完整走势类型，不确认第三类买卖点或背驰。`);
        evidence.push(`最近第一层线段中枢的同向Z段${zWaves.units}个，DD ${fmt(zWaves.low)} / GG ${fmt(zWaves.high)}；${departure ? `首条不相交的已确认同向Z段使延伸停止（${new Date(departure.observedAt * 1000).toISOString()}后可知），前接连接段和该Z段未计入原中枢覆盖` : extension?.state === 'waiting-z-wave' ? '已有反向连接段，等待下一已确认同向Z段，当前范围不提前扩大' : '尚无已确认的不相交Z段，结构可延伸；不表示当前价格仍在核心内'}。`);
        if (previous) evidence.push(`最近两个第一层线段中枢的同层几何关系：${{ 'above-separated': '核心上移且Z段范围分离', 'below-separated': '核心下移且Z段范围分离', 'ranges-overlap': '核心分离但Z段范围接触或重叠', 'cores-touch': '核心仅边界相接', 'cores-overlap': '核心正宽重叠' }[previous.relation]}；仅描述结构关系，不据此确认完整趋势或中枢扩张。`);
      }
      const strength = chan.strokeStrengths.filter(s => !s.tentative).at(-1);
      const precise = (v: number) => v.toLocaleString('en-US', { maximumSignificantDigits: 6 });
      if (strength) {
        const s = strength.strength;
        evidence.push(`最近已定型${s.direction === 'up' ? '向上' : '向下'}笔：${fmt(strength.from.price)} → ${fmt(strength.to.price)}，价格变化${precise(s.price.changePercent)}%，相隔${s.price.elapsedBars}根K线，含两端${s.sample.bars}根；依据最早可观测于${new Date(s.observedAt * 1000).toISOString()}。${s.macd.status === 'available' ? `MACD同向柱面积${precise(s.macd.directionArea)}，同向峰值${precise(s.macd.directionPeak)}。` : `区间仅${s.macd.validBars}/${s.sample.bars}根完成MACD预热，未累计不完整面积。`}`);
      }
      const pair = chan.strengthComparison;
      if (pair) evidence.push(`最近两条已定型同向笔的终点价格${pair.newPriceExtreme ? '创出新极值' : '未创出新极值'}；${pair.macd.status === 'available' ? `后/前MACD同向面积${pair.macd.area.ratio === undefined ? '倍数无定义（前值为0）' : `${precise(pair.macd.area.ratio)}倍`}，同向峰值${pair.macd.peak.ratio === undefined ? '倍数无定义（前值为0）' : `${precise(pair.macd.peak.ratio)}倍`}` : '至少一条区间MACD预热不足，不能完整比较'}。这仅为逐笔数值对照，不确认背驰或买卖点。`);
      if (strength) evidence.push('逐笔和逐线段力度使用同一连续样本的12/26/9 MACD；柱值DIF−DEA未乘2，面积为含两端K线的柱高之和（价格×根），排除终点后确认K线；上行取正柱、下行取负柱绝对值。数值受样本预热起点影响，不作为严格走势力度或交易信号。');
      limitations.push('本版本采用保守的旧笔间距与样本边界约定；默认中枢由第一层已确认线段形成，正宽初始核心固定，延伸按同向Z段与核心有交集（含边界）判断；笔级重叠和更高层线段重叠仅作明确请求的结构对照，不混用层级。未实现严格走势类型递归中枢、完整走势类型分解、走势背驰及一二三类买卖点；不将价格相对中枢的位置用于趋势或入场评分。通用支撑阻力数值仅作风险参考，不作为缠论信号。'); break;
    }
    case '订单流': {
      const book = market.orderbook, bid = book?.bids.reduce((a, x) => a + x[1], 0) ?? 0, ask = book?.asks.reduce((a, x) => a + x[1], 0) ?? 0, imbalance = bid + ask ? (bid - ask) / (bid + ask) : 0;
      evidence = [...flowEvidence(market.orderFlow), ...responseEvidence(market), book ? `另有公开盘口前20档数量不平衡 ${(imbalance * 100).toFixed(1)}%；挂单快照不等于主动成交，不参与成交Delta。` : '本轮没有盘口快照；不以涨跌K线成交量替代主动买卖数据。'];
      limitations.push('订单流按提交的近期成交样本计算，窗口CVD从0开始。逐价足迹和3:1对角失衡仅覆盖其单独标明的成交窗口；价格间隔变化会改变失衡数量，首段可能截断、当前段未收盘。常规和隐藏CVD背离仅对同批逐笔价格拐点与对应成交时CVD配对，左右各2个完整区间确认后才可观测；截断、空区间或滞后不连线，候选与失效分别标明。隐藏背离只检查几何关系，未独立验证既有趋势或趋势延续；吸收候选只是成交量和价格响应的对照，未验证挂单吸收，不据样本买卖量差、失衡或背离确认趋势反转或延续。'); break;
    }
    case 'ICT-SMC': {
      detectedStructures = genericStructures.filter(s => ['fvg', 'order-block', 'structure-break', 'bos', 'choch', 'liquidity-sweep'].includes(s.kind));
      const gaps = detectedStructures.filter(s => s.kind === 'fvg').sort((a, b) => a.confirmedAt - b.confirmedAt), gap = gaps.at(-1);
      for (const s of detectedStructures) chartPatterns.push({ type: s.type === 'rectangle' ? 'rectangle' : 'trend', first: s.points[0], second: s.points.at(-1)!, label: s.label, color: s.color });
      // A local close/wick event alone is not a directional trade signal.
      const lastBreak = detectedStructures.filter(s => ['structure-break','bos','choch'].includes(s.kind)).sort((a, b) => a.confirmedAt - b.confirmedAt).at(-1);
      const sweeps = detectedStructures.filter(s=>s.kind==='liquidity-sweep').sort((a,b)=>a.confirmedAt-b.confirmedAt), sweep=sweeps.at(-1);
      evidence = [gap ? `最近仍有效的${gap.label}：${fmt(Math.min(...gap.points.map(p => p.price)))}–${fmt(Math.max(...gap.points.map(p => p.price)))}；这是与图形相同的剩余区域，已排除完全回补缺口。` : '当前连续样本的近140根形成窗口内，没有满足最小幅度且仍未完全回补的FVG。', lastBreak ? `最近局部收盘事件为${lastBreak.label}；${lastBreak.explanation}` : '尚无符合局部确认拐点规则的收盘突破事件。', sweep ? `最近影线事件为${sweep.label}；${sweep.explanation}` : '尚无符合局部确认拐点规则的影线扫回候选。', `当前有效订单块候选${detectedStructures.filter(s => s.kind === 'order-block').length}处；候选区与绘图共用确认突破及远端收盘失效规则。`, '收盘突破与影线扫回直接引用同一组图形证据；不再以另一个前20根区间替代。局部价格事件不单独确认趋势、入场或反转，规则方向保持中性。'];
      const session=sessionEvidence(market);
      evidence.push(...session.evidence);
      detectedStructures.push(...session.structures);
      limitations.push('FVG仅表示三K价格缺口，部分回补后收缩至剩余区，完全回补后移除；订单块与局部突破/扫回采用图形所列本地规则，不证明机构订单或真实流动性池。纽约当地时间按夏令时换算，时段重合不证明交易机会。'); break;
    }
    case '波浪': {
      const result = elliottPatterns(market, atrValue);
      evidence = result.evidence; detectedStructures = result.structures; limitations.push(...result.limitations); break;
    }
    case '威科夫': {
      const result = wyckoffPatterns(market);
      evidence = result.evidence; detectedStructures = result.structures; limitations.push(...result.limitations); break;
    }
    case '谐波': {
      const result = harmonicPatterns(market, atrValue);
      evidence = result.evidence; detectedStructures = result.structures; limitations.push(...result.limitations); break;
    }
    case 'SMT背离': {
      const result = smtPatterns(market, referenceMarket);
      evidence = result.evidence; detectedStructures = result.structures; limitations.push(...result.limitations); break;
    }
    case '图表形态学': {
      const result = scanChartPatterns(market, atrValue);
      evidence = result.evidence; detectedStructures = result.structures; limitations.push(...result.limitations); break;
    }
    case '裸K分析': {
      const result = priceActionStructures(market);
      const extras=additionalCandles(market);
      detectedStructures = [...result.structures,...extras, ...genericStructures.filter(s => s.kind === 'trend' || referenceLevels.some(level => level.id === s.id))];
      evidence = [result.notice, ...result.structures.slice(-4).map(s => `${s.id}：${s.explanation}`),...extras.slice(-5).map(s=>`${s.id}：${s.explanation}`)];
      limitations.push('吞没及 Pin Bar 保留冻结前窗与后续收盘事件。内包、晨星、黄昏星与前 20 根假突破单列为几何候选，扫描最近 80 个结束位置，最多保留 24 个；不确认反转或入场。'); break;
    }
    case '江恩理论': {
      const result = gannPatterns(market, gannConfig);
      evidence = result.evidence; detectedStructures = result.structures; limitations.push(...result.limitations); break;
    }
    default: throw new Error('不支持的分析方法');
  }
  // The legacy record requires a bias field. This snapshot contains inputs only;
  // it never scores them or invents a direction for an account calculation.
  const bias = 'neutral' as const;
  const direction = requestedDirection;
  let trade: Analysis['trade'];
  const quote = market.market?.quote ?? splitMarketSymbol(market.symbol)?.quote;
  if (settings && direction && quote === 'USDT' && market.provenance?.verification !== 'user-provided') {
    const stopLevel = direction === 'long' ? support[0] : resistance[0];
    const stopDistance = Math.max(distance * 1.5, stopLevel === undefined ? 0 : Math.abs(p - stopLevel) + distance * 0.25), boundedStopDistance = Math.min(stopDistance, p * 0.3), stopLoss = direction === 'long' ? p - boundedStopDistance : p + boundedStopDistance, actualRisk = Math.abs(p - stopLoss), targets = [1, 2, 3].map((multiple, index) => ({ price: direction === 'long' ? p + actualRisk * multiple : p - actualRisk * multiple, allocation: [0.3, 0.4, 0.3][index] })), takeProfit = targets[1].price;
    const riskBasis = (stopLevel === undefined ? '当前止损一侧暂无有效确认价位，止损仅按波动距离测算' : `止损参考通用确认${direction === 'long' ? '支撑' : '阻力'} ${fmt(stopLevel)}，向外留0.25倍波动距离，且距离至少为1.5倍波动距离`) + `；波动距离取已收盘ATR与现价0.2%的较大值${stopDistance > boundedStopDistance ? '，本次受入场价30%的距离上限截断，未覆盖原参考结构' : ''}。这不是${method}的入场或结构失效确认。`;
    const sized = sizePlanRisk({direction,entry:p,stopLoss},settings.accountBalance,settings.riskPercent);
    const calculation = sized && calculatePlan({direction,entry:p,stopLoss,takeProfit,takeProfits:targets,quantity:sized.quantity});
    if (sized && calculation) trade = { direction, directionSource: 'user-request', entry: p, stopLoss, takeProfit, takeProfits: targets, riskReward:calculation.referenceGrossRiskReward, quantity:sized.quantity, riskAmount:calculation.grossRisk, notional:calculation.notional, roundTripCostBps:null,calculation,
      basis: '用户指定方向的假设测算，不代表已触发入场。' + '默认参考入场取快照末根close字段，该根可能尚未收盘；它不是区域中线，也不是入场确认。' + riskBasis };
    if (stopDistance > boundedStopDistance) limitations.push('测算止损距离上限为入场价的30%，以保证三档空头目标均为正值；该上限可能无法覆盖更远的结构失效位。');
  }
  limitations.push('通用支撑阻力来自同一份已收盘图形结构，已执行0.4ATR聚类及连续3根收盘越界失效筛选；按距快照价由近到远列出。它们是参考价位，不证明存在挂单；没有有效结构时保持为空，不用ATR或区间极值补造。');
  if (quote !== 'USDT') limitations.push(`当前价格单位为${quote ?? '未知报价币'}，没有同一时点的USDT换算依据；本轮不生成按USDT预算计算的仓位或金额，不能把原报价币当成USDT。`);
  if (market.provenance?.verification === 'user-provided') limitations.unshift('本轮使用用户提供、未经服务端验证的数据；来源名称为用户声明，不证明数据真实，不输出据此计算的账户风险金额。');
  if (market.isDemo) limitations.unshift('当前为确定性生成的演示行情，不是市场实时数据，交易与回测结果不得用于实盘判断。');
  limitations.push(method === '缠论' ? '缠论图层只使用连续已收盘K线；最后一根合并K线尚未封闭，不参与分型确认，末笔可延伸；不混入其他流派结构。' : '图表形态覆盖只使用已收盘K线；摆动需左右各两根连续K线确认。连线和历史缺口仅展示规则依据，不代表原站私有扫描器或已确认反转；未匹配时不绘制。');
  const { series: _series, ...indicatorSummary } = i;
  const levelSummary = `通用近端支撑${support.length ? ' ' + fmt(support[0]) : '暂无确认结构'}，通用近端阻力${resistance.length ? ' ' + fmt(resistance[0]) : '暂无确认结构'}`;
  const scenarioContext = createScenarioContext(market, method, referenceLevels, closed);
  const scenarios: Analysis['scenarios'] = referenceScenarios(scenarioContext);
  return { symbol: market.symbol, interval: market.interval, method, bias, observation, summary: `${method}结构数据：快照末根参考价 ${fmt(p)}（${observation.reference.closed?'已收盘':'尚未收盘'}），${levelSummary}。`, price: p, support, resistance, referenceLevels, indicators: indicatorSummary, scenarios, scenarioContext, ...(trade ? { trade } : {}), drawings: [...support.map((price, n) => ({ price, label: `S${n + 1}`, color: '#168463' })), ...resistance.map((price, n) => ({ price, label: `R${n + 1}`, color: '#dc5264' }))], chartPatterns, detectedStructures, ...(normalizeMethod(method) === '订单流' ? { orderFlow: market.orderFlow } : {}), dataSource: market.source, isDemo: market.isDemo, limitations, evidence };
}

export function backtest(candles: Candle[], strategy: 'ema_cross' | 'rsi_reversal', initialBalance: number, feePercent: number) {
  const close = candles.map(c => c.close), fast = ema(close, 20), slow = ema(close, 50), rsis = rsi(close), fee = feePercent / 100;
  const trades: { entryTime: number; exitTime: number; direction: 'long'; entry: number; exit: number; quantity: number; fees: number; pnl: number; returnPercent: number; reason: string }[] = [], equity: { time: number; value: number }[] = [];
  let cash = initialBalance, position: { entry: number; quantity: number; entryTime: number; cost: number; entryFee: number } | null = null;
  const exitPosition = (price: number, time: number, reason: string) => { if (!position) return; const gross = position.quantity * price, exitFee = gross * fee, pnl = gross - exitFee - position.cost; cash += gross - exitFee; trades.push({ entryTime: position.entryTime, exitTime: time, direction: 'long', entry: position.entry, exit: price, quantity: position.quantity, fees: position.entryFee + exitFee, pnl, returnPercent: pnl / position.cost * 100, reason }); position = null; };
  // Signals use candle i-1 close; orders execute at candle i open.
  for (let i = 1; i < candles.length; i++) {
    const s = i - 1, prev = s - 1;
    const buy = prev >= 0 && (strategy === 'ema_cross' ? fast[s] !== null && slow[s] !== null && fast[prev] !== null && slow[prev] !== null && fast[s]! > slow[s]! && fast[prev]! <= slow[prev]! : rsis[s] !== null && rsis[prev] !== null && rsis[prev]! <= 30 && rsis[s]! > 30);
    const sell = prev >= 0 && (strategy === 'ema_cross' ? fast[s] !== null && slow[s] !== null && fast[prev] !== null && slow[prev] !== null && fast[s]! < slow[s]! && fast[prev]! >= slow[prev]! : rsis[s] !== null && rsis[prev] !== null && rsis[prev]! >= 70 && rsis[s]! < 70);
    if (position && sell) exitPosition(candles[i].open, candles[i].time, '策略退出信号（下一根开盘执行）');
    if (!position && buy && cash > 0) { const quantity = cash / (candles[i].open * (1 + fee)), entryFee = quantity * candles[i].open * fee; position = { entry: candles[i].open, entryTime: candles[i].time, quantity, cost: cash, entryFee }; cash = 0; }
    equity.push({ time: candles[i].time, value: cash + (position ? position.quantity * candles[i].close * (1 - fee) : 0) });
  }
  const final = candles.at(-1); if (position && final) { exitPosition(final.close, final.time, '样本结束平仓'); if (equity.length) equity[equity.length - 1].value = cash; }
  let peak = initialBalance, maxDrawdown = 0; for (const point of equity) { peak = Math.max(peak, point.value); maxDrawdown = Math.max(maxDrawdown, (peak - point.value) / peak * 100); }
  const wins = trades.filter(t => t.pnl > 0), profit = wins.reduce((s, t) => s + t.pnl, 0), loss = -trades.filter(t => t.pnl < 0).reduce((s, t) => s + t.pnl, 0);
  return { trades, equity: [{ time: candles[0].time, value: initialBalance }, ...equity], metrics: { totalReturn: (cash - initialBalance) / initialBalance * 100, winRate: trades.length ? wins.length / trades.length * 100 : 0, maxDrawdown, profitFactor: loss > 0 ? profit / loss : null, totalTrades: trades.length }, initialBalance, finalBalance: cash, feePercent, strategy, assumptions: ['仅现货做多，不使用杠杆。', '信号收盘后，在下一根 K 线开盘成交，排除未收盘 K 线。', '买卖双边按成交额收取手续费；未模拟滑点、资金费率与市场冲击。', '样本结束强制平仓；样本内研究不代表未来表现。'] };
}
