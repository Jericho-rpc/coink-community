import { useEffect, useMemo, useState } from 'react';
import { defaultGannConfig, formatGannUtcMinute, gannConfigSchema, gannToolNames, gannTools, parseGannUtcMinute, type GannConfig } from '../../shared/gann';
import { getScopedItem, setScopedItem } from '../storage';
import { marketResearchStorage } from '../market-research-storage';
import type { Market } from '../api';

export function useGannConfig(symbol: string, interval: string, market?: Market | null) {
  const storage = marketResearchStorage(market, symbol, interval, 'gann');
  const key = storage.key ? `coink:gann:v1:${storage.key}` : undefined;
  const stateKey = key ?? storage.ephemeralKey;
  const initial = useMemo(() => {
    try { const parsed = key && gannConfigSchema.safeParse(JSON.parse(getScopedItem(key) || 'null')); if (parsed && parsed.success) return parsed.data; } catch { /* Absent preferences use the explicit automatic convention. */ }
    return { ...defaultGannConfig };
  }, [stateKey]);
  const [values, setValues] = useState<Record<string, GannConfig>>({});
  const config = values[stateKey] ?? initial;
  const update = (next: GannConfig) => {
    setValues(current => ({ ...current, [stateKey]: next }));
    if (key && gannConfigSchema.safeParse(next).success) try { setScopedItem(key, JSON.stringify(next)); } catch { /* The visible value remains available for this analysis. */ }
  };
  return [config, update, storage.warning, stateKey] as const;
}

function UtcMinuteInput({ label, value, onChange, disabled }: { label: string; value: number | undefined; onChange: (value: number) => void; disabled: boolean }) {
  const [draft, setDraft] = useState(formatGannUtcMinute(value));
  useEffect(() => { if (value && Number.isFinite(value)) setDraft(formatGannUtcMinute(value)); }, [value]);
  return <input aria-label={label} type="text" placeholder="YYYY-MM-DD HH:mm" spellCheck={false} disabled={disabled} value={draft} aria-invalid={Boolean(draft) && !Number.isFinite(parseGannUtcMinute(draft))} onChange={event => { setDraft(event.target.value); onChange(parseGannUtcMinute(event.target.value)); }}/>;
}
function NumberListInput({ label, values, onChange, disabled }: { label: string; values: number[]; onChange: (values: number[]) => void; disabled: boolean }) {
  const [draft, setDraft] = useState(values.join(', '));
  return <input aria-label={label} type="text" inputMode="decimal" disabled={disabled} value={draft} spellCheck={false} onChange={event => {
    const text = event.target.value; setDraft(text);
    onChange(text.trim() ? text.trim().split(/[,，\s]+/).filter(Boolean).map(value => Number(value)) : []);
  }}/>;
}

