import {useText} from '../language';
import { useRef, useState, type FormEvent } from 'react';
import type { MemoryEntry } from '../../shared/memory';
import { evaluateMemoryPriority, memoryPriorityScopeSchema, memoryPriorityStateNames, type MemoryPriorityDecision } from '../../shared/memory-priority';
import { memoryConflictNames } from '../../shared/memory-conflicts';
import { memoryEntryLifecycle } from '../../shared/memory-lifecycle';
import { api, ApiError, send } from '../api';
import { readMemoryLibrary, readMemoryPrioritySaved } from '../memory-responses';
import { storageScopeVersion } from '../storage';
import { Field, Modal, Spinner } from './UI';
import MemoryLifetime from './MemoryLifetime';

const message = (error: unknown) => error instanceof Error ? error.message : '请重新读取核对。';
type Review = { winner: MemoryEntry; loser: MemoryEntry; scope: string };
export default function MemoryPriorityControls({ entries, decisions, at, disabled, onRefresh, onEdit, onReviewChange }: {
  entries: MemoryEntry[]; decisions: MemoryPriorityDecision[]; at: number; disabled: boolean;
  onRefresh: () => Promise<void>; onEdit: (id: string) => void; onReviewChange: (open: boolean) => void;
}) {
  const t=useText();
  const [scope, setScope] = useState(() => entries.find(entry => entry.symbol)?.symbol ?? '');
  const [review, setReview] = useState<Review | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [revoking, setRevoking] = useState<MemoryPriorityDecision | null>(null);
  const storageVersion = useRef(storageScopeVersion());
  const parsedScope = memoryPriorityScopeSchema.safeParse(scope);
  const evaluation = evaluateMemoryPriority(entries, decisions, parsedScope.success ? parsedScope.data : '', at);
  const open = async (winnerId: string, loserId: string) => {
    if (disabled || busy || !parsedScope.success) return;
    setBusy(true); setError(''); onReviewChange(true);
    try {
      const latest = readMemoryLibrary(await api('/memory/entries'));
      if (storageVersion.current !== storageScopeVersion()) return;
      const winner = latest.entries.find(entry => entry.id === winnerId), loser = latest.entries.find(entry => entry.id === loserId);
      if (!winner || !loser) throw Error('笔记已删除，请刷新后重新核对。');
      setReview({ winner, loser, scope: parsedScope.data });
    } catch (cause) { setError(message(cause)); onReviewChange(false); }
    finally { setBusy(false); }
  };
  const close = () => { setReview(null); onReviewChange(false); };
  const saved = async () => { close(); await onRefresh(); };
  return <section className="deep-callout" aria-label={t('记忆冲突核对','Review conflicts')}>
    <details className="memory-checks" open={!!evaluation.conflicts.length||!!error||!parsedScope.success}>
    <summary>{t('记忆冲突与替代决定','Conflicts and overrides')} · {parsedScope.success ? `${parsedScope.data||t('通用','General')} · ${evaluation.conflicts.length} ${t('组待核对','pending')}` : t('交易对无效','Invalid pair')}</summary>
    <p>{t('先核对币种、原记录时点和有效期，再决定采用哪条。更新更晚或标为重要不会自动胜出。这里只识别同标题、同规则主题、有限交易许可和短线禁止／条件允许线索，其他复杂规则请填写相同规则主题供人工核对。','Check symbol, date and expiry. Newer or starred notes do not take priority. Matching covers titles, topics and a few conflicting trade permissions. Use a shared topic for other rules.')}</p>
    <Field label={t('核对交易对','Trading pair')} hint={t('留空只核对通用规则；填写交易对，同时核对该币种与通用规则。决定只在这个范围生效。','Leave blank for general rules. Enter a symbol to include its rules. Overrides apply only to the chosen scope.')}><input list="memory-priority-symbols" value={scope} disabled={disabled || busy} onChange={event => { setScope(event.target.value); setError(''); }} placeholder={t('例如 BTCUSDT','e.g. BTCUSDT')} /></Field>
    <datalist id="memory-priority-symbols">{[...new Set(entries.map(entry => entry.symbol).filter(Boolean))].map(symbol => <option key={symbol} value={symbol} />)}</datalist>
    {!parsedScope.success ? <p role="alert">{t('交易对格式无效，请核对后继续。','Invalid pair format.')}</p> : <>
      <p role="status">{parsedScope.data || t('通用规则','General rules')} · {evaluation.conflicts.length} {t('组待核对。未确定时整组正文暂停，相关计划暂停；普通行情研究仍可继续。单次排除或关闭笔记不解决冲突。','pending groups. Affected notes and plans are on hold. Market research is still available. Hiding notes does not resolve a conflict.')}</p>
      {evaluation.conflicts.map(group => <details open key={group.ids.join(':')}><summary>{memoryConflictNames[group.reason]} · {group.ids.length} 条</summary>
        {group.ids.map(id => { const entry = entries.find(item => item.id === id); return entry && <article key={id}>
          <h3>{entry.title} · v{entry.revision}</h3><p>{entry.symbol || t('通用','General')} · 原记录 {new Date(entry.occurredAt * 1000).toLocaleString()}</p>
          <MemoryLifetime value={memoryEntryLifecycle(entry)} /><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{entry.body}</p>
          <button type="button" className="button small" disabled={disabled || busy} onClick={() => onEdit(id)}>核对并编辑 · {entry.title}</button>
          {group.ids.length === 2 && <button type="button" className="button small" disabled={disabled || busy} onClick={() => void open(id, group.ids.find(other => other !== id)!)}>审阅以此条替代另一条 · {entry.title}</button>}
        </article>; })}
        {group.ids.length !== 2 && <p>本版本只支持两条规则的直接替代；多条、链式或循环关系请先编辑合并或归档整理。</p>}
      </details>)}
      {!evaluation.conflicts.length && <p>{t('当前范围未发现上述待核对线索；不代表所有文字兼容或已允许交易。发起新请求时服务端会重新检查。','No conflicts detected in this scope. New requests are checked again. This does not imply permission to trade.')}</p>}
      {!!evaluation.receipt.decisions.length && <details open><summary>已保存的替代决定 · {evaluation.receipt.decisions.length} 条</summary>
        {evaluation.receipt.decisions.map(row => <article key={row.id}><p><strong>{memoryPriorityStateNames[row.state]}</strong> · {row.scope || t('通用','General')}</p>
          <p>{entries.find(entry => entry.id === row.winner.id)?.title ?? row.winner.id} v{row.winner.revision} 替代 {entries.find(entry => entry.id === row.loser.id)?.title ?? row.loser.id} v{row.loser.revision}</p>
          <p>确认时间 {new Date(row.confirmedAt * 1000).toLocaleString()}；理由：{row.reason}</p>
          {!row.revokedAt && <button type="button" className="button small" disabled={disabled || busy} onClick={() => { setError(''); setRevoking(row); onReviewChange(true); }}>{t('审阅并撤销此决定','Review and revoke')}</button>}
        </article>)}
      </details>}
    </>}
    <p>{t('替代只选择研究参考文本，不证明入场条件已经满足，不能覆盖结构化政策。任一笔记的版本改变、到期、归档或删除后，旧决定不再授权引用。导入的决定须重新确认；历史快照保留当时状态。','Overrides only select reference text. They cannot confirm entry conditions or change structured rules. Edits, expiry, archiving or deletion invalidate the choice. Reconfirm imported overrides. Saved snapshots stay unchanged.')}</p>
    {error && <p className="negative" role="alert">{error}</p>}
    <button type="button" className="button small" disabled={disabled || busy} onClick={() => { setError(''); void onRefresh().catch(cause => setError(message(cause))); }}>{busy && <Spinner />}{t('重新核对冲突与决定','Recheck conflicts')}</button>
    </details>
    {review && <PriorityReview key={[review.winner.id, review.loser.id, review.scope].join(':')} review={review} onClose={close} onSaved={saved} />}
    {revoking && <Modal title="撤销替代决定" onClose={() => { if (!busy) { setRevoking(null); onReviewChange(false); } }}><div className="deep-form">
      <p>将撤销 {revoking.scope || '通用'} 范围内的这份替代决定。两条笔记保留，下一次请求重新核对；如果冲突仍存在，相关计划会暂停。历史快照不改写。</p>
      <p>{revoking.reason}</p>{error && <p role="alert" className="negative">{error}</p>}
      <button className="button" disabled={busy} onClick={async () => { setBusy(true); setError(''); try {
        const result = readMemoryPrioritySaved(await send('/memory/priority-decisions/' + revoking.id + '/revoke', { confirm: true }));
        if (storageVersion.current !== storageScopeVersion()) return;
        if (result.id !== revoking.id || !result.revokedAt) throw Error('撤销回执与本次操作不符，请重试核对。');
        setRevoking(null); onReviewChange(false); await onRefresh();
      } catch (cause) { setError('撤销结果待核对，请重试同一决定。' + message(cause)); } finally { setBusy(false); } }}>{busy && <Spinner />}确认撤销替代决定</button>
    </div></Modal>}
  </section>;
}

