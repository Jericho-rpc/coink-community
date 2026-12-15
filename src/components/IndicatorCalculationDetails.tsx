import { SUB_INDICATOR_DEFINITIONS, type SubIndicatorData, type SubIndicatorName } from '../../shared/sub-indicators';
import { formatIndicator, indicatorUnit } from '../indicator-format';
import { formatMarketEvidenceTime } from '../../shared/market-time';
import type { MarketCandle } from './MarketChart';
import './IndicatorCalculationDetails.css';

export default function IndicatorCalculationDetails({ candles, indicator, data, showVolume, quoteUnit, volumeUnit }: {
  candles: MarketCandle[]; indicator: SubIndicatorName; data: SubIndicatorData; showVolume: boolean; quoteUnit: string; volumeUnit: string;
}) {
  const selected = indicator === 'none' ? undefined : SUB_INDICATOR_DEFINITIONS[indicator];
  const volumes = candles.filter(c=>Number.isFinite(c.volume)&&c.volume>=0);
  const lastVolume = candles.at(-1)?.volume;
  return <details className="mc-calculation"><summary aria-label="指标计算口径">计算口径</summary><div className="mc-calculation-body">
    <strong>本图指标计算口径</strong>
    <p>当前已载入 {candles.length} 根 K 线；周期数均指当前图表 K 线根数。从本窗口首根计算，末根未收盘时，其指标会随行情变化。载入更早数据会改变播种或累计起点。分析记录中的已收盘窗口另按其记录说明。</p>
    <p>窗口首根：{formatMarketEvidenceTime(candles[0]?.time ?? NaN)}；末根：{formatMarketEvidenceTime(candles.at(-1)?.time ?? NaN)}。</p>
    {showVolume && <section><h4>成交量 · {volumeUnit}</h4><p>周期：{SUB_INDICATOR_DEFINITIONS.VOLUME.period}。{SUB_INDICATOR_DEFINITIONS.VOLUME.formula}</p><p>{SUB_INDICATOR_DEFINITIONS.VOLUME.initial}{SUB_INDICATOR_DEFINITIONS.VOLUME.warmup}</p><p>末根：{typeof lastVolume==='number'&&Number.isFinite(lastVolume)&&lastVolume>=0?formatIndicator(lastVolume):'未知（非0）'} {volumeUnit}；已知 {volumes.length}/{candles.length} 根，其中真实零量 {volumes.filter(c=>c.volume===0).length} 根。</p></section>}
    {selected && <section><h4>{indicator} · 默认周期：{selected.period}</h4><p>单位：{indicatorUnit(indicator,quoteUnit)}。</p><p>{selected.formula}</p><p>{selected.initial}</p><p>{selected.warmup}</p>
      <table><caption>当前窗口末值与有效点数</caption><thead><tr><th>输出</th><th>末值</th><th>有效点</th></tr></thead><tbody>{data.lines.map(line=><tr key={line.name}><td>{line.name}</td><td>{formatIndicator(line.data.at(-1)?.value)}</td><td>{line.data.length}</td></tr>)}{data.histogram&&<tr><td>HIST</td><td>{formatIndicator(data.histogram.at(-1)?.value)}</td><td>{data.histogram.length}</td></tr>}</tbody></table>
      <p>“—”表示尚未完成预热或当前数据无法计算，不补成 0。参考线仅辅助观察，不代表涨跌概率或交易建议。</p>
    </section>}
    {!selected&&!showVolume&&<p>当前成交量与副图均已关闭。启用后可查看对应周期与公式。</p>}
  </div></details>;
}
