import { formatMarketEvidenceTime as time, marketTimeZoneLabel } from '../../shared/market-time';
import type { AiDrawing, HarmonicGeometry } from '../../shared/chart';
import { harmonicNames } from '../../shared/harmonic';
import { formatPrice } from '../../shared/price-format';
import AdvancedHarmonicEvidence from './AdvancedHarmonicEvidence';
import ElliottSubdivisionEvidence, { ElliottSubpathEvidence } from './ElliottSubdivisionEvidence';
import { elliottFlatNames, elliottTriangleNames, elliottDiagonalNames } from '../../shared/chart';
import ElliottTriangleEvidence from './ElliottTriangleEvidence';
import ElliottDiagonalEvidence from './ElliottDiagonalEvidence';
import ElliottMultipleZigzagEvidence from './ElliottMultipleZigzagEvidence';
import ChanStrengthEvidence from './ChanStrengthEvidence';
import ChanSegmentEvidence from './ChanSegmentEvidence';
import ChanCenterEvidence from './ChanCenterEvidence';
import ChanCandleCenterEvidence from './ChanCandleCenterEvidence';
import ChanMovementEvidence from './ChanMovementEvidence';
import ChanExcursionEvidence from './ChanExcursionEvidence';
import ConvergingPatternEvidence from './ConvergingPatternEvidence';
import FlagPatternEvidence from './FlagPatternEvidence';
import TriplePatternEvidence from './TriplePatternEvidence';
import RectanglePatternEvidence from './RectanglePatternEvidence';
import CupHandleEvidence from './CupHandleEvidence';
import InvertedCupHandleEvidence from './InvertedCupHandleEvidence';
import RoundingBottomEvidence from './RoundingBottomEvidence';
import RoundingTopEvidence from './RoundingTopEvidence';
import EnvelopePatternEvidence from './EnvelopePatternEvidence';
import TrendLineEvidence from './TrendLineEvidence';
import PriceActionEvidence from './PriceActionEvidence';
import GannBoxEvidence from './GannBoxEvidence';
import { GannSquareNineEvidence, GannTimeCycleEvidence } from './GannReferenceEvidence';


function harmonicBoundaryDescription(h: HarmonicGeometry) {
  switch (h.evidence?.invalidation.basis) {
    case 'x': return '边界为X点';
    case 'shark-envelope': return '边界为0X回撤与AB投射交集的冻结外沿，边界相等仍在容差内';
    case 'bc-retracement': return '边界为C回撤0.525BC的冻结外沿，边界相等仍在容差内';
    case 'drive-projection': return '边界为B投射所选倍数×1.05第二修正长度的冻结外沿，边界相等仍在容差内';
    case 'ab-envelope': return `边界为C投射${h.alternateAbcd ? `${h.alternateAbcd.projection.abMultiple}×` : ''}1.05AB的冻结外沿，边界相等仍在容差内`;
    case 'xa-envelope': return '边界为冻结XA扩展容差外沿，D越过X是该类型的正常几何条件';
    default: return '边界沿用该图形保存的撤下依据';
  }
}

