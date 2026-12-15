import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import MemoryUsage from './MemoryUsage';
import { readMemoryContext } from '../memory-responses';
import ModelDestination from './ModelDestination';
import { memoryScopeText, memoryRequestOptions } from '../../shared/memory-scope';

export type MemoryOptions = { personalDataMode?: 'include' | 'exclude-all'; reconfirmHistoricalConstraints?: boolean; notesEnabled: boolean; excludeEntryIds: string[] };
export default function AnalysisMemoryOptions({ symbol, query, value, onChange, disabled, reviewed = true }: { symbol: string; query: string; value: MemoryOptions; onChange: (value: MemoryOptions) => void; disabled: boolean; reviewed?: boolean }) {
  const [preview, setPreview] = useState<ReturnType<typeof readMemoryContext> | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [previewKey, setPreviewKey] = useState('');
  const key = JSON.stringify({ symbol, query, value });
  async function load() {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError('');
    const params = new URLSearchParams({ symbol, query, personalDataMode: value.personalDataMode ?? 'include', notesEnabled: String(value.notesEnabled) });
    for (const id of value.excludeEntryIds) params.append('exclude', id);
    try { const context = readMemoryContext(await api('/memory/context?' + params, { signal: controller.signal })); if (!controller.signal.aborted) { setPreview(context); setPreviewKey(key); } }
    catch (cause) { if (!controller.signal.aborted) setError((cause as Error).message); }
    finally { if (!controller.signal.aborted) setBusy(false); if (request.current === controller) request.current = null; }
  }
  const excluded = value.personalDataMode === 'exclude-all';
  return <details className="analysis-memory-options"><summary>本次个人资料 · {excluded ? '全部排除' : value.notesEnabled ? '使用偏好与研究笔记' : '仅排除研究笔记'}{!excluded && value.excludeEntryIds.length ? ` · 排除${value.excludeEntryIds.length}条` : ''}</summary>
    {!reviewed && <div role="alert"><p>原结果或草稿缺少可核对的资料选择。已先设为全部排除；请明确确认当前范围，或自行调整后发送。</p><button type="button" disabled={disabled} onClick={() => onChange({ ...value })}>确认本次资料范围</button></div>}
    <p role="status">{memoryScopeText(memoryRequestOptions(value))}重开与追问会沿用这份选择；勾选历史交易限制的确认只对当次发送有效。</p>
    <ModelDestination/>
    <label><input type="checkbox" checked={excluded} disabled={disabled || busy} onChange={event => onChange({ ...value, personalDataMode: event.target.checked ? 'exclude-all' : 'include', reconfirmHistoricalConstraints: false })}/>本次不使用任何已保存个人资料</label>
    <p>{excluded ? '将排除会话说明、偏好、风险政策、笔记、账户预算、手工持仓和全部历史聊天及其附件。只做当前行情研究，不计算个性化仓位或复盘已有持仓；范围相同、来源可核对的公开图仍可解释、编辑和撤销。其他旧图需先核对原范围或发起新分析。当前主动填写的本次说明、当前问题、当前附件、显示语言和时区保留。资料和旧分析不会删除。' : '下面的笔记开关仅控制研究笔记；已保存会话说明独立核对，个人偏好、已确认政策、账户预算和手工持仓仍可用于分析。停用或排除笔记时，不携带全部历史聊天及其附件，避免历史副本绕过排除；当前问题和当前附件仍会发送。'}</p>
    <label><input type="checkbox" checked={value.notesEnabled} disabled={disabled || busy || excluded} onChange={event => onChange({ ...value, notesEnabled: event.target.checked })}/>本次检索研究笔记</label>
    {!excluded && <label><input type="checkbox" checked={value.reconfirmHistoricalConstraints === true} disabled={disabled || busy} onChange={event => onChange({ ...value, reconfirmHistoricalConstraints: event.target.checked })}/>本次已重申历史交易限制（仅本次有效）</label>}
    {!excluded && <p>模型仅接收最近六条中预算内的完整消息；早先限制不会自动永久保留。若历史有遗漏，个性化计划需先在当前问题重申必要限制并勾选确认；普通行情研究可继续。</p>}
    <button type="button" className="button small" disabled={disabled || busy} onClick={() => void load()}>{busy ? '正在读取…' : '预览本次选择（不调用模型）'}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
    {preview && previewKey !== key && <p role="status">问题或选项已更改，请重新预览；发送时会按新条件重新选取。</p>}
    {preview && <><MemoryUsage memory={preview} preview/>{preview.entries?.map((entry: any) => <label key={entry.id} style={{ display: 'block' }}><input type="checkbox" checked={value.excludeEntryIds.includes(entry.id)} disabled={disabled || busy} onChange={event => onChange({ ...value, excludeEntryIds: event.target.checked ? [...value.excludeEntryIds, entry.id] : value.excludeEntryIds.filter(id => id !== entry.id) })}/>本次排除：{entry.title}</label>)}</>}
    {!!value.excludeEntryIds.length && <button type="button" className="button small" disabled={disabled || busy} onClick={() => onChange({ ...value, excludeEntryIds: [] })}>清除本次排除项</button>}
  </details>;
}
