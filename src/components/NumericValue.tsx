import { useState } from 'react';
import { numericDisplay, type NumericDisplayOptions } from '../../shared/numeric-display';

/** Compact visible value with keyboard-accessible access to the stored number. */
export default function NumericValue({ value, unit = '', label = '数值', peers, scale, digits }: NumericDisplayOptions & { value: unknown; unit?: string; label?: string }) {
  const result = numericDisplay(value, { peers, scale, digits });
  const key = `${String(value)}:${result.text}:${result.exact}`;
  const [expanded, setExpanded] = useState('');
  const full = expanded === key;
  const suffix = unit && result.exact !== '—' ? ` ${unit}` : '';
  if (!result.approximate) return <span className="numeric-value" title={`${label}：${result.exact}${suffix}`}>{result.text}{suffix}</span>;
  return <button type="button" className="numeric-value numeric-toggle" aria-pressed={full}
    aria-label={`${full ? '收起' : '显示'}完整数值：${label} ${result.exact}${suffix}`}
    title={`${label}完整值：${result.exact}${suffix}；点击${full ? '收起' : '查看'}。计算与保存使用原值。`}
    onClick={() => setExpanded(full ? '' : key)}>{full ? result.exact : `≈${result.text}`}{suffix}</button>;
}
