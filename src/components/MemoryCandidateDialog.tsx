import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { readAnalysisRecord } from '../analysis-record-responses';
import { memoryCandidateRequestSchema, memoryCandidateResponseSchema, memoryCandidateSaveInitial, validMemoryCandidateSources, type MemoryCandidate, type MemoryCandidateResponse } from '../../shared/memory-candidates';
import { memoryEntryNames } from '../../shared/memory';
import { memoryAssertionNames } from '../../shared/memory-provenance';
import { Modal, Spinner } from './UI';
import './MemoryCandidates.css';

const Editor = lazy(() => import('./MemoryWorkspace').then(module => ({ default: module.MemoryEditor })));

export default function MemoryCandidateDialog({ sessionId, symbol, onClose, onSaved }: {
  sessionId: string; symbol: string; onClose: () => void; onSaved: () => void;
}) {
  // This review is intentionally ephemeral: no draft storage, chat append, or
  // memory writes. Only the existing editor's explicit Save persists a note.
  // Newly sent chat bubbles still have local optimistic IDs/timestamps. Only
  // the saved record can supply the source identity the server will validate.
  const [sources, setSources] = useState<MemoryCandidateResponse['sources'] | null>(null);
  const [sourceLoading, setSourceLoading] = useState(true), [sourceError, setSourceError] = useState('');
  const sourceController = useRef<AbortController | null>(null);
  const [selected, setSelected] = useState<string[]>([]), [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<MemoryCandidateResponse | null>(null), [editor, setEditor] = useState<MemoryCandidate | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const loadSources = async () => {
    sourceController.current?.abort();
    const abort = new AbortController(); sourceController.current = abort;
    setSourceLoading(true); setSourceError(''); setSources(null); setSelected([]); setConfirmed(false);
    try {
      const saved = readAnalysisRecord(await api('/sessions/' + encodeURIComponent(sessionId), { signal: abort.signal }), sessionId);
      if (saved.symbol !== symbol) throw new Error('已保存会话的交易对不符，请重新打开会话。');
      if (!abort.signal.aborted) setSources(saved.messages.filter(row => row.role === 'user').map(row => ({ id: row.id, createdAt: row.createdAt, text: row.content })));
    } catch (cause) { if (!abort.signal.aborted) setSourceError(cause instanceof Error ? cause.message : '无法核对已保存原消息。'); }
    finally { if (!abort.signal.aborted) setSourceLoading(false); }
  };
  useEffect(() => { void loadSources(); return () => sourceController.current?.abort(); }, [sessionId, symbol]);
  const chosen = (sources ?? []).filter(row => selected.includes(row.id)), characters = chosen.reduce((n, row) => n + row.text.length, 0);
  const generate = async () => {
    if (busy || sourceLoading || sourceError || !sources) return;
    const input = memoryCandidateRequestSchema.safeParse({ sessionId, sources: chosen, confirmed });
    if (!input.success) { setError('请选择1至12条消息，单条不超过4000字、合计不超过16000字，并确认发送。'); return; }
    const abort = new AbortController(); controller.current = abort; setBusy(true); setError(''); setResult(null); setNotice('');
    try {
      const parsed = memoryCandidateResponseSchema.safeParse(await api('/memory/candidates', { method: 'POST', body: JSON.stringify(input.data), signal: abort.signal }));
      if (!parsed.success || parsed.data.sessionId !== sessionId || parsed.data.symbol !== symbol || JSON.stringify(parsed.data.sources) !== JSON.stringify(input.data.sources) || !validMemoryCandidateSources(parsed.data))
        throw new Error('候选回执与所选原文不一致，未采用或保存。请重新生成。');
      if (!abort.signal.aborted) setResult(parsed.data);
    } catch (cause) { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : 'AI提炼未完成，请重试。'); }
    finally { if (!abort.signal.aborted) setBusy(false); }
  };
  const close = () => { sourceController.current?.abort(); controller.current?.abort(); onClose(); };
  const remove = (id: string) => setResult(value => value ? { ...value, candidates: value.candidates.filter(row => row.id !== id) } : null);
  if (editor && result) return <Suspense fallback={<Modal title="打开记忆编辑器" onClose={close}><Spinner /></Modal>}><Editor key={editor.id} lockUncertainSave
    initial={memoryCandidateSaveInitial(result, editor.id)} candidateReview={editor}
    onClose={() => setEditor(null)} onConflict={async () => {}}
    onSaved={() => { remove(editor.id); setEditor(null); setNotice('这条记忆已确认保存。其余候选仍待审阅。'); onSaved(); }}
  /></Suspense>;
  return <Modal title="从本会话提炼记忆" onClose={close} wide><div className="deep-form memory-candidate-review">
    <p>选择已保存的用户消息，让已连接的模型提出长期记忆候选。每条候选都需要你审阅，再到编辑器点击“保存研究记忆”。</p>
    {!result ? <>
      <p>只发送勾选的消息正文，不包含助手回复、附件内容或已有个人记忆。最多12条、单条4000字、共16000字。</p>
      {sourceLoading && <p role="status">正在核对已保存的原消息…</p>}
      {sourceError && <><p className="form-error" role="alert">未读取原消息，尚未提炼或保存：{sourceError}</p><button className="button" disabled={sourceLoading || busy} onClick={() => void loadSources()}>重新读取已保存原消息</button></>}
      <fieldset disabled={busy || sourceLoading || Boolean(sourceError)} className="memory-candidate-sources"><legend>选择消息 · 已选 {selected.length} 条 / {characters} 字</legend>
        {sources && !sources.length && <p>本会话还没有已保存的用户消息。</p>}
        {(sources ?? []).map((source, i) => <label key={source.id} className="memory-candidate-source"><span><input type="checkbox" aria-label={`选择消息 ${i + 1}`} checked={selected.includes(source.id)} disabled={source.text.length > 4000 || !source.text.trim()} onChange={event => { const checked = event.target.checked; setSelected(value => checked ? [...value, source.id] : value.filter(id => id !== source.id)); setConfirmed(false); }} />消息 {i + 1} · {source.text.length} 字{source.text.length > 4000 ? ' · 超过单条上限，请手动整理' : ''}</span><span className="memory-candidate-text">{source.text}</span></label>)}
      </fieldset>
      <label className="memory-candidate-confirm"><input type="checkbox" checked={confirmed} disabled={busy || sourceLoading || Boolean(sourceError)} onChange={event => setConfirmed(event.target.checked)} />我已核对选定原文，确认发送给当前连接的模型提炼候选</label>
      <button className="button primary" disabled={busy || sourceLoading || Boolean(sourceError) || !sources || !confirmed || !selected.length || selected.length > 12 || characters > 16000} onClick={() => void generate()}>{busy && <Spinner />}{busy ? '正在提炼候选…' : '生成记忆候选'}</button>
    </> : <>
      <p role="status">{notice || (result.candidates.length ? `生成了 ${result.candidates.length} 条待审阅候选，尚未保存。` : '没有待审阅候选。模型可能未找到适合长期保存的内容，或候选已处理完。')}</p>
      <p>以下标题、正文和性质均为未确认的AI建议，可能遗漏条件或误写经历。编辑器先带入完整用户原话；你须核对并主动选择认识状态。“如果买入”不能记成“实际买入”。</p>
      {result.candidates.map((row, i) => <article key={row.id} className="memory-candidate-card" aria-label={`记忆候选 ${i + 1}`}><h3>AI建议：{row.title}</h3><small>AI建议分类：{memoryEntryNames[row.kind]} · {memoryAssertionNames[row.assertion]} · 未确认、尚未保存</small><p className="memory-candidate-text">{row.body}</p><p>提议理由：{row.reason}</p><blockquote className="memory-candidate-text">{row.quote}</blockquote><details><summary>核对完整原消息</summary><p className="memory-candidate-text">{result.sources.find(source => source.id === row.sourceMessageId)?.text}</p><small>消息编号：{row.sourceMessageId}</small></details><div className="deep-actions"><button className="button" onClick={() => { remove(row.id); setNotice('已拒绝这条候选，没有保存。'); }}>拒绝此候选</button><button className="button primary" onClick={() => setEditor(row)}>编辑后确认保存</button></div></article>)}
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <p className="muted">拒绝或关闭会丢弃未保存的候选；原聊天仍保留。候选不会自动加入聊天、个人记忆或后续分析。</p>
    <button className="button" onClick={close}>{busy ? '停止并关闭' : '关闭审阅'}</button>
  </div></Modal>;
}
