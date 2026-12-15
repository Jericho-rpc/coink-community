
import {useText} from '../language';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Brain, Plus, Save, Search, Pencil, Trash2, FileInput, Download, RefreshCw } from 'lucide-react';
import { api, ApiError, send, date, download, SYMBOLS } from '../api';
import { storageScopeVersion } from '../storage';
import { memoryEntryNames, memoryEntriesMarkdown, type MemoryEntry, type ResearchMemoryContext } from '../../shared/memory';
import { type ExecutionPolicy, type PreferenceInterpretation, type ResearchPreferencePatch, type ResearchPreferences as Preferences } from '../../shared/preferences';
import { readMemoryPreferences, readMemoryPreferencesSaved, readMemoryEntries, readMemoryEntrySaved, readMemoryEntryDeleted, readMemoryExport, readMemoryInterpretation, readMemoryContext } from '../memory-responses';
import { readMemoryDraft, saveMemoryDraft, clearMemoryDraft } from '../memory-recovery';
import { Empty, Field, Modal, Spinner } from './UI';
import ExecutionPreferences from './ExecutionPreferences';
import MemoryUsage from './MemoryUsage';
import MemoryImportDialog from './MemoryImportDialog';
import MemoryProvenance from './MemoryProvenance';
import MemoryLifetime from './MemoryLifetime';
import { memoryEntryExpired, memoryEntryLifecycle, memoryLifecycleNotice } from '../../shared/memory-lifecycle';
import { MEMORY_PROVENANCE_SOURCE_MAX, memoryAssertionNames, memoryProvenanceSchema, type MemoryProvenance as Provenance } from '../../shared/memory-provenance';
import type { MemoryCandidate } from '../../shared/memory-candidates';
import './DeepWorkspace.css';
import type {InstructionCandidate} from './ScopedInstructionControls';
import { emptyMemoryFilters, filterMemoryEntries, memorySymbolKey, uniqueMemoryTags, type MemoryListFilters } from '../memory-list';
import { preferenceInterpretationPatch } from '../preference-interpretation-apply';
import { personalPreferenceGuidance } from '../preference-guidance';
import type { MemoryCorrectionRequest } from '../memory-correction';
import { readMemoryLibrary } from '../memory-responses';
import type { MemoryPriorityDecision } from '../../shared/memory-priority';
import MemoryPriorityControls from './MemoryPriorityControls';

const emptyPreferences: Preferences = { preferredSetups: [], preferredIntervals: [], riskLimits: '', entryRules: '', exitRules: '', avoidConditions: '', maxOpenPositions: 5, notes: '', executionPolicy: null };
const message = (error: unknown) => error instanceof Error ? error.message : '操作未完成，请重试';
const conflicted = (error: unknown) => error instanceof ApiError && error.status === 409;
// Only confirmed, pre-write capacity refusals unlock an unconfirmed submission.
// A network failure or 503 still needs reconciliation of the original request.
const capacityRefused = (error: unknown) => error instanceof ApiError && error.status === 413
  && ['memory_storage_limit', 'request_too_large'].includes(error.data?.code ?? '');
const enKind:typeof memoryEntryNames={lesson:'Lesson',decision:'Decision',observation:'Observation'};
const enAssertion:typeof memoryAssertionNames={'user-statement':'User statement',observation:'Observation',hypothesis:'Hypothesis','verified-result':'User-marked result'};
const sortEntries = (entries: MemoryEntry[]) => [...entries].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id));
const exportJSON = (name: string, value: unknown) => download(name, JSON.stringify(value, null, 2), 'application/json');
function useUnloadGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [active]);
}