export default function AiDrawingEvidence({ drawing, expanded = false }: { drawing: AiDrawing; expanded?: boolean }) {
  const evidence = drawing.assessment;
  const basis = drawing.basis;
  const comparison = drawing.comparison;
  const gann = drawing.gann;
  const segment = drawing.chanSegment;
  const center = drawing.chanCenter;
  const harmonic = drawing.harmonic;
  const shoulders = drawing.headShoulders;
  const double = drawing.doublePattern;
  const wyckoff = drawing.wyckoffBreakout;
  const triangle = drawing.triangle;
  const elliott = drawing.elliott;
  const price = formatPrice;
  if (drawing.priceAction) return <details className="ai-evidence-details" open={expanded || undefined}>
    <summary>裸K形态依据 · 原K线、语境与后续状态</summary>
    <PriceActionEvidence geometry={drawing.priceAction}/>
    <details><summary>完整扫描规则与参数</summary><p>{basis?.convention ?? '此记录没有保存扫描约定。'}</p></details>
  </details>;
  if (!evidence) return basis ? <details className="ai-evidence-details" open={expanded || undefined}>
    <summary>{basis.method}依据 · 查看规则与确认条件</summary>
    {drawing.flag ? <>
      <FlagPatternEvidence geometry={drawing.flag}/>
      <details><summary>完整扫描规则与参数</summary><p>{basis.convention}</p></details>
    </> : segment || center || drawing.chanCandleCenter || drawing.chanStroke || drawing.chanMovement || drawing.chanExcursion || harmonic || elliott || drawing.elliottSubdivision || drawing.triplePattern || drawing.rectanglePattern || drawing.cupHandle || drawing.invertedCupHandle || drawing.roundingBottom || drawing.roundingTop || drawing.envelopePattern ? <details><summary>完整扫描规则与参数</summary><p>{basis.convention}</p></details> : <p>{basis.convention}</p>}
    {drawing.category === 'price-action' && !drawing.priceAction && <p>此旧记录没有保存裸K几何和语境，无法从当前行情补造。</p>}
    {drawing.rectanglePattern && <RectanglePatternEvidence geometry={drawing.rectanglePattern}/>}
    {drawing.cupHandle && <CupHandleEvidence geometry={drawing.cupHandle}/>}
    {drawing.invertedCupHandle && <InvertedCupHandleEvidence geometry={drawing.invertedCupHandle}/>}
    {drawing.roundingBottom && <RoundingBottomEvidence geometry={drawing.roundingBottom}/>}
    {drawing.roundingTop && <RoundingTopEvidence geometry={drawing.roundingTop}/>}
    {drawing.envelopePattern && <EnvelopePatternEvidence geometry={drawing.envelopePattern}/>}
    {drawing.triplePattern && <TriplePatternEvidence geometry={drawing.triplePattern}/>}
    {elliott && <div className="ai-comparison">
      <p>{elliott.triangle ? `A腿${elliott.direction === 'up' ? '上行' : '下行'} · ${elliottTriangleNames[elliott.triangle.variant]}` : `${elliott.direction === 'up' ? '上行' : '下行'}${elliott.multipleZigzag ? (elliott.multipleZigzag.count === 2 ? '双重锯齿' : '三重锯齿') : elliott.multipleZigzagPart ? elliott.multipleZigzagPart.wave + '组成浪' : elliott.diagonal ? (elliott.diagonal.variant === 'contracting' ? '收敛' : '扩张') + elliottDiagonalNames[elliott.diagonal.role] : elliott.zigzag ? '锯齿调整' : elliott.flat ? elliottFlatNames[elliott.flat.variant] : elliott.kind === 'impulse-outer' ? elliott.truncatedFifth ? '截短第五浪' : '1–5' : 'ABC'}`}外层候选 · {elliott.multipleZigzag ? '组成及内部核验见下表' : elliott.subdivisions ? '一级子浪核验见下表' : '历史记录没有子浪核验明细'}</p>
      <div className="ai-comparison-scroll"><table aria-label="波浪候选端点与冻结依据"><thead><tr><th>项目</th><th>实际依据</th></tr></thead><tbody>
        {drawing.points.map((p, i) => <tr key={i}><th scope="row">端点 {drawing.pointLabels?.[i] ?? i}</th><td>{price(p.price)}<small>{time(p.time)}</small></td></tr>)}
        <tr><th scope="row">可观测时间</th><td>{time(elliott.observedAt)}<small>末端点右侧{elliott.pivotWidth}根已收盘K线；拐点宽度不是浪级</small></td></tr>
        <tr><th scope="row">{elliott.multipleZigzag ? '整体可观测时 ATR(14)' : '形成时 ATR(14)'}</th><td>{price(elliott.formationScale.atr)}<small>{time(elliott.formationScale.closedAt)} 冻结；{elliott.multipleZigzag ? '各组成阈值见独立依据表' : <>最小腿长 {price(elliott.formationScale.atr * .25)}</>}</small></td></tr>
        {elliott.multipleZigzagPart && <tr><th scope="row">多重锯齿归属</th><td>{elliott.multipleZigzagPart.count === 2 ? '双重' : '三重'}锯齿 {elliott.multipleZigzagPart.wave}<small>外层 {elliott.multipleZigzagPart.parentId}</small><small>{Number.isFinite(elliott.multipleZigzagPart.associatedAt) ? time(elliott.multipleZigzagPart.associatedAt) : '归属时间未保存'} 才可建立归属；组成几何与归属时间分别记录</small></td></tr>}
        <tr><th scope="row">各腿价格幅度</th><td>{elliott.legLengths.map(price).join(' / ')}</td></tr>
        {elliott.ratios.map(r => <tr key={r.name}><th scope="row">{r.name}</th><td>{r.value.toFixed(4)}<small>实测比例，不是通用硬性斐波那契门槛</small></td></tr>)}
        {elliott.truncatedFifth && <>
          <tr><th scope="row">截短第五浪候选</th><td>第5浪未达到第3浪终点<small>第3浪 {price(elliott.truncatedFifth.thirdEnd.price)}；第5浪 {price(elliott.truncatedFifth.fifthEnd.price)}</small></td></tr>
          <tr><th scope="row">实际不足价差</th><td>{price(elliott.truncatedFifth.shortfall)}<small>冻结浮点容差 {elliott.truncatedFifth.priceTolerance.toExponential(4)}</small></td></tr>
          <tr><th scope="row">第5腿输出条件</th><td>内部五段必要条件匹配<small>其他腿见逐段核验；不代表完整递归、第五浪终结或反转确认</small></td></tr>
        </>}
        {elliott.parent && <tr><th scope="row">原1–5上下文</th><td>{price(elliott.parent.start.price)} → {price(elliott.parent.end.price)}<small>{time(elliott.parent.start.time)} → {time(elliott.parent.end.time)}</small><small>{time(elliott.parent.observedAt)} 已可观测</small></td></tr>}
        {elliott.zigzag && <>
          <tr><th scope="row">锯齿输出条件</th><td>外层与一级5–3–5三腿均匹配<small>A/C只解析非截短非对角线五段；B只解析简单ABC，未知更深细分</small></td></tr>
          <tr><th scope="row">实际边界关系</th><td>B未触及A起点，C严格越过A终点<small>浮点容差 {elliott.zigzag.priceTolerance.toExponential(4)}；未要求前置1–5或C留在其内部</small></td></tr>
          <tr><th scope="row">此前局部趋势</th><td>{elliott.zigzag.priorTrend.status === 'supported' ? '两高两低支持与A反向' : elliott.zigzag.priorTrend.status === 'insufficient' ? '两高两低资料不足' : '两高两低不支持与A反向'}<small>不确认更大级别调整位置、C浪终结或趋势反转</small></td></tr>
        </>}
        {elliott.flat && <>
          <tr><th scope="row">平台分类口径</th><td>{elliottFlatNames[elliott.flat.variant]}<small>B/A 最小 {elliott.flat.minimumBRetracement}；价格边界浮点容差 {elliott.flat.priceTolerance.toExponential(4)}</small></td></tr>
          <tr><th scope="row">实际端点关系</th><td>B{elliott.flat.bBeyondStart ? '越过' : '未越过'}A起点；C{elliott.flat.cBeyondA ? '越过' : elliott.flat.variant === 'running' ? '未达到' : '在容差内达到'}A终点</td></tr>
          <tr><th scope="row">此前局部趋势</th><td>{elliott.flat.priorTrend.status === 'supported' ? '此前两高两低支持与A反向' : elliott.flat.priorTrend.status === 'insufficient' ? '此前两高两低不足' : '此前两高两低不支持与A反向'}<small>不确认更大浪级中的调整位置或奔走平台所处强趋势</small></td></tr>
        </>}
      </tbody></table></div>
      {elliott.triangle && <ElliottTriangleEvidence geometry={elliott}/>}
      {elliott.diagonal && <ElliottDiagonalEvidence geometry={elliott}/>}
      {elliott.multipleZigzag && <ElliottMultipleZigzagEvidence geometry={elliott}/>}
      {elliott.subdivisions && <ElliottSubdivisionEvidence subdivisions={elliott.subdivisions}/>}
      <p>后续新极值可产生不同计数，原端点及形成时ATR不回写。必要价格条件匹配不确认完整推动浪、调整完成或趋势反转。</p>
    </div>}
    {drawing.elliottSubdivision && <ElliottSubpathEvidence geometry={drawing.elliottSubdivision}/>}
    {center && <ChanCenterEvidence geometry={center} points={drawing.points}/>}
    {drawing.chanCandleCenter && <ChanCandleCenterEvidence geometry={drawing.chanCandleCenter}/>}
    {drawing.chanExcursion && <ChanExcursionEvidence geometry={drawing.chanExcursion}/>}
    {triangle && <ConvergingPatternEvidence geometry={triangle}/>}
    {drawing.wedge && <ConvergingPatternEvidence geometry={drawing.wedge}/>}
    {wyckoff && <div className="ai-comparison">
      <p>{wyckoff.direction === 'bullish' ? 'SOS / LPS' : 'SOW / LPSY'} · 区间突破型量价事件，非完整阶段判定</p>
      <div className="ai-comparison-scroll"><table aria-label="威科夫突破与回测量价依据"><thead><tr><th>项目</th><th>实际数据</th><th>比较口径</th></tr></thead><tbody>
        <tr><th scope="row">冻结区间</th><td>{price(wyckoff.range.low)}–{price(wyckoff.range.high)}</td><td>{time(wyckoff.range.formedAt)}</td></tr>
        <tr><th scope="row">突破收盘</th><td>{price(wyckoff.signal.point.price)}<small>{time(wyckoff.signal.closedAt)}</small></td><td>后续跟随：{wyckoff.signal.followedAt ? time(wyckoff.signal.followedAt) : '尚未成立'}</td></tr>
        <tr><th scope="row">信号成交量</th><td>{price(wyckoff.signal.volume)}</td><td>前20根均量 {price(wyckoff.signal.baselineVolume)} · {wyckoff.signal.volumeRatio.toFixed(3)}倍</td></tr>
        <tr><th scope="row">信号振幅</th><td>{price(wyckoff.signal.spread)}</td><td>前20根中位振幅 {price(wyckoff.signal.baselineSpread)} · {wyckoff.signal.spreadRatio.toFixed(3)}倍</td></tr>
        {wyckoff.retest && <>
          <tr><th scope="row">回测极值</th><td>{price(wyckoff.retest.point.price)}<small>{time(wyckoff.retest.closedAt)}</small></td><td>后续跟随：{wyckoff.retest.followedAt ? time(wyckoff.retest.followedAt) : '尚未成立'}</td></tr>
          <tr><th scope="row">回测量 / 信号量</th><td>{(100 * wyckoff.retest.volumeRatioToSignal).toFixed(1)}%</td><td>量 {price(wyckoff.retest.volume)}；前20根均量 {price(wyckoff.retest.baselineVolume)}</td></tr>
          <tr><th scope="row">回测振幅 / 信号振幅</th><td>{(100 * wyckoff.retest.spreadRatioToSignal).toFixed(1)}%</td><td>此前整根离开边沿（收盘）：{time(wyckoff.retest.departureClosedAt)}</td></tr>
        </>}
      </tbody></table></div>
      <p>信号与回测均仅在该根收盘后可观测；跟随时间在后，图形端点不能当作当时已经确认。基准不含正在比较的本根K线。</p>
      <p>信号后32根到期：{time(wyckoff.invalidation.expiresAt)}；极值边界 {price(wyckoff.invalidation.extreme)}，容差 {price(wyckoff.invalidation.buffer)}{wyckoff.invalidation.retestExtreme === undefined ? '' : `；回测极值 ${price(wyckoff.invalidation.retestExtreme)}`}。只反映本地规则，不推断主力意图。</p>
    </div>}
    {double && <div className="ai-comparison">
      <p>双{double.direction === 'top' ? '顶' : '底'}价格结构 · 三点可观测：{time(double.observedAt)}</p>
      <div className="ai-comparison-scroll"><table aria-label="双顶双底冻结依据"><thead><tr><th>项目</th><th>本次依据</th></tr></thead><tbody>
        {double.turns.map((p, i) => <tr key={i}><th scope="row">{i === 1 ? '颈线拐点' : `${double.direction === 'top' ? '峰' : '谷'}${i === 0 ? 1 : 2}`}</th><td>{price(p.price)}<small>{time(p.time)}</small></td></tr>)}
        <tr><th scope="row">形成时 ATR(14)</th><td>{price(double.formationScale.atr)}<small>{time(double.formationScale.closedAt)} 冻结</small></td></tr>
        <tr><th scope="row">两端价差 / 完整高度</th><td>{price(double.endpointDifference)} / {price(double.height)}</td></tr>
        <tr><th scope="row">局部前趋势</th><td>{double.priorTrend.status === 'supported' ? '高低点同向推进条件通过' : double.priorTrend.status === 'insufficient' ? '前序确认拐点不足' : '高低点未同向推进'}</td></tr>
        <tr><th scope="row">突破收盘</th><td>{double.breakout ? <>{time(double.breakout.closedAt)}<small>颈线 {price(double.neckline)}；收 {price(double.breakout.point.price)}</small></> : '尚未突破'}</td></tr>
        <tr><th scope="row">突破量 / 前20根均量</th><td>{double.volume.ratio === undefined ? '尚无突破或量数据不足' : `${double.volume.ratio.toFixed(3)}倍 · ${double.volume.expanded ? '达到' : '未达'}本地放量阈值`}</td></tr>
        <tr><th scope="row">冻结测算</th><td>{double.breakout?.target === undefined ? '暂无有效测算位置' : <>{price(double.breakout.target)}<small>{double.breakout.reachedAt ? `后续K线于 ${time(double.breakout.reachedAt)} 已触及` : '完整几何高度参考，非必达价'}</small></>}</td></tr>
        <tr><th scope="row">冻结外侧边界 / 缓冲</th><td>{price(double.invalidation.outerBoundary)} / {price(double.invalidation.buffer)}</td></tr>
        <tr><th scope="row">本地观察到期</th><td>{time(double.invalidation.expiresAt)}</td></tr>
      </tbody></table></div>
      <p>峰谷位置早于可观测时间；不追认三点确认前的突破或目标触及。旧形态的容差不随新行情改变。</p>
    </div>}
    {shoulders && <div className="ai-comparison">
      <p>头肩{shoulders.direction === 'top' ? '顶' : '底'}价格结构 · 右肩右侧两根收盘后可观测：{time(shoulders.observedAt)}</p>
      <div className="ai-comparison-scroll"><table aria-label="头肩形态颈线与测算依据"><thead><tr><th>项目</th><th>本次依据</th></tr></thead><tbody>
        {shoulders.neckline.map((p, i) => <tr key={i}><th scope="row">颈线锚点{i + 1}</th><td>{price(p.price)}<small>{time(p.time)}</small></td></tr>)}
        <tr><th scope="row">头至颈线高度</th><td>{price(shoulders.height)}</td></tr>
        {shoulders.formationScale && <tr><th scope="row">形成时 ATR(14)</th><td>{price(shoulders.formationScale.atr)}<small>{time(shoulders.formationScale.closedAt)} 冻结</small></td></tr>}
        <tr><th scope="row">局部前趋势</th><td>{shoulders.priorTrend.status === 'supported' ? '高低点同向推进条件通过' : shoulders.priorTrend.status === 'insufficient' ? '前序确认拐点不足' : '高低点未同向推进'}</td></tr>
        <tr><th scope="row">突破收盘</th><td>{shoulders.breakout ? <>{time(shoulders.breakout.closedAt)}<small>当根颈线 {price(shoulders.breakout.neckline)}</small></> : '尚未突破'}</td></tr>
        <tr><th scope="row">突破量 / 前20根均量</th><td>{shoulders.volume.ratio === undefined ? '尚无突破或量数据不足' : `${shoulders.volume.ratio.toFixed(3)}倍 · ${shoulders.volume.expanded ? '达到' : '未达'}本地1.5倍观察阈值`}</td></tr>
        <tr><th scope="row">冻结等幅测算</th><td>{shoulders.breakout?.target === undefined ? '暂无有效测算价位' : <>{price(shoulders.breakout.target)}<small>{shoulders.breakout.reachedAt ? `后续K线于 ${time(shoulders.breakout.reachedAt)} 已触及` : '几何参考，非必达价'}</small></>}</td></tr>
      </tbody></table></div>
      <p>斜颈线按真实锚点的时间差投影；实线只表示价格突破，前趋势、量价与反转判断需另行审视。{shoulders.formationScale ? 'ATR在五点可观测时冻结，不追认此前突破或目标触及。' : '历史图形缺少形成时ATR明细，不补造数值。'}</p>
    </div>}
    {harmonic && <div className="ai-comparison">
      <p>{harmonicNames[harmonic.family]} · {harmonic.family === 'three-drives' ? '六点' : harmonic.family === 'abcd' || harmonic.family === 'alternate-abcd' ? '四点' : '五点'}比例候选</p>
      <AdvancedHarmonicEvidence geometry={harmonic}/>
      {harmonic.abcd && <>
        <p>AB {price(harmonic.abcd.legs.ab)} · BC {price(harmonic.abcd.legs.bc)} · CD {price(harmonic.abcd.legs.cd)}。等长完成价：{price(harmonic.abcd.equalityPrice)}。</p>
        <p>完成区间 {price(harmonic.abcd.completionZone.low)}–{price(harmonic.abcd.completionZone.high)}，取等长容差与BC投射范围的交集；只是数学条件，不表示反转区已验证。CD/AB价格比须达到1，最多超出5%；不包含扩展AB=CD。</p>
        <p>AB {harmonic.abcd.duration.abBars}根 · CD {harmonic.abcd.duration.cdBars}根 · 时间比 {harmonic.abcd.duration.ratio.toFixed(4)}；时间相等未作为必要条件。</p>
      </>}
      {harmonic.alternateAbcd && <>
        <p>CD已达到 {harmonic.alternateAbcd.projection.abMultiple} × AB。AB {price(harmonic.alternateAbcd.legs.ab)} · BC {price(harmonic.alternateAbcd.legs.bc)} · CD {price(harmonic.alternateAbcd.legs.cd)}；标准等长价 {price(harmonic.alternateAbcd.equalityPrice)} 已被越过。</p>
        <div className="ai-comparison-scroll"><table aria-label="扩展AB=CD双投射依据"><thead><tr><th>投射</th><th>数学价位</th></tr></thead><tbody>
          <tr><th scope="row">{harmonic.alternateAbcd.projection.abMultiple} × AB</th><td>{price(harmonic.alternateAbcd.projection.abPrice)}</td></tr>
          <tr><th scope="row">{harmonic.alternateAbcd.projection.bcMultiple} × BC</th><td>{price(harmonic.alternateAbcd.projection.bcPrice)}</td></tr>
          <tr><th scope="row">价差 / 目标AB长度</th><td>{(harmonic.alternateAbcd.projection.relativeGap * 100).toFixed(3)}%<small>本地阈值 ≤ {harmonic.alternateAbcd.projection.tolerance * 100}%</small></td></tr>
          <tr><th scope="row">完成区间</th><td>{price(harmonic.alternateAbcd.completionZone.low)}–{price(harmonic.alternateAbcd.completionZone.high)}</td></tr>
        </tbody></table></div>
        <p>AB投射允许达到后最多超出5%，BC投射允许相对±5%，区间取交集。AB {harmonic.alternateAbcd.duration.abBars}根 · CD {harmonic.alternateAbcd.duration.cdBars}根 · 时间比 {harmonic.alternateAbcd.duration.ratio.toFixed(4)}，未强制等时。数学投射接近不表示反转区或交易信号已确认。</p>
      </>}
      {harmonic.family === 'cypher' && <p>C越过A；XC/XA衡量C相对XA的延伸，D回撤按CD/XC计算，不按AD/XA计算。</p>}
      {harmonic.family === 'alternate-bat' && <p>B回撤不超过XA的0.382；BC投射至少2倍，AB=CD为扩展关系，常见1.618不作为强制等式。</p>}
      {harmonic.evidence ? <>
        <div className="ai-comparison-scroll"><table aria-label="谐波实际比例与允许范围"><thead><tr><th>比率</th><th>实际值</th><th>本次允许范围</th></tr></thead><tbody>{harmonic.evidence.ratios.map(r => <tr key={r.name}><th scope="row">{r.name}</th><td>{r.value.toFixed(4)}</td><td>{r.maximum === undefined ? `≥ ${r.minimum.toFixed(4)}` : `${r.minimum.toFixed(4)} ≤ 比率 ${r.maximumExclusive ? '<' : '≤'} ${r.maximum.toFixed(4)}`}</td></tr>)}</tbody></table></div>
        <p>终点{harmonic.family === 'shark' ? 'C' : harmonic.family === 'three-drives' ? '3' : 'D'}右侧两根K线收盘后可观测：{time(harmonic.evidence.observedAt)}。这只确认几何已可观测，不确认反转。</p>
        {harmonic.evidence.formationScale && <p>最小腿长使用当时冻结 ATR(14) {price(harmonic.evidence.formationScale.atr)}；后续行情不改变这份几何候选。</p>}
        <p>后续影线{harmonic.evidence.invalidation.inclusive === false || harmonic.evidence.invalidation.basis === 'ab-envelope' ? harmonic.evidence.invalidation.direction === 'below' ? '跌破' : '升破' : harmonic.evidence.invalidation.direction === 'below' ? '跌至或跌破' : '升至或升破'} {price(harmonic.evidence.invalidation.price)} 时撤下候选；{harmonicBoundaryDescription(harmonic)}，不作为通用交易止损。</p>
      </> : <p>历史图形仅保留原类型；逐项比例与边界需重新计算后提供。</p>}
    </div>}
    {drawing.category === 'chan-stroke' && <ChanStrengthEvidence unit="笔" legs={drawing.chanStroke?.strokes ?? []} comparison={drawing.chanStroke?.strengthComparison} />}
    {drawing.chanMovement && <ChanMovementEvidence geometry={drawing.chanMovement}/>}
    {segment && <div className="ai-comparison">
      <p>第{segment.level}层线段 · 输入为{segment.level === 1 ? '本周期的笔' : `本周期第${segment.level - 1}层线段`}。层级表示同周期结构递归。</p>
      {segment.segments.length > 0 ? <div className="ai-comparison-scroll"><table aria-label="缠论线段层级与确认依据"><thead><tr><th>起点</th><th>终点</th><th>覆盖输入</th><th>确认条件</th><th>依据可观测时间（{marketTimeZoneLabel}）</th></tr></thead><tbody>{segment.segments.map((part, i) => <tr key={i}><td>{price(part.from.price)}<small>{time(part.from.time)}</small></td><td>{price(part.to.price)}<small>{time(part.to.time)}</small></td><td>{part.inputUnits}{segment.level === 1 ? '笔' : '段'}</td><td>{part.confirmation === 'pending' ? '待确认' : part.confirmation === 'gap-reversal' ? '缺口经反向分型确认' : '无缺口特征分型确认'}</td><td>{time(part.observedAt)}</td></tr>)}</tbody></table></div> : <p>历史图形保留了原层级；逐段确认明细需重新计算后提供。</p>}
      <p>端点是历史位置；确认依据可能在其后才完整。待确认末段的时间仅表示当前依据已可观测，尚不满足确认条件。</p>
      <ChanSegmentEvidence geometry={segment}/>
      <ChanStrengthEvidence unit="线段" legs={segment.segments.map(s => ({ ...s, tentative: s.confirmation === 'pending' }))} comparison={segment.strengthComparison} />
    </div>}
    {drawing.gannBox && <GannBoxEvidence geometry={drawing.gannBox}/>}
    {drawing.gannSquareNine && <GannSquareNineEvidence geometry={drawing.gannSquareNine}/>}
    {drawing.gannTimeCycles && <GannTimeCycleEvidence geometry={drawing.gannTimeCycles}/>}
    {gann && <div className="ai-comparison">
      <p>江恩算术价格:时间 = {gann.ratio.price}:{gann.ratio.time}；每根价格变动 {price(gann.priceUnit * gann.ratio.price / gann.ratio.time)} USDT，{gann.anchorKind === 'low' ? '由低点向上' : '由高点向下'}。</p>
      <p>锚点 {price(gann.anchor.price)} · {time(gann.anchor.time)}；右侧两根K线于 {time(gann.observedAt)} 收盘后可观测。时间单位为 {gann.secondsPerBar} 秒一根K线。</p>
      {gann.calibration ? <p>自动价格单位 {price(gann.priceUnit)} USDT/根，取两个同类确认拐点 {price(gann.calibration[0].price)}（{time(gann.calibration[0].time)}）至 {price(gann.calibration[1].price)}（{time(gann.calibration[1].time)}）的绝对价差 / 间隔根数，并在锚点确认时冻结。</p> : <p>手动价格单位 {price(gann.priceUnit)} USDT/根，由用户设定。</p>}
      <p>扇形为数学比例参考，向未来延伸的端点不是预测目标。对数坐标保留算术价格公式并投影成曲线；屏幕角度不作为信号。</p>
    </div>}
    {comparison?.kind === 'smt' && <div className="ai-comparison">
      <p>两资产拐点对照 · {comparison.interval} · {comparison.source.toUpperCase()} · 时间为 {marketTimeZoneLabel}</p>
      <div className="ai-comparison-scroll"><table aria-label="SMT两资产拐点对照"><thead><tr><th>资产</th><th>前拐点</th><th>后拐点</th><th>关系</th></tr></thead><tbody>{[comparison.primary, comparison.reference].map(asset => <tr key={asset.symbol}><th scope="row">{asset.symbol}</th>{asset.points.map((point, i) => <td key={i}>{price(point.price)}<small>{time(point.time)}</small></td>)}<td>{asset.relation}</td></tr>)}</tbody></table></div>
      <p>形成时收益相关系数 ρ={comparison.correlation.formation.toFixed(3)}；当前 ρ={comparison.correlation.current.toFixed(3)}（{comparison.correlation.windowBars} 根收盘，非胜率）。HH / LL 为更高高点 / 更低低点；LH / HL 为更低高点 / 更高低点；EQ 为容差内持平。</p>
      <p>本币收盘{comparison.followthrough.direction === 'above' ? '上破' : '下破'} {price(comparison.followthrough.price)} 并超出冻结容差：{comparison.followthrough.confirmedAt ? time(comparison.followthrough.confirmedAt) + ' 已跟随' : '尚待跟随'}。仅表示本地条件，不确认趋势反转。</p>
    </div>}
    <ul>{basis.factors.map(factor => <li key={factor}>{factor}</li>)}</ul>
    <p><b>更新与失效：</b>{basis.invalidation}</p>
  </details> : null;
  const components = [['结构确认', evidence.components.geometry, 25], ['独立回访', evidence.components.retests, 25], ['时效', evidence.components.recency, 20], ['距现价距离', evidence.components.proximity, 20], ['形态共位', evidence.components.confluence, 10]] as const;
  return <details className="ai-evidence-details" open={expanded || undefined}>
    <summary>依据评分 {evidence.score}/100 · 查看原因与失效条件</summary>
    <p>Coink 证据画线 v1 · 规则排序分，不代表胜率；未进行历史回测。</p>
    <dl>{components.map(([name, value, max]) => <div key={name}><dt>{name}</dt><dd>{value}/{max}</dd></div>)}</dl>
    {drawing.explanation && <p>{drawing.explanation}</p>}
    {drawing.trendLine && <TrendLineEvidence drawing={drawing}/>}
    {drawing.category === 'trend' && !drawing.trendLine && <p>此旧记录未分别保存真实拐点和确认宽度；图形右端可能为延伸位置，不能据此补造第二个真实拐点。</p>}
    <ul>{evidence.factors.map(factor => <li key={factor}>{factor}</li>)}</ul>
    <p><b>失效条件：</b>{evidence.invalidation}</p>
  </details>;
}
