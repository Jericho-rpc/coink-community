import { useState } from 'react';
import { AlertTriangle, Download, RefreshCw } from 'lucide-react';
import { download, type AnalysisEvent } from '../api';
import type { AnalysisRecoveryRequest } from '../analysis-recovery';
import type { AnalysisRecoveryState } from './useAnalysisRecovery';
import { isChartHistoryRequest } from '../../shared/chart-history';
import { memoryScopeText } from '../../shared/memory-scope';

export default function AnalysisRecovery({ request, state, checking, verify, finish, open }: {
  request: AnalysisRecoveryRequest; state?: AnalysisRecoveryState; checking: boolean; verify: () => void; finish: () => void; open: (result: AnalysisEvent) => Promise<void>;
}) {
  const [acknowledged, setAcknowledged] = useState(false), [opening, setOpening] = useState(false), [error, setError] = useState('');
  const status = state?.status ?? 'unknown';
  const original = 'metadataMissing' in request ? undefined : request;
  const localUndo = (state?.operation === 'chart-undo' || state?.operation === 'chart-redo') || Boolean(original && isChartHistoryRequest(original.message));
  const label = { unknown: '分析结果待核对', running: '原分析仍在处理中', saved: '已找到保存的分析', not_found: '服务未记录此请求', deleted: '原分析记录已删除', failed: '原分析未完成', interrupted: '原分析已中断' }[status];
  const terminal = ['not_found', 'deleted', 'failed', 'interrupted'].includes(status), needsAcknowledgement = status === 'failed' || status === 'interrupted';
  return <section className="analysis-recovery" aria-label="分析结果恢复">
    <strong><AlertTriangle size={14}/>{label}</strong>
    <p>原资料范围：{memoryScopeText(original?.memoryOptions)}</p>
    {original ? <><p>{original.symbol.replace('USDT', '')} · {original.interval} · {original.method}</p><details><summary>查看原问题</summary><p>{original.message}</p>{original.attachmentName && <p>原附件：{original.attachmentName}；需要重发时请重新添加附件。</p>}</details></> : <p>本机原问题副本不完整，已保留原请求编号并查询服务端结果。<br/>请求编号：{request.requestId}</p>}
    <p>{state?.error || (status === 'saved' ? '已保存在分析记录，可继续提问，也可打开原图。' : status === 'not_found' ? '此编号没有被服务接受；结束核对后可自行重新发送。' : status === 'deleted' ? '原请求不会再次执行。' : '这里只查询原请求，不会自动重新发送消息。')}</p>
    {error && <p role="alert">{error}</p>}
    {needsAcknowledgement && <label><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)}/>{localUndo?'我已核对图形版本与保存记录':'我已核对分析记录与模型用量'}</label>}
    <div>
      <button disabled={checking || opening} onClick={verify}><RefreshCw size={12}/>{checking ? '正在核对' : '核对原结果'}</button>
      {status === 'saved' && state?.result && <button disabled={opening || checking} onClick={async () => { setOpening(true); setError(''); try { await open(state.result!); } catch (cause) { setError((cause as Error).message); } finally { setOpening(false); } }}>{opening ? '正在打开' : '打开保存的分析'}</button>}
      {status === 'saved' && state?.result && <button type="button" disabled={opening || checking} onClick={finish} title="仅收起本次提醒，已保存的记录仍可在分析记录中打开">知道了</button>}
      {terminal && <button disabled={checking || needsAcknowledgement && !acknowledged} onClick={finish}>结束核对</button>}
      <button onClick={() => download(`Coink-analysis-request-${request.requestId}.json`, JSON.stringify(request, null, 2), 'application/json')}><Download size={12}/>{original ? '导出原问题' : '导出原请求编号'}</button>
    </div>
  </section>;
}
