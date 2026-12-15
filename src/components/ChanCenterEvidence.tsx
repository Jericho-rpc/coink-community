import { formatMarketEvidenceTime as time } from '../../shared/market-time';
import type { AiDrawing, ChanCenterGeometry, ChanCenterUnit } from '../../shared/chart';
import ChanCenterRelationEvidence from './ChanCenterRelationEvidence';
import ChanUnitRangeEvidence from './ChanUnitRangeEvidence';
import ChanCenterExcursionEvidence from './ChanCenterExcursionEvidence';

export default function ChanCenterEvidence({ geometry: center, points }: { geometry: ChanCenterGeometry; points: AiDrawing['points'] }) {
  const detail = center.detail, extension = detail?.extension;
  const price = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 8 });
  const unit = (v: ChanCenterUnit) => <>
    {price(v.from.price)} → {price(v.to.price)}<small>{time(v.from.time)} → {time(v.to.time)}</small><small>{time(v.observedAt)} 可观测</small>
    <ChanUnitRangeEvidence unit={v}/>
  </>;
  return <div className="ai-comparison chan-center-evidence">
    <p>{center.unitLevel === 0 ? '笔级中枢对照' : `第${center.unitLevel}层线段结构中枢`} · 覆盖{center.units}个已确认单位</p>
    <div className="ai-comparison-scroll"><table aria-label="缠论中枢范围与延伸依据"><thead><tr><th>项目</th><th>实际依据</th></tr></thead><tbody>
      <tr><th scope="row">固定核心 ZD–ZG</th><td>{price(Math.min(...points.map(p => p.price)))}–{price(Math.max(...points.map(p => p.price)))}</td></tr>
      <tr><th scope="row">最初形成 / 覆盖范围可观测</th><td>{time(center.formedAt)}<small>{time(center.observedAt)}</small></td></tr>
      {detail && <>
        <tr><th scope="row">同形成方向 Z 段</th><td>{detail.zWaves.direction === 'up' ? '向上' : '向下'} · {detail.zWaves.units}个<small>DD {price(detail.zWaves.low)} · GG {price(detail.zWaves.high)}</small></td></tr>
        {detail.zWaves.maximumLow !== undefined && detail.zWaves.minimumHigh !== undefined && <>
          <tr><th scope="row">全部 Z 段的 D / G</th><td>D {price(detail.zWaves.maximumLow)} · G {price(detail.zWaves.minimumHigh)}<small>D取各Z段低点中的最高值；G取各Z段高点中的最低值。</small></td></tr>
          <tr><th scope="row">全部 Z 段共同交集</th><td>{detail.zWaves.maximumLow < detail.zWaves.minimumHigh ? `${price(detail.zWaves.maximumLow)}–${price(detail.zWaves.minimumHigh)}` : detail.zWaves.maximumLow === detail.zWaves.minimumHigh ? `仅共享价格 ${price(detail.zWaves.maximumLow)}，没有正宽区间` : '无共同交集（D > G）'}<small>此交集不替换最初ZD–ZG。后续各Z段分别接触固定核心即可延伸，不要求所有Z段彼此同时重叠。</small></td></tr>
        </>}
        <tr><th scope="row">延伸规则</th><td>{extension ? '只检查同向Z段与固定核心的交集，含边界相接；反向连接段不单独延伸' : '历史规则：逐个后续单位检查正宽交集'}</td></tr>
        <tr><th scope="row">延伸状态</th><td>{extension ? extension.state === 'stopped' ? '已停止；终止依据见下方Z段' : extension.state === 'waiting-z-wave' ? '已有反向连接段，等待下一已确认同向Z段；矩形尚不延伸' : '尚无已确认的不相交Z段，可继续观察' : detail.departure ? '按原规则已停止延伸' : '按原规则尚无已确认的不相交单位'}</td></tr>
        {extension?.connector && <tr><th scope="row">未纳入的反向连接段</th><td>{unit(extension.connector)}</td></tr>}
        {detail.departure && <tr><th scope="row">{extension ? '终止延伸的同向 Z 段' : '历史终止单位'}</th><td>{unit(detail.departure)}<small>全部在核心{detail.departure.direction === 'above' ? '上' : '下'}方{extension ? '，无交集；未计入原中枢覆盖' : '，无正宽交集'}</small></td></tr>}
        {detail.previous && <>
          <tr><th scope="row">同层前中枢</th><td>{price(detail.previous.low)}–{price(detail.previous.high)}<small>DD {price(detail.previous.zLow)} · GG {price(detail.previous.zHigh)}</small></td></tr>
          <tr><th scope="row">当前几何关系</th><td>{{ 'above-separated': '核心上移，Z段波动范围分离', 'below-separated': '核心下移，Z段波动范围分离', 'ranges-overlap': '核心分离，Z段波动范围接触或重叠', 'cores-touch': '核心仅边界相接', 'cores-overlap': '核心有正宽重叠' }[detail.previous.relation]}<small>{time(detail.previous.observedAt)} 可观测</small></td></tr>
        </>}
      </>}
    </tbody></table></div>
    {detail?.previous && <ChanCenterRelationEvidence previous={detail.previous} points={points}/>}
    {detail?.excursions && <ChanCenterExcursionEvidence monitor={detail.excursions}/>}
    {detail?.zWaves.members && <details>
      <summary>已纳入 Z 段明细 · {detail.zWaves.members.length}个</summary>
      <div className="ai-comparison-scroll"><table aria-label="缠论中枢已纳入Z段"><thead><tr><th>Z 段</th><th>端点与可观测时间</th></tr></thead><tbody>
        {detail.zWaves.members.map((wave, i) => <tr key={i}><th scope="row">Z{i + 1}</th><td>{unit(wave)}</td></tr>)}
      </tbody></table></div>
    </details>}
    {detail?.evolution && <details>
      <summary>形成与延伸记录 · {detail.evolution.length}步</summary>
      <div className="ai-comparison-scroll"><table aria-label="缠论中枢形成与延伸记录"><thead><tr><th>阶段</th><th>当步依据</th></tr></thead><tbody>
        {detail.evolution.map((event, index) => <tr key={index}>
          <th scope="row">{event.kind === 'formed' ? '初次形成' : event.kind === 'extended' ? '接纳同向Z段' : '停止延伸'}</th>
          <td>{time(event.observedAt)} 可观测<small>覆盖{event.coveredUnits}个单位，至{time(event.coveredThrough)}</small>
            <small>DD {price(event.zWaves.low)} · GG {price(event.zWaves.high)}</small>
            <small>D {price(event.zWaves.maximumLow)} · G {price(event.zWaves.minimumHigh)}</small>
            {event.basis.map((line, n) => <div key={n}><small>{event.kind === 'extension-stopped' ? '未纳入' : '纳入'}单位 {n + 1}</small>{unit(line)}</div>)}
          </td>
        </tr>)}
      </tbody></table></div>
      <p>时间取当步全部依赖单位的最晚确认时间。记录解释本次快照的划分；底层笔或线段重算时会一起重算，不保证永久不变。“停止延伸”仅指首条不相交Z段，不代表走势类型完成。</p>
    </details>}
    <p>{detail ? 'DD/GG只遍历已纳入的同向Z段，核心范围与波动范围分别记录。延伸终止不等于走势类型完成或第三类买卖点；同层几何关系不确认完整趋势。' : '历史图形缺少Z段与延伸明细，保留原核心范围，不补造数据。'}</p>
    {center.unitLevel === 0 && <p>笔级重叠仅供对照，不替代由线段形成的最小中枢。</p>}
    {center.unitLevel > 1 && <p>此为同周期更高层线段的结构重叠，尚未验证完整走势类型递归。</p>}
  </div>;
}
