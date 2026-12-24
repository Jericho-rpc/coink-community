
import { watchRecovery } from '../../packages/ai-research/recovery-polling';
import {getLanguage,useText} from '../language';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Plus, Play, Pause, Trash2, FileText, FlaskConical, Check, Pencil, Download, RefreshCw, ArrowRight } from 'lucide-react';
import { api, send, date, money, download, SYMBOLS, ApiError } from '../api';
import {marketTimeZoneLabel} from '../../shared/market-time';
import { Empty, Field, Modal, Spinner, Stat } from './UI';
import type { PersonalStrategy, StrategyEvent, StrategyRule, StrategySpec } from '../../shared/runtime';
import { STRATEGY_TEMPLATES, type StrategyTemplate } from '../../shared/strategy-templates';
import { STRATEGY_TEXT_CHARS, STRATEGY_ATTACHMENT_BYTES, STRATEGY_SOURCE_COUNT, STRATEGY_RULE_COUNT, strategyAttachmentSchema, strategyCreationSchema, type PendingStrategyCreation } from '../../shared/strategy-material';
import { scopedStorageKey } from '../storage';
import { readStrategyCreation, readStrategyRecovery, reserveStrategyCreation, clearStrategyCreation, clearDamagedStrategyCreation } from '../strategy-recovery';
import { readStrategyList, readStrategyEvents, readStrategyCreated, readStrategyCreationStatus, readStrategyMutation, readStrategyExport, readStrategyDeleted } from '../strategy-responses';
import './DeepWorkspace.css';
import StrategySignalEvidence from './StrategySignalEvidence';
import StrategySimulationHistory from './StrategySimulationHistory';
import {StrategyMaterialAudit,StrategyCapabilities,StrategyReviewEditor,type StrategyReviewInput} from './StrategyMaterialReview';
import {strategyReviewIssues,strategyReviewMatches} from '../../shared/strategy-review';

