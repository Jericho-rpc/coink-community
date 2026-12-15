import type { ChartReceipt } from '../../shared/chart';
import { savedResultStatus } from '../../shared/analysis-completion';
import { useText } from '../language';

export default function SavedResultStatus(props: Parameters<typeof savedResultStatus>[0] & {receipt?: ChartReceipt | null}) {
  const t=useText(),status = savedResultStatus(props),{chart,displayedChart,receipt}=props;
  const same=chart&&displayedChart?.runId===chart.runId&&displayedChart.revision===chart.revision;
  const chartLabel=props.kind==='teaching'?'No drawings changed.':!chart?'No chart version.':!same?'Saved chart not displayed.':
    !receipt||receipt.runId!==chart.runId||receipt.revision!==chart.revision?'Awaiting chart confirmation.':
    receipt.status==='applied'?`${receipt.count} drawings displayed.`:receipt.status==='drawing'?'Drawing…':receipt.status==='hidden'?'Drawings hidden.':
    receipt.reason==='no-matching-pane'?'No matching chart pane.':'Some anchors are outside the chart.';
  return <div className="note saved-result-status" role="status" aria-label={t('已保存记录的来源与图形状态','Saved result and chart status')}>
    <b>{t(status.source,props.source==='chart'?'Chart operation':props.source==='model'?'Model response':props.source==='local-fallback'?'History · model incomplete, local rules':'History · local rules')}</b>
    <span> · {t(status.saved,props.busy?'Previous saved result.':'Saved.')} {t(status.chart,chartLabel)}</span></div>;
}
