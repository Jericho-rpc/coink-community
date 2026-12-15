import { useEffect, useRef, useState } from 'react';
import { api, ApiError, download, send } from '../api';
import { readSessionInstructions } from '../instruction-responses';
import { instructionScopeHint, instructionScopeWarning, instructionTextSchema, type SessionInstructionState } from '../../shared/instruction-scope';
import { formatMarketEvidenceTime } from '../../shared/market-time';
import './ScopedInstructions.css';

export type InstructionCandidate = { id: string; text: string; symbol: string; sessionId?: string };
const localDateTime = (seconds: number | null | undefined) => {
  if (seconds == null) return '';
  const d = new Date(seconds * 1000);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`;
};
export function useScopedInstructions(sessionId: string | undefined, contextKey: string, excluded: boolean) {
  const [saved, setSaved] = useState<{ id?: string; state: SessionInstructionState } | null>(null);
  const [error, setError] = useState(''), [loading, setLoading] = useState(false), [saving, setSaving] = useState(false);
  const [requestDraft, setRequestDraft] = useState({ key: contextKey, text: '' });
  const [editor, setEditor] = useState<{ id: string; revision: number; text: string; deadline: string } | null>(null);
  const [confirmed, setConfirmed] = useState(false), [withdrawing, setWithdrawing] = useState(false), [notice, setNotice] = useState('');
  const activeId = useRef(sessionId); activeId.current = sessionId;
  const controller = useRef<AbortController | null>(null), mounted = useRef(true), gate = useRef(false);
  const requestText = requestDraft.key === contextKey ? requestDraft.text : '';
  const current = saved && saved.id === sessionId ? saved.state : null;
  const draft = editor?.id === sessionId ? editor : null;
  const load = async () => {
    controller.current?.abort();
    if (!sessionId || excluded) return;
    const request = new AbortController(); controller.current = request; setLoading(true);
    try {
      const state = readSessionInstructions(await api('/sessions/'+sessionId+'/instructions', { signal: request.signal }), sessionId);
      if (!request.signal.aborted && activeId.current === sessionId) { setSaved({ id: sessionId, state }); setError(''); }
    } catch (cause) { if (!request.signal.aborted && activeId.current === sessionId) setError((cause as Error).message); }
    finally { if (!request.signal.aborted && activeId.current === sessionId) setLoading(false); }
  };
  useEffect(() => { setEditor(null); setConfirmed(false); setWithdrawing(false); setNotice(''); setError(''); setSaved(null); }, [sessionId]);
  useEffect(() => { setLoading(false); void load(); return () => controller.current?.abort(); }, [sessionId, excluded]);
  useEffect(() => { setRequestDraft({ key: contextKey, text: '' }); }, [contextKey]);
  useEffect(() => { mounted.current=true; return () => { mounted.current=false; controller.current?.abort(); }; }, []);
  const beginEdit = () => {
    if (!sessionId || !current) return;
    setEditor({ id: sessionId, revision: current.revision, text: current.note?.text ?? '', deadline: localDateTime(current.note?.expiresAt) });
    setConfirmed(false); setNotice(''); setWithdrawing(false);
  };
  const commit = async (withdraw = false) => {
    if (gate.current || !sessionId || !current || excluded || !confirmed || error || loading || !withdraw && !draft) return;
    const expectedRevision = withdraw ? current.revision : draft!.revision;
    const text = withdraw ? null : draft!.text;
    if (text !== null && !instructionTextSchema.safeParse(text).success) { setNotice('说明须为 1–2000 个字符，不能只有空白。'); return; }
    const expiresAt = withdraw || !draft!.deadline ? null : Math.floor(new Date(draft!.deadline).getTime()/1000);
    if (expiresAt !== null && (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()/1000)) { setNotice('请选择未来的截止时间，或清空截止时间。'); return; }
    gate.current=true; setSaving(true); setNotice('');
    try {
      const state = readSessionInstructions(await send('/sessions/'+sessionId+'/instructions', { expectedRevision, text, expiresAt, confirmed: true }, 'PUT'), sessionId);
      if (state.revision !== expectedRevision + 1 || text === null && state.note !== null || text !== null && (state.note?.text !== text || state.note.expiresAt !== expiresAt)) throw new Error('保存回执与原提交不符，请保留草稿并核对。');
      if (mounted.current && activeId.current === sessionId) { setSaved({ id: sessionId, state }); setEditor(null); setConfirmed(false); setWithdrawing(false); setError(''); setNotice(withdraw ? '会话说明已撤回。旧回答保留；已提交给模型的内容和用量无法撤回。' : '已保存到本会话；下一次分析提交前会再次核对版本和截止。'); }
    } catch (cause) {
      if (mounted.current && activeId.current === sessionId) {
        setError(cause instanceof ApiError && cause.status === 409 ? '会话说明已在其他页面变化，未覆盖。草稿保留，请核对已保存版本。' : '保存尚未核对：'+(cause as Error).message+' 请先读取已保存版本，不会自动重试。');
        setConfirmed(false);
      }
    } finally { gate.current=false; if (mounted.current) setSaving(false); }
  };
  const ready = !saving && (excluded || !sessionId || Boolean(current && !loading && !error && !draft && !withdrawing));
  return { sessionId, requestText, setRequestText: (text: string) => setRequestDraft({ key: contextKey, text }), clearRequest: () => setRequestDraft({ key: contextKey, text: '' }), current, draft, ready, loading, saving, error, notice, confirmed, setConfirmed, withdrawing, setWithdrawing,
    load, beginEdit, commit, cancel: () => { setEditor(null); setConfirmed(false); setWithdrawing(false); setNotice('已放弃会话草稿，未写入。'); },
    update: (patch: Partial<NonNullable<typeof editor>>) => { setEditor(value => value ? { ...value, ...patch } : value); setConfirmed(false); },
    rebase: () => { if (current && draft) { setEditor({ ...draft, revision: current.revision }); setConfirmed(false); } },
    options: { ...(requestText ? { requestText } : {}), ...(!excluded && current ? { expectedSessionRevision: current.revision } : {}) },
  };
}
export default function ScopedInstructionControls({ scope, query, excluded, disabled, onLongTerm }: {
  scope: ReturnType<typeof useScopedInstructions>; query: string; excluded: boolean; disabled: boolean; onLongTerm?: (text: string) => void;
}) {
  const hint = instructionScopeHint(query), state = scope.current;
  const [clock, setClock] = useState(() => Math.floor(Date.now()/1000));
  const note = state?.note, expired = note?.expiresAt != null && note.expiresAt <= clock;
  useEffect(() => {
    setClock(Math.floor(Date.now()/1000));
    if (note?.expiresAt == null) return;
    const timer = setInterval(() => setClock(Math.floor(Date.now()/1000)), 1000);
    return () => clearInterval(timer);
  }, [note?.expiresAt]);
  return <details className="scoped-instructions deep-callout"><summary>分析补充说明 · 本次 / 本会话 / 长期</summary>
    <p>{instructionScopeWarning}</p>
    {hint && <p role="status">当前文字含“{hint === 'long-term' ? '长期' : '临时'}”候选词。只是有限词句提示；不会自动保存，也不会自动推断“今天”的截止时间。</p>}
    <label>本次分析补充说明<textarea aria-label="本次分析补充说明" maxLength={2000} disabled={disabled||scope.saving} value={scope.requestText} onChange={e=>scope.setRequestText(e.target.value)} placeholder="仅随本次请求提交；不会自动沿用到下一次"/></label>
    <p>{scope.requestText.length}/2000 字符。成功后清空；失败保留。草稿只在当前页面，不自动保存；切换会话或图表后清空。使用后，为防旧回答复述，后续会保守略过本会话全部历史文本及附件。</p>
    <section aria-label="本会话补充说明"><strong>本会话已保存说明</strong>
      {!scope.sessionId ? <p>请先完成一次分析建立会话，再保存会话说明。当前可以填写本次说明。</p> : excluded ? <p>本次排除全部已保存个人资料，不读取或提交会话说明。当前主动填写的本次说明仍可提交。</p> : <>
        {scope.loading && <p role="status">正在核对已保存说明…</p>}
        {state && <><p>版本 {state.revision} · {note ? expired ? '已到期，新的请求不再使用' : '已保存（仅本会话有效）' : state.revision ? '已撤回' : '尚未保存'}。</p>
          {note && <><pre className="scoped-instruction-text">{note.text}</pre><p>截止：{note.expiresAt === null ? '未设截止，直到明确撤回；不会跨会话继承' : formatMarketEvidenceTime(note.expiresAt)}。</p></>}
          {!scope.draft && !scope.withdrawing && <div className="deep-actions"><button type="button" disabled={disabled||scope.saving||scope.loading||Boolean(scope.error)} onClick={scope.beginEdit}>{note ? '编辑会话说明' : '新增会话说明'}</button>{note && <button type="button" disabled={disabled||scope.saving||Boolean(scope.error)} onClick={()=>{scope.setWithdrawing(true);scope.setConfirmed(false);}}>撤回会话说明</button>}</div>}
        </>}
        {scope.draft && <fieldset disabled={disabled||scope.saving}><legend>未保存的会话草稿 · 基于版本 {scope.draft.revision}</legend>
          <label>会话说明原文<textarea aria-label="会话说明原文" maxLength={2000} value={scope.draft.text} onChange={e=>scope.update({text:e.target.value})}/></label>
          <label>截止时间（{Intl.DateTimeFormat().resolvedOptions().timeZone}）<input aria-label="会话说明截止时间" type="datetime-local" step="1" value={scope.draft.deadline} onChange={e=>scope.update({deadline:e.target.value})}/></label><p>留空表示未设截止，仅在当前会话有效直到撤回。保存以服务器当前时间校验，已到期不会自动续期。</p>
          {state && state.revision !== scope.draft.revision && <p role="alert">已保存版本变为 {state.revision}，草稿未覆盖。核对上方原文后可选择<button type="button" onClick={scope.rebase}>保留此草稿并以新版本重新编辑</button>。</p>}
          <label><input type="checkbox" checked={scope.confirmed} onChange={e=>scope.setConfirmed(e.target.checked)}/>我确认只保存到本会话，不写入长期个人记忆</label>
          <div className="deep-actions"><button type="button" disabled={!scope.confirmed||Boolean(scope.error)||state?.revision!==scope.draft.revision} onClick={()=>scope.commit(false)}>确认保存会话说明</button><button type="button" onClick={scope.cancel}>放弃会话草稿</button><button type="button" onClick={()=>download('Coink-session-instruction-draft.json',JSON.stringify(scope.draft,null,2),'application/json')}>导出会话草稿</button></div>
        </fieldset>}
        {scope.withdrawing && <fieldset disabled={disabled||scope.saving}><legend>确认撤回本会话说明</legend><p>之后的分析不再提交这份说明。旧回答及其快照保留；在途已提交的内容无法从外部模型撤回。</p><label><input type="checkbox" checked={scope.confirmed} onChange={e=>scope.setConfirmed(e.target.checked)}/>我确认撤回本会话说明</label><button type="button" disabled={!scope.confirmed||Boolean(scope.error)} onClick={()=>scope.commit(true)}>确认撤回</button><button type="button" onClick={scope.cancel}>取消撤回</button></fieldset>}
        {scope.error && <p role="alert">{scope.error}</p>}
        <button type="button" disabled={disabled||scope.saving||scope.loading} onClick={()=>scope.load()}>核对已保存版本（保留草稿）</button>
      </>}
    </section>
    {scope.notice && <p role="status">{scope.notice}</p>}
    <section><strong>长期个人记忆</strong><p>普通聊天和会话保存不会写入长期记忆。需要长期沿用时，先带到个人记忆编辑器，核对原文、来源和适用范围，再单独确认保存；关闭编辑器不写入。</p>
      {onLongTerm && <button type="button" disabled={disabled||scope.saving||!Boolean((scope.requestText||scope.draft?.text||(!excluded?note?.text:'')||query).trim())} onClick={()=>onLongTerm(scope.requestText||scope.draft?.text||(!excluded?note?.text:'')||query)}>带到个人记忆，继续编辑</button>}
    </section>
  </details>;
}