export default function MemoryWorkspace({ toast, candidate, onCandidateConsumed, correction, onCorrectionClosed }: { toast: (message: string) => void; candidate?: InstructionCandidate|null; onCandidateConsumed?: () => void; correction?: MemoryCorrectionRequest | null; onCorrectionClosed?: () => void }) {
  const t=useText();
  const [preferences, setPreferences] = useState<Preferences>(emptyPreferences), [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [loading, setLoading] = useState(true), [loaded, setLoaded] = useState(false), [error, setError] = useState('');
  const [lastReadAt, setLastReadAt] = useState<number | null>(null);
  const [lifecycleAt, setLifecycleAt] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const refresh = () => setLifecycleAt(Math.floor(Date.now() / 1000));
    const now = Date.now() / 1000;
    const next = Math.min(...entries.filter(entry => entry.status !== 'archived').map(entry => memoryEntryLifecycle(entry).expiresAt).filter((at): at is number => at !== null && at > now));
    const timer = window.setTimeout(refresh, Math.max(20, Math.min(30000, (next - now) * 1000 + 20)));
    window.addEventListener('focus', refresh);
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', refresh); };
  }, [entries, lifecycleAt]);
  const hosted = typeof __COINK_BUILD_EDITION__ !== 'undefined' && __COINK_BUILD_EDITION__ === 'commercial';
  const [saving, setSaving] = useState(false), [dirty, setDirty] = useState(false), [revision, setRevision] = useState(0);
  const [confirmed, setConfirmed] = useState(false), [conflict, setConflict] = useState(false), [saveError, setSaveError] = useState(''), [draftError, setDraftError] = useState('');
  const [savedPolicy, setSavedPolicy] = useState<ExecutionPolicy | null>(null);
  const [savedPreferencesRevision, setSavedPreferencesRevision] = useState(0), [correctionLoaded, setCorrectionLoaded] = useState<string | null>(null);
  const correctionAttempt = useRef<string | null>(null), preferencesForm = useRef<HTMLFormElement>(null);
  const [draftBlocked, setDraftBlocked] = useState(false), [pendingPreferences, setPendingPreferences] = useState(false);
  const draftRaw = useRef<string | null>(null);
  const submittedPreferences = useRef<(Preferences & { expectedRevision: number }) | null>(null);
  const [filters, setFilters] = useState<MemoryListFilters>({ ...emptyMemoryFilters });
  const [editor, setEditor] = useState<Partial<MemoryEntry> | null>(null), [interpret, setInterpret] = useState(false), [discard, setDiscard] = useState(false);
  const [remove, setRemove] = useState<MemoryEntry | null>(null), [removing, setRemoving] = useState(false), [exporting, setExporting] = useState(false);
  const [removeError, setRemoveError] = useState(''), [removeConflict, setRemoveConflict] = useState(false);
  const [importing,setImporting]=useState(false);
  const [readNotes,setReadNotes]=useState(false);
  useEffect(()=>{if(correction?.kind==='preferences')setReadNotes(false)},[correction]);
  const [conflictOpening, setConflictOpening] = useState(false);
  const [priorityDecisions, setPriorityDecisions] = useState<MemoryPriorityDecision[]>([]), [priorityReviewOpen, setPriorityReviewOpen] = useState(false);
  const consumedCandidate=useRef<string|null>(null);
  useEffect(()=>{
    if(!candidate||consumedCandidate.current===candidate.id)return;
    if(editor || conflictOpening || priorityReviewOpen){toast('已有研究记忆编辑或核对，请先保存或关闭；新说明候选仍保留，尚未写入。');return;}
    consumedCandidate.current=candidate.id;
    setEditor({kind:'decision',title:'待确认的长期研究说明',body:candidate.text,symbol:candidate.symbol,provenance:{assertion:'user-statement',source:candidate.sessionId?'用户从会话 '+candidate.sessionId+' 主动带入，仅为长期候选，需在个人记忆独立保存':'用户从本次输入主动带入，仅为长期候选，需在个人记忆独立保存'}});
    onCandidateConsumed?.();
  },[candidate,editor,conflictOpening,priorityReviewOpen]);
  const [previewSymbol, setPreviewSymbol] = useState(''), [previewQuery, setPreviewQuery] = useState(''), [preview, setPreview] = useState<ResearchMemoryContext | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false), [previewError, setPreviewError] = useState(''), [previewNotes, setPreviewNotes] = useState(true);
  const scopeVersion = useRef(storageScopeVersion()), request = useRef<AbortController | null>(null);
  useUnloadGuard(dirty && Boolean(draftError));
  const load = async (discardDraft = false) => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller; setLoading(true);
    try {
      const [p, e] = await Promise.all([
        api('/memory/preferences', { signal: controller.signal }).then(readMemoryPreferences),
        api('/memory/entries', { signal: controller.signal }).then(readMemoryLibrary),
      ]);
      controller.signal.throwIfAborted();
      if (scopeVersion.current !== storageScopeVersion()) return;
      let restored = loaded && dirty && !discardDraft;
      if (discardDraft) {
        clearMemoryDraft(draftRaw.current); draftRaw.current = null; setDraftError(''); setDraftBlocked(false);
        submittedPreferences.current = null; setPendingPreferences(false);
      } else if (!restored) {
        try {
          const snapshot = readMemoryDraft(); draftRaw.current = snapshot.raw; setDraftBlocked(snapshot.damaged);
          setDraftError(snapshot.damaged ? '本机偏好草稿损坏，原文已保留。请先导出原文，再确认放弃并读取已保存偏好。' : '');
          if (snapshot.draft) {
            setPreferences(snapshot.draft.preferences); setRevision(snapshot.draft.revision); setDirty(true); setConflict(snapshot.draft.revision !== p.revision); restored = true;
          }
        } catch { setDraftBlocked(true); setDraftError('本机草稿不可读取，已暂停偏好编辑。请恢复浏览器存储后重试读取。'); }
      } else if (revision !== p.revision) {
        setConflict(true);
      }
      if (!restored) { setPreferences(p.preferences); setRevision(p.revision); setDirty(false); setConflict(false); }
      setSavedPolicy(p.preferences.executionPolicy ?? null); setConfirmed(p.preferencesConfirmed); setSavedPreferencesRevision(p.revision);
      setEntries(e.entries); setPriorityDecisions(e.priorityDecisions); setLoaded(true); setError(''); setLastReadAt(Date.now()); setPreview(null); if (!restored) setSaveError('');
      setCorrectionLoaded(correction?.requestId ?? null);
    } catch (cause) { if (!controller.signal.aborted) setError(message(cause)); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  };
  useEffect(() => { void load(); return () => request.current?.abort(); }, []);
  const correctionBusy = Boolean(editor || interpret || discard || importing || remove || saving || pendingPreferences || removing || conflictOpening || priorityReviewOpen);
  useEffect(() => {
    if (!correction || correctionAttempt.current === correction.requestId || correctionBusy) return;
    correctionAttempt.current = correction.requestId;
    void load();
  }, [correction?.requestId, correctionBusy]);
  useEffect(() => {
    if (!loaded || loading || !dirty || draftBlocked || scopeVersion.current !== storageScopeVersion()) return;
    try { draftRaw.current = saveMemoryDraft({ schema: 1, revision, preferences }, draftRaw.current); setDraftError(''); }
    catch (cause) { setDraftError(message(cause)); }
  }, [preferences, revision, loaded, dirty, loading, draftBlocked]);
  const update = (patch: Partial<Preferences>) => { setPreferences(p => ({ ...p, ...patch })); setDirty(true); };
  const save = async (event: FormEvent) => {
    event.preventDefault(); if (saving || conflict || draftBlocked || error || loading || !loaded) return; setSaving(true); setSaveError('');
    try {
      if (!submittedPreferences.current) submittedPreferences.current = { ...preferences, preferredSetups: preferences.preferredSetups.map(value => value.trim()).filter(Boolean), expectedRevision: revision };
      const sent = submittedPreferences.current; setPendingPreferences(true);
      const result = readMemoryPreferencesSaved(await send('/memory/preferences', sent, 'PUT'), sent);
      setPreferences(result.preferences); setRevision(result.revision); setSavedPreferencesRevision(result.revision); setSavedPolicy(result.preferences.executionPolicy ?? null); setConfirmed(result.preferencesConfirmed); setDirty(false); setPreview(null);
      submittedPreferences.current = null; setPendingPreferences(false);
      try { clearMemoryDraft(draftRaw.current); draftRaw.current = null; setDraftError(''); }
      catch (cause) { setDraftBlocked(true); setDraftError('偏好已保存，但本机旧草稿未清除。' + message(cause)); }
      toast('个人偏好已确认保存，将用于后续新分析');
    } catch (cause) {
      if (conflicted(cause)) setConflict(true);
      if (cause instanceof ApiError && [400, 404, 422].includes(cause.status) || capacityRefused(cause)) { submittedPreferences.current = null; setPendingPreferences(false); }
      setSaveError(message(cause)); toast(message(cause));
    }
    finally { setSaving(false); }
  };
  const refreshEntries = async () => { const latest = readMemoryLibrary(await api('/memory/entries')); if (scopeVersion.current !== storageScopeVersion()) return; setEntries(latest.entries); setPriorityDecisions(latest.priorityDecisions); setPreview(null); };
  const removedEntry = (entry: MemoryEntry, alreadyMissing = false) => {
    setEntries(previous => previous.filter(item => item.id !== entry.id)); setRemove(null); setRemoveError(''); setRemoveConflict(false); setPreview(null);
    toast(alreadyMissing ? '已核对：该记忆当前不存在，没有重新创建；历史及在途快照不追改' : '记忆已删除，下一次新请求不再选择；历史及在途快照不追改');
  };
  const reconcileDeletion = async (entry: MemoryEntry, reason = '') => {
    const latest = readMemoryEntries(await api('/memory/entries')), current = latest.find(item => item.id === entry.id);
    setEntries(latest);
    if (!current) { removedEntry(entry, true); return; }
    const changedVersion = current.revision !== entry.revision;
    setRemoveConflict(changedVersion);
    setRemoveError(changedVersion
      ? `已核对：记忆当前是 v${current.revision}，与确认窗口中的 v${entry.revision} 不同。没有继续删除这个新版本，请关闭窗口并核对最新内容。`
      : `${reason ? reason + '。' : ''}核对时这条记忆仍存在；可以使用原版本重试删除。关闭窗口不会撤销已经发出的删除请求。`);
  };
  const checkDeletion = async () => {
    if (!remove || removing) return; setRemoving(true);
    try { await reconcileDeletion(remove); }
    catch (cause) { setRemoveError('删除结果仍未核对，可能已经完成；请恢复连接后重新核对。' + message(cause)); }
    finally { setRemoving(false); }
  };
  const deleteEntry = async () => {
    if (!remove || removing || removeConflict) return; setRemoving(true); setRemoveError('');
    try { const result = readMemoryEntryDeleted(await send('/memory/entries/' + remove.id, { expectedRevision: remove.revision }, 'DELETE'), remove); removedEntry(remove, result.missing); }
    catch (cause) {
      setRemoveError('删除请求的结果尚未确认，可能已经完成；关闭窗口不会撤销删除。' + message(cause));
      if (conflicted(cause)) setRemoveConflict(true);
      try { await reconcileDeletion(remove, message(cause)); }
      catch (readError) { setRemoveError('删除结果尚未核对，可能已经完成；请重新核对当前状态，或使用原版本重试。关闭窗口不会撤销删除。' + message(readError)); }
    }
    finally { setRemoving(false); }
  };
  const filtered = filterMemoryEntries(entries, filters, lifecycleAt);
  const symbols = [...new Set(entries.map(entry => memorySymbolKey(entry.symbol)).filter(Boolean))].sort();
  const tags = uniqueMemoryTags(entries.flatMap(entry => entry.tags)).sort((a, b) => a.localeCompare(b));
  const selectedSymbol = filters.symbol.startsWith('symbol:') ? filters.symbol.slice(7) : '';
  const hasFilters = Boolean(filters.query || filters.symbol || filters.kind || filters.tag || filters.status !== 'all');
  const updateFilters = (patch: Partial<MemoryListFilters>) => setFilters(current => ({ ...current, ...patch }));
  const clearFilters = () => setFilters(current => ({ ...emptyMemoryFilters, order: current.order }));
  const correctionReady = Boolean(correction && correctionLoaded === correction.requestId && !loading && !error);
  const correctionEntry = correction?.kind === 'entry' ? entries.find(entry => entry.id === correction.entryId) : undefined;
  const openConflictEntry = async (id: string) => {
    if (correctionBusy || loading) return;
    setConflictOpening(true);
    try {
      const library = readMemoryLibrary(await api('/memory/entries')), latest = library.entries;
      if (scopeVersion.current !== storageScopeVersion()) return;
      setEntries(latest); setPriorityDecisions(library.priorityDecisions);
      const current = latest.find(entry => entry.id === id);
      if (current) setEditor(current); else toast('这条记忆当前已不存在，请重新核对冲突组。');
    } catch (cause) { toast('当前版本尚未核对，未打开编辑器。' + message(cause)); }
    finally { setConflictOpening(false); }
  };
  return <div className="management-page deep-page memory-page" data-pane={readNotes?'notes':'prefs'}>
    <div className="page-heading"><h1>{t('个人记忆','Memory')}</h1><div className="deep-actions">
      <button className="button" disabled={exporting || loading || !loaded} onClick={async () => { setExporting(true); try { exportJSON('Coink-memory.json', readMemoryExport(await api('/memory/export'))); } catch (cause) { toast(message(cause)); } finally { setExporting(false); } }}><Download size={15} />{t('导出已保存记忆','Export memory')}</button>
      <button className="button" disabled={conflictOpening||loading||!loaded||saving||pendingPreferences||dirty||draftBlocked||Boolean(error)} title={dirty?t('请先保存或处理偏好草稿','Resolve the current draft first'):t('先预览备份和当前资料，再确认合并','Preview the backup and confirm the merge')} onClick={()=>setImporting(true)}><FileInput size={15}/>{t('导入记忆备份','Import backup')}</button>
      <button className="button" disabled={conflictOpening || saving || pendingPreferences || draftBlocked || Boolean(error) || loading || !loaded} onClick={() => setInterpret(true)}><FileInput size={15} />{t('从文字整理偏好','Extract preferences')}</button>
    </div></div>
    <section className="memory-status" aria-label={t('记忆保存与读取状态','Memory status')}>
      <details><summary>{hosted ? t('账户存储','Account storage') : t('本机存储','Local storage')}</summary>
      <p>{hosted
        ? t('确认保存的偏好和笔记存入当前账户的服务器工作区。其他设备需打开同一网站并登录同一账户，再读取已保存记忆；不同账户各自独立。','Saved preferences and notes are available on this site under the same account.')
        : t('确认保存的偏好和笔记存入当前 Coink 服务的数据目录。换电脑或打开另一套本机服务不会自动带过去；迁移时可导出并导入已保存记忆。','Notes and preferences are saved on this Coink installation. Export a backup to move to another device.')}</p>
      <p>{t('偏好草稿仅保留在当前浏览器，请留意保存状态。笔记草稿仅在当前编辑窗口，离开前可导出。提交后未收到结果时，请先核对原请求。','Preference drafts stay in this browser. Export unsaved notes before closing the editor, and verify pending saves.')}</p>
      <p>{t('跨页面修改请重新读取。未保存的偏好草稿会保留，版本冲突会提示核对。','Refresh to see changes made elsewhere. Draft preferences are preserved and conflicts are flagged.')}</p></details>
      <p role="status" aria-live="polite">{loading ? t('正在读取已保存记忆…','Loading memory…')
        : error ? t('本次读取未完成，当前内容可能已过时；没有确认其他页面的最新改动。','Read incomplete. Other changes may not be reflected here.')
        : lastReadAt ? t('上次读取','Last loaded')+' '+date(lastReadAt)+' · v'+savedPreferencesRevision+' · '+(confirmed?t('已确认保存','Saved'):t('尚未确认保存','Not confirmed'))+' · '+t('已保存笔记','Notes')+' '+entries.length
        : t('尚未读取已保存记忆。','Memory has not been loaded yet.')}</p>
      <button className="button small" type="button" aria-label={t('重新读取已保存记忆','Refresh memory')} disabled={loading || correctionBusy} onClick={() => void load()}><RefreshCw size={14} />{t('重新读取','Refresh')}</button>
      {dirty && <p className="warning-text">{t("偏好表单仍是","The preferences form is still ")}{pendingPreferences ? t('保存结果待核对的提交内容',"Pending submission") : `基于 v${revision} 的本机草稿`}{t("；上方的已保存状态不代表这份草稿已经保存。",". The saved status above does not apply to this draft.")}</p>}
    </section>
    {correction && <section className="deep-callout" aria-label={t("从分析结果纠错","Correct an analysis")} role="status">
      <strong>{t("核对当前","Review current ")}{correction.kind === 'entry' ? t('研究记忆',"Research notes") : t('交易偏好',"Trading preferences")}</strong>
      <p>{t("原分析引用 v","Original analysis used v")}{correction.revision}{t("。这里读取当前保存版本，修改只影响后续新请求；历史分析和当时的引用快照保留原样。",". Only future requests use changes. Historical analysis and references stay unchanged.")}</p>
      {correctionBusy ? <p>{t("已有编辑窗口或保存请求，请先保存、核对或关闭当前操作。你的草稿仍保留，尚未打开另一份编辑。","An edit or save is in progress. Finish it first. The current draft is retained.")}</p> : !correctionReady ? <p>{error ? t('当前版本尚未核对，请重试读取后再编辑。',"Check the current version before editing.") : t('正在读取当前保存版本…',"Loading saved version…")}</p> : correction.kind === 'preferences' ? <>
        <p>{t("当前已保存偏好 v","Saved preferences v")}{savedPreferencesRevision}。{dirty ? t('已有未保存偏好草稿，表单继续保留该草稿；没有用历史内容覆盖。',"Unsaved draft retained. No historical content was applied.") : t('下方表单显示当前版本，请审阅后再确认保存。',"Review the current version below before saving.")}</p>
        <button className="button small" type="button" onClick={() => {setReadNotes(false);requestAnimationFrame(()=>preferencesForm.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))}}>{t("定位当前偏好表单","Go to preferences")}</button>
      </> : correctionEntry ? <>
        <p>{correctionEntry.title} {t("· 当前 v","· Current v")}{correctionEntry.revision}{correctionEntry.revision !== correction.revision ? t('，已与原分析引用的版本不同',", different from the original version") : ''}。</p>
        <button className="button small" type="button" onClick={() => setEditor(correctionEntry)}>{t("编辑当前版本","Edit current version")}</button>
      </> : <p>{t("这条记忆当前已不存在，没有从历史快照重新创建。原分析仍可查看当时内容。","This entry is no longer available. The original snapshot remains in the analysis.")}</p>}
      <div className="deep-actions"><button className="button small" type="button" disabled={loading || correctionBusy} onClick={() => void load()}>{t("重新核对当前版本","Recheck current version")}</button><button className="button small" type="button" onClick={onCorrectionClosed}>{t("关闭纠错提示","Close correction")}</button></div>
    </section>}
    {error && <div className="error-banner">{error}<button onClick={() => void load()}>{t('重试','Retry')}</button></div>}
    {loaded && !loading && <MemoryPriorityControls entries={entries} decisions={priorityDecisions} at={lifecycleAt} disabled={correctionBusy || loading} onRefresh={refreshEntries} onEdit={id => void openConflictEntry(id)} onReviewChange={setPriorityReviewOpen} />}
    {loaded&&!loading&&<div className="deep-tabs memory-switch" role="group" aria-label={t('个人记忆分区','Memory panels')}>
      <button aria-pressed={!readNotes} onClick={()=>setReadNotes(false)}>{t('交易偏好','Preferences')}{(dirty||pendingPreferences||saveError)&&' •'}</button>
      <button aria-pressed={readNotes} onClick={()=>setReadNotes(true)}>{t('研究笔记','Notes')} · {entries.length}</button>
    </div>}
    {loading ? <div className="deep-loading"><Spinner />{t('加载个人记忆','Loading…')}</div> : !loaded ? <Empty title={t('个人记忆尚未加载','Memory unavailable')} description={t('请重试读取已有偏好后再编辑。','Reload preferences before editing.')} /> : <div className="deep-pref-layout">
      <section className="deep-card"><header className="deep-card-heading"><h2><Brain size={15} /> {t('交易偏好','Trading preferences')} · {pendingPreferences ? t('保存结果待核对','Save pending') : dirty ? t('未保存草稿','Unsaved draft') : confirmed ? t('已确认保存','Saved') : t('默认初值 · 未保存','Defaults · not saved')}</h2><p>{t('保存后附入分析上下文；自由文本不会自动改写仓位、止损或策略规则。','Saved preferences provide context. Text does not change positions, stops or strategy rules.')}</p></header>
        <form className="deep-form" onSubmit={save} ref={preferencesForm}>
          {!pendingPreferences && !confirmed && !dirty && <p className="warning-text" role="status">{t('默认值尚未生效。确认保存后用于后续分析。','These defaults are not active until you confirm and save.')}</p>}
          {dirty && <p className="warning-text" role="status">{pendingPreferences ? t('本次保存请求已发送，是否已经生效尚未确认。本机保留提交内容供核对，请先重试原请求或读取已保存偏好。',"Request sent. Verify the result before making changes.") : t('偏好草稿仅保留在本机，确认保存后才用于 AI 分析。',"Drafts stay local. Only saved preferences are used in analyses.")}</p>}
          {draftError && <p className="negative" role="alert">{draftError}</p>}
          {saveError && <p className="negative" role="alert">{conflict ? t('偏好版本冲突，未覆盖新版本：',"Newer version retained: ") : pendingPreferences ? t('保存结果尚未确认：',"Save unconfirmed: ") : t('本次未保存：',"Not saved: ")}{saveError} {t("当前草稿已保留。","Draft retained.")}</p>}
          {pendingPreferences && !conflict && <p className="warning-text">{t("待核对的偏好已锁定，重试会提交同一份内容；也可导出草稿后读取已保存偏好。","The pending draft is locked. Retry sends the same content, or export and reload saved preferences.")}</p>}
          {conflict && <p className="warning-text" role="alert">{t("服务器偏好已更新，当前草稿保留供对照，请导出草稿后读取最新偏好。","Saved preferences changed. Export the draft before reloading.")}</p>}
          {(dirty || conflict || draftBlocked) && <div className="deep-actions"><button className="button small" type="button" disabled={saving} onClick={() => exportJSON('Coink-preferences-draft.json', { schema: 1, revision, preferences })}>{t("导出偏好草稿","Export preferences draft")}</button>{draftBlocked && draftRaw.current !== null && <button className="button small" type="button" disabled={saving} onClick={() => exportJSON('Coink-preferences-recovery.json', { product: 'Coink', raw: draftRaw.current })}>{t("导出本机偏好原文","Export source text")}</button>}<button className="button small" type="button" disabled={saving} onClick={() => setDiscard(true)}>{t("放弃草稿并读取最新偏好","Discard and load latest")}</button>{draftBlocked && <button className="button small" type="button" disabled={saving} onClick={() => void load()}>{t("重新读取偏好","Reload preferences")}</button>}</div>}
          <fieldset className="preferences-form-body" disabled={saving || pendingPreferences || draftBlocked || Boolean(error)}>
            <ExecutionPreferences value={preferences.executionPolicy} savedPolicy={savedPolicy} draft={dirty} savePending={pendingPreferences} onChange={executionPolicy => update({ executionPolicy })} />
            <Field label={t('偏好策略 / 形态','Preferred setups')} hint={t('每行一项。' + personalPreferenceGuidance.preferredSetups,'One per line. Used for context, not to override calculated evidence.')}><textarea rows={3} maxLength={4800} value={preferences.preferredSetups.join('\n')} onChange={e => update({ preferredSetups: e.target.value.split('\n') })} /></Field>
            <fieldset className="memory-intervals"><legend>{t('常用周期','Timeframes')}</legend>{(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'] as const).map(interval => <label className="deep-checkbox" key={interval}><input type="checkbox" checked={preferences.preferredIntervals.includes(interval)} onChange={e => update({ preferredIntervals: e.target.checked ? [...preferences.preferredIntervals, interval] : preferences.preferredIntervals.filter(item => item !== interval) })} />{interval}</label>)}<p className="execution-policy-help">{t(personalPreferenceGuidance.preferredIntervals,'A preference only. The current chart interval stays unchanged.')}</p></fieldset>
            <Field label={t('最多同时持仓数','Maximum open positions')} hint={t(personalPreferenceGuidance.maxOpenPositions,'Compared with manual positions only. No account access or order checks.')}><input type="number" required min={1} max={100} value={preferences.maxOpenPositions} onChange={e => update({ maxOpenPositions: +e.target.value })} /></Field>
            {([['riskLimits', t('风险限制','Risk limits')], ['entryRules', t('入场规则','Entry rules')], ['exitRules', t('离场规则','Exit rules')], ['avoidConditions', t('避免交易的条件','Avoid trading when')], ['notes', t('其他说明','Notes')]] as const).map(([key, label]) => <Field label={label} key={key} hint={t(personalPreferenceGuidance[key],{riskLimits:'Text is advisory. Use structured risk rules for limits.',entryRules:'Does not block entries or verify conditions.',exitRules:'Does not move stops or close trades.',avoidConditions:'Conditions are not checked automatically.',notes:'Cannot override rules or calculated values.'}[key])}><textarea rows={3} maxLength={key === 'notes' ? 10000 : 5000} value={preferences[key]} onChange={e => update({ [key]: e.target.value })} /></Field>)}
          </fieldset>
          <button className="button primary" disabled={saving || conflict || draftBlocked || Boolean(error)}>{saving ? <Spinner /> : <Save size={14} />}{pendingPreferences ? t('重试保存偏好','Retry save') : t('确认保存偏好','Confirm preferences')}</button>
        </form>
      </section>
      <section className="deep-card"><header className="deep-card-heading"><div className="deep-section-heading"><h2>{t('研究笔记与经验','Research notes')}</h2><div className="deep-actions"><button className="button small" disabled={!entries.length} onClick={() => download('Coink-memory.md', memoryEntriesMarkdown(entries), 'text/markdown;charset=utf-8')}><Download size={14} />{t('全文 Markdown','Export Markdown')}</button><button className="button small" disabled={correctionBusy} onClick={() => setEditor({})}><Plus size={14} />{t('新增记忆','Add note')}</button></div></div>
        <details className="form-hint"><summary>{t('笔记选取规则','How notes are selected')}</summary>{t('筛选和排序仅改变列表显示。启用记忆的分析按关键词、交易对和重要标记选取完整笔记，最多 24 条、28,000 字符。重要笔记只作参考。','Filters affect this list only. When enabled, memory uses keywords, symbol and priority to select up to 24 whole notes within 28,000 characters. Starred notes are references, not rules.')}</details>
        <div className="search-field memory-search"><Search size={14} /><input aria-label={t('搜索研究记忆','Search notes')} placeholder={t('搜索标题、内容、类型或标签','Search title, text, type or tag')} value={filters.query} onChange={e => updateFilters({ query: e.target.value })} /></div>
          <div className="memory-list-controls">
            <Field label={t('筛选币种','Symbol')}><select aria-label={t('筛选币种','Symbol')} value={filters.symbol} onChange={e => updateFilters({ symbol: e.target.value })}><option value="">{t('全部币种与通用','All symbols')}</option><option value="general">{t('仅通用记忆','General only')}</option>{symbols.map(symbol => <option key={symbol} value={'symbol:' + symbol}>{symbol}</option>)}{selectedSymbol && !symbols.includes(selectedSymbol) && <option value={filters.symbol}>{selectedSymbol}{t("（当前无记录）","(No entries)")}</option>}</select></Field>
            <Field label={t('筛选记忆类型','Note type')}><select aria-label={t('筛选记忆类型','Note type')} value={filters.kind} onChange={e => updateFilters({ kind: e.target.value as MemoryListFilters['kind'] })}><option value="">{t('全部类型','All types')}</option>{Object.entries(memoryEntryNames).map(([key, label]) => <option key={key} value={key}>{t(label,enKind[key as MemoryEntry['kind']])}</option>)}</select></Field>
            <Field label={t('筛选标签','Tags')}><select aria-label={t('筛选标签','Tags')} value={filters.tag} onChange={e => updateFilters({ tag: e.target.value })}><option value="">{t('全部标签','All tags')}</option>{tags.map(tag => <option key={tag} value={tag}>{tag}</option>)}{filters.tag && !tags.includes(filters.tag) && <option value={filters.tag}>{filters.tag}{t("（当前无记录）","(No entries)")}</option>}</select></Field>
            <Field label={t('筛选记录状态','Status')}><select aria-label={t('筛选记录状态','Status')} value={filters.status} onChange={e => updateFilters({ status: e.target.value as MemoryListFilters['status'] })}><option value="all">{t('全部状态','All statuses')}</option><option value="active">{t('有效且未过期','Active')}</option><option value="archived">{t('已归档','Archived')}</option><option value="expired">{t('已过期且未归档','Expired')}</option></select></Field>
            <Field label={t('记忆排序','Sort by')}><select aria-label={t('记忆排序','Sort by')} value={filters.order} onChange={e => updateFilters({ order: e.target.value as MemoryListFilters['order'] })}><option value="important">{t('重要优先，再按最近编辑','Starred, then updated')}</option><option value="occurred">{t('记录时间：从新到旧','Newest first')}</option><option value="updated">{t('最近编辑：从新到旧','Recently edited')}</option></select></Field>
          </div>
          <div className="memory-list-summary"><span role="status" aria-live="polite">{t('显示','Showing')} {filtered.length} / {entries.length} {t('条记忆','notes')}</span><button className="button small" disabled={!hasFilters} onClick={clearFilters}>{t('清空筛选','Clear filters')}</button></div>
        </header>
        <p>{t(memoryLifecycleNotice,'Observations expire after 24 hours unless a different expiry is set. Edits do not reset expiry. Other notes and preferences remain active by default. Expired notes remain available in the archive.')}</p>
        <details className="deep-callout"><summary>{t('预览某个问题会选择哪些记忆','Preview notes for a question')}</summary><div className="deep-form">
          <Field label={t('预览交易对','Trading pair')} hint={t('留空只查通用；仅验证格式，不代表市场存在','Leave blank for general notes. Only the format is checked.')}><input maxLength={41} value={previewSymbol} onChange={event => { setPreviewSymbol(event.target.value); setPreview(null); }} placeholder={t('例如 BTCUSDT','e.g. BTCUSDT')} /></Field>
          <Field label={t('预览问题','Question')}><textarea rows={2} maxLength={20000} value={previewQuery} onChange={event => { setPreviewQuery(event.target.value); setPreview(null); }} /></Field>
          <label className="deep-checkbox"><input type="checkbox" checked={previewNotes} onChange={event => { setPreviewNotes(event.target.checked); setPreview(null); }} />{t('选择研究笔记；关闭不解除已确认的结构化风险政策','Include notes. Saved risk rules apply either way.')}</label>
          <button className="button small" disabled={previewBusy || saving || removing} onClick={async () => { setPreviewBusy(true); setPreviewError(''); try {
            const scope = storageScopeVersion(), result = readMemoryContext(await api('/memory/context?' + new URLSearchParams({ symbol: previewSymbol, query: previewQuery, notesEnabled: String(previewNotes) })));
            if (scope !== storageScopeVersion()) return;
            setPreview(result);
          } catch (cause) { setPreviewError(message(cause)); } finally { setPreviewBusy(false); } }}>{previewBusy && <Spinner />}{t("预览选择 · 不调用模型","Preview · No model call")}</button>
          {previewError && <p className="negative" role="alert">{previewError}</p>}
          {preview && <MemoryUsage memory={preview} preview />}
        </div></details>
        {!filtered.length ? <Empty title={hasFilters ? t('没有匹配的记忆','No matching notes') : t('从一条经验开始','No notes yet')} description={hasFilters ? t('试着减少筛选条件，或点击“清空筛选”查看所有记忆。','Try fewer filters.') : t('记下判断依据、执行偏差或下一次要注意的事。','Record what you saw and what to check next time.')} /> : filtered.map(entry => <article className="deep-memory-entry" key={entry.id}><h3><span>{entry.title}</span><span className="deep-actions"><button className="icon-btn" title={t('编辑记忆','Edit note')} disabled={correctionBusy} onClick={() => setEditor(entry)}><Pencil size={13} /></button><button className="icon-btn" title={t('删除记忆','Delete note')} disabled={correctionBusy} onClick={() => { setRemove(entry); setRemoveError(''); setRemoveConflict(false); }}><Trash2 size={13} /></button></span></h3><small>{t(memoryEntryNames[entry.kind],enKind[entry.kind])} · {entry.symbol || t('通用','General')} · v{entry.revision} · {entry.importance === 'important' ? t('重要 · ','Starred · ') : ''}{entry.status === 'archived' ? t('已归档 · ','Archived · ') : ''}{memoryEntryExpired(entry, lifecycleAt) ? t('已过期 · ','Expired · ') : ''}{date(entry.occurredAt ?? entry.createdAt)}</small><MemoryLifetime value={memoryEntryLifecycle(entry)}/><MemoryProvenance value={entry.provenance}/><p>{entry.body}</p><small>{uniqueMemoryTags(entry.tags).map(tag => '#'+tag).join(' ')}</small></article>)}
      </section>
    </div>}
    {discard && <Modal title={t("放弃偏好草稿","Discard preferences draft")} onClose={() => setDiscard(false)}><div className="deep-form"><p>{t("放弃当前偏好草稿，并读取最新已保存偏好？需要保留的内容请先导出。","Discard this draft and load saved preferences? Export anything you need first.")}</p><div className="deep-actions"><button className="button" onClick={() => setDiscard(false)}>{t("继续编辑","Keep editing")}</button><button className="button primary" onClick={() => { setDiscard(false); void load(true); }}>{t("确认放弃并读取","Discard and load")}</button></div></div></Modal>}
    {importing && <MemoryImportDialog onClose={()=>setImporting(false)} onSaved={()=>{setPreview(null);void load();}}/>}
    {interpret && <Modal title={t("从文字整理交易偏好","Extract trading preferences")} onClose={() => setInterpret(false)} wide><InterpretPreferences onApply={result => { const patch = preferenceInterpretationPatch(preferences, result); update(patch); setInterpret(false); toast(result.unresolved.length ? '已填入草稿；未识别原文已带到其他说明，标记待确认，请审阅后保存' : '已填入识别到的偏好，其他设置已保留；确认保存后生效'); }} /></Modal>}
    {editor && <MemoryEditor initial={editor} onClose={() => setEditor(null)} onConflict={async () => { try { await refreshEntries(); } catch (cause) { toast(message(cause)); } }} onSaved={entry => { setEntries(previous => sortEntries([entry, ...previous.filter(item => item.id !== entry.id)])); setPreview(null); setEditor(null); toast('研究记忆已保存，下一次新请求使用新版本' + (filterMemoryEntries([entry], filters).length ? '' : '；当前筛选未包含它，可清空筛选查看')); }} />}
    {remove && <Modal title={t("删除研究记忆","Delete memory")} onClose={() => { if (!removing) setRemove(null); }}><div className="deep-form">
      {remove.importance === 'important' && <p className="warning-text">{t("这是一条标记为重要的记忆。","This entry is marked important.")}</p>}
      <p>{t("将从当前记忆库永久删除“","Permanently delete “")}{remove.title}{t("”，没有回收站或撤销。下一次新请求将不再选择它；正在执行及历史分析保存的快照不追改。若只是暂时不用，可返回编辑并选择归档。","”? There is no undo. Running and past requests keep their snapshots. Archive to exclude it from future requests instead.")}</p>
      <div className="deep-actions"><button className="button" disabled={removing || Boolean(removeError)} onClick={() => { setEditor(remove); setRemove(null); }}>{t("返回编辑 · 可选择归档","Back to edit or archive")}</button><button className="button" disabled={removing} onClick={() => exportJSON('Coink-memory-note-copy.json', { product: 'Coink', kind: 'memory-note-copy', exportedAt: Math.floor(Date.now() / 1000), entry: remove })}>{t("导出当前笔记副本","Export note")}</button></div>
      {removeError && <p className="negative" role="alert">{removeError}</p>}
      <div className="deep-actions"><button className="button" disabled={removing || removeConflict} onClick={() => void deleteEntry()}>{removing && <Spinner />}{removeError ? t('使用原版本重试删除',"Retry deletion") : t('确认删除记忆',"Delete note")}</button>{removeError && <button className="button" disabled={removing} onClick={() => void checkDeletion()}>{t("重新核对当前状态","Refresh status")}</button>}<button className="button" disabled={removing} onClick={() => setRemove(null)}>{t("关闭删除窗口","Close")}</button></div>
    </div></Modal>}
  </div>;
}

function InterpretPreferences({ onApply }: { onApply: (result: PreferenceInterpretation) => void }) { const tr=useText();
  const [text, setText] = useState(''), [result, setResult] = useState<PreferenceInterpretation | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const fields:Record<keyof ResearchPreferencePatch,string>={preferredSetups:'常用形态',preferredIntervals:'常用周期',riskLimits:'风险限制',entryRules:'入场规则',exitRules:'离场规则',avoidConditions:'避免条件',maxOpenPositions:'最多持仓数',notes:'备注'};
  return <div className="deep-form">
    <p>{tr("本机按明确字段整理，不调用模型。自由文字只归入对应字段，不代表已理解每条条件或转成程序风控；周期和持仓数另做格式校验。只替换归入的字段，其他偏好和结构化交易规则保持原值；未识别原文会连同现有备注和本次备注一起保留在其他说明，标记待确认。审阅并保存后才生效。关闭或拒绝此草案不会保存候选。","Local field matching only. Free text is not converted to enforceable rules.")}</p>
    <Field label={tr("偏好原文","Original preferences")}><textarea rows={8} maxLength={20000} disabled={busy} value={text} onChange={e => {setText(e.target.value);setResult(null);}} placeholder={tr('策略：趋势突破\n周期：1h 4h\n风险限制：单笔最多1%\n入场规则：等待回踩确认\n最多3个持仓',"Strategy: Trend breakout\nRisk: 1% per trade")} /></Field>
    <button className="button" disabled={busy||!text.trim()} onClick={async()=>{setBusy(true);setError('');setResult(null);try{setResult(readMemoryInterpretation(await send('/memory/preferences/interpret',{text}),text));}catch(cause){setError(message(cause));}finally{setBusy(false);}}}>{busy&&<Spinner/>}{tr("整理为偏好草案","Draft preferences")}</button>
    <button className="button" type="button" disabled={busy||!text} onClick={()=>exportJSON('Coink-preference-source.json',{schema:1,source:text})}>{tr("导出本次偏好原文","Export source")}</button>
    {error&&<p className="negative">{error}</p>}
    {result&&<><div className="deep-callout" aria-label={tr("偏好整理逐行结果","Line review")}><b>{tr("已归入字段","Matched ")} {result.accepted.length} {tr("行 · 未识别"," lines · Unmatched ")} {result.unresolved.length} {tr("行"," lines")}</b>
      {result.lines.map(line=><div key={line.line}><p><strong>{tr("第","Line ")} {line.line} {tr("行 ·"," ·")} {line.field?fields[line.field]:tr('待手动补充',"Needs input")}</strong></p><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{line.original}</p><small>{line.interpretation==='field-text'?tr('自由文字已原样保留；未转为程序规则。',"Original text retained, not converted to rules."):line.interpretation==='validated-value'?tr('明确字段的格式和值已校验，仍须审阅保存。',"Review the validated fields before saving."):tr('未识别这行，原文已保留；请手动归入适当字段，不会自动保存。',"Unrecognized line. Original text retained for review.")}</small></div>)}
      <details><summary>{tr("核对完整原文","Review all text")}</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{result.source}</pre></details>
      {result.unresolved.length>0&&<p>{tr("未识别的","Unmatched ")} {result.unresolved.length} {tr("行将原样加入其他说明，标记为“未识别、待确认原文（未解释、未转为程序规则）”。现有备注和本次识别的备注都会保留，仍需你审阅并确认保存。"," lines will be marked for review in Other notes. Existing notes are retained.")}</p>}
      {!result.accepted.length&&<p>{tr("没有识别到可归类的字段；可以仅将原文带入其他说明等待确认，也可修改原文后重新整理。","No matching fields. Edit the source or keep the text in Other notes for review.")}</p>}
    </div><button className="button primary" disabled={busy||(!result.accepted.length&&!result.unresolved.length)} onClick={()=>{setError('');try{onApply(result);}catch(cause){setError(message(cause));}}}>{result.accepted.length?tr('填入表单并审阅',"Review in form"):tr('带入待确认原文并审阅',"Review original text")}</button><button type="button" className="button" onClick={()=>{setResult(null);setError('');}}>{tr("拒绝此候选 · 不保存","Reject without saving")}</button></>}
  </div>;
}
const localDateTime = (at: number) => { const value = new Date(at * 1000); return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
export function MemoryEditor({ initial, onClose, onSaved, onConflict, lockUncertainSave = true, candidateReview }: { initial: Partial<MemoryEntry>; onClose: () => void; onSaved: (entry: MemoryEntry) => void; onConflict: () => Promise<void>; lockUncertainSave?: boolean; candidateReview?: MemoryCandidate }) { const tr=useText();
  const [original] = useState(() => ({ kind: initial.kind || 'lesson', title: initial.title || '', body: initial.body || '', symbol: initial.symbol || '', ruleTopic: initial.ruleTopic ?? '', tags: (initial.tags || []).join(', '), occurredAt: localDateTime(initial.occurredAt ?? initial.createdAt ?? Date.now() / 1000), importance: initial.importance ?? 'normal', status: initial.status ?? 'active', validUntil: initial.validUntil ? localDateTime(initial.validUntil) : '', assertion: (candidateReview ? '' : initial.provenance?.assertion ?? (initial.id ? '' : 'user-statement')) as Provenance['assertion'] | '', source: initial.provenance?.source ?? '', verification: initial.provenance?.verification ?? '' }));
  const [candidateChecked, setCandidateChecked] = useState(false), [usedSuggestion, setUsedSuggestion] = useState(false);
  const [form, setForm] = useState(original), [busy, setBusy] = useState(false), [error, setError] = useState(''), [conflict, setConflict] = useState(false), [discard, setDiscard] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  // Freeze the first submitted request so a lost response can be retried exactly.
  const submitted = useRef<Record<string, unknown> | null>(null);
  const initialOccurredAt = initial.occurredAt ?? initial.createdAt;
  const draftOccurredAt = initialOccurredAt !== undefined && form.occurredAt === original.occurredAt ? initialOccurredAt : Math.floor(new Date(form.occurredAt).getTime() / 1000);
  const draftValidUntil = initial.validUntil !== undefined && form.validUntil === original.validUntil ? initial.validUntil : form.validUntil ? Math.floor(new Date(form.validUntil).getTime() / 1000) : null;
  const draftLifecycle = typeof draftOccurredAt === 'number' && Number.isFinite(draftOccurredAt) && draftOccurredAt > 0 && (draftValidUntil === null || Number.isFinite(draftValidUntil))
    ? memoryEntryLifecycle({ kind: form.kind, occurredAt: draftOccurredAt, validUntil: draftValidUntil }) : null;
  const changed = JSON.stringify(form) !== JSON.stringify(original);
  useUnloadGuard(changed || busy || Boolean(submitted.current));
  const close = () => { if (!busy) {
    if (lockUncertainSave && submitted.current) { setError('保存结果尚未确认，可能已经写入记忆；请使用原请求重试保存以核对结果，暂不能把它当成未保存草稿放弃或拒绝。'); return; }
    if (changed) setDiscard(true); else onClose();
  } };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (busy || conflict) return; setBusy(true); setError('');
    try {
      if (!submitted.current) {
        if (candidateReview && !candidateChecked) throw Error('请核对完整原话中的条件、否定和是否实际执行，再确认保存。');
        const { assertion, source, verification, ...fields } = form;
        if (!initial.id && !assertion) throw Error('请为新记忆选择认识状态并填写原来源');
        const parsed = assertion ? memoryProvenanceSchema.safeParse({ assertion, source, ...(assertion === 'verified-result' ? { verification } : {}) }) : null;
        if (parsed && !parsed.success) throw Error(parsed.error.issues[0]?.message ?? '请核对来源和验证依据');
        submitted.current = { ...fields, provenance: parsed?.success ? parsed.data : null, validUntil: draftValidUntil, occurredAt: draftOccurredAt, tags: uniqueMemoryTags(form.tags.split(/[,，]/)), ...(initial.id ? { expectedRevision: initial.revision ?? 0 } : { requestId }) };
      }
      const entry = readMemoryEntrySaved(await send('/memory/entries' + (initial.id ? '/' + initial.id : ''), submitted.current, initial.id ? 'PATCH' : 'POST'), submitted.current, initial);
      if (!entry) { submitted.current = null; setConflict(true); throw new Error('该请求保存的笔记已删除，没有重新创建。请导出草稿后重新新增。'); }
      submitted.current = null;
      onSaved(entry);
    } catch (cause) {
      setError(message(cause));
      if (conflicted(cause) || cause instanceof ApiError && cause.status === 404 && initial.id) {
        if (initial.id && submitted.current) {
          try {
            const current = readMemoryEntries(await api('/memory/entries')).find(entry => entry.id === initial.id);
            let matching: MemoryEntry | null = null;
            if (current) {
              try { matching = readMemoryEntrySaved({ entry: current }, submitted.current, initial); }
              catch { /* A newer/different current version must not be overwritten. */ }
            }
            if (matching) { submitted.current = null; onSaved(matching); return; }
            submitted.current = null; setConflict(true);
            setError(current
              ? `已核对当前记忆为 v${current.revision}，与本次草稿或预期版本不同；没有继续覆盖当前内容。此前请求是否曾生效不能仅凭冲突确定，请保留草稿后重新打开核对。`
              : '已核对：该记忆当前不存在，没有重新创建。关闭只放弃此处草稿，不会撤销此前已提交的服务器操作。');
            await onConflict();
          } catch (readError) { setError('保存请求已发送，但当前内容仍未核对；请使用原请求重试，或先导出草稿。' + message(readError)); }
        } else { submitted.current = null; setConflict(true); await onConflict(); }
      }
      else if (cause instanceof ApiError && [400, 404].includes(cause.status) || capacityRefused(cause)) submitted.current = null;
    } finally { setBusy(false); }
  };
  const frozen = busy || Boolean(submitted.current);
  return <><Modal title={initial.id ? tr('编辑研究记忆',"Edit note") : tr('新增研究记忆',"New note")} onClose={close}><form className="deep-form" onSubmit={submit}>
    <p role="status">{busy ? tr('正在保存，尚未确认结果。',"Saving…")
      : submitted.current ? tr('保存结果待核对，原请求可能已经生效；请使用同一请求重试核对。',"Save unconfirmed. Retry the original request.")
      : conflict ? tr('当前版本需要重新核对；这里的修改仍未确认保存，请先导出草稿。',"Check the latest version and export this unsaved draft first.")
      : initial.id ? tr(`正在编辑已读取的 v${initial.revision ?? 0}；此处修改是未保存草稿。`,`Editing v${initial.revision??0}. Changes are unsaved. `) : tr('新笔记尚未保存。',"Note not saved yet.")}{tr("笔记草稿仅在此编辑窗口，需保留时请导出；其他设备只能读取已确认保存的内容。","Only confirmed notes sync. Export this draft before closing if needed.")}</p>
    {candidateReview && <div className="memory-candidate-card"><p>{tr("保存草稿先保留完整用户原话，模型的改写和性质没有自动采纳。请主动选择认识状态；假设、未执行建议或模型结论不能当成已发生持仓或纪律证据。","Review the original wording. Model suggestions are not automatically adopted. Select the evidence status yourself.")}</p><details open><summary>{tr("完整原来源（随保存保留）","Source retained on save")}</summary><p className="memory-candidate-text">{original.source}</p></details><details><summary>{tr("对照未确认的AI建议","Compare unconfirmed suggestion")}</summary><h3>{candidateReview.title}</h3><p className="memory-candidate-text">{candidateReview.body}</p><p>{tr("AI建议性质：","Suggested status: ")}{tr(memoryAssertionNames[candidateReview.assertion],enAssertion[candidateReview.assertion])}{tr("（未经确认）"," (unconfirmed)")}</p><p>{candidateReview.reason}</p></details><button type="button" className="button" disabled={frozen} onClick={() => { setForm(value => ({ ...value, kind: candidateReview.kind, title: candidateReview.title, body: candidateReview.body, assertion: '', verification: '' })); setCandidateChecked(false); setUsedSuggestion(true); }}>{tr("带入AI建议重新核对","Review suggested wording")}</button>{usedSuggestion && <p role="status">{tr("已主动带入AI建议，仍是未保存草稿。请改正遗漏的条件或不实经历，重新选择性质并核对；保存后的正文是你审阅的新陈述。","Suggestion loaded into an unsaved draft. Check missing conditions and claims, then review its status before saving.")}</p>}</div>}
    <fieldset className="preferences-form-body" disabled={frozen} onChange={() => { if (candidateReview) setCandidateChecked(false); }}>
      <div className="form-row"><Field label={tr("记忆类型","Type")} hint={tr("当时的行情判断选市场观察；稳定经验或个人规则选经验教训、决策记录。改变类型后仍需单独保存，原记录时点和自设截止不会自动改变。","Use market observations for time-specific views and lessons or decisions for long-term rules. Save after changing type.")}><select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as MemoryEntry['kind'] })}>{Object.entries(memoryEntryNames).map(([key, label]) => <option key={key} value={key}>{tr(label,enKind[key as MemoryEntry['kind']])}</option>)}</select></Field><Field label={tr("关联交易对","Market")} hint={tr("留空表示通用；格式验证不代表市场存在","Leave blank for all markets. Format does not confirm listing.")}><input maxLength={41} list="memory-symbol-options" value={form.symbol} onChange={e => setForm({ ...form, symbol: e.target.value })} placeholder={tr("例如 BTCUSDT","e.g. BTCUSDT")} /><datalist id="memory-symbol-options">{SYMBOLS.map(symbol => <option key={symbol} value={symbol} />)}</datalist></Field></div>
      <div className="form-row"><Field label={tr("重要性","Priority")} hint={tr("重要标记提高选择优先级，不是强制执行硬规则","Higher selection priority does not enforce a rule.")}><select value={form.importance} onChange={e => setForm({ ...form, importance: e.target.value as 'normal' | 'important' })}><option value="normal">{tr("普通","Normal")}</option><option value="important">{tr("重要","Important")}</option></select></Field><Field label={tr("记录状态","Status")}><select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as 'active' | 'archived' })}><option value="active">{tr("有效","Active")}</option><option value="archived">{tr("归档 · 不用于新分析","Archived · Excluded from new analyses")}</option></select></Field></div>
      <Field label={tr("有效截止时间","Valid until")} hint={form.kind === 'observation' ? tr('留空按原记录时点起24小时；填写则以自设截止为准，期限内也只是历史观察。',"Defaults to 24 hours after the original timestamp. The entry remains a historical observation.") : tr('留空持续保留至主动修改或归档；填写则按自设时间停止后续引用。',"Leave blank to keep until changed or archived. An expiry stops future use.")}><input type="datetime-local" value={form.validUntil} onChange={e => setForm({ ...form, validUntil: e.target.value })} /></Field>
      <Field label={tr("记录时间","Recorded at")} hint={tr("填写事情发生或观点形成的时点；主动更改会影响市场观察的默认截止。修改标题、正文或重要性不会刷新这个时点。","Time of the observation or decision. Changing it affects the default expiry. Editing content or priority does not.")}><input type="datetime-local" required value={form.occurredAt} onChange={e => setForm({ ...form, occurredAt: e.target.value })} /></Field>
      {draftLifecycle && <div role="status"><MemoryLifetime value={draftLifecycle}/>{memoryEntryExpired({ kind: form.kind, occurredAt: draftOccurredAt, validUntil: draftValidUntil }) && <p>{tr("按当前草稿期限，这条记录已经过期；保存仍会保留原文，但不会用于新的分析。","Expired. The original text will be saved but excluded from new analyses.")}</p>}</div>}
      <Field label={tr("记忆标题","Title")}><input required maxLength={160} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></Field>
      <Field label={tr("规则主题（可选）","Rule topic (optional)")} hint={tr("相同主题把不同标题的规则关联核对；适用范围重叠且内容不同会整组暂停，不自动判定谁正确。例如：交易许可、单笔风险。复杂条件仍需人工核对。","Groups related rules. Conflicting rules with overlapping scopes are paused for review.")}><input maxLength={80} value={form.ruleTopic} onChange={e => setForm({ ...form, ruleTopic: e.target.value })} /></Field>
      <Field label={tr("记忆内容","Note")}><textarea required rows={7} maxLength={10000} value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} /></Field>
      <Field label={tr("认识状态","Evidence status")} hint={tr("独立于记忆类型；用户保存不代表事实认证","Saving a note does not verify it.")}><select required={!initial.id} value={form.assertion} onChange={e => setForm({ ...form, assertion: e.target.value as Provenance['assertion'] | '', verification: '' })}>{candidateReview ? <option value="">{tr("请选择 · 模型建议未自动采用","Select a status · No automatic approval")}</option> : initial.id && <option value="">{tr("未知（清除已填来源与性质）","Unknown · Clear source and status")}</option>}{Object.entries(memoryAssertionNames).map(([key, label]) => <option key={key} value={key}>{tr(label,enAssertion[key as Provenance['assertion']])}</option>)}</select></Field>
      {form.assertion ? <>
        <Field label={tr("原来源","Original source")} hint={candidateReview ? tr('完整原消息及编号随本次草稿保留，不采用AI短引用替代；链接不会自动抓取',"Full source message and ID retained. Links are not fetched.") : tr('填写原始消息、文档或手动记录的出处；按原文保存，链接不会自动抓取',"Original source or document. Links are not fetched.")}><textarea required readOnly={Boolean(candidateReview)} rows={candidateReview ? 5 : 2} maxLength={MEMORY_PROVENANCE_SOURCE_MAX} value={form.source} onChange={e => setForm({ ...form, source: e.target.value })} /></Field>
        {form.assertion === 'verified-result' && <Field label={tr("验证依据（用户提供）","Supporting evidence")} hint={tr("填写核对方法和结果；此标记不代表系统认证","Describe your checks. This is not system verification.")}><textarea required rows={3} maxLength={2000} value={form.verification} onChange={e => setForm({ ...form, verification: e.target.value })} /></Field>}
      </> : <p>{candidateReview ? tr('请主动选择认识状态后再保存；完整原来源会随笔记保留。模型建议的性质不会自动代选。',"Select the status yourself. Full source retained.") : tr('保存后本条来源与认识状态为未知；不会补造来源，也不会改写历史分析快照。',"Source and status will remain unknown. Historical snapshots are unchanged.")}</p>}
      <Field label={tr("标签","Tags")} hint={tr("逗号分隔；完全相同的标签合并，大小写区分；最多 20 个不同标签，每项 40 字","Comma separated, case sensitive. Up to 20 unique tags of 40 characters each.")}><input value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} /></Field>
    </fieldset>
    {candidateReview && <label><input type="checkbox" checked={candidateChecked} disabled={frozen} onChange={event => setCandidateChecked(event.target.checked)} />{tr("我已核对完整原话的条件、否定和是否实际执行；保存正文与所选认识状态一致，AI意见没有被当成我的经历","I reviewed the original wording, conditions, negations and actual actions. The content and status match and model suggestions are not treated as facts.")}</label>}
    {error && <p className="negative" role="alert">{error}</p>}
    {submitted.current && !conflict && error && <p className="warning-text">{tr("上次保存状态待确认，重试将发送同一份内容；请确认结果后再修改。","Save unconfirmed. Retry sends the same content. Check the result before editing.")}</p>}
    <div className="deep-actions"><button type="button" className="button" disabled={busy} onClick={() => exportJSON('Coink-memory-note-draft.json', form)}>{tr("导出笔记草稿","Export note draft")}</button><button className="button primary" disabled={busy || conflict || Boolean(candidateReview && (!candidateChecked || !form.assertion))}>{busy && <Spinner />}{error && submitted.current && !conflict ? tr('重试保存研究记忆',"Retry save") : tr('保存研究记忆',"Save note")}</button></div>
  </form></Modal>{discard && <Modal title={tr("放弃笔记草稿","Discard note draft")} onClose={() => setDiscard(false)}><div className="deep-form"><p>{tr("关闭只放弃此处笔记草稿，不会撤销服务器已经保存的内容。需要留存时，可返回编辑器导出笔记草稿。","Only this draft will be discarded. Server records are unchanged. Return to export a copy first.")}</p><div className="deep-actions"><button className="button" onClick={() => setDiscard(false)}>{tr("返回笔记","Back to note")}</button><button className="button" onClick={onClose}>{tr("确认放弃笔记修改","Discard changes")}</button></div></div></Modal>}</>;
}
