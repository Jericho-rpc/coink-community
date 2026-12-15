import { useEffect, useState, type ReactNode } from 'react';
import { download } from '../api';
import type { AutomationJob } from '../../shared/runtime';
import type { CreateRecovery, RunRecovery, DamagedAutomationRecord } from '../automation-recovery';

function RecoveryCard({ identity, children, disabled, onForget }: { identity: string; children: ReactNode; disabled: boolean; onForget: () => void }) {
  const [accepted, setAccepted] = useState(false);
  useEffect(() => setAccepted(false), [identity]);
  return <article className="result-evidence">{children}<label className="deep-checkbox"><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />我已核对任务、执行历史与模型用量，只结束这条本机恢复；之后新执行可能再次使用模型。</label><button className="button small" disabled={disabled || !accepted} onClick={onForget}>结束这条本机恢复</button></article>;
}
export default function AutomationRecoveryPanel({ creates, runs, damaged, notice, jobs, busy, onReload, onCreate, onRun, onForgetCreate, onForgetRun, onDiscard }: {
  creates: CreateRecovery[]; runs: RunRecovery[]; damaged: DamagedAutomationRecord[]; notice: string; jobs: AutomationJob[]; busy: boolean;
  onReload: () => void; onCreate: (row: CreateRecovery) => void; onRun: (row: RunRecovery) => void;
  onForgetCreate: (id: string) => void; onForgetRun: (jobId: string, id: string) => void; onDiscard: (row: DamagedAutomationRecord) => void;
}) {
  return <>
    {notice && <section className="deep-callout warning-text" role="alert"><p>{notice}</p><button className="button small" disabled={busy} onClick={onReload}>重新读取任务恢复记录</button></section>}
    {creates.length > 0 && <section className="deep-callout" aria-label="待核对的任务创建"><p>{creates.length} 条任务创建结果待核对。每条请求独立保留；结束本机恢复不会删除任务。</p>{creates.map(row => <RecoveryCard key={row.requestId} identity={JSON.stringify(row)} disabled={busy} onForget={() => onForgetCreate(row.requestId)}><p>{'metadataMissing' in row ? '原请求内容损坏' : `任务“${row.name}”`} · {row.requestId.slice(0, 8)}</p>{'metadataMissing' in row && <p>仅按编号查找已保存任务，不会再次提交创建请求。</p>}<div className="deep-actions"><button className="button small" disabled={busy} onClick={() => onCreate(row)}>{'metadataMissing' in row ? '核对已保存任务' : '恢复待确认任务'}</button><button className="button small" onClick={() => download('Coink-pending-automation-' + row.requestId + '.json', JSON.stringify(row, null, 2), 'application/json')}>导出待确认任务</button></div></RecoveryCard>)}</section>}
    {runs.length > 0 && <section className="deep-callout" aria-label="待核对的任务执行"><p>{runs.length} 条执行结果待确认。核对沿用原编号，已删除任务的结果也会先查找原记录。</p>{runs.map(row => <RecoveryCard key={row.jobId + ':' + row.id} identity={JSON.stringify(row)} disabled={busy} onForget={() => onForgetRun(row.jobId, row.id)}><p>{jobs.find(job => job.id === row.jobId)?.name || '原任务已删除或暂不可用'} · 执行 {row.id.slice(0, 8)}{'metadataMissing' in row ? ' · 本机版本信息损坏' : ` · 原请求 v${row.revision}`}</p>{'metadataMissing' in row && <p>仅查找已保存执行记录，不会重新执行任务。</p>}<div className="deep-actions"><button className="button small" disabled={busy} onClick={() => onRun(row)}>核对原执行结果</button><button className="button small" onClick={() => download('Coink-pending-run-' + row.id + '.json', JSON.stringify(row, null, 2), 'application/json')}>导出待确认执行</button></div></RecoveryCard>)}</section>}
    {damaged.map(row => <DamagedCard key={row.key} row={row} busy={busy} onDiscard={() => onDiscard(row)} />)}
  </>;
}
function DamagedCard({ row, busy, onDiscard }: { row: DamagedAutomationRecord; busy: boolean; onDiscard: () => void }) {
  const [accepted, setAccepted] = useState(false);
  useEffect(() => setAccepted(false), [row.raw]);
  return <section className="deep-callout warning-text" role="alert"><b>一条{row.kind === 'create' ? '任务创建' : '任务执行'}恢复记录已损坏</b><p>无法识别原请求编号。请先核对任务与执行历史；清理只移除本机副本，不会删除任务或结果。</p><button className="button small" onClick={() => download('Coink-damaged-automation-recovery.txt', row.raw, 'text/plain;charset=utf-8')}>导出损坏的任务记录</button><label className="deep-checkbox"><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />我已核对原结果，清理后新执行可能再次使用模型。</label><button className="button small" disabled={busy || !accepted} onClick={onDiscard}>清理损坏的任务记录</button></section>;
}
