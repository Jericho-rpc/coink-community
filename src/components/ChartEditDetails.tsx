import type { ChartEditObject, ChartState } from '../../shared/chart';
import { chartEditObjects, chartEditReceiptIssue } from '../../shared/chart-edit-receipt';
import { formatPrice } from '../../shared/price-format';
import './ChartEditDetails.css';

const statusNames = { prepared: '已准备', protected: '保持原样', unchanged: '无需修改', declined: '按要求跳过', cancelled: '整组取消', failed: '失败', 'not-executed': '未执行' };
const typeNames = { horizontal: '水平线', trend: '趋势线', rectangle: '矩形', arrow: '箭头', text: '文字', path: '路径' };
function ObjectVersion({ value }: { value?: ChartEditObject }) {
  if (!value) return <span>不存在</span>;
  return <><strong>{value.label || typeNames[value.type]}</strong><span>{typeNames[value.type]} · {value.hidden ? '隐藏' : '显示'} · {value.color}</span>
    {value.type !== 'text' && <span>线型：{value.lineStyle === undefined ? '按图形默认' : value.lineStyle === 'dashed' ? '虚线' : '实线'} · 线宽：{value.lineWidth ?? '按图形默认'}</span>}
    <span>锚点：{value.points.map(p => `${p.time} / ${formatPrice(p.price)}`).join('；')}</span>
    <span>创建版本：<code>{value.originRunId}</code></span><span>对象版本：<code>{value.updatedRunId}</code></span></>;
}
export default function ChartEditDetails({ chart }: { chart: ChartState }) {
  if (chart.historyReceipt) {
    const h = chart.historyReceipt;
    return <details className="chart-edit-details"><summary>{h.action === 'undo' ? '撤销' : '重做'}来源与恢复对象</summary>
      <p>本轮保存为 R{chart.revision}；完整图形与对象解释沿用恢复来源。手绘使用独立历史。</p>
      <p>改前记录：<code>{h.fromRunId}</code><br/>恢复来源：<code>{h.targetRunId}</code><br/>原操作记录：<code>{h.operationRunId}</code></p>
      <p>变化：{chart.changes.length ? chart.changes.map(c=>`${c.action} ${c.id}`).join('；') : '对象可见内容无差异'}</p>
      <div className="chart-edit-table"><table><caption>恢复后的完整对象及原对象版本</caption><thead><tr><th>图形ID</th><th>恢复内容</th><th>来源解释</th></tr></thead><tbody>{chartEditObjects(chart.objects).map(d=><tr key={d.id}><th><code>{d.id}</code></th><td><ObjectVersion value={d}/></td><td>{chart.objects.find(o=>o.id===d.id)?.explanation ?? '原对象未附说明'}</td></tr>)}</tbody></table></div>
    </details>;
  }
  const receipt = chart.editReceipt;
  if (!receipt) return null;
  if (chartEditReceiptIssue(chart)) return <p role="alert">图形编辑记录与保存版本不一致，请重新读取原会话核对。</p>;
  const ids = [...new Set([...receipt.before.objects, ...receipt.after.objects].map(d => d.id))];
  return <details className="chart-edit-details"><summary>逐步结果与改前改后对象</summary>
    <p>{receipt.status === 'rejected' ? '整组未提交，所有对象及其版本保持原样。' : '图形操作已准备；实际显示以图表状态为准。'}</p>
    <p>图形记录 R{receipt.before.revision} → R{receipt.after.revision} · 对象 {receipt.before.objects.length} → {receipt.after.objects.length} 个。记录版本增加不表示每个对象都被修改。</p>
    <p>改前记录：<code>{receipt.before.runId ?? '无已有图形记录'}</code><br/>本轮记录：<code>{receipt.after.runId}</code></p>
    <ol>{receipt.steps.map((step, index) => <li key={index}><strong>{statusNames[step.status]}</strong>：{step.command}
      {step.note && <p>{step.note}</p>}{step.targetIds.length > 0 && <details><summary>核对 {step.targetIds.length} 个目标</summary>{step.targetIds.map(id => <code key={id}>{id}</code>)}</details>}</li>)}</ol>
    <div className="chart-edit-table"><table><caption>完整对象集合与版本；锚点按 UTC Unix 秒 / 价格记录。</caption><thead><tr><th>完整图形 ID</th><th>改前</th><th>改后</th></tr></thead><tbody>{ids.map(id => <tr key={id}><th><code>{id}</code></th><td><ObjectVersion value={receipt.before.objects.find(d => d.id === id)}/></td><td><ObjectVersion value={receipt.after.objects.find(d => d.id === id)}/></td></tr>)}</tbody></table></div>
  </details>;
}
