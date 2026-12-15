import type { ChartReceipt } from './chart.ts';

type ChartIdentity = { runId: string; revision: number };
export function savedResultStatus(input: {
  kind: 'analysis' | 'teaching'; source: 'model' | 'local' | 'local-fallback' | 'chart';
  busy: boolean; chart?: ChartIdentity; displayedChart?: ChartIdentity; receipt?: ChartReceipt | null;
}) {
  const source = input.source === 'chart' ? '图形操作' : input.source === 'model' ? '模型回复' : input.source === 'local-fallback' ? '历史记录 · 模型未完成，曾回退本地规则' : '历史记录 · 本地规则';
  const saved = input.busy ? '新请求仍在处理；这里说明的是之前已保存的记录。' : '这条回复已保存。';
  if (input.kind === 'teaching') return { source: input.source === 'model' ? '模型概念回复' : input.source === 'local-fallback' ? '模型未完成；以下为本地概念说明' : '本地概念说明', saved, chart: '本轮教学没有修改图形。' };
  if (!input.chart) return { source, saved, chart: '这条记录没有可核对的图形版本。' };
  if (input.chart.runId !== input.displayedChart?.runId || input.chart.revision !== input.displayedChart?.revision) return { source, saved, chart: '当前图表没有显示这条记录的图形。' };
  const receipt = input.receipt;
  if (receipt?.runId !== input.chart.runId || receipt.revision !== input.chart.revision) return { source, saved, chart: '图形已随记录保存；尚未确认图表显示。' };
  const chart = receipt.status === 'applied' ? `图表已确认显示此版本（${receipt.count} 个AI图形）。`
    : receipt.status === 'drawing' ? '图形已保存，图表正在画线或等待继续；尚未全部显示。'
    : receipt.status === 'hidden' ? '图形已保存；当前AI标注已隐藏。'
    : receipt.reason === 'no-matching-pane' ? '图形已保存；当前窗口没有对应周期，尚未显示。' : '图形已保存；图表暂时无法显示全部锚点。';
  return { source, saved, chart };
}