export default function GannControls({ config, onChange, disabled = false }: { config: GannConfig; onChange: (value: GannConfig) => void; disabled?: boolean }) {
  const box = config.box, square = config.squareNine, cycles = config.timeCycles;
  const hasFan = config.tools.includes('fan'), hasBox = config.tools.includes('box'), hasSquare = config.tools.includes('square-nine'), hasCycles = config.tools.includes('time-cycles');
  const setCoordinate = (key: 'first' | 'second', field: 'time' | 'price', value: string) => {
    const number = !value ? NaN : Number(value);
    onChange({ ...config, box: { ...box, [key]: { time: NaN, price: NaN, ...box[key], [field]: number } } });
  };
  return <details className="gann-controls">
    <summary>江恩设置 · {config.tools.map(tool => gannToolNames[tool]).join(' / ') || '请选择工具'}</summary>
    <fieldset className="gann-tools"><legend>绘图工具（可多选）</legend>{gannTools.map(tool => <label key={tool}><input aria-label={`江恩工具：${gannToolNames[tool]}`} type="checkbox" disabled={disabled} checked={config.tools.includes(tool)} onChange={event => onChange({ ...config, tools: event.target.checked ? [...config.tools, tool] : config.tools.filter(t => t !== tool) })}/>{gannToolNames[tool]}</label>)}</fieldset>
    <div className="gann-control-fields">
      {(hasFan || hasBox && box.anchorMode === 'swing' || hasSquare && square.anchorMode === 'swing' || hasCycles && cycles.anchorMode === 'swing') && <label>确认拐点<select aria-label="江恩确认拐点" disabled={disabled} value={config.anchor} onChange={e => onChange({ ...config, anchor: e.target.value as GannConfig['anchor'] })}><option value="auto">最近确认拐点</option><option value="low">最近确认低点</option><option value="high">最近确认高点</option></select></label>}
      {hasFan && <><label>扇形价格单位<select aria-label="江恩价格单位模式" disabled={disabled} value={config.unitMode} onChange={e => onChange({ ...config, unitMode: e.target.value as GannConfig['unitMode'] })}><option value="swing">同类拐点价差 / 间隔根数</option><option value="manual">手动报价单位 / 根</option></select></label>
      {config.unitMode === 'manual' && <label>每根价格单位 （报价单位）<input aria-label="江恩每根价格单位" type="number" min="0" max="10000000000" step="any" disabled={disabled} placeholder="填写有限正数" value={config.priceUnit ?? ''} onChange={e => onChange({ ...config, priceUnit: e.target.value === '' ? null : Number(e.target.value) })}/></label>}</>}
      {hasBox && <><label>箱体坐标<select aria-label="江恩箱坐标来源" disabled={disabled} value={box.anchorMode} onChange={e => onChange({ ...config, box: { ...box, anchorMode: e.target.value as 'swing' | 'manual' } })}><option value="swing">最近已确认反向摆动</option><option value="manual">手动参考坐标</option></select></label>
        <label>价格和时间等分<select aria-label="江恩箱等分数量" disabled={disabled} value={box.partitions} onChange={e => onChange({ ...config, box: { ...box, partitions: Number(e.target.value) as 2 | 4 | 8 } })}>{[2, 4, 8].map(n => <option key={n} value={n}>{n}等分</option>)}</select></label>
        <label>主对角线<select aria-label="江恩箱主对角线" disabled={disabled} value={String(box.diagonals)} onChange={e => onChange({ ...config, box: { ...box, diagonals: e.target.value === 'true' } })}><option value="false">关闭</option><option value="true">显示两条</option></select></label>
        {box.anchorMode === 'manual' && (['first', 'second'] as const).map((key, index) => <div key={key} className="gann-coordinate"><label>{index ? '终点' : '起点'}时间 (UTC)<UtcMinuteInput label={`江恩箱${index ? '终点' : '起点'}时间 UTC`} value={box[key]?.time} disabled={disabled} onChange={time => onChange({ ...config, box: { ...box, [key]: { time, price: box[key]?.price ?? NaN } } })}/></label><label>{index ? '终点' : '起点'}参考价格<input aria-label={`江恩箱${index ? '终点' : '起点'}价格`} type="number" min="0" max="10000000000" step="any" disabled={disabled} value={Number.isFinite(box[key]?.price) ? box[key]!.price : ''} onChange={e => setCoordinate(key, 'price', e.target.value)}/></label></div>)}</>}
    </div>
    {hasSquare && <fieldset className="gann-tool-section"><legend>九方图价位</legend><div className="gann-control-fields">
      <label>参考点<select aria-label="九方图参考点来源" disabled={disabled} value={square.anchorMode} onChange={e => onChange({ ...config, squareNine: { ...square, anchorMode: e.target.value as 'swing' | 'manual' } })}><option value="swing">最近已确认拐点</option><option value="manual">手动参考时间与价格</option></select></label>
      <label>一个数值单位 （报价单位）<input aria-label="九方图价格单位" type="number" min="0.000000000001" max="10000000000" step="any" disabled={disabled} value={Number.isFinite(square.priceUnit) ? square.priceUnit : ''} onChange={e => onChange({ ...config, squareNine: { ...square, priceUnit: e.target.value ? Number(e.target.value) : NaN } })}/></label>
      <label>角度（逗号分隔）<NumberListInput label="九方图角度" values={square.angles} disabled={disabled} onChange={angles => onChange({ ...config, squareNine: { ...square, angles } })}/></label>
      <label>显示方向<select aria-label="九方图显示方向" disabled={disabled} value={square.direction} onChange={e => onChange({ ...config, squareNine: { ...square, direction: e.target.value as typeof square.direction } })}><option value="both">上下两侧</option><option value="above">仅上方</option><option value="below">仅下方</option></select></label>
      {square.anchorMode === 'manual' && <div className="gann-coordinate"><label>参考时间 (UTC)<UtcMinuteInput label="九方图参考时间 UTC" value={square.reference?.time} disabled={disabled} onChange={time => onChange({ ...config, squareNine: { ...square, reference: { time, price: square.reference?.price ?? NaN } } })}/></label><label>参考价格 （报价单位）<input aria-label="九方图参考价格" type="number" min="0" step="any" disabled={disabled} value={Number.isFinite(square.reference?.price) ? square.reference!.price : ''} onChange={e => onChange({ ...config, squareNine: { ...square, reference: { time: square.reference?.time ?? NaN, price: e.target.value ? Number(e.target.value) : NaN } } })}/></label></div>}
    </div><p>价位 = U × (√(P/U) ± 角度/180)²，每一行从同一参考价独立计算；下方根不大于0时省略。单位会改变结果。</p></fieldset>}
    {hasCycles && <fieldset className="gann-tool-section"><legend>时间计数</legend><div className="gann-control-fields">
      <label>起点<select aria-label="时间计数起点来源" disabled={disabled} value={cycles.anchorMode} onChange={e => onChange({ ...config, timeCycles: { ...cycles, anchorMode: e.target.value as 'swing' | 'manual' } })}><option value="swing">最近已确认拐点</option><option value="manual">手动起点时间</option></select></label>
      <label>计数单位<select aria-label="时间计数单位" disabled={disabled} value={cycles.unit} onChange={e => onChange({ ...config, timeCycles: { ...cycles, unit: e.target.value as typeof cycles.unit } })}><option value="bars">当前周期K线根数</option><option value="hours">小时（3600秒）</option><option value="days">UTC日（24小时）</option><option value="weeks">UTC周（7日）</option></select></label>
      <label>周期（逗号分隔）<NumberListInput label="时间计数周期" values={cycles.periods} disabled={disabled} onChange={periods => onChange({ ...config, timeCycles: { ...cycles, periods } })}/></label>
      <label>每周期重复次数<input aria-label="时间计数重复次数" type="number" min="1" max="8" step="1" disabled={disabled} value={Number.isFinite(cycles.repeats) ? cycles.repeats : ''} onChange={e => onChange({ ...config, timeCycles: { ...cycles, repeats: e.target.value ? Number(e.target.value) : NaN } })}/></label>
      <label>计数方向<select aria-label="时间计数方向" disabled={disabled} value={cycles.direction} onChange={e => onChange({ ...config, timeCycles: { ...cycles, direction: e.target.value as typeof cycles.direction } })}><option value="forward">从起点向后</option><option value="backward">从起点向前</option><option value="both">双向</option></select></label>
      {cycles.anchorMode === 'manual' && <label>起点时间 (UTC)<UtcMinuteInput label="时间计数起点 UTC" value={cycles.anchorTime ?? undefined} disabled={disabled} onChange={anchorTime => onChange({ ...config, timeCycles: { ...cycles, anchorTime } })}/></label>}
    </div><p>起点记0。日历单位按UTC固定秒数计算；时间到达不代表发生转折。图外时刻可在图形依据表查阅。</p></fieldset>}
    <p>按当前交易对和周期保存，下次分析生效；明确说出工具名称可切换或组合。手动时间须对应当前连续样本中的已收盘K线，使用UTC。缩放不改变公式，价位或时间计数均不自动确认反转。</p>
  </details>;
}
