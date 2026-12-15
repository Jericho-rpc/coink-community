
import {useText} from '../language';
import { useEffect, useState } from 'react';
import { Download, Search, Trash2 } from 'lucide-react';
import { api, date, ApiError } from '../api';
import { usePrivateResearchExport } from './PrivateResearchExport';
import { researchReportMarkdown, researchReportNames, type ResearchReportSummary } from '../../shared/research';
import { reportArgumentMarkdown } from '../../shared/research-balance';
import { readResearchReport, readResearchReportList, type PublicResearchReport } from '../research-responses';
import Markdown from './Markdown';
import {StudyDocument} from './StudyDocument';
import MemoryUsage from './MemoryUsage';
import { reportMemoryNotice } from '../../shared/report-memory';
import { Empty, Modal, ResearchDates, Spinner } from './UI';
import TimeframeComparison from './TimeframeComparison';
import ReportFollowup from './ReportFollowup';

export type { PublicResearchReport } from '../research-responses';
export function ResearchReportContent({ report }: { report: PublicResearchReport }) { const tr=useText();
  const exporting = usePrivateResearchExport();
  const exportReport = (format: 'md' | 'json') => exporting.openExport({title:report.draft.title,name:`Coink-report-${report.id.slice(0,8)}.${format}`,
    type:format==='md'?'text/markdown;charset=utf-8':'application/json',content:format==='md'?researchReportMarkdown(report):JSON.stringify(report,null,2),
    scope:tr('本报告的正文、原始依据和已保存的个人资料回执。可能包含研究重点、台账、偏好或所选笔记；不含其他报告或系统登录凭据。','Report, source evidence and saved personal data receipts. May include research interests, ledger items, preferences or selected notes. Other reports and sign-in credentials are excluded.')});
  return <article className="deep-card research-document">
    {report.draft.limitations.includes('Data: liquiditymapper.com')&&<a href="https://liquiditymapper.com/" target="_blank" rel="noreferrer">Data: liquiditymapper.com</a>}
    <header><div><small>{researchReportNames[report.kind]}{report.symbol && ` · ${report.symbol}`}{report.isDemo && ' · 演示行情'}</small><h2>{report.draft.title}</h2><p>{tr("生成于","Generated ")} {date(report.createdAt)} {tr("· 资料采集于","· Data collected ")} {date(report.snapshotAt)} · {report.model}</p>{report.origin.type === 'automation' && <p>{tr("自动任务：","Task: ")}{report.origin.jobName}</p>}</div>
      <div className="deep-actions"><button className="button small" onClick={() => exportReport('md')}><Download size={13} />{tr("私有导出 Markdown","Private Markdown")}</button><button className="button small" onClick={() => exportReport('json')}>{tr("私有导出数据","Private data export")}</button></div></header>
    {exporting.dialog}
    {report.followup && <p role="status">{tr("本报告是对","Follow-up to ")} {report.followup.reportId} {tr("的追问；沿用原冻结资料和资料范围，未刷新资料。",". Original sources and scope retained, no refresh.")}</p>}
    <section className="deep-callout" aria-label={tr("报告个人资料回执","Personal data receipt")}><b>{tr("本报告的个人资料范围","Personal data used")}</b><p>{report.personalContext ? report.personalContext.options.personalDataMode==='exclude-all'?tr('全部已保存个人资料已排除。',"All saved personal data excluded."):tr('已明确允许偏好与所选研究笔记。',"Preferences and selected notes allowed."):tr('旧报告未保存范围回执，当时读取与投递情况未知。',"This older report has no scope receipt. Delivery unknown.")}</p><p>{reportMemoryNotice}</p>{report.personalContext?.sources.manualJournal&&<p>{tr("本次还读取手动复盘台账与当前手工持仓条数；不代表交易所账户。","Includes the manual journal and open position count, independent of any exchange account.")}</p>}<MemoryUsage memory={report.personalContext?.memory} usage="report"/><p className="warning-text">{tr("私有导出可能包含研究重点、台账、偏好和完整笔记；仅下载到本机，不会创建公开链接。分享前请自行检查文件内容。","Private downloads may include notes, preferences, ledger data and research questions. No public link is created. Review before sharing.")}</p></section>
    {report.isDemo && <div className="deep-callout warning-text">{tr("本报告包含演示行情。","This report uses demo quotes.")}</div>}
    {report.timeframe&&<><h3>{tr("生成时保存的周期对照","Saved timeframe comparison")}</h3><TimeframeComparison data={report.timeframe}/></>}
    {report.kind==='multi-timeframe'&&!report.timeframe&&<p className="note">{tr("旧报告未保存结构化周期对照，原始依据仍在下方保留；没有用当前行情补填。","This older report has no structured comparison. Original evidence appears below.")}</p>}
    {report.focus && <div className="deep-callout"><b>{tr("研究重点","Focus")}</b><p>{report.focus}</p></div>}
    {report.draft.presentation?<StudyDocument {...report.draft.presentation} reportId={report.id}/>:<div className="markdown"><Markdown>{report.draft.summary}</Markdown></div>}
    {report.draft.argument && <div className="markdown"><Markdown>{reportArgumentMarkdown(report.draft.argument)}</Markdown></div>}
    {report.draft.findings.map((item, i) => <section key={i}><h3>{item.heading}</h3><div className="markdown"><Markdown>{item.detail}</Markdown></div><Citations ids={item.evidenceIds} reportId={report.id} /></section>)}
    {!!report.draft.scenarios.length && <section><h3>{tr("条件与情景","Conditions and scenarios")}</h3>{report.draft.scenarios.map((item, i) => <div className="research-scenario" key={i}><b>{item.condition}</b><div className="markdown"><Markdown>{item.implication}</Markdown></div><Citations ids={item.evidenceIds} reportId={report.id} /></div>)}</section>}
    <section><h3>{tr("后续观察","Follow-up")}</h3><ul>{report.draft.nextSteps.map((item, i) => <li key={i}>{item}</li>)}</ul></section>
    <section><h3>{tr("资料边界","Source limits")}</h3><ul>{report.draft.limitations.map((item, i) => <li key={i}>{item}</li>)}</ul></section>
    <ReportFollowup key={report.id} report={report}/>
    <details className="research-evidence" open><summary>{tr("原始依据（","Evidence (")}{report.evidence.length}）</summary>{report.evidence.map(item => <div id={`report-${report.id}-${item.id}`} key={item.id}><b>[{item.id}] {item.label}</b><p>{item.detail}</p>{item.url && <a href={item.url} target="_blank" rel="noopener noreferrer">{tr("阅读原文 ↗","Read original ↗")}</a>}</div>)}</details>
  </article>;
}
function Citations({ ids, reportId }: { ids: string[]; reportId: string }) { const tr=useText();
  return <div className="research-citations">{tr("依据：","Source: ")}{ids.map(id => <a key={id} href={`#report-${reportId}-${id}`}>[{id}]</a>)}</div>;
}
export default function ResearchLibrary({ initialReport }: { initialReport: PublicResearchReport | null }) {
  const t=useText();
  const names:Record<string,string>={'multi-timeframe':'Timeframes',review:'Review','news-signals':'News signals','market-observation':'Market observation'};
  const [rows, setRows] = useState<ResearchReportSummary[]>([]), [selected, setSelected] = useState(initialReport?.id ?? ''), [report, setReport] = useState(initialReport);
  const [loading, setLoading] = useState(true), [detailLoading, setDetailLoading] = useState(false), [error, setError] = useState(''), [listError, setListError] = useState(''), [detailError, setDetailError] = useState(''), [listed, setListed] = useState(false), [listTrusted, setListTrusted] = useState(false), [query, setQuery] = useState(''), [kind, setKind] = useState('all'), [revision, setRevision] = useState(0);
  const [deleting, setDeleting] = useState<{id:string;title:string}|null>(null), [busy, setBusy] = useState(false), [limit, setLimit] = useState(250);
  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[allCount,setAllCount]=useState(0);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setListError(''); setListTrusted(false);
    const timer=setTimeout(()=>{const search={query,kind,from,to};void api('/research/reports?'+new URLSearchParams(search), { signal: controller.signal }).then(value => {
      if(controller.signal.aborted)return;
      const data = readResearchReportList(value,search);
      setRows(data.reports); setLimit(data.limit); setAllCount(data.allCount!); setListed(true); setListTrusted(true); setSelected(previous => data.reports.some(row => row.id === previous) ? previous : data.reports[0]?.id ?? '');
    }).catch(e => { if (!controller.signal.aborted) setListError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    },200);
    return () => {clearTimeout(timer);controller.abort();};
  }, [revision,query,kind,from,to]);
  useEffect(() => {
    if (!selected) { setDetailLoading(false); return; }
    const controller = new AbortController(); setDetailLoading(true); setDetailError('');
    void api(`/research/reports/${selected}`, { signal: controller.signal }).then(data => { if (!controller.signal.aborted) setReport(readResearchReport(data, selected)); })
      .catch(e => { if (!controller.signal.aborted) {setReport(null);setDetailError(e.message);} }).finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [selected,revision]);
  const filtered = rows;
  const remove = async () => {
    if(!deleting||busy||!listTrusted||loading)return;const target=deleting;
    setBusy(true); setError('');
    const finish=()=>{setReport(previous=>previous?.id===target.id?null:previous);setSelected(previous=>previous===target.id?'':previous);setRevision(value=>value+1);setDeleting(null)};
    try { const result = await api(`/research/reports/${target.id}`, { method: 'DELETE' }); if(result?.ok!==true)throw new Error('删除响应不完整，请刷新报告库核对原状态。'); finish(); }
    catch (e) { if(e instanceof ApiError&&e.status===404)finish();else setError((e as Error).message); } finally { setBusy(false); }
  };
  return <>
    <div className="deep-report-toolbar"><label className="search-field"><Search size={13} /><input aria-label={t('搜索历史报告','Search reports')} placeholder={t('币种、日期或正文关键词，用空格组合','Symbol, date or keywords')} maxLength={200} value={query} onChange={e => setQuery(e.target.value)} /></label><select aria-label={t('报告类型','Report type')} value={kind} onChange={e => setKind(e.target.value)}><option value="all">{t('全部类型','All types')}</option>{Object.entries(researchReportNames).map(([id, label]) => <option key={id} value={id}>{t(label,names[id])}</option>)}</select><small role="status">{loading?t('正在查找报告…','Searching…'):t(`匹配 ${rows.length} 份 · 共 ${allCount} / ${limit} 份`,`${rows.length} matches · ${allCount} / ${limit} saved`)}</small><button className="button small" disabled={loading} onClick={() => setRevision(value => value + 1)}>{t('刷新列表','Refresh')}</button></div>
    <ResearchDates caption={t('生成日期（UTC）','Created (UTC)')} start={t('报告生成开始日期','Created from')} end={t('报告生成结束日期','Created through')} from={from} to={to} onFrom={setFrom} onTo={setTo}/>
    <details className="research-search-help"><summary>{t('搜索说明','Search tips')}</summary>{t('关键词需全部匹配，搜索标题、摘要、正文和原始依据。日期使用 YYYY-MM-DD（UTC）。打开报告可核对原文和来源时间。','Search titles, summaries, reports and sources. All terms must match. Dates use YYYY-MM-DD (UTC).')}</details>
    {listError && <div className="error-banner" role="alert">{listError}{listed && t(' 保留上次读取的列表。',' Showing the previous results.')}</div>}
    {detailError && <div className="error-banner" role="alert">{detailError}</div>}
    {error && <div className="error-banner" role="alert">{error}</div>}
    {loading ? <div className="deep-loading"><Spinner />{t('正在读取报告库','Loading reports…')}</div> : !listed ? <Empty title={t('报告库暂时无法读取','Reports unavailable')} description={t('请刷新列表重试。','Refresh to try again.')} /> : !rows.length ? <Empty title={allCount?t('没有匹配的报告','No matching reports'):t('还没有保存的报告','No reports yet')} description={allCount?t('试试其他关键词，或清除筛选条件。','Try different keywords or clear the filters.'):t('生成报告后会保存到这里。','New reports appear here.')} action={allCount?<button className="button" onClick={()=>{setQuery('');setKind('all');setFrom('');setTo('')}}>{t('清除报告筛选','Clear filters')}</button>:undefined} /> : <div className="research-library">
      <aside className="deep-list">{!filtered.length ? <p className="muted">{t('没有匹配的报告','No matching reports')}</p> : filtered.map(row => <button key={row.id} className={selected === row.id ? 'selected' : ''} onClick={() => { setSelected(row.id); setError(''); }}><div><b>{row.title}</b></div><small>{t(researchReportNames[row.kind],names[row.kind])}{row.symbol && ` · ${row.symbol}`}{row.isDemo && t(' · 演示',' · Demo')}</small><p>{row.searchPreview??row.summary.slice(0, 100)}</p><small>{t('生成于','Created')} {date(row.createdAt)} · {t('资料于','Data')} {date(row.snapshotAt)} · {t('编号','ID')} {row.id}</small></button>)}</aside>
      <div>{detailLoading ? <div className="deep-loading"><Spinner />{t('正在读取报告','Loading report…')}</div> : report?.id === selected ? <><div className="research-delete"><button className="button small" disabled={!listTrusted} onClick={() => setDeleting({id:report.id,title:report.draft.title})}><Trash2 size={13} />{t('删除这份报告','Delete report')}</button></div><ResearchReportContent report={report} /></> : <Empty title={detailError ? t('报告暂时无法读取','Report unavailable') : t('选择一份报告','Choose a report')} />}</div>
    </div>}
    {deleting && <Modal title={t('删除研究报告','Delete report')} onClose={() => { if (!busy) setDeleting(null); }}><div className="deep-form"><p>{t(`删除“${deleting.title}”及其保存的依据。需要保留时请先导出。`,`Delete “${deleting.title}” and its sources? Export first to keep a copy.`)}</p>{error && <p role="alert" className="negative">{error}</p>}<button className="button primary" disabled={busy||loading||!listTrusted} onClick={() => void remove()}>{busy && <Spinner />}{t("确认删除","Delete")}</button></div></Modal>}
  </>;
}

