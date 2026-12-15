import {useText} from '../language';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { publicReportMemory, reportMemoryNotice, type ReportMemoryOptions, type ReportPersonalContext } from '../../shared/report-memory';
import { readReportPersonalContext } from '../report-memory-responses';
import MemoryUsage from './MemoryUsage';
import ModelDestination from './ModelDestination';

export default function ReportMemoryOptions({ kind, symbol, focus, value, onChange, disabled, automatic = false, confirmedVersion, onConfirm, authorized, onAuthorize }: {
  kind: string; symbol: string; focus: string; value: ReportMemoryOptions; onChange: (value: ReportMemoryOptions) => void; disabled: boolean;
  automatic?: boolean; confirmedVersion?: string; onConfirm?: (version: string) => void; authorized?: boolean; onAuthorize?: (value: boolean) => void;
}) {
  const t=useText();
  const [preview, setPreview] = useState<{ key: string; context: ReportPersonalContext } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const key = JSON.stringify({ kind, symbol, focus, value }), include = value.personalDataMode === 'include';
  const current = preview?.key === key ? preview.context : null;
  async function load() {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller; setBusy(true); setError('');
    try {
      const data = await api('/research/memory-preview', { method: 'POST', body: JSON.stringify({ kind, symbol, focus, memoryOptions: value }), signal: controller.signal });
      const context = readReportPersonalContext(data?.context);
      if (!controller.signal.aborted) setPreview({ key, context });
    } catch (cause) { if (!controller.signal.aborted) setError((cause as Error).message); }
    finally { if (!controller.signal.aborted) setBusy(false); if (request.current === controller) request.current = null; }
  }
  return <section className="deep-callout report-memory-options" aria-label={automatic ? t('任务个人资料范围','Task data scope') : t('本报告个人资料范围','Report data scope')}>
    <b>{automatic ? t('任务每次运行的个人资料','Personal data per run') : t('本报告个人资料','Personal data')} · {include ? t('允许所选资料','Selected data allowed') : t('全部排除','Excluded')}</b>
    {kind==='review'&&<p role="status">{include?t('复盘范围：所选区间内的手动成交记录和当前持仓条数。','Review covers manual trades in the period and the current position count.'):t('尚未读取台账。允许读取后可预览所选区间的成交记录和当前持仓条数。','Ledger not loaded. Allow access to preview manual trades in this period and the current position count.')}</p>}
    <ModelDestination automatic={automatic} compact/>
    <label className="deep-checkbox"><input type="checkbox" checked={include} disabled={disabled || busy} onChange={e => { onChange(e.target.checked ? { personalDataMode: 'include', notesEnabled: true, excludeEntryIds: [] } : publicReportMemory()); onAuthorize?.(false); }}/>{automatic?t('允许此任务每次运行读取已保存偏好与所选研究笔记','Allow saved preferences and selected notes on every run'):kind==='review'?t('允许本次复盘读取台账、已保存偏好和所选笔记','Allow ledger, saved preferences and selected notes for this review'):t('允许本报告读取已保存偏好与所选研究笔记','Include saved preferences and selected notes')}</label>
    <details className="form-hint"><summary>{t('资料使用与导出范围','Data use and exports')}</summary>
      <p>{t(reportMemoryNotice,'Preferences and notes are references only. Chats, instructions and budgets are excluded. Changes or expiry invalidate a pending result. Saved snapshots are preserved.')}</p>
      <p>{t('只发送研究重点、冻结研究证据和明确允许的资料。资料或报告可能含私人信息；导出仅保存本机文件，不会创建公开链接。','Only the focus, evidence and authorized data are sent. Reports may contain private information. Exports are local files, not public links.')}</p>
    </details>
    {include && <><label className="deep-checkbox"><input type="checkbox" checked={value.notesEnabled} disabled={disabled || busy} onChange={e => onChange({ ...value, notesEnabled: e.target.checked })}/>{t('检索研究笔记（关闭后仍可使用偏好）','Include research notes (preferences still apply when off)')}</label>
      <button type="button" className="button small" disabled={disabled || busy} onClick={() => void load()}>{busy ? t('正在读取…','Loading…') : t('预览资料选择（不调用模型）','Preview without calling a model')}</button>
      {preview && !current && <p role="status">{t('条件已变化，旧预览不再用于确认，请重新预览。','Selection changed. Preview again to confirm.')}</p>}
      {current && <><MemoryUsage memory={current.memory} preview usage="report"/>{current.memory.entries.map(entry => <label className="deep-checkbox" key={entry.id}><input type="checkbox" checked={value.excludeEntryIds.includes(entry.id)} disabled={disabled || busy} onChange={e => onChange({ ...value, excludeEntryIds: e.target.checked ? [...value.excludeEntryIds, entry.id] : value.excludeEntryIds.filter(id => id !== entry.id) })}/>排除“{entry.title}”</label>)}
        {!automatic && <button type="button" className="button small" disabled={disabled || busy} onClick={() => onConfirm?.(current.version)}>{t('确认使用这份资料选择','Confirm selection')}</button>}</>}
      {!!value.excludeEntryIds.length && <button type="button" className="button small" disabled={disabled || busy} onClick={() => onChange({ ...value, excludeEntryIds: [] })}>清除排除项（{value.excludeEntryIds.length}）</button>}
      {automatic ? <label className="deep-checkbox"><input type="checkbox" checked={authorized === true} disabled={disabled || busy} onChange={e => onAuthorize?.(e.target.checked)}/>{t('我确认此任务每次运行重新选择当时最新的资料；当前预览不固定未来内容。已保存报告保留各次原快照。','I understand that each run selects current data. This preview does not freeze future results. Saved reports keep their original snapshots.')}</label> : <p role="status">{confirmedVersion ? t('已确认本次预览；提交时会再次核对版本。','Confirmed. The version will be checked on submission.') : t('生成前须预览并确认本次资料。','Preview and confirm before generating.')}</p>}
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