function PriorityReview({ review, onClose, onSaved }: { review: Review; onClose: () => void; onSaved: () => Promise<void> }) {
  const [reason, setReason] = useState(''), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const submitted = useRef<ReturnType<typeof requestValue> | null>(null), scopeVersion = useRef(storageScopeVersion());
  function requestValue() { return { requestId, winner: { id: review.winner.id, revision: review.winner.revision }, loser: { id: review.loser.id, revision: review.loser.revision }, scope: review.scope, reason: reason.trim(), confirm: true as const }; }
  const close = () => { if (busy) return; if (submitted.current) { setError('保存结果尚未核对，可能已生效。请使用原请求重试；关闭不能当作撤销。'); return; } onClose(); };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (busy || !checked) return;
    setBusy(true); setError('');
    try {
      submitted.current ??= requestValue(); const sent = submitted.current;
      const result = readMemoryPrioritySaved(await send('/memory/priority-decisions', sent));
      if (scopeVersion.current !== storageScopeVersion()) return;
      if (result.id !== sent.requestId || JSON.stringify(result.winner) !== JSON.stringify(sent.winner) || JSON.stringify(result.loser) !== JSON.stringify(sent.loser) || result.scope !== sent.scope || result.reason !== sent.reason || result.status !== 'confirmed') throw Error('保存回执与本次决定不符，请重试核对。');
      submitted.current = null;
      if (result.revokedAt) setError('原请求曾保存，但这份决定现已撤销，没有重新激活。请关闭并刷新核对。');
      else await onSaved();
    } catch (cause) {
      if (cause instanceof ApiError && [400, 404, 409, 413, 422].includes(cause.status)) submitted.current = null;
      setError(message(cause));
    } finally { setBusy(false); }
  };
  const frozen = busy || Boolean(submitted.current);
  return <Modal title="审阅并确认规则替代" wide onClose={close}><form className="deep-form" onSubmit={submit}>
    <p>尚未确认。请核对下面两条最新读取的完整正文；保存时会再次检查版本、范围和有效期。</p>
    {([['采用的规则', review.winner], ['仅在本范围被替代的规则', review.loser]] as const).map(([label, entry]) => <section key={entry.id} aria-label={label}>
      <h3>{label}：{entry.title} · v{entry.revision}</h3><p>{entry.symbol || '通用'} · 原记录 {new Date(entry.occurredAt * 1000).toLocaleString()}</p>
      <MemoryLifetime value={memoryEntryLifecycle(entry)} /><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{entry.body}</p>
    </section>)}
    <p><strong>适用范围：{review.scope || '全部通用范围'}</strong>。通用旧规则在其他交易对仍适用。任一版本变化后需重新审阅；关闭此窗口不保存。</p>
    <Field label="替代理由"><textarea required maxLength={1000} rows={3} value={reason} disabled={frozen} onChange={event => { setReason(event.target.value); setChecked(false); }} /></Field>
    <label><input type="checkbox" checked={checked} disabled={frozen} onChange={event => setChecked(event.target.checked)} />我已核对两条完整正文，同意在上述范围采用指定版本；这不证明入场条件已满足，也不解除结构化政策限制</label>
    {error && <p className="negative" role="alert">{error}</p>}
    <div className="deep-actions"><button className="button primary" disabled={busy || !checked || !reason.trim()}>{busy && <Spinner />}{submitted.current ? '重试原替代决定并核对' : '确认保存替代决定'}</button><button type="button" className="button" disabled={busy || Boolean(submitted.current)} onClick={close}>取消 · 不保存决定</button></div>
  </form></Modal>;
}
