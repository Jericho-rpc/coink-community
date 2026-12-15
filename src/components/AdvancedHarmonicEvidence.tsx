import type { HarmonicGeometry } from '../../shared/chart';

const price = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 8 });
const band = (z: { low: number; high: number }) => `${price(z.low)}–${price(z.high)}`;
export default function AdvancedHarmonicEvidence({ geometry: g }: { geometry: HarmonicGeometry }) {
  if (g.shark) {
    const s = g.shark;
    return <>
      <p>Shark端点为0-X-A-B-C，终点是C。A在0X内部，B越过X；XC/0X是从X量到C，不是从0量到C。</p>
      <div className="ai-comparison-scroll"><table aria-label="Shark双投射完成区依据"><thead><tr><th>投射依据</th><th>数学区间</th></tr></thead><tbody>
        <tr><th scope="row">从X回撤0.886–1.13×0X</th><td>{band(s.projections.ox)}</td></tr>
        <tr><th scope="row">从B投射1.618–2.24×AB</th><td>{band(s.projections.ab)}</td></tr>
        <tr><th scope="row">两区间交集</th><td>{band(s.completionZone)}</td></tr>
      </tbody></table></div>
      <p>0X {price(s.legs.ox)} · XA {price(s.legs.xa)} · AB {price(s.legs.ab)} · BC {price(s.legs.bc)}。完成区只是几何范围，没有确认反转或收益。</p>
    </>;
  }
  if (g.fiveZero) {
    const f = g.fiveZero, c = f.confluence;
    return <>
      <p>5-0采用X-A-B-C-D五点，B越过X、C越过A；BC为最长腿，前导0点不是必需端点。BC的50%回撤与反向AB等长投射分别计算。</p>
      <div className="ai-comparison-scroll"><table aria-label="5-0半回撤与反向等长依据"><thead><tr><th>测量</th><th>实际依据</th></tr></thead><tbody>
        <tr><th scope="row">BC半回撤</th><td>{price(f.halfRetracement)}<small>相对±5%容差区 {band(f.halfZone)}</small></td></tr>
        <tr><th scope="row">从C投射反向AB等长</th><td>{price(f.reciprocalPrice)}<small>相对±5%容差区 {band(f.reciprocalZone)}</small></td></tr>
        <tr><th scope="row">投射交集</th><td>{c.overlap ? band(c.overlap) : '无交集'}<small>{c.terminalInside ? 'D位于两容差区交集，仅为数学共位' : 'D未位于交集；仅为半回撤几何候选，不能称完成区共位'}</small></td></tr>
        <tr><th scope="row">投射价差 / AB</th><td>{(c.relativeGap * 100).toFixed(3)}%<small>独立列示，不强制CD/AB等于1</small></td></tr>
        <tr><th scope="row">CD / AB</th><td>{f.reciprocalRatio.toFixed(4)}</td></tr>
      </tbody></table></div>
      <p>半回撤及反向等长容差均为本地5%。原定义未规定两投射价差统一门槛；未共位不补造重合区，也不确认交易信号。</p>
    </>;
  }
  if (g.threeDrives) {
    const t = g.threeDrives, s = t.symmetry;
    return <>
      <p>三驱动采用0-1-A-2-B-3六点。第二、第三驱动须同时接近同一{t.multiple}倍修正投射，价格与持续时间分别核对。</p>
      <div className="ai-comparison-scroll"><table aria-label="三驱动价格时间对称依据"><thead><tr><th>结构腿</th><th>价格长度</th><th>K线间隔</th></tr></thead><tbody>
        {t.drives.map((d, i) => <tr key={`d${i}`}><th scope="row">驱动{i + 1}</th><td>{price(d.length)}</td><td>{d.bars}</td></tr>)}
        {t.corrections.map((d, i) => <tr key={`c${i}`}><th scope="row">修正{i + 1}</th><td>{price(d.length)}</td><td>{d.bars}</td></tr>)}
      </tbody></table></div>
      <p>驱动价格最大/最小 {s.drivePrice.toFixed(4)}，时间 {s.driveTime.toFixed(4)}；修正价格 {s.correctionPrice.toFixed(4)}，时间 {s.correctionTime.toFixed(4)}。四项均不超过本地{s.maximum}倍，原文没有规定此固定容差。</p>
      <p>第三驱动数学完成区 {band(t.completionZone)}；固定倍数允许相对±5%，不把普通三次高低点连线当作三驱动，也不把此区间视为已验证反转区。</p>
    </>;
  }
  return null;
}
