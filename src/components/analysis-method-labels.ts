import type { useText } from '../language';

const englishMethodNames: Readonly<Record<string, string>> = {
  '缠论': 'Chan Theory',
  '订单流': 'Order Flow',
  'SMT背离': 'SMT Divergence',
  '波浪理论': 'Elliott Wave Theory',
  '威科夫': 'Wyckoff',
  '谐波形态': 'Harmonic Patterns',
  '图表形态学': 'Chart Patterns',
  '裸K分析': 'Price Action',
  '道氏理论': 'Dow Theory',
  '江恩理论': 'Gann Theory',
};

export function analysisMethodLabel(method: string, text: ReturnType<typeof useText>): string {
  return text(method, Object.hasOwn(englishMethodNames, method) ? englishMethodNames[method] : method);
}
