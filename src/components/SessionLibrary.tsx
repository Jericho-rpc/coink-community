import { useText } from '../language';
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Download, History, Pencil, Pin, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api, date, send } from '../api';
import { usePrivateResearchExport } from './PrivateResearchExport';
import { sessionMarkdown, type SessionLibraryResult, type SessionSummary } from '../../shared/sessions';
import type { Session } from '../../shared/types';
import { readAnalysisRecords, readAnalysisRecord, readAnalysisRecordSaved, readAnalysisRecordDeleted } from '../analysis-record-responses';
import { Empty, Field, Modal, ResearchDates, Spinner } from './UI';
import { analysisMethodLabel } from './analysis-method-labels';
import './SessionLibrary.css';

type Props = {
  onOpen: (id: string) => Promise<void>; onChanged: (summary?: SessionSummary) => void;
  onRemoved: (id: string) => void; onNew: () => void; toast: (message: string) => void;
};
export default function SessionLibrary({ onOpen, onChanged, onRemoved, onNew, toast }: Props) {
  const text = useText();
  const [result, setResult] = useState<SessionLibraryResult | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [query, setQuery] = useState(''), [symbol, setSymbol] = useState(''), [method, setMethod] = useState(''), [pinned, setPinned] = useState(false);
  const [interval, setInterval] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const exporting = usePrivateResearchExport();
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0), [busy, setBusy] = useState('');
  const [editing, setEditing] = useState<SessionSummary | null>(null), [removing, setRemoving] = useState<SessionSummary | null>(null);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ query, symbol, method, interval, from, to, page: String(page), pageSize: '30', ...(pinned ? { pinned: 'true' } : {}) });
      void api(`/sessions?${params}`, { signal: controller.signal }).then(value => readAnalysisRecords(value, { query, symbol, method, interval, from, to, pinned, page, pageSize: 30 })).then(value => {
        if (!controller.signal.aborted) setResult(value);
      }).catch(cause => { if (!controller.signal.aborted) setError((cause as Error).message); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, symbol, method, interval, from, to, pinned, page, revision]);
  const changed = (summary?: SessionSummary) => { setRevision(value => value + 1); onChanged(summary); };
  const pin = async (row: SessionSummary) => {
    setBusy(row.id);
    try {
      const input = { pinned: !row.pinnedAt, expectedRevision: row.metadataRevision ?? 0 };
      const summary = readAnalysisRecordSaved(await send(`/sessions/${row.id}`, input, 'PATCH'), row, input);
      changed(summary); toast(summary.pinnedAt ? text('分析已置顶', 'Analysis pinned') : text('已取消置顶', 'Analysis unpinned'));
    } catch (cause) { toast((cause as Error).message); setRevision(value => value + 1); } finally { setBusy(''); }
  };
  const exportSession = async (row: SessionSummary, format: 'md' | 'json') => {
    setBusy(row.id);
    try {
      const session = readAnalysisRecord(await api(`/sessions/${row.id}`), row.id);
      exporting.openExport({ title: session.title, name: `Coink-analysis-${session.id.slice(0, 8)}.${format}`, content: format === 'md' ? sessionMarkdown(session) : JSON.stringify(session, null, 2), type: format === 'md' ? 'text/markdown;charset=utf-8' : 'application/json',
        scope: format === 'md' ? text('本会话的完整对话及附件文字。Markdown 不包含可恢复的图形快照，需要保留图形时请同时导出 JSON。', 'The full conversation and attachment text. Export JSON as well to keep a restorable chart snapshot.') : text('本会话的完整对话、附件、图形快照和已保存的说明或个人资料回执；不包含其他会话或系统登录凭据。', 'This conversation, its attachments, chart snapshots, and saved instruction or personal data receipts. Other sessions and sign-in credentials are excluded.') });
    } catch (cause) { toast((cause as Error).message); } finally { setBusy(''); }
  };
  return <div className="management-page session-library">
    <div className="page-heading"><div><h1>{text('分析记录', 'Analysis history')}</h1><p>{text('搜索完整对话，继续研究，或导出对话与图形快照。', 'Search full conversations, resume your research, or export conversations and chart snapshots.')}</p></div><button className="button primary" onClick={onNew}><History size={14} />{text('新建分析', 'New analysis')}</button></div>
    <div className="session-filters">
      <label className="search-field"><Search size={15} /><input aria-label={text('搜索分析记录', 'Search analysis history')} value={query} maxLength={200} placeholder={text('币种、周期、日期或正文关键词，用空格组合', 'Enter symbols, intervals, dates, or keywords separated by spaces')} onChange={event => { setQuery(event.target.value); setPage(1); }} /></label>
      <select aria-label={text('按交易对筛选分析记录', 'Filter by trading pair')} value={symbol} onChange={event => { setSymbol(event.target.value); setPage(1); }}><option value="">{text('全部交易对', 'All trading pairs')}</option>{result?.facets.symbols.map(value => <option key={value}>{value}</option>)}</select>
      <select aria-label={text('按流派筛选分析记录', 'Filter by method')} value={method} onChange={event => { setMethod(event.target.value); setPage(1); }}><option value="">{text('全部流派', 'All methods')}</option>{result?.facets.methods.map(value => <option key={value} value={value}>{analysisMethodLabel(value, text)}</option>)}</select>
      <select aria-label={text('按周期筛选分析记录', 'Filter by interval')} value={interval} onChange={event => { setInterval(event.target.value); setPage(1); }}><option value="">{text('全部周期', 'All intervals')}</option>{['1m','5m','15m','1h','4h','1d','1w','1M'].map(value => <option key={value}>{value}</option>)}</select>
      <ResearchDates caption={text('创建日期（UTC）','Created (UTC)')} start={text('分析创建开始日期','Created from')} end={text('分析创建结束日期','Created through')} from={from} to={to} onFrom={v=>{setFrom(v);setPage(1)}} onTo={v=>{setTo(v);setPage(1)}}/>
      <label className="session-pinned-filter"><input type="checkbox" checked={pinned} onChange={event => { setPinned(event.target.checked); setPage(1); }} />{text('只看置顶', 'Pinned only')}</label>
      <button className="button" disabled={loading || Boolean(busy)} onClick={() => setRevision(value => value + 1)}><RefreshCw size={14} />{text('刷新', 'Refresh')}</button>
    </div>
    <details className="research-search-help"><summary>{text('搜索说明','Search tips')}</summary>{text('关键词需全部匹配，可分散在标题、目标、对话或附件文字中。日期使用 YYYY-MM-DD（UTC）。打开记录可查看各轮快照，导出仅下载到本机。','All keywords must match across the title, goal, conversation or attachments. Dates use YYYY-MM-DD (UTC). Open a conversation to see its snapshots. Exports download to this device.')}</details>
    <p className="muted session-count" role="status">{loading ? text('正在查找分析记录…', 'Searching analysis history…') : result ? text(`匹配 ${result.total} 条 · 共 ${result.allCount} 条分析`, `${result.total} matching · ${result.allCount} analyses total`) : text('未读取分析记录', 'Analysis history has yet to load')}</p>
    {error && <div className="error-banner" role="alert">{error}<button onClick={() => setRevision(value => value + 1)}>{text('重试', 'Retry')}</button></div>}
    {loading ? <div className="session-loading"><Spinner />{text('正在读取记录', 'Loading history')}</div> : !error && result && (!result.items.length ? <Empty title={result.allCount ? text('没有匹配的分析', 'No matching analyses') : text('还没有分析记录', 'No analyses yet')} description={result.allCount ? text('试试其他关键词，或清除筛选条件。', 'Try different keywords or clear the filters.') : text('发送一条分析消息后，对话会自动保存在这里。', 'Your conversations appear here after you send an analysis message.')} action={result.allCount ? <button className="button" onClick={() => { setQuery(''); setSymbol(''); setMethod(''); setInterval(''); setFrom(''); setTo(''); setPinned(false); setPage(1); }}>{text('清除筛选', 'Clear filters')}</button> : <button className="button" onClick={onNew}>{text('开始分析', 'Start analysis')}</button>} /> : <>
      <div className="session-cards">{result.items.map(row => <article className="session-card" key={row.id}>
        <header><div><h2>{row.pinnedAt && <Pin size={14} aria-label={text('已置顶', 'Pinned')} />}{row.title}</h2><p>{row.symbol} · {row.interval} · {analysisMethodLabel(row.method, text)}</p></div><span>{text(`${row.messageCount} 条消息`, `${row.messageCount} ${row.messageCount === 1 ? 'message' : 'messages'}`)}</span></header>
        <p className="session-preview">{row.preview || text('此对话尚无文字摘要。', 'This conversation has no text preview yet.')}</p>
        <small>{text('最近分析', 'Last analysis')} {date(row.updatedAt)} {text('· 创建于', '· Created')} {date(row.createdAt)} {text('· 编号', '· ID')} {row.id}</small>
        <footer><button className="button primary" disabled={Boolean(busy)} onClick={async () => { setBusy(row.id); try { await onOpen(row.id); } finally { setBusy(''); } }}>{text('继续分析', 'Resume analysis')}<ArrowRight size={13} /></button><div className="session-actions">
          <button className="icon-btn" disabled={Boolean(busy)} aria-label={text(`重命名 ${row.title}`, `Rename ${row.title}`)} title={text('重命名', 'Rename')} onClick={() => setEditing(row)}><Pencil size={14} /></button>
          <button className={'icon-btn ' + (row.pinnedAt ? 'session-is-pinned' : '')} disabled={Boolean(busy)} aria-label={`${row.pinnedAt ? text('取消置顶', 'Unpin') : text('置顶', 'Pin')} ${row.title}`} title={row.pinnedAt ? text('取消置顶', 'Unpin') : text('置顶', 'Pin')} onClick={() => void pin(row)}><Pin size={14} /></button>
          <button className="button small" disabled={Boolean(busy)} title={text('导出完整对话', 'Export full conversation')} onClick={() => void exportSession(row, 'md')}><Download size={12} />MD</button>
          <button className="button small" disabled={Boolean(busy)} title={text('导出完整对话及图形快照', 'Export full conversation and chart snapshots')} onClick={() => void exportSession(row, 'json')}>JSON</button>
          <button className="icon-btn danger-text" disabled={Boolean(busy)} aria-label={text(`删除 ${row.title}`, `Delete ${row.title}`)} title={text('删除分析', 'Delete analysis')} onClick={() => setRemoving(row)}><Trash2 size={14} /></button>
        </div></footer>
      </article>)}</div>
      <nav className="session-pagination" aria-label={text('分析记录分页', 'Analysis history pagination')}><button className="button" disabled={result.page <= 1 || Boolean(busy)} onClick={() => setPage(result.page - 1)}>{text('上一页', 'Previous')}</button><span>{text(`第 ${result.page} / ${result.pageCount} 页`, `Page ${result.page} of ${result.pageCount}`)}</span><button className="button" disabled={result.page >= result.pageCount || Boolean(busy)} onClick={() => setPage(result.page + 1)}>{text('下一页', 'Next')}</button></nav>
    </>)}
    {editing && <SessionTitle key={editing.id} row={editing} onClose={() => setEditing(null)} onSaved={summary => { setEditing(null); changed(summary); toast(text('分析标题已保存', 'Analysis title saved')); }} />}
    {removing && <SessionRemoval id={removing.id} onClose={() => setRemoving(null)} onRemoved={id => { setRemoving(null); onRemoved(id); setRevision(value => value + 1); toast(text('分析记录已删除', 'Analysis deleted')); }} />}
    {exporting.dialog}
  </div>;
}

