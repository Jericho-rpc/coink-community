
import {useText} from '../language';
import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, ArrowUpRight, Sparkles } from 'lucide-react';
import { api, date, download, money } from '../api';
import { Empty, Modal, Spinner, Stat } from './UI';
import './DeepWorkspace.css';
import './ResearchReports.css';
import ResearchLibrary, { type PublicResearchReport } from './ResearchLibrary';
import {useResearchGeneration} from './useResearchGeneration';
import { readResearchPreview, type ResearchPreview, type ResearchPreviewKind, type ReviewPreview, type NewsPreview } from '../research-preview';
import type { ResearchRecoveryRequest } from '../research-recovery';
import NewsSourceStatus from './NewsSourceStatus';
import NewsItemProvenance from './NewsItemProvenance';
import { sortNewsItems } from '../../shared/news';
import ReportMemoryOptions from './ReportMemoryOptions';
import { publicReportMemory, type ReportMemoryOptions as ReportMemorySelection } from '../../shared/report-memory';
import TimeframeComparison from './TimeframeComparison';
import MarketPicker from './MarketPicker';
import './MarketPicker.css';

const tabs = [{ id: 'multi-timeframe', label: '多周期研究' }, { id: 'review', label: '阶段复盘' }, { id: 'news-signals', label: '资讯线索' }, { id: 'history', label: '报告库' }] as const;
function ReviewReport({ data }: { data: ReviewPreview }) { const tr=useText(); return <><div className="stats-grid"><Stat label={tr("复盘笔数","Trades reviewed")} value={data.trades} /><Stat label={tr("净盈亏 (USDT)","Net P&L (USDT)")} value={money(data.netPnl)} positive={data.netPnl >= 0} /><Stat label={tr("样本胜率","Sample win rate")} value={data.winRate === null ? '无样本' : money(data.winRate) + '%'} /><Stat label={tr("已计总费用","Total fees")} value={money(data.fees)} /></div><div className="deep-callout"><p>{data.notice}</p><small>{date(data.from)} — {date(data.to)}</small></div><section className="deep-card deep-report-content"><h3>{tr("纪律观察","Discipline")}</h3>{data.discipline.map(row => <p key={row.label}><b>{row.label}</b> · {row.status === 'within' ? tr('范围内',"Within limits") : row.status === 'exceeded' ? tr('超过上限',"Limit exceeded") : tr('资料不足',"Insufficient data")}<br />{row.detail}</p>)}<h3>{tr("按交易对汇总","By market")}</h3>{!data.groups.length ? <Empty title={tr("这段时间还没有复盘记录","No trades in this period")} description={tr("在交易复盘中录入成交与费用后，这里会自动汇总。","Log fills and fees in the journal to see totals.")} /> : <div className="table-wrap"><table><thead><tr><th>{tr("交易对","Market")}</th><th>{tr("笔数","Trades")}</th><th>{tr("净盈亏","Net P&L")}</th></tr></thead><tbody>{data.groups.map(row => <tr key={row.symbol}><td>{row.symbol}</td><td>{row.trades}</td><td className={row.pnl >= 0 ? 'positive' : 'negative'}>{money(row.pnl)}</td></tr>)}</tbody></table></div>}</section></>; }
function NewsReport({ data }: { data: NewsPreview }) { const tr=useText(); return <><div className="deep-callout"><p>{data.notice}</p><small>{tr("范围：CoinDesk、Cointelegraph 两家公开 RSS；原始资讯未翻译，未读取链接全文。检查于","Public RSS from CoinDesk and Cointelegraph. Articles are not translated and only the supplied feed text is used.")} {date(data.updatedAt)} {tr("· 各来源实际采集时间见下方。报告优先选取已知日期条目、最多25条，未来日期不纳入；生成时重新取样，以保存的依据为准。"," · Retrieval times appear below. Reports prefer dated items, up to 25. Future items are excluded.")}</small></div><NewsSourceStatus feeds={data.feeds} /><div className="stats-grid"><Stat label={tr("正向关键词","Positive keywords")} value={data.counts.positive} /><Stat label={tr("负向关键词","Negative keywords")} value={data.counts.negative} /><Stat label={tr("中性 / 混合","Neutral or mixed")} value={data.counts.neutral} /><Stat label={tr("公开 RSS 条目","RSS entries")} value={data.items.length} /></div>{data.warnings?.map(warning => <p className="warning-text" key={warning}>{warning}</p>)}<section className="deep-card">{!data.items.length ? <Empty title={tr("暂未读取到公开资讯","No public items available")} description={tr("可刷新重试，或前往市场资讯查看源站。","Refresh or check market news.")} /> : sortNewsItems(data.items, data.updatedAt).map(item => <article className="deep-news-row" key={item.id || item.url}><a href={item.url} target="_blank" rel="noreferrer">{item.title} <ArrowUpRight size={12} /></a><small>{item.source}{data.feeds?.find(feed => feed.source === item.source)?.status === 'stale' ? tr(' · 旧数据'," · Stale") : ''} · {item.signal === 'positive' ? tr('正向关键词',"Positive") : item.signal === 'negative' ? tr('负向关键词',"Negative") : tr('中性 / 混合',"Neutral / Mixed")}</small><NewsItemProvenance item={item} news={data}/>{item.description && <details className="news-supplied-text"><summary>{tr("查看已读取文本（","View source text (")}{item.description.length} {tr("字符）"," characters)")}</summary><p>{item.description}</p></details>}</article>)}</section></>; }
function PreviewContent({ preview }: { preview: ResearchPreview }) {
  if (preview.kind === 'multi-timeframe') return <TimeframeComparison data={preview.data} />;
  if (preview.kind === 'review') return <ReviewReport data={preview.data} />;
  return <NewsReport data={preview.data} />;
}
function recoveryLabel(request: ResearchRecoveryRequest) {
  if ('metadataMissing' in request) return '原请求 ' + request.requestId.slice(0, 8) + ' · 本机详情损坏';
  const label = tabs.find(row => row.id === request.kind)?.label;
  return (request.followup ? '报告追问 · ' : '') + ('memoryOptions' in request && request.memoryOptions?.personalDataMode === 'include' ? '含所选个人资料 · ' : '未授权个人记忆 · ') + (label ?? '行情观察') + ' · ' + (request.kind === 'review' ? '最近 ' + request.days + ' 天' : ['multi-timeframe','market-observation'].includes(request.kind) ? request.symbol : '公开资讯') + (request.focus ? ' · ' + request.focus : '');
}
function RecoveryScope({ request }: { request: ResearchRecoveryRequest }) { const tr=useText();
  if ('metadataMissing' in request) return <p>{tr("原请求的个人资料范围与确认版本无法读取；仅核对原编号，不重新生成。","The original scope or confirmation version is unavailable. Check the original ID without regenerating.")}</p>;
  const options = request.memoryOptions ?? publicReportMemory();
  return <section aria-label={tr("恢复请求的原个人资料范围","Restore original data scope")}>
    <b>{tr("原请求个人资料 ·","Original data ·")} {options.personalDataMode === 'include' ? tr('允许所选资料',"Selected data") : tr('全部排除',"Exclude all")}</b>
    {request.followup && <p>{tr("追问来源：","Follow-up to: ")}{request.followup.reportId}{tr("。只沿用原报告冻结资料和范围，不刷新行情或台账。",". Uses the original frozen scope. No quotes or ledger records are refreshed.")}</p>}
    <p>{tr("原报告：","Original report: ")}{tabs.find(item => item.id === request.kind)?.label} · {request.symbol} · {request.days} {tr("天"," days")}{request.focus && ` · 研究重点：${request.focus}`}</p>
    {options.personalDataMode === 'include' ? <><p>{tr("研究笔记：","Research notes: ")}{options.notesEnabled ? tr('启用',"Enabled") : tr('关闭，仅允许偏好',"Preferences only")}{tr("；排除条目","; excluded ")} {options.excludeEntryIds.length} {tr("条。"," entries.")}</p>{!!options.excludeEntryIds.length && <p style={{overflowWrap:'anywhere'}}>{tr("原排除编号：","Excluded IDs: ")}{options.excludeEntryIds.join('、')}</p>}<p style={{overflowWrap:'anywhere'}}>{tr("原确认版本：","Confirmed version: ")}{request.expectedMemoryVersion ?? '未保存，继续请求时可能被拒绝；不会自动改用当前资料。'}</p>{request.kind === 'review' && <p>{tr("原授权还包括所选时间的手动成交台账及当前手工持仓条数。","The original scope included manual fills for the selected period and the current position count.")}</p>}<p>{tr("继续原请求会保留以上范围与版本，服务器会重新核对；这里没有读取今天的记忆，也不代表已经投递模型。","The server rechecks this scope and version on resume. No current memory was accessed and delivery is not confirmed.")}</p></> : <p>{tr("原请求不读取已保存的个人资料。继续时保持此范围，不沿用当前表单设置。","The original request excluded personal data and will keep that scope.")}</p>}
  </section>;
}
export default function ResearchReports({ symbol: initialSymbol }: { symbol: string }) {
  const t=useText();
  const [tab, setTab] = useState<ResearchPreviewKind | 'history'>('history'), [symbol, setSymbol] = useState(initialSymbol), [days, setDays] = useState(7), [reload, setReload] = useState(0);
  const [showMarkets,setShowMarkets]=useState(false);
  const [result, setResult] = useState<{ key: string; data: ResearchPreview | null; error: string; loading: boolean } | null>(null);
  const [focus, setFocus] = useState(''), [saved, setSaved] = useState<PublicResearchReport | null>(null), [forgetAccepted, setForgetAccepted] = useState(false), [damagedAccepted, setDamagedAccepted] = useState(false);
  const [memoryOptions,setMemoryOptions]=useState<ReportMemorySelection>(publicReportMemory),[memoryConfirmation,setMemoryConfirmation]=useState<{key:string;version:string}|null>(null);
  const memoryKey=JSON.stringify({tab,symbol,days,focus,memoryOptions}), expectedMemoryVersion=memoryConfirmation?.key===memoryKey?memoryConfirmation.version:undefined;
  const needsLedger=tab==='review'&&memoryOptions.personalDataMode==='exclude-all';
  const scopeReady=(tab!=='review'||memoryOptions.personalDataMode==='include')&&(memoryOptions.personalDataMode==='exclude-all'||Boolean(expectedMemoryVersion));
  const onGenerated=useCallback((report:PublicResearchReport)=>{setSaved(report);setTab('history')},[]);
  const generation=useResearchGeneration(onGenerated),generating=generation.busy;
  useEffect(() => { setForgetAccepted(false); }, [generation.request?.requestId,generation.status]);
  useEffect(() => { setDamagedAccepted(false); }, [generation.damagedRecord?.raw]);
  const key = `${tab}:${symbol}:${days}:${reload}:${memoryOptions.personalDataMode}`;
  const current = !needsLedger && result?.key === key ? result : null;
  const data = current?.data ?? null, error = current?.error ?? '', loading = current?.loading ?? true;
  const comparisonBlocked = data?.kind === 'multi-timeframe' && data.data.comparison === 'unavailable';
  useEffect(() => {
    if (tab === 'history'||needsLedger) {setResult(null);return;}
    const controller=new AbortController();
    setResult({ key, data: null, error: '', loading: true });
    void api(`/research/${tab}?symbol=${encodeURIComponent(symbol)}&days=${days}&personalDataMode=${memoryOptions.personalDataMode}`,{signal:controller.signal})
      .then(value => { if (!controller.signal.aborted) setResult({ key, data: readResearchPreview(value, { kind: tab, symbol, days }), error: '', loading: false }); })
      .catch(e => { if (!controller.signal.aborted) setResult({ key, data: null, error: e.message, loading: false }); });
    return () => controller.abort();
  }, [tab, symbol, days, reload, key, memoryOptions.personalDataMode,needsLedger]);
  const generate = () => {
    if (generation.request) { if (!('metadataMissing' in generation.request)) return generation.generate(generation.request); return; }
    if (tab === 'history' || !data || loading || error || !scopeReady || comparisonBlocked) return;
    return generation.generate({ kind: tab, symbol, days, focus, memoryOptions, ...(expectedMemoryVersion?{expectedMemoryVersion}:{}) });
  };
  return <div className="management-page deep-page"><div className="page-heading"><div><h1>{t('研究报告','Research reports')}</h1><p>{t('把行情、交易记录和公开资讯整理成可核对的研究资料。','Trade reviews, news and saved sources.')}</p></div><button className="button" disabled={!data || loading} onClick={() => download(`Coink-${tab}-${symbol}.json`, JSON.stringify(data?.data, null, 2), 'application/json')}><Download size={14} />{t('导出报告数据','Export data')}</button></div>
    <div className="deep-tabs">{tabs.filter(item=>item.id!=='multi-timeframe').map(item => <button disabled={generating} className={tab === item.id ? 'selected' : ''} key={item.id} onClick={() => setTab(item.id)}>{t(item.label,({'multi-timeframe':'Timeframes',review:'Review','news-signals':'News signals',history:'Library'})[item.id])}</button>)}</div>
    {generation.request&&<div className="deep-callout" role="status"><b>{generation.status==='running'?t('报告仍在生成','Generating report'):t('有一份报告请求待核对','Report pending verification')}</b>{generation.requests.length > 1 && <label>{t('待核对报告','Pending report')}<select aria-label={t('待核对报告','Pending report')} value={generation.request.requestId} disabled={generating || generation.checking} onChange={e => generation.selectRequest(e.target.value)}>{generation.requests.map(request => <option key={request.requestId} value={request.requestId}>{recoveryLabel(request)}</option>)}</select></label>}<p>{recoveryLabel(generation.request)}</p>{'metadataMissing' in generation.request && <p>{t("仅按原编号查找已保存报告；缺少完整请求内容，不会重新调用模型。","Look up the report by its ID. The model will not be called again.")}</p>}<p>{t("已开始的生成会在关闭页面后继续保存；刷新后先核对原请求。服务中断时不会自动再次调用模型。","Generation continues after closing. Check the original request after reloading. Interrupted calls are not retried automatically.")}</p><div className="deep-actions"><button className="button small" disabled={generating||generation.checking} onClick={generation.verify}>{t('核对生成结果','Check result')}</button><button className="button small" disabled={generating||generation.checking||generation.status!=='retryable'||'metadataMissing' in generation.request} onClick={()=>void generate()}>{generating?<Spinner/>:null}{t("继续原请求","Resume request")}</button><button className="button small" onClick={()=>download('Coink-pending-report.json',JSON.stringify({product:'Coink',...generation.request},null,2),'application/json')}><Download size={13}/>{t('导出原请求','Export request')}</button></div>{['retryable','deleted','failed','interrupted'].includes(generation.status)&&<><label className="deep-checkbox"><input type="checkbox" checked={forgetAccepted} onChange={e=>setForgetAccepted(e.target.checked)}/>{t("我已核对报告库和模型用量，结束本机恢复；之后新建报告可能再次使用模型。","I checked reports and usage. End local recovery. A new report may call the model again.")}</label><button className="button small" disabled={generating||generation.checking||!forgetAccepted} onClick={generation.forget}>{t('结束本机恢复','End recovery')}</button></>}</div>}
    {generation.request && <div className="deep-callout"><RecoveryScope request={generation.request}/></div>}
    {generation.damagedRecord && <div className="deep-callout warning-text" role="alert"><b>{t("一份旧报告恢复记录已损坏","Damaged report recovery record")}</b><p>{t("无法识别原请求编号，请先核对报告库与模型用量。清理本机副本不会删除已保存报告。","Unknown request ID. Check reports and usage first. Removing the local copy keeps saved reports.")}</p><button className="button small" onClick={() => download('Coink-damaged-report-recovery.txt', generation.damagedRecord!.raw, 'text/plain;charset=utf-8')}><Download size={13} />{t("导出损坏记录","Export recovery record")}</button><label className="deep-checkbox"><input type="checkbox" checked={damagedAccepted} onChange={e => setDamagedAccepted(e.target.checked)} />{t("我已核对原结果，清理后新报告可能再次使用模型。","I checked the result. New reports may call the model again.")}</label><button className="button small" disabled={generating || generation.checking || !damagedAccepted} onClick={generation.discardDamaged}>{t("清理损坏的旧记录","Clear damaged record")}</button></div>}
    {generation.storageNotice&&<div className="deep-callout warning-text" role="alert"><p>{generation.storageNotice}</p><button className="button small" disabled={generating||generation.checking} onClick={generation.verify}>{t("重新读取报告恢复记录","Reload recovery records")}</button></div>}
    {showMarkets&&<Modal title={t("选择报告交易对","Report market")} onClose={()=>setShowMarkets(false)}><MarketPicker current={symbol} onSelect={next=>{if(!generation.locked){setSymbol(next);setShowMarkets(false)}}}/></Modal>}
    {generation.error&&<p className="negative" role="alert">{generation.error}</p>}
    {tab === 'history' ? <ResearchLibrary key={saved?.id ?? 'archive'} initialReport={saved} /> : generation.request ? <p className="note">{t("请先核对或结束原请求恢复，再设置新报告。原请求使用上方保存的范围。","Review or end the original recovery before creating another report. The original request uses the scope above.")}</p> : <>
    <div className="deep-report-toolbar">{tab === 'multi-timeframe' && <button type="button" className="button small" aria-label={t("选择报告交易对","Report market")} disabled={generation.locked} onClick={()=>setShowMarkets(true)}>{symbol} {t("· 选择交易对","· Select market")}</button>}{tab === 'review' && <select aria-label={t('复盘区间','Review period')} disabled={generation.locked} value={days} onChange={e => {setDays(+e.target.value);setMemoryConfirmation(null)}}>{[7, 30, 90, 365].map(day => <option key={day} value={day}>{t(`最近 ${day} 天`,`Last ${day} days`)}</option>)}</select>}{!needsLedger&&<button className="button small" disabled={loading || generating} onClick={() => setReload(value => value + 1)}><RefreshCw size={13} />{t('刷新资料','Refresh data')}</button>}</div>
    <ReportMemoryOptions key={tab+days} kind={tab} symbol={symbol} focus={focus} value={memoryOptions} onChange={value=>{setMemoryOptions(value);setMemoryConfirmation(null)}} disabled={generation.locked} confirmedVersion={expectedMemoryVersion} onConfirm={version=>setMemoryConfirmation({key:memoryKey,version})}/>
    {!needsLedger && <>
    <form className="deep-card research-generate" onSubmit={e => { e.preventDefault(); if (!generation.locked) void generate(); }}><label htmlFor="research-focus">{t('研究重点（可选）','Focus (optional)')}</label><textarea id="research-focus" disabled={generation.locked} rows={2} maxLength={2000} value={focus} onChange={e => setFocus(e.target.value)} placeholder={tab === 'review' ? t('例如：总结主要亏损来源和接下来应该记录哪些信息','Which trades caused the largest losses?') : tab === 'news-signals' ? t('例如：用中文梳理重要事件、可能影响及需要继续核实的内容','Summarize key events, potential impact and open questions.') : t('例如：分析长短周期分歧，列出需要继续观察的条件','Compare short and long timeframes.')} /><div><small>{generating ? t('正在采集资料并生成报告，完成后自动保存。','Collecting sources. The report will be saved automatically.') : comparisonBlocked ? t('当前周期资料无法合并比较，暂不能生成组合 AI 报告；单周期资料仍可查看、导出。请刷新资料后重试。',"This period cannot be compared. Check the source data first.") : t('生成时重新采集资料，报告会保留引用依据。','New reports include a fresh snapshot of the sources.')}</small><button className="button primary" disabled={generation.locked || loading || !data || !scopeReady || comparisonBlocked}>{generating ? <Spinner /> : <Sparkles size={14} />}{generating ? t('正在生成','Generating…') : t('生成 AI 报告','Generate report')}</button></div></form>
    {error && <div className="error-banner" role="alert">{error}<button onClick={() => setReload(value => value + 1)}>{t('重试','Retry')}</button></div>}
    {loading ? <div className="deep-loading"><Spinner />{t('正在整理研究资料','Loading sources…')}</div> : data && <PreviewContent preview={data} />}
    </>}
    </>}
  </div>;
}
