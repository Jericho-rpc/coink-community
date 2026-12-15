import { useState } from 'react';
import { DEFAULT_MAIN_PARAMETERS, readMainParameters, type MainIndicatorParameters } from '../../shared/chart-indicator-settings';
import './MainIndicatorControls.css';
import { useText } from '../language';

export default function MainIndicatorControls({ value, onChange, label }: {
  value: MainIndicatorParameters; onChange: (value: MainIndicatorParameters) => void; label?: string;
}) {
  const t = useText();
  const pane = label?.match(/^图表 (\d+) 主图参数$/)?.[1];
  const heading = label ? pane ? t(label, `Chart ${pane} indicator settings`) : label : t('主图参数', 'Indicator settings');
  const [error, setError] = useState('');
  return <details className="main-indicator-controls"><summary>{heading}</summary>
    <form key={JSON.stringify(value)} noValidate onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const number = (name: string) => { const text = String(data.get(name) ?? '').trim(); return text ? Number(text) : NaN; };
      const candidate = readMainParameters({
        ema: [number('ema0'), number('ema1')], ma: [number('ma0'), number('ma1')],
        bbi: [number('bbi0'), number('bbi1'), number('bbi2'), number('bbi3')],
        boll: { period: number('bollPeriod'), deviations: number('bollDeviations') },
      });
      if (!candidate) { setError('周期须为 1–500 的整数；标准差倍数须为 0.1–10 的有限数值。'); return; }
      setError(''); onChange(candidate);
    }}>
      <p>{t('周期按当前图表的 K 线根数计算，含当前未收盘 K 线；样本不足时显示“—”。', 'Periods count candles, including the current open candle. “—” indicates insufficient data.')}</p>
      {(['ema', 'ma', 'bbi'] as const).map(kind => <fieldset key={kind}><legend>{kind.toUpperCase()} · {kind === 'ema' ? t('指数移动平均', 'Exponential moving average') : kind === 'ma' ? t('简单移动平均', 'Simple moving average') : t('四条简单均线的平均', 'Average of four simple moving averages')}</legend>
        {value[kind].map((period, index) => <label key={index}>{kind.toUpperCase()} {t('周期', 'period')} {index + 1}<input name={kind + index} type="number" min="1" max="500" step="1" defaultValue={period} /></label>)}
      </fieldset>)}
      <fieldset><legend>{t('BOLL · 均线 ± 标准差 × 倍数', 'BOLL · Moving average ± standard deviation × multiplier')}</legend><label>{t('BOLL 周期', 'BOLL period')}<input name="bollPeriod" type="number" min="1" max="500" step="1" defaultValue={value.boll.period} /></label><label>{t('BOLL 标准差倍数', 'BOLL deviation multiplier')}<input name="bollDeviations" type="number" min="0.1" max="10" step="any" defaultValue={value.boll.deviations} /></label></fieldset>
      {error && <p role="alert">{t(error, 'Periods must be whole numbers from 1 to 500. The deviation multiplier must be a finite number from 0.1 to 10.')}</p>}
      <div className="main-indicator-actions"><button type="submit">{t('应用参数', 'Apply settings')}</button><button type="button" onClick={() => { setError(''); onChange(readMainParameters(DEFAULT_MAIN_PARAMETERS)!); }}>{t('恢复默认参数', 'Reset defaults')}</button></div>
      <small>{t('应用后沿用品种、周期切换及本浏览器重开；多图各窗单独保存。主图指标单位与报价币一致。', 'Settings persist across pairs, intervals, and browser restarts. Each chart in a multi-chart layout saves its own settings. Indicators use the quote currency.')}</small>
    </form>
  </details>;
}