function SessionTitle({ row, onClose, onSaved }: { row: SessionSummary; onClose: () => void; onSaved: (summary: SessionSummary) => void }) {
  const text = useText();
  const [title, setTitle] = useState(row.title), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (busy) return; setBusy(true); setError('');
    try { const input = { title: title.trim(), expectedRevision: row.metadataRevision ?? 0 }; onSaved(readAnalysisRecordSaved(await send(`/sessions/${row.id}`, input, 'PATCH'), row, input)); }
    catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  };
  return <Modal title={text('重命名分析', 'Rename analysis')} onClose={() => { if (!busy) onClose(); }}><form className="session-dialog" onSubmit={submit}><Field label={text('分析标题', 'Analysis title')}><input disabled={busy} value={title} maxLength={160} required onChange={event => setTitle(event.target.value)} /></Field>{error && <p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy || !title.trim()}>{busy && <Spinner />}{text('保存标题', 'Save title')}</button></form></Modal>;
}

export function SessionRemoval({ id, onClose, onRemoved }: { id: string; onClose: () => void; onRemoved: (id: string) => void }) {
  const text = useText();
  const [session, setSession] = useState<Session | null>(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setSession(null); setError('');
    void api(`/sessions/${id}`, { signal: controller.signal }).then(value => readAnalysisRecord(value, id)).then(value => { if (!controller.signal.aborted) setSession(value); })
      .catch(cause => { if (!controller.signal.aborted) setError((cause as Error).message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, revision]);
  const remove = async () => {
    if (!session || busy) return; setBusy(true); setError('');
    try { readAnalysisRecordDeleted(await send(`/sessions/${id}`, { expectedRevision: session.metadataRevision ?? 0, expectedUpdatedAt: session.updatedAt, expectedMessageCount: session.messages.length }, 'DELETE'), session); onRemoved(id); }
    catch (cause) { setError((cause as Error).message); setSession(null); } finally { setBusy(false); }
  };
  return <Modal title={text('删除分析记录', 'Delete analysis')} onClose={() => { if (!busy) onClose(); }}><div className="session-dialog">
    {loading ? <p><Spinner />{text('正在读取最新记录', 'Checking the latest version')}</p> : session && <><p>{text(`删除“${session.title}”及其 ${session.messages.length} 条消息和 AI 图形快照？`, `Delete “${session.title}”, its ${session.messages.length} messages, and its AI chart snapshots?`)}</p><p className="muted">{text('删除后无法恢复，已另存的交易计划和手动画图保留。需要留档时请先导出。', 'Deletion is permanent. Separately saved trading plans and manual drawings are kept. Export the analysis first if you need a copy.')}</p></>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="session-dialog-actions"><button className="button" disabled={busy} onClick={onClose}>{text('取消', 'Cancel')}</button>{!session && !loading && <button className="button" onClick={() => setRevision(value => value + 1)}>{text('重新核对', 'Check again')}</button>}<button className="button danger-text" disabled={!session || loading || busy} onClick={() => void remove()}>{busy && <Spinner />}{text('确认删除分析', 'Confirm deletion')}</button></div>
  </div></Modal>;
}

