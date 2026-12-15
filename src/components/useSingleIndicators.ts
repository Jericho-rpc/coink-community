import { useState } from 'react';
import { DEFAULT_MAIN_PARAMETERS, readMainParameters, type MainIndicatorParameters } from '../../shared/chart-indicator-settings';
import { getScopedItem, setScopedItem } from '../storage';
export const SINGLE_INDICATORS_KEY = 'coink:single-chart-indicators:v1';
export const SUB_INDICATORS = ['RSI','MACD','ATR','VWAP','KDJ','STOCH','CCI','ADX'] as const;
export type SubIndicator = typeof SUB_INDICATORS[number];
type Preferences = { ema: boolean; ma: boolean; boll: boolean; bbi: boolean; volume: boolean; indicator: SubIndicator; parameters: MainIndicatorParameters };
const defaults = (): Preferences => ({ ema: true, ma: false, boll: false, bbi: false, volume: true, indicator: 'RSI', parameters: readMainParameters(DEFAULT_MAIN_PARAMETERS)! });
function read() {
  try {
    const raw = getScopedItem(SINGLE_INDICATORS_KEY);
    if (raw === null) return { value: defaults(), warning: '' };
    const value = JSON.parse(raw), parameters = readMainParameters(value?.parameters);
    if (!parameters || !SUB_INDICATORS.includes(value?.indicator) || !['ema','ma','boll','bbi','volume'].every(key => typeof value?.[key] === 'boolean')) throw Error('invalid');
    return { value: { ...value, parameters } as Preferences, warning: '' };
  } catch { return { value: defaults(), warning: '主图指标设置无法读取，已使用默认值并保留原始资料；重新应用设置后尝试保存。' }; }
}
export function useSingleIndicators() {
  const [state, setState] = useState(read);
  const update = (patch: Partial<Preferences>) => {
    const value = { ...state.value, ...patch };
    let warning = '';
    try { setScopedItem(SINGLE_INDICATORS_KEY, JSON.stringify(value)); }
    catch { warning = '浏览器存储不可用，指标设置仅保留在当前页面；恢复存储后请重新应用。'; }
    setState({ value, warning });
  };
  return [state.value, update, state.warning] as const;
}