const version = (strategy: PersonalStrategy) => strategy.version ?? strategy.revision;
const englishRules:Record<StrategyRule['type'],string>={
  price_above_ma:'Close above MA',price_below_ma:'Close below MA',cross_above_ma:'Close crosses above MA',cross_below_ma:'Close crosses below MA',
  ma_above_ma:'MA 1 above MA 2',ma_below_ma:'MA 1 below MA 2',ma_cross_above_ma:'MA 1 crosses above MA 2',ma_cross_below_ma:'MA 1 crosses below MA 2',
  rsi_above:'RSI above',rsi_below:'RSI below',breakout_high:'Close above prior high',breakdown_low:'Close below prior low',volume_expansion:'Volume expansion',
};
import {templateCopy} from './strategy-copy';
import BrowserBacktest from './BrowserBacktest';
const labels: Record<StrategyRule['type'], string> = { price_above_ma: '收盘高于均线', price_below_ma: '收盘低于均线', cross_above_ma: '收盘上穿均线', cross_below_ma: '收盘下穿均线', ma_above_ma: '均线1高于均线2', ma_below_ma: '均线1低于均线2', ma_cross_above_ma: '均线1上穿均线2', ma_cross_below_ma: '均线1下穿均线2', rsi_above: 'RSI 高于', rsi_below: 'RSI 低于', breakout_high: '突破前期高点', breakdown_low: '跌破前期低点', volume_expansion: '成交量放大' };
export function describeRule(rule:StrategyRule){
  const en=getLanguage()==='en';
  if(en){
    if('leftPeriod' in rule)return englishRules[rule.type].replace('MA 1',`${rule.leftAverage.toUpperCase()}(${rule.leftPeriod})`).replace('MA 2',`${rule.rightAverage.toUpperCase()}(${rule.rightPeriod})`);
    if('average' in rule)return englishRules[rule.type].replace('MA',`${rule.average.toUpperCase()}(${rule.period})`);
    if('value' in rule)return `RSI(${rule.period}) ${rule.type==='rsi_above'?'>':'<'} ${rule.value}`;
    if('lookback' in rule)return `${englishRules[rule.type]} · ${rule.lookback} bars`;
    return `Volume ${rule.comparison==='gt'?'>':'≥'} ${rule.multiplier} × prior ${rule.period}-bar average`;
  }
  return `${labels[rule.type]} ${'leftPeriod' in rule ? `${rule.leftAverage.toUpperCase()}(${rule.leftPeriod}) / ${rule.rightAverage.toUpperCase()}(${rule.rightPeriod})` : 'average' in rule ? `${rule.average.toUpperCase()}(${rule.period})` : 'value' in rule ? `(${rule.period}) ${rule.value}` : 'lookback' in rule ? `${rule.lookback} 根` : `${rule.comparison==='gt'?'严格超过':'至少达到'} ${rule.period} 根均量 × ${rule.multiplier}`}`;
}
export default function StrategyStudio({ toast, goBacktest }: { toast: (text: string) => void; goBacktest: () => void }) {
  const t=useText();
  const status={draft:t('草案','Draft'),active:t('监控暂停','Monitoring on hold'),paused:t('已暂停','Paused')};
  const [strategies, setStrategies] = useState<PersonalStrategy[]>([]), [selected, setSelected] = useState(''), [events, setEvents] = useState<StrategyEvent[]>([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [eventError, setEventError] = useState(''), [busy, setBusy] = useState(''), [modal, setModal] = useState(''), [runtime, setRuntime] = useState('');
  const [modalStrategy, setModalStrategy] = useState<PersonalStrategy | null>(null), [listTrusted, setListTrusted] = useState(false), [listLoaded, setListLoaded] = useState(false);
  const [recoveryKey] = useState(() => scopedStorageKey('coink:pending-strategy'));
  const [initialRecovery] = useState(() => { try { return { record: readStrategyRecovery(recoveryKey), error: '' }; } catch { return { record: null, error: '浏览器暂时无法读取策略恢复记录，请恢复存储后重新读取。' }; } });
  const [pendingCreation, setPendingCreation] = useState<PendingStrategyCreation | null>(initialRecovery.record && !('damaged' in initialRecovery.record) ? initialRecovery.record : null);
  const [damagedRecovery, setDamagedRecovery] = useState(initialRecovery.record && 'damaged' in initialRecovery.record ? initialRecovery.record : null), [discardAccepted, setDiscardAccepted] = useState(false);
  const [creationState, setCreationState] = useState(''), [creationNotice, setCreationNotice] = useState(''), [creationPoll, setCreationPoll] = useState(0), [creationChecking, setCreationChecking] = useState(false), [forgetAccepted, setForgetAccepted] = useState(false);
  const [creationStorageNotice, setCreationStorageNotice] = useState(initialRecovery.error);
  const creating = useRef(false), listRequest = useRef<AbortController | null>(null);
  const reloadRecovery = () => {
    try { const record = readStrategyRecovery(recoveryKey); setDamagedRecovery(record && 'damaged' in record ? record : null); setDiscardAccepted(false); if (record && !('damaged' in record)) setPendingCreation(previous => previous ?? record); setCreationStorageNotice(''); }
    catch { setCreationStorageNotice('浏览器暂时无法读取策略恢复记录，请恢复存储后重新读取。'); }
  };
  const openModal = (kind: string) => {
    if (kind === 'create' || kind === 'templates') {
      let pending: PendingStrategyCreation | null;
      try { pending = readStrategyCreation(recoveryKey) ?? pendingCreation; }
      catch { reloadRecovery(); setCreationStorageNotice('策略恢复记录尚未核对，请先重新读取或处理损坏记录。'); return; }
      if (pending) { setPendingCreation(pending); setCreationPoll(x => x + 1); toast('有待确认的策略创建，请先在上方核对结果或恢复原请求'); return; }
    }
    if (!listTrusted && !['create', 'templates'].includes(kind)) { toast('策略列表尚未核对，请先重新读取。'); return; }
    setModalStrategy(current ? structuredClone(current) : null); setModal(kind);
  };
  const closeModal = () => { if (!busy) { setModal(''); setModalStrategy(null); } };
  const acceptStrategy = (strategy: PersonalStrategy) => setStrategies(rows => [strategy, ...rows.filter(row => row.id !== strategy.id)]);
  const current = strategies.find(row => row.id === selected) ?? strategies[0];
  const load = useCallback(async () => {
    listRequest.current?.abort(); const request = new AbortController(); listRequest.current = request;
    try { const result = readStrategyList(await api('/strategies', {signal:request.signal})); if (request.signal.aborted) return; setStrategies(result.strategies); setRuntime('浏览器回测 · 后台监控已暂停'); setListTrusted(true); setListLoaded(true); setError(''); }
    catch (e) { if (!request.signal.aborted) { setError((e as Error).message); setRuntime('监控状态未知'); setListTrusted(false); } }
    finally { if (listRequest.current === request) listRequest.current = null; if (!request.signal.aborted) setLoading(false); }
  }, []);
  const forgetCreation = (requestId: string) => {
    try { clearStrategyCreation(recoveryKey, requestId); }
    catch { setCreationStorageNotice('浏览器未能清除本机恢复记录；原请求仍保留，请恢复存储后重试。'); return; }
    setCreationStorageNotice('');
    setPendingCreation(value => value?.requestId === requestId ? null : value); setForgetAccepted(false); setCreationNotice(''); setCreationState('');
  };
  const acceptCreated = (strategy: PersonalStrategy, requestId: string) => {
    setSelected(strategy.id); acceptStrategy(strategy); forgetCreation(requestId); setModal(''); void load();
  };
  useEffect(() => {
    if (!pendingCreation || creating.current) return;
    setForgetAccepted(false);
    return watchRecovery(async signal => {
      setCreationChecking(true);
      try {
        const raw = await api<unknown>(`/strategies/creation/${pendingCreation.requestId}`, {signal});
        if (signal.aborted) return 'done';
        const result = readStrategyCreationStatus(raw, pendingCreation);
        setCreationState(result.request.status);
        if (result.strategy) { acceptCreated(result.strategy,pendingCreation.requestId); toast('已找回原策略，没有再次理解材料或创建副本'); }
        else setCreationNotice(result.request.error || (result.request.status === 'running' ? '原请求仍在处理中，将继续核对结果。' : result.request.status === 'deleted' ? '原请求创建的策略已删除，没有重新创建。' : '原创建尚无可用结果，请先核对后再决定是否结束恢复。'));
        return result.request.status === 'running' ? 'running' : 'done';
      } catch (error) {
        if (signal.aborted) return 'done';
        const missing = error instanceof ApiError && error.status === 404 && error.data?.code === 'strategy_creation_missing';
        setCreationState(missing ? 'missing' : 'unknown'); setCreationNotice(missing ? '服务端尚无此编号的记录，可以使用原编号继续创建。' : `${(error as Error).message}；原材料与请求编号已保留，请恢复连接后核对。`);
        return missing ? 'done' : 'unknown';
      } finally { if (!signal.aborted) setCreationChecking(false); }
    });
  }, [pendingCreation?.requestId, creationPoll]);
  const submitCreation = async (request: PendingStrategyCreation) => {
    if (creating.current) return;
    let existing: PendingStrategyCreation | null;
    try { existing = readStrategyCreation(recoveryKey); } catch { reloadRecovery(); throw new Error('策略恢复记录无法读取，尚未发送创建请求。材料已留在表单，请先恢复存储或核对损坏记录。'); }
    if (existing && existing.requestId !== request.requestId) { setPendingCreation(existing); throw new Error('另一个页面有待确认的策略创建。当前材料仍在表单，请导出后核对原请求。'); }
    creating.current = true; setBusy('create'); setPendingCreation(request); setCreationState(''); setCreationNotice('');
    try {
      try { await reserveStrategyCreation(recoveryKey,request); setCreationStorageNotice(''); }
      catch { setModal(''); setCreationStorageNotice('浏览器无法保存策略恢复记录，尚未发送创建请求。原材料已保留在当前页面，请保持页面打开，恢复存储后继续原创建。'); return; }
      const result = readStrategyCreated(await send(`/strategies/${request.kind === 'material' ? 'prepare' : 'from-template'}`,{...request.input,requestId:request.requestId}),request);
      acceptCreated(result.strategy,request.requestId); toast(result.replayed ? t('已找回原策略，没有重复创建','Original strategy recovered. No duplicate created.') : t('策略草案已保存，请审阅规则','Draft saved. Review the rules.'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) { forgetCreation(request.requestId); throw error; }
      setModal(''); setCreationPoll(x => x + 1); toast(`${(error as Error).message}；已保留原创建请求，可核对结果`);
    } finally { creating.current = false; setBusy(''); setCreationPoll(x=>x+1); }
  };
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden && navigator.onLine !== false && !listRequest.current) void load();
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      listRequest.current?.abort();
      listRequest.current = null;
    };
  }, [load]);
  useEffect(() => { let alive = true; setEvents([]); setEventError(''); if (current) void api(`/strategies/${current.id}/events`).then(value=>readStrategyEvents(value,current.id)).then(result => { if (alive) setEvents(result.events); }).catch(e => { if (alive) setEventError((e as Error).message); }); return () => { alive = false; }; }, [current?.id, current?.version, current?.revision, current?.lastCheckAt, current?.updatedAt]);
  const run = async (action: string, body: Record<string, unknown> = {}, target = current) => {
    if (!target || busy || !listTrusted) return;
    setBusy(action);
    try {
      const result = readStrategyMutation(await send(`/strategies/${target.id}/${action}`, { ...body, expectedVersion: version(target) }),target,action,body);
      acceptStrategy(result.strategy); await load();
      toast(({ simulate: '历史模拟已完成', confirm: '已确认策略，开始监控', check: '已完成一次检查', pause: '策略已暂停', resume: '已恢复并重建监测基线', understand: '已重新生成规则草案' } as Record<string, string>)[action] ?? '操作完成');
      setModal(''); setModalStrategy(null);
    } catch (e) { toast((e as Error).message); await load(); }
    finally { setBusy(''); }
  };
  const exportStrategy = async () => {
    if (!current || busy) return; setBusy('export');
    try { const data = readStrategyExport(await api(`/strategies/${current.id}/export`),current.id); download(`Coink-${data.strategy.name}-strategy.json`, JSON.stringify(data, null, 2), 'application/json'); }
    catch (e) { toast((e as Error).message); } finally { setBusy(''); }
  };
  return <div className="management-page deep-page">
    <div className="page-heading"><div><h1>{t('个人策略','Strategies')}</h1></div><div className="deep-actions"><button className="button" disabled={!!busy} onClick={()=>void load()}><RefreshCw size={14}/>{t('刷新策略','Refresh')}</button><button className="button" disabled={!!busy||!!damagedRecovery||!!creationStorageNotice} onClick={() => openModal('templates')}><FileText size={14} />{t('内置模板','Templates')} ({STRATEGY_TEMPLATES.length})</button><button className="button primary" disabled={!!busy||!!damagedRecovery||!!creationStorageNotice} onClick={() => openModal('create')}><Plus size={15} />{t('新建个人策略','New strategy')}</button></div></div>
    <div className="deep-flow"><span>{runtime&&t(runtime,listTrusted?'Browser backtests · Background monitoring paused':'Monitoring status unavailable')}</span></div>
    {error && <div className="error-banner" role="alert">{error}<button onClick={load}>{t('重试','Retry')}</button></div>}
    {pendingCreation && <section className="deep-callout" aria-label={t("待确认策略创建","Pending strategy")}><b>{t("待确认策略：","Pending strategy: ")}{pendingCreation.input.name || '模板策略'}</b><p>{creationNotice || '正在核对原创建请求…'}</p><p>{pendingCreation.kind === 'material' ? `${pendingCreation.input.attachments?.length ?? 0} 份附件 · ${pendingCreation.input.urls?.length ?? 0} 个网页来源${pendingCreation.input.useModel ? ' · 使用模型起草' : ' · 本地解析'}` : t('内置模板',"Template")} · {pendingCreation.input.symbol} · {pendingCreation.input.interval}</p><div className="deep-actions"><button className="button small" disabled={!!busy || creationChecking} onClick={() => setCreationPoll(x => x + 1)}>{t("核对创建结果","Check creation")}</button><button className="button small" disabled={!!busy || creationChecking || creationState === 'running' || ['failed','interrupted','deleted'].includes(creationState)} onClick={() => void submitCreation(pendingCreation)}>{busy === 'create' && <Spinner />}{t("继续原创建","Resume creation")}</button><button className="button small" onClick={() => download('Coink-pending-strategy.json',JSON.stringify({product:'Coink',...pendingCreation},null,2),'application/json')}><Download size={13} />{t("导出原材料","Export sources")}</button></div>{['missing','failed','interrupted','deleted'].includes(creationState) && <><label className="deep-checkbox"><input type="checkbox" checked={forgetAccepted} onChange={e => setForgetAccepted(e.target.checked)} />{t("我已核对策略列表和模型用量，结束本机恢复记录；之后重新创建可能再次使用模型。","I checked the strategy list and usage. End recovery. A new request may call the model again.")}</label><button className="button small" disabled={!!busy || creationChecking || !forgetAccepted} onClick={() => forgetCreation(pendingCreation.requestId)}>{t("结束本机恢复","End recovery")}</button></>}</section>}
    {creationStorageNotice && <section className="deep-callout warning-text" role="alert"><p>{creationStorageNotice}</p><button className="button small" disabled={!!busy} onClick={reloadRecovery}>{t("重新读取策略恢复记录","Reload recovery records")}</button></section>}
    {damagedRecovery && <section className="deep-callout warning-text" role="alert"><b>{t("策略创建恢复记录已损坏","Damaged strategy record")}</b><p>{t("无法恢复完整材料，请先核对策略列表和模型用量。保留的原文可导出；清理只移除本机副本。","Check your strategies and usage. Export available text before removing the local copy.")}</p><button className="button small" onClick={()=>download('Coink-damaged-strategy-recovery.txt',damagedRecovery.raw,'text/plain;charset=utf-8')}>{t("导出损坏的策略记录","Export damaged record")}</button><label className="deep-checkbox"><input type="checkbox" checked={discardAccepted} onChange={event=>setDiscardAccepted(event.target.checked)}/>{t("我已核对原结果，清理后重新创建可能再次使用模型。","I checked the result. Creating again may call the model.")}</label><button className="button small" disabled={!!busy||!discardAccepted} onClick={()=>{try{clearDamagedStrategyCreation(recoveryKey,damagedRecovery.raw);setDamagedRecovery(null);setDiscardAccepted(false);setCreationStorageNotice('')}catch{setCreationStorageNotice('损坏的策略记录已变化或无法清理，请重新读取后核对。')}}}>{t("清理损坏的策略记录","Clear damaged record")}</button></section>}
    {!loading&&!listTrusted&&<p className="warning-text" role="status">{listLoaded?t('策略读取失败，以下保留上次列表。重新读取成功前暂停策略修改和监控操作。',"Showing the last available list. Refresh to make changes."):t('策略尚未读取成功，请点击上方重试。',"Strategy unavailable. Try again.")}</p>}
    {loading ? <div className="deep-loading"><Spinner />{t('加载策略工作室','Loading strategies…')}</div> : !current ? listTrusted&&<Empty title={t('把你的交易方法变成策略','No strategies yet')} description={t('支持文字、公开网页链接和文本附件。先保留来源，再逐条审阅规则。','Import text, public links or text files to review your rules.')} action={<button className="button primary" onClick={() => openModal('create')}>{t('导入第一份策略资料','Import source material')}</button>} /> : <div className="deep-split">
      <aside className="deep-list">{strategies.map(row => <button key={row.id} className={row.id === current.id ? 'selected' : ''} onClick={() => setSelected(row.id)}><div><b>{row.name}</b><span className={'status ' + (row.status === 'active' ? 'active' : 'cancelled')}>{status[row.status]}</span></div><small>{row.symbol} · {row.interval} · v{row.revision}</small><p>{row.spec.entryRules.map(describeRule).join(' + ') || t('等待规则审阅','Awaiting review')}</p><small>{date(row.updatedAt)} {marketTimeZoneLabel}</small></button>)}</aside>
      <section className="deep-detail"><div className="deep-detail-heading"><div><h2>{current.name}</h2><p>{current.symbol} · {current.interval} {t("· 版本","· Version ")} {current.revision} · {current.spec.provenance === 'model' ? t('模型起草',"Model draft") : current.spec.provenance === 'manual' ? t('手动审阅',"Manual review") : t('本地规则解析',"Local parsing")}</p></div><div className="deep-actions"><button className="button small" disabled={!!busy} onClick={exportStrategy}><Download size={13} />{t('导出完整策略','Export strategy')}</button><button disabled={!!busy||!listTrusted} className="icon-btn" title={t('删除个人策略','Delete strategy')} onClick={() => openModal('delete')}><Trash2 size={15} /></button><button className="button small" disabled={!!busy||!listTrusted} onClick={() => openModal('edit')}><Pencil size={13} />{t('编辑规则','Edit rules')}</button></div></div>
        {current.modelWarning && <div className="deep-callout warning-text">{current.modelWarning}</div>}
        <div className="deep-rule-grid"><div><h3>{t('入场 · 全部满足','Entry · all conditions')}</h3>{current.spec.entryRules.map((rule, i) => <p key={i}><Check size={13} />{describeRule(rule)}</p>)}</div><div><h3>{t('离场 · 任一满足','Exit · any condition')}</h3>{current.spec.exitRules.map((rule, i) => <p key={i}>{describeRule(rule)}</p>)}<p>{t("止损","Stop loss ")} {current.spec.stopLossPercent}{t("% · 止盈","% · Take profit ")} {current.spec.takeProfitPercent}%</p><p>{t("最长持仓","Maximum holding period ")} {current.spec.maxHoldBars} {t("根 K 线"," candles")}</p></div></div>
        {current.spec.questions.length > 0 && <div className="deep-callout warning-text"><b>{t("仍需你审阅的问题","Review required")}</b>{current.spec.questions.map((question, i) => <p key={i}>{question}</p>)}<small>{t("请先在“编辑规则”中补全条件。","Resolve these items in Edit rules first.")}</small></div>}
        {listTrusted&&<section className="deep-section"><h3>{t('浏览器回测','Browser backtest')}</h3><BrowserBacktest key={current.id+':'+current.revision} strategy={current}/></section>}
        <StrategyMaterialAudit strategy={current}/><details className="deep-section"><summary><FileText size={14} />{t("原始资料与来源（","Source material (")}{current.sources.length}{t("）",")")}</summary>{current.sources.map(source => <article className="deep-source" key={source.id}><b>{source.name}</b><span>{source.status === 'error' ? t('读取失败',"Failed") : source.warning ? t('部分读取',"Partly loaded") : t('已读取',"Loaded")}</span>{source.url && <a href={source.url} target="_blank" rel="noreferrer">{t('查看原文 ↗','Read original ↗')}</a>}{source.warning && <p className="warning-text">{source.warning}</p>}<pre>{source.text || t('未取得正文','No text available')}</pre></article>)}<button className="button small" disabled={!!busy||!listTrusted} onClick={() => run('understand')}><RefreshCw size={13} />{t('重新理解材料','Reprocess sources')}</button></details>
        <section className="deep-section"><div className="deep-section-heading"><h3>{t('历史模拟','Backtest')}</h3></div>{current.simulation ? <><div className="stats-grid"><Stat label={t('模拟收益','Return')} value={`${money(current.simulation.returnPercent)}%`} positive={current.simulation.returnPercent >= 0} /><Stat label={t('最大回撤','Max drawdown')} value={`${money(current.simulation.maxDrawdownPercent)}%`} /><Stat label={t('成交笔数','Trades')} value={current.simulation.tradeCount} /><Stat label={t('样本胜率','Win rate')} value={`${money(current.simulation.winRate)}%`} /></div><p className={current.simulation.isDemo ? 'warning-text' : 'muted'}>{current.simulation.isDemo ? t('演示行情 · 仅验证流程',"Demo · Workflow check only") : current.simulation.source} · {current.simulation.candleCount} {t("根 ·"," bars ·")} {date(current.simulation.period.from)} — {date(current.simulation.period.to)}</p><details className="deep-assumptions"><summary>{t("成交明细与模拟假设","Fills and simulation assumptions")}</summary>{current.simulation.assumptions.map((text, i) => <p key={i}>{text}</p>)}<div className="table-wrap"><table><thead><tr><th>{t("入场","Entry")}</th><th>{t("离场","Exit")}</th><th>{t("原因","Reason")}</th><th>{t("净收益","Net return")}</th></tr></thead><tbody>{current.simulation.trades.map((row, i) => <tr key={i}><td>{date(row.entryTime)}<small>{money(row.entry)}</small></td><td>{date(row.exitTime)}<small>{money(row.exit)}</small></td><td>{row.reason}</td><td className={row.netReturnPercent >= 0 ? 'positive' : 'negative'}>{money(row.netReturnPercent)}%</td></tr>)}</tbody></table></div></details><button className="link-button" onClick={() => download(`Coink-${current.name}-simulation.json`, JSON.stringify(current.simulation, null, 2), 'application/json')}><Download size={13} />{t("导出模拟记录","Export simulation")}</button></> : <p className="muted">{t("暂无历史模拟记录","No simulation history")}</p>}</section>
        <div className="deep-actions deep-lifecycle">{current.status==='active'&&<button className="button" disabled={!!busy||!listTrusted} onClick={()=>run('pause')}>{t("停用监控","Stop monitoring")}</button>}<small className="muted">{t("最近检查","Last check")} {date(current.lastCheckAt)}{current.lastError && <span className="negative"> · {current.lastError}</span>}</small></div>
        <details className="deep-section"><summary>{t("最近策略事件与运行记录（","Recent strategy events and runs (")}{events.length}{t("）",")")}</summary>{eventError && <p className="negative" role="alert">{eventError}</p>}<p className="muted">{t("此处展示最近 100 条，完整策略导出包含全部已保留事件。历史模拟标注生成时规则版本；新信号可展开冻结规则、市场身份和计算样本。","Latest 100. The export includes all retained entries.")}</p><div className="deep-timeline">{events.map(event => <div key={event.id}><time>{date(event.createdAt)}</time>{event.kind === 'simulated' ? <StrategySimulationHistory event={event} currentRevision={current.revision} /> : <span>{event.message}</span>}{event.evidence ? <StrategySignalEvidence event={event} /> : <>{event.checks?.map((check, i) => <small key={i}>{check.matched ? '✓' : '○'} {describeRule(check.rule)} · {check.detail}</small>)}<StrategySignalEvidence event={event} /></>}</div>)}</div></details>
      </section>
    </div>}
    {modal === 'create' && <Modal title={t('新建个人策略','New strategy')} wide onClose={closeModal}><StrategyMaterial onSave={body => submitCreation(strategyCreationSchema.parse({kind:'material',requestId:crypto.randomUUID(),input:body}))} /></Modal>}
    {modal === 'templates' && <Modal title={t('从内置模板创建策略','Choose a template')} wide onClose={closeModal}><TemplatePicker onSave={body => submitCreation(strategyCreationSchema.parse({kind:'template',requestId:crypto.randomUUID(),input:body}))} /></Modal>}
    {modal === 'edit' && modalStrategy && <Modal title={t('审阅可执行规则','Review rules')} wide onClose={closeModal}><SpecEditor strategy={modalStrategy} onSave={async body => { setBusy('save'); try { if(!listTrusted)throw new Error(t('策略列表尚未核对，草稿已保留，请重新读取后再保存。','Draft kept. Reload the strategy list before saving.')); const result = readStrategyMutation(await send(`/strategies/${modalStrategy.id}`, body, 'PATCH'),modalStrategy,'edit',body as Record<string,unknown>); acceptStrategy(result.strategy); await load(); setModal(''); toast(t('规则已更新，需重新模拟及确认','Rules updated. Backtest and confirm again before monitoring.')); } finally { setBusy(''); } }} /></Modal>}
    {modal === 'confirm' && modalStrategy?.simulation && <Modal title={t("确认个人策略监控","Confirm monitoring")} onClose={closeModal}><ConfirmStrategy strategy={modalStrategy} busy={!!busy} onConfirm={acceptDemo => run('confirm', { confirm: true, simulationId: modalStrategy.simulation!.id, acceptDemo }, modalStrategy)} /></Modal>}
    {modal === 'delete' && modalStrategy && <Modal title={t('删除个人策略','Delete strategy')} onClose={closeModal}><div className="deep-form"><p>{t("删除“","Delete “")}{modalStrategy.name}{t("”及其监控配置，关联自动任务将暂停。需要保留的材料请先导出。","” and its configuration. Linked tasks will pause. Export anything you need first.")}</p><button className="button" disabled={!!busy||!listTrusted} onClick={async () => { setBusy('delete'); try { readStrategyDeleted(await send(`/strategies/${modalStrategy.id}`, { expectedVersion: version(modalStrategy) }, 'DELETE')); await load(); setModal(''); setModalStrategy(null); } catch (e) { toast((e as Error).message); await load(); } finally { setBusy(''); } }}>{busy && <Spinner />}{t("确认删除","Delete")}</button></div></Modal>}
  </div>;
}
function TemplatePicker({ onSave }: { onSave: (body: unknown) => Promise<void> }) { const tr=useText();
  const [selected, setSelected] = useState(STRATEGY_TEMPLATES[0].id), [category, setCategory] = useState('全部'), [symbol, setSymbol] = useState('BTCUSDT'), [interval, setInterval] = useState('1h');
  const [name, setName] = useState(()=>templateCopy(STRATEGY_TEMPLATES[0]).name), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const current = STRATEGY_TEMPLATES.find(row => row.id === selected)!;
  const choose = (template: StrategyTemplate) => { setSelected(template.id); setName(templateCopy(template).name); };
  const categories={'全部':'All','趋势':'Trend','突破':'Breakout','均值回归':'Mean reversion'};
  return <form className="deep-form" onSubmit={async e => { e.preventDefault(); if (busy) return; setBusy(true); setError(''); try { await onSave({ templateId: selected, name, symbol, interval }); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }}>
    <div className="deep-callout">{tr("模板提供可编辑的规则与默认参数。创建后保持草案状态，请核对周期、方向及风控设置。","Templates create editable drafts with default values. Review before use.")}</div>
    <Field label={tr("策略类别","Category")}><select disabled={busy} value={category} onChange={e => { const value = e.target.value; setCategory(value); if (value !== '全部' && current.category !== value) choose(STRATEGY_TEMPLATES.find(row => row.category === value)!); }}>{Object.entries(categories).map(([value,label]) => <option key={value} value={value}>{tr(value,label)}</option>)}</select></Field>
    <Field label={tr("内置策略模板","Template")}><select disabled={busy} value={selected} onChange={e => choose(STRATEGY_TEMPLATES.find(row => row.id === e.target.value)!)}>{STRATEGY_TEMPLATES.filter(row => category === '全部' || row.category === category).map(row => <option key={row.id} value={row.id}>{templateCopy(row).name}</option>)}</select></Field>
    <p>{templateCopy(current).description}</p><div className="deep-rule-grid"><div><h3>{tr("入场 · 全部满足","Entry · All")}</h3>{current.spec.entryRules.map((rule, i) => <p key={i}>{describeRule(rule)}</p>)}</div><div><h3>{tr("离场 · 任一满足","Exit · Any")}</h3>{current.spec.exitRules.map((rule, i) => <p key={i}>{describeRule(rule)}</p>)}<p>{tr("止损","Stop loss ")} {current.spec.stopLossPercent}{tr("% · 止盈","% · Take profit ")} {current.spec.takeProfitPercent}%</p><p>{tr("最长持仓","Maximum holding period ")} {current.spec.maxHoldBars} {tr("根"," bars")}</p></div></div>
    <Field label={tr("策略名称","Strategy name")}><input disabled={busy} required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></Field><div className="form-row"><Field label={tr("模板交易对","Market")}><select disabled={busy} value={symbol} onChange={e => setSymbol(e.target.value)}>{SYMBOLS.map(value => <option key={value}>{value}</option>)}</select></Field><Field label={tr("模板周期","Interval")}><select disabled={busy} value={interval} onChange={e => setInterval(e.target.value)}>{['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'].map(value => <option key={value}>{value}</option>)}</select></Field></div>
    {current.spec.direction === 'short' && <p className="warning-text">{tr("做空仅表示合成研究敞口，不会在现货账户卖空或下单。","Short exposure is simulated. No short sale or exchange order is placed.")}</p>}
    {error && <p className="negative" role="alert">{error}</p>}
    <div className="deep-actions"><button type="button" className="button" disabled={busy} onClick={()=>download('Coink-template-draft.json',JSON.stringify({templateId:selected,name,symbol,interval},null,2),'application/json')}>{tr("导出模板草稿","Export draft")}</button>
    <button className="button primary" disabled={busy}>{busy ? <Spinner /> : <Plus size={14} />}{tr("创建并审阅草案","Create and review")}</button></div>
  </form>;
}
function StrategyMaterial({ onSave }: { onSave: (body: unknown) => Promise<void> }) { const tr=useText();
  const [name, setName] = useState(''), [symbol, setSymbol] = useState('BTCUSDT'), [interval, setInterval] = useState('1h'), [text, setText] = useState(''), [urls, setUrls] = useState(''), [attachments, setAttachments] = useState<{ name: string; text: string }[]>([]), [useModel, setUseModel] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [reading, setReading] = useState(false), [attachmentError, setAttachmentError] = useState('');
  const mounted = useRef(true), generation = useRef(0), pending = useRef(false), submitting = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; }; }, []);
  const clearAttachments = () => { generation.current++; pending.current = false; setReading(false); setAttachments([]); setAttachmentError(''); };
  const chooseAttachments = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...e.target.files ?? []]; e.target.value = '';
    if (!files.length || submitting.current) return;
    clearAttachments(); setError('');
    if (files.length > STRATEGY_SOURCE_COUNT) { setAttachmentError('每份策略最多3份文本附件'); return; }
    if (files.some(file => !/\.(txt|md|csv|json)$/i.test(file.name))) { setAttachmentError('仅支持 TXT、Markdown、CSV、JSON 文本附件'); return; }
    if (files.some(file => file.name.length > 200)) { setAttachmentError('附件名称最多200个字符'); return; }
    if (files.some(file => !file.size)) { setAttachmentError('附件为空，请重新选择'); return; }
    if (files.some(file => file.size > STRATEGY_ATTACHMENT_BYTES)) { setAttachmentError('单份文本附件最多 60 KB（UTF-8）'); return; }
    const owner = generation.current, valid = () => mounted.current && generation.current === owner;
    pending.current = true; setReading(true);
    try {
      const values = await Promise.all(files.map(async file => {
        const bytes = await file.arrayBuffer();
        let content: string;
        try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
        catch { throw new Error(`“${file.name}”不是有效的 UTF-8 文本，请转换编码后重试`); }
        const parsed = strategyAttachmentSchema.safeParse({ name: file.name, text: content });
        if (!parsed.success) throw new Error(`“${file.name}”：${parsed.error.issues[0]?.message || '附件内容无效'}`);
        return parsed.data;
      }));
      if (valid()) setAttachments(values);
    } catch (error) { if (valid()) setAttachmentError(error instanceof Error ? error.message : '附件读取失败，请重新选择'); }
    finally { if (valid()) { pending.current = false; setReading(false); } }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (submitting.current || pending.current || attachmentError) return;
    setError('');
    const sourceUrls = [...new Set(urls.split(/\r?\n/).map(x => x.trim()).filter(Boolean))];
    if (sourceUrls.length > STRATEGY_SOURCE_COUNT) { setError('每份策略最多3个公开网页链接'); return; }
    if (!text.trim() && !sourceUrls.length && !attachments.length) { setError('请提供策略文字、公开网页或文本附件'); return; }
    submitting.current = true; setBusy(true);
    try { await onSave({ name, symbol, interval, text, urls: sourceUrls, attachments, useModel }); }
    catch (e) { if (mounted.current) setError((e as Error).message); }
    finally { submitting.current = false; if (mounted.current) setBusy(false); }
  };
  return <form className="deep-form" onSubmit={submit}>
    <fieldset className="deep-form-fields" disabled={busy}>
      <Field label={tr("策略名称","Strategy name")}><input required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></Field>
      <div className="form-row"><Field label={tr("交易对","Market")}><select value={symbol} onChange={e => setSymbol(e.target.value)}>{SYMBOLS.map(value => <option key={value}>{value}</option>)}</select></Field><Field label={tr("周期","Interval")}><select value={interval} onChange={e => setInterval(e.target.value)}>{['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'].map(value => <option key={value}>{value}</option>)}</select></Field></div>
      <StrategyCapabilities/><Field label={tr("策略文字材料","Strategy text")} hint={tr("明确方向、入场、离场、止损止盈；最多60000字符。","Direction, entry, exit and risk levels · Up to 60,000 characters")}><textarea rows={7} maxLength={STRATEGY_TEXT_CHARS} value={text} onChange={e => setText(e.target.value)} placeholder={tr("做多，价格上穿EMA20入场，RSI高于70离场；止损2%，止盈4%，最长持仓48根。","Long at an EMA20 cross, exit when RSI exceeds 70…")} /></Field>
      <Field label={tr("公开网页链接","Public URLs")} hint={tr("每行一个公开地址，最多3个；读取失败或正文超出60000字符会保留提示，须审阅后再启用。","One per line, up to three. Check the extracted text before continuing.")}><textarea rows={2} value={urls} onChange={e => setUrls(e.target.value)} placeholder="https://…" /></Field>
      <Field label={tr("文本附件","Text files")} hint={tr("最多3份，每份不超过60 KB；使用UTF-8编码。重新选择会替换全部附件。","Up to 3 UTF-8 files, 60 KB each.")}><input type="file" multiple accept=".txt,.md,.csv,.json" onChange={chooseAttachments} /></Field>
      {reading && <p role="status"><Spinner />{tr("正在读取附件…","Reading files…")}</p>}
      {attachments.map((file, i) => <small key={i}>{file.name}</small>)}
      {(reading || attachments.length > 0 || attachmentError) && <button type="button" className="link-button" onClick={clearAttachments}>{tr("清除附件","Clear files")}</button>}
      {attachmentError && <p className="negative" role="alert">{attachmentError}</p>}
      <label className="deep-checkbox"><input type="checkbox" checked={useModel} onChange={e => setUseModel(e.target.checked)} />{tr("使用已配置的模型起草规则（会向该模型发送全部已读取材料）","Draft with the configured model. All loaded material will be sent to that model.")}</label>
    </fieldset>
    {error && <p className="negative" role="alert">{error}</p>}
    <div className="deep-actions"><button type="button" className="button" disabled={busy||reading} onClick={()=>download('Coink-strategy-material-draft.json',JSON.stringify({name,symbol,interval,text,urls,attachments,useModel},null,2),'application/json')}>{tr("导出材料草稿","Export sources")}</button>
    <button className="button primary" disabled={busy || reading || !!attachmentError || (!text.trim() && !urls.trim() && !attachments.length)}>{busy ? <Spinner /> : <FileText size={14} />}{tr("生成策略草案","Create draft")}</button></div>
  </form>;
}
function RuleEditor({ rules, onChange }: { rules: StrategyRule[]; onChange: (rules: StrategyRule[]) => void }) { const tr=useText();
  const change = (i: number, patch: Record<string, unknown>) => onChange(rules.map((rule, at) => at === i ? { ...rule, ...patch } as StrategyRule : rule));
  const newRule = (type: string): StrategyRule => type.startsWith('ma_') ? { type: type as 'ma_cross_above_ma', leftAverage: 'ema', leftPeriod: 20, rightAverage: 'ema', rightPeriod: 50 } : type.includes('_ma') ? { type: type as 'price_above_ma', average: 'ema', period: 20 } : type.startsWith('rsi_') ? { type: type as 'rsi_above', period: 14, value: 70 } : type === 'volume_expansion' ? { type, period: 20, multiplier: 2 } : { type: type as 'breakout_high', lookback: 20 };
  return <div className="deep-rules-editor">{rules.map((rule, i) => <div className="deep-rule-row" key={i}>
    <select aria-label={tr(`规则 ${i + 1} 类型`,`Rule ${i+1} type`)} value={rule.type} onChange={e => onChange(rules.map((row, at) => at === i ? newRule(e.target.value) : row))}>{Object.entries(getLanguage()==='en'?englishRules:labels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select>
    {'leftPeriod' in rule && (['left', 'right'] as const).map((side, n) => <span className="deep-ma-input" key={side}>{tr("均线 ","MA ")}{n + 1}
      <select aria-label={tr(`规则 ${i + 1} 均线${n + 1}类型`,`Rule ${i+1} MA ${n+1} type`)} value={rule[`${side}Average`]} onChange={e => change(i, { [`${side}Average`]: e.target.value })}><option value="ema">EMA</option><option value="sma">SMA</option></select>
      <input aria-label={tr(`规则 ${i + 1} 均线${n + 1}周期`,`Rule ${i+1} MA ${n+1} period`)} type="number" min={2} max={500} value={rule[`${side}Period`]} onChange={e => change(i, { [`${side}Period`]: +e.target.value })}/>
    </span>)}
    {'period' in rule && <input aria-label={tr(`规则 ${i + 1} 指标周期`,`Rule ${i+1} period`)} type="number" min={2} max={500} value={rule.period} onChange={e => change(i, { period: +e.target.value })} />}
    {'average' in rule && <select aria-label={tr("均线类型","MA type")} value={rule.average} onChange={e => change(i, { average: e.target.value })}><option value="ema">EMA</option><option value="sma">SMA</option></select>}
    {'value' in rule && <input aria-label={tr("RSI阈值","RSI threshold")} type="number" min={0} max={100} value={rule.value} onChange={e => change(i, { value: +e.target.value })} />}
    {'lookback' in rule && <input aria-label={tr("回看根数","Lookback")} type="number" min={2} max={500} value={rule.lookback} onChange={e => change(i, { lookback: +e.target.value })} />}
    {'multiplier' in rule && <select aria-label={tr(`规则 ${i + 1} 成交量比较`,`Rule ${i+1} volume comparison`)} value={rule.comparison??'gte'} onChange={e=>change(i,{comparison:e.target.value})}><option value="gte">{tr("至少达到阈值","At least")}</option><option value="gt">{tr("严格超过阈值","Greater than")}</option></select>}{'multiplier' in rule && <input aria-label={tr("量能倍数","Volume multiple")} type="number" min={1} max={100} step={0.1} value={rule.multiplier} onChange={e => change(i, { multiplier: +e.target.value })} />}
    <button type="button" title={tr("删除规则","Delete rule")} onClick={() => onChange(rules.filter((_, at) => at !== i))}><Trash2 size={13} /></button>
  </div>)}<button type="button" className="link-button" disabled={rules.length >= STRATEGY_RULE_COUNT} onClick={() => { if (rules.length < STRATEGY_RULE_COUNT) onChange([...rules, newRule('price_above_ma')]); }}><Plus size={13} />{tr("添加条件（","Add condition (")}{rules.length}/{STRATEGY_RULE_COUNT}{tr("）",")")}</button></div>;
}
function SpecEditor({ strategy, onSave }: { strategy: PersonalStrategy; onSave: (body: unknown) => Promise<void> }) { const tr=useText();
  const [name, setName] = useState(strategy.name), [spec, setSpec] = useState<StrategySpec>(structuredClone(strategy.spec)), [questions, setQuestions] = useState(strategy.spec.questions.join('\n')), [busy, setBusy] = useState(false), [error, setError] = useState(''), [conflict, setConflict] = useState(false);
  const [review,setReview]=useState<StrategyReviewInput|null>(null);
  const reviewRequired=!questions.trim()&&strategyReviewIssues(strategy.sources,spec).length>0&&!strategyReviewMatches({...strategy,spec})&&!review;
  const draft = () => ({ name, expectedVersion: version(strategy), spec: { ...spec, questions: questions.split('\n').map(x => x.trim()).filter(Boolean), provenance: 'manual' as const },...(review?{review}:{}) });
  const submit = async (e: FormEvent) => { e.preventDefault(); if (busy || conflict || reviewRequired) return; setBusy(true); setError(''); try { await onSave({ name, expectedVersion: version(strategy), spec: { ...spec, questions: questions.split('\n').map(x => x.trim()).filter(Boolean), provenance: 'manual' },...(review?{review}:{}) }); } catch (e) { setError((e as Error).message); if (!(e instanceof ApiError) || e.status === 409 && e.data?.code !== 'strategy_material_review_required' || e.status === 404 || e.status >= 500 || e.status === 408) setConflict(true); } finally { setBusy(false); } };
  return <form className="deep-form" onSubmit={submit}><div className="deep-callout">{tr("保存会回到草案状态，并使旧模拟与确认失效。当前审阅规则 v","Saving restores draft status and invalidates earlier simulations and approvals. Reviewing v")}{strategy.revision}</div><fieldset className="deep-form-fields" disabled={busy || conflict}><Field label={tr("策略名称","Strategy name")}><input required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></Field><Field label={tr("方向","Direction")}><select value={spec.direction} onChange={e => setSpec({ ...spec, direction: e.target.value as 'long' | 'short' })}><option value="long">{tr("做多","Long")}</option><option value="short">{tr("做空 · 合成研究敞口","Short · Synthetic")}</option></select></Field><Field label={tr("入场条件 · AND","Entry · AND")}><RuleEditor rules={spec.entryRules} onChange={entryRules => setSpec({ ...spec, entryRules })} /></Field><Field label={tr("离场条件 · OR","Exit · OR")}><RuleEditor rules={spec.exitRules} onChange={exitRules => setSpec({ ...spec, exitRules })} /></Field><div className="form-row"><Field label={tr("止损 %","Stop loss %")}><input type="number" min={0.01} max={50} step={0.01} required value={spec.stopLossPercent} onChange={e => setSpec({ ...spec, stopLossPercent: +e.target.value })} /></Field><Field label={tr("止盈 %","Take profit %")}><input type="number" min={0.01} max={200} step={0.01} required value={spec.takeProfitPercent} onChange={e => setSpec({ ...spec, takeProfitPercent: +e.target.value })} /></Field><Field label={tr("最长持仓根数","Max holding bars")}><input type="number" min={1} max={1000} required value={spec.maxHoldBars} onChange={e => setSpec({ ...spec, maxHoldBars: +e.target.value })} /></Field></div><Field label={tr("规则说明（原文）","Rule description (original)")}><textarea value={spec.description} rows={3} onChange={e => setSpec({ ...spec, description: e.target.value })} /></Field><StrategyReviewEditor strategy={strategy} spec={spec} onChange={setReview} onResolved={()=>setQuestions('')}/><Field label={tr("未解决问题","Open issues")} hint={tr("逐项核对材料与上方规则，解决后移除对应问题；保留的问题会阻止确认监控。","Check sources and rules. Remove each issue only once resolved. Unresolved issues block confirmation.")}><textarea rows={3} value={questions} onChange={e => setQuestions(e.target.value)} /></Field></fieldset>{error && <p className="negative" role="alert">{error}{conflict && tr(' 当前表单已保留。请导出草稿，关闭后重新打开最新策略核对。',' Draft retained. Export it, then reopen the latest strategy.')}</p>}<div className="deep-actions"><button type="button" className="button" disabled={busy} onClick={() => download('Coink-strategy-draft.json', JSON.stringify({ product: 'Coink', strategyId: strategy.id, ...draft() }, null, 2), 'application/json')}><Download size={13} />{tr("导出规则草稿","Export rules")}</button><button className="button primary" disabled={busy || conflict || reviewRequired}>{busy && <Spinner />}{tr("保存已审阅规则","Save reviewed rules")}</button></div></form>;
}
function ConfirmStrategy({ strategy, busy, onConfirm }: { strategy: PersonalStrategy; busy: boolean; onConfirm: (demo: boolean) => void }) { const tr=useText();
  const [accepted, setAccepted] = useState(false);
  return <div className="deep-form"><p>{strategy.name} · v{strategy.revision} · {strategy.symbol} {strategy.interval}</p><p>{tr("确认后仅监控已审阅的规则，结果进入工作区消息中心。服务运行且真实行情健康时检查，恢复先建基线。","Only reviewed rules are monitored. Results go to the inbox.")}</p>{strategy.simulation?.isDemo && <p className="warning-text">{tr("本次模拟使用演示行情，只证明流程能运行。","This simulation uses demo quotes and only tests the workflow.")}</p>}<label className="deep-checkbox"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} />{tr("我已核对规则、模拟假设及数据来源","I reviewed rules, assumptions and data sources")}{strategy.simulation?.isDemo ? tr('，接受演示模拟的限制',", accepting demo limitations") : ''}</label><button className="button primary" disabled={!accepted || busy} onClick={() => onConfirm(!!strategy.simulation?.isDemo)}>{busy && <Spinner />}{tr("确认并开始监控","Confirm monitoring")}</button></div>;
}
