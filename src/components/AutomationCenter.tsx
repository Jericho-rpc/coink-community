
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Plus, Play, Pause, Pencil, Trash2, RefreshCw, Clock3, CheckCheck, Mail, MailOpen, History, CalendarClock } from 'lucide-react';
import ReactMarkdown from './Markdown';
import {getLanguage,useText} from '../language';
import ResultDetails, {type ResultSource} from './ResultDetails';
import AutomationPlanPreview from './AutomationPlanPreview';
import MarketPicker from './MarketPicker';
import ReportMemoryOptions from './ReportMemoryOptions';
import { publicReportMemory, type ReportMemoryOptions as ReportMemorySelection } from '../../shared/report-memory';
import { automationMissedPolicy, automationMissedNotice, AUTOMATION_RUN_LIMIT, AUTOMATION_JOB_LIMIT, type AutomationMissedPolicy } from '../../shared/automation-policy';
import { z } from 'zod';
import AutomationRecoveryPanel from './AutomationRecovery';
import { useAutomationRecovery } from './useAutomationRecovery';
import { readRunDetails } from '../result-responses';
import { api, send, date, SYMBOLS, ApiError, download } from '../api';
import { Empty, Field, Modal, Spinner } from './UI';
import type { AutomationJob, AutomationRun, AutomationSchedule } from '../../shared/runtime';
import { readNotificationList, readNotificationSaved, readNotificationDeleted, readNotificationsRead, type NotificationSummary } from '../notification-responses';
import { readAutomationList, readAutomationHistory, readAutomationStrategies, readAutomationSave, readAutomationExecution, readAutomationToggle, readAutomationDeleted, readAutomationCancellation, type AutomationStrategyOption } from '../automation-responses';
import type { Interval } from '../../shared/types';
import { scopedStorageKey, storageScopeVersion } from '../storage';
import { bindStatePolling, createStatePolling, STATE_POLL_MS } from '../state-polling';
import { saveAutomationRequest, reserveAutomationRun, type AutomationInput, type PendingAutomation, type CreateRecovery, type RunRecovery } from '../automation-recovery';
import './DeepWorkspace.css';

type Tab = 'jobs' | 'history' | 'inbox';
type Runtime = { running: boolean; notice?: string; recoveryPending?: boolean; storageRetries?: {id:string; name:string; at:number}[] };
type JobInput = AutomationInput;
const taskLabels = {
  zh:{actionNames:{market_report:'行情研究报告',strategy_check:'个人策略检查',reminder:'工作区提醒'},
    scheduleNames:{manual:'手动执行',once:'指定时间',interval:'固定间隔',daily:'每天',weekly:'每周',cron:'Cron 表达式'},
    runNames:{running:'执行中',succeeded:'已完成',failed:'失败',cancelled:'已取消',interrupted:'服务中断',skipped:'逾期跳过'},
    weekdays:['周日','周一','周二','周三','周四','周五','周六']},
  en:{actionNames:{market_report:'Market report',strategy_check:'Strategy check',reminder:'Reminder'},
    scheduleNames:{manual:'Manual',once:'Once',interval:'Interval',daily:'Daily',weekly:'Weekly',cron:'Cron expression'},
    runNames:{running:'Running',succeeded:'Completed',failed:'Failed',cancelled:'Cancelled',interrupted:'Interrupted',skipped:'Skipped'},
    weekdays:['Sun','Mon','Tue','Wed','Thu','Fri','Sat']},
};
const intervals: Interval[] = ['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'];
const zoneDate = (value: number | null, timezone: string) => {
  if (!value) return '—';
  try { return new Date(value * 1000).toLocaleString(getLanguage()==='en'?'en-GB':'zh-CN', { timeZone: timezone, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle:'h23' }); } catch { return date(value); }
};
const describeSchedule = (schedule: AutomationSchedule) => {
  const en=getLanguage()==='en', {weekdays}=taskLabels[getLanguage()];
  if (schedule.type === 'manual') return en?'Manual only':'仅手动触发';
  if (schedule.type === 'once') return `${zoneDate(Date.parse(schedule.value) / 1000, schedule.timezone)} · ${en?'Once':'仅一次'}`;
  if (schedule.type === 'interval') { const match = schedule.value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/); return match ? `${en?'Every':'每'} ${Number(match[1] || 0) * 60 + Number(match[2] || 0)} ${en?'min':'分钟'}` : schedule.value; }
  if (schedule.type === 'weekly') { const [day, time] = schedule.value.split(' '); return `${weekdays[Number(day)] ?? day} ${time}`; }
  return schedule.type === 'daily' ? `${en?'Daily':'每天'} ${schedule.value}` : `Cron ${schedule.value}`;
};

export default function AutomationCenter({ toast, initialTab = 'jobs', onUnreadChange, onUnreadStatus }: { toast: (text: string) => void; initialTab?: Tab; onUnreadChange?: (count: number) => void; onUnreadStatus?: (trusted: boolean) => void }) {
  const [tab, setTab] = useState<Tab>(initialTab), [jobs, setJobs] = useState<AutomationJob[]>([]), [runs, setRuns] = useState<AutomationRun[]>([]), [notifications, setNotifications] = useState<NotificationSummary[]>([]), [strategies, setStrategies] = useState<AutomationStrategyOption[]>([]);
  const [inboxTrusted, setInboxTrusted] = useState(false), [inboxLoaded, setInboxLoaded] = useState(false);
  const [tasksTrusted, setTasksTrusted] = useState(false), [tasksLoaded, setTasksLoaded] = useState(false), [strategiesTrusted, setStrategiesTrusted] = useState(false);
  const [runtime, setRuntime] = useState<Runtime | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [busy, setBusy] = useState('');
  const [details, setDetails] = useState<ResultSource | null>(null);
  const [recoveryKey] = useState(() => scopedStorageKey('coink:pending-automation'));
  const recovery = useAutomationRecovery(recoveryKey);
  const [pendingCreate, setPendingCreate] = useState<PendingAutomation | null>(null);
  const [editorBusy, setEditorBusy] = useState(false), [recoveryNotice, setRecoveryNotice] = useState('');
  const [editor, setEditor] = useState<AutomationJob | 'new' | null>(null), [deleting, setDeleting] = useState<AutomationJob | null>(null), [unreadOnly, setUnreadOnly] = useState(false), [historyJob, setHistoryJob] = useState(''), [jobHistory, setJobHistory] = useState<{jobId:string;runs:AutomationRun[]}|null>(null), [historyLoading, setHistoryLoading] = useState(false), [historyError, setHistoryError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [cancelBusy,setCancelBusy]=useState(''),[clearRuns,setClearRuns]=useState<string[]|null>(null);
  const scope = storageScopeVersion();
  const unreadCallback = useRef(onUnreadChange), unreadStatusCallback = useRef(onUnreadStatus);
  const historyPoll = useRef<ReturnType<typeof createStatePolling> | null>(null);
  useEffect(() => { unreadCallback.current = onUnreadChange; unreadStatusCallback.current = onUnreadStatus; }, [onUnreadChange, onUnreadStatus]);
  useEffect(() => { setTab(initialTab); }, [initialTab]);
  const poll = useMemo(() => createStatePolling({
    intervalMs: STATE_POLL_MS.automation, identity: storageScopeVersion, visible: () => !document.hidden, online: () => navigator.onLine !== false,
    read: signal => Promise.allSettled([
      api<unknown>('/automations', { signal }).then(readAutomationList),
      api<unknown>('/notifications', { signal }).then(readNotificationList),
      api<unknown>('/strategies', { signal }).then(readAutomationStrategies),
    ] as const),
    accept: results => {
      const [tasks, inbox, strategyList] = results;
      if (tasks.status === 'fulfilled') { setJobs(tasks.value.jobs); setRuns(tasks.value.runs); setRuntime(tasks.value.runtime); setTasksTrusted(true); setTasksLoaded(true); }
      else setTasksTrusted(false);
      if (inbox.status === 'fulfilled') { setNotifications(inbox.value.notifications); unreadCallback.current?.(inbox.value.unreadCount); setInboxTrusted(true); setInboxLoaded(true); }
      else { setInboxTrusted(false); unreadStatusCallback.current?.(false); }
      if (strategyList.status === 'fulfilled') { setStrategies(strategyList.value.strategies); setStrategiesTrusted(true); }
      else setStrategiesTrusted(false);
      setError(results.flatMap((result, index) => result.status === 'rejected' ? [`${['任务', '消息', '策略列表'][index]}读取失败：${String(result.reason instanceof Error ? result.reason.message : result.reason)}`] : []).join('；'));
      setLoading(false);
    },
    complete: results => results.every(result => result.status === 'fulfilled'),
    loading: setRefreshing,
    error: cause => { setError(cause instanceof Error ? cause.message : '任务与消息读取失败'); setTasksTrusted(false); setInboxTrusted(false); setStrategiesTrusted(false); unreadStatusCallback.current?.(false); setLoading(false); },
    paused: () => { setError('列表待核对；页面恢复可见并联网后自动重试，已有内容与草稿会保留。'); setTasksTrusted(false); setInboxTrusted(false); setStrategiesTrusted(false); unreadStatusCallback.current?.(false); setLoading(false); },
  }), [scope]);
  useEffect(() => bindStatePolling(poll), [poll]);
  const load = useCallback(async () => { await Promise.all([poll.refresh(), historyPoll.current?.refresh()]); }, [poll]);
  const runsVersion = runs.map(run => [run.id, run.status, run.completedAt].join(':')).sort().join('|');
  useEffect(() => {
    if (tab !== 'history' || !historyJob) { setHistoryLoading(false); setHistoryError(''); return; }
    const selected = historyJob;
    const next = createStatePolling({
      intervalMs: STATE_POLL_MS.automation, identity: storageScopeVersion, visible: () => !document.hidden, online: () => navigator.onLine !== false,
      read: async signal => readAutomationHistory(await api<unknown>(`/automations/${encodeURIComponent(selected)}/runs`, { signal }), selected),
      accept: result => { setJobHistory({ jobId: selected, runs: result.runs }); setHistoryError(''); },
      error: cause => setHistoryError(cause instanceof Error ? cause.message : '执行历史读取失败'),
      loading: setHistoryLoading,
      paused: () => setHistoryError('执行历史待核对，已保留上次记录。'),
    });
    historyPoll.current = next;
    const unbind = bindStatePolling(next);
    return () => { unbind(); if (historyPoll.current === next) historyPoll.current = null; };
  }, [tab, historyJob, scope]);
  useEffect(() => { void historyPoll.current?.recheck(); }, [runsVersion]);
  const mutate = async (key: string, operation: () => Promise<unknown>, message: string) => {
    setBusy(key);
    try { await operation(); poll.invalidate(); await load(); toast(message); return true; }
    catch (e) { toast((e as Error).message); void load(); return false; }
    finally { setBusy(''); }
  };
  const cancelRun = async (id:string) => {
    if(cancelBusy)return;setCancelBusy(id);
    try{const result=readAutomationCancellation(await send(`/automations/runs/${encodeURIComponent(id)}/cancel`,{}),id);poll.invalidate();await load();toast(result.replayed?'该次执行已经结束，已核对原结果':result.run.error??'本次运行已取消');}
    catch(error){toast((error as Error).message);void load();}finally{setCancelBusy('')}
  };
  const exportAll = async () => {
    await mutate('export',async()=>{
      const raw=await api('/automations/export');
      const parsed=z.object({schema:z.literal('coink-automation-export-v1'),exportedAt:z.number().int().positive(),jobs:z.array(z.unknown()),runs:z.array(z.unknown()),notifications:z.array(z.unknown()),reports:z.array(z.unknown()),retention:z.object({runLimit:z.literal(AUTOMATION_RUN_LIMIT),notificationLimit:z.literal(2000),notice:z.string()})}).safeParse(raw);
      if(!parsed.success)throw new Error('完整导出响应不完整，未下载文件。');
      download(`Coink-automation-${new Date(parsed.data.exportedAt*1000).toISOString().slice(0,10)}.json`,JSON.stringify(parsed.data,null,2),'application/json');
    },'已导出当前保留的全部任务、执行、站内消息和自动报告');
  };
  const runningIds = (jobId:string) => [...new Set([...runs.filter(run=>run.jobId===jobId&&run.status==='running').map(run=>run.id),
    ...(busy===`run:${jobId}`?recovery.runs.filter(run=>run.jobId===jobId).map(run=>run.id):[])])];
  const forgetRun = (jobId: string, id: string) => {
    recovery.forgetRun(jobId, id);
  };
  const forgetCreate = (id: string) => {
    if (recovery.forgetCreate(id)) setPendingCreate(previous => previous?.requestId === id ? null : previous);
  };
  const runJob = async (job: Pick<AutomationJob, 'id' | 'revision'>, original?: RunRecovery) => {
    if (busy) return;
    setRecoveryNotice('');
    setBusy(`run:${job.id}`);
    let request: RunRecovery;
    try { request = await reserveAutomationRun(recoveryKey, job.id, job.revision, original ?? recovery.runs.find(row => row.jobId === job.id), recovery.rememberRun); }
    catch { setRecoveryNotice('浏览器无法保存执行恢复记录，尚未发送执行请求。请保持页面打开，恢复存储后核对同一请求。'); setBusy(''); return; }
    try {
      if ('metadataMissing' in request) {
        const details = readRunDetails(await api(`/automations/runs/${encodeURIComponent(request.id)}`), request.id);
        if (details.run.jobId !== request.jobId || details.run.trigger !== 'manual') throw new Error('已保存执行与本机记录不一致，请核对执行历史。');
        if (details.run.status !== 'running') forgetRun(request.jobId, request.id);
        setDetails({kind:'run',id:request.id}); await load(); toast(details.run.status === 'running' ? '原执行仍在进行，仅查询了已保存记录' : '已按原编号找回执行结果，没有重新执行任务'); return;
      }
      // Failed runs retain their real governance/provider status and persisted history.
      let response: unknown;
      try { response = await send(`/automations/${encodeURIComponent(job.id)}/run`, { requestId: request.id, expectedRevision: request.revision }); }
      catch (error) {
        if (!(error instanceof ApiError) || ![409, 413, 429, 499, 502, 503, 504].includes(error.status) || !error.data?.run) throw error;
        response = error.data;
      }
      const result = readAutomationExecution(response, job.id, request);
      await load();
      if (result.run && result.run.status !== 'running') forgetRun(job.id, request.id);
      if (result.run?.status === 'running') toast('该请求仍在执行，已保留同一执行编号，可在历史中查看进度');
      else if (result.run?.status === 'failed' || result.run?.status === 'cancelled' || result.run?.status === 'interrupted') toast(result.run.error || '任务未完成，详细原因已保留在执行历史');
      else toast('任务完成，结果已进入工作区收件箱');
    } catch (e) {
      if (!('metadataMissing' in request) && e instanceof ApiError && [400, 404, 409].includes(e.status)) forgetRun(job.id, request.id);
      toast((e as Error).message); await load();
    }
    finally { setBusy(''); }
  };
  const unread = notifications.filter(row => !row.read).length;
  const readLoadedNotifications = async () => {
    const ids=notifications.filter(row=>!row.read).map(row=>row.id);
    return readNotificationsRead(await send('/notifications/read-all',{ids}),ids);
  };
  const shownRuns = historyJob ? jobHistory?.jobId === historyJob ? jobHistory.runs : [] : runs;
  const shownNotifications = unreadOnly ? notifications.filter(row => !row.read) : notifications;
  const t=useText();
  const {actionNames,runNames}=taskLabels[getLanguage()];
  const [selection,setSelection]=useState('');
  const message=shownNotifications.find(row=>row.id===selection)??shownNotifications[0];
  const kindName=(kind:string)=>kind==='announcement'?t('站内公告','Site notice'):kind==='strategy'?t('策略信号','Strategy'):kind==='alert'?t('条件预警','Alert'):kind==='error'?t('运行错误','Error'):t('任务结果','Task');
  const openCreate = (original?: PendingAutomation) => {
    if (original) { setPendingCreate(original); setEditor('new'); return; }
    const records = recovery.reload(); if (!records) return;
    const selected = records.creates.find(row => !('metadataMissing' in row));
    if (!selected && (records.creates.length || records.damaged.length)) { setRecoveryNotice('请先核对已有的任务恢复记录，再新建任务。'); return; }
    setPendingCreate(selected as PendingAutomation ?? null); setEditor('new');
  };
  const recoverCreate = async (original: CreateRecovery) => {
    if (!('metadataMissing' in original)) { openCreate(original); return; }
    setBusy('lookup-create:' + original.requestId);
    try {
      const result = readAutomationList(await api('/automations')), job = result.jobs.find(row => row.id === original.requestId);
      if (!job) throw new Error('未找到原编号的任务，缺少完整请求内容，不会再次提交。请核对任务列表后再结束本机恢复。');
      poll.invalidate(); setJobs(result.jobs); setRuns(result.runs); setRuntime(result.runtime); setTasksTrusted(true); setTasksLoaded(true); forgetCreate(original.requestId); toast('已按原编号找回任务，列表显示当前配置，没有再次创建');
    } catch (cause) { toast((cause as Error).message); } finally { setBusy(''); }
  };
  const saveJob = async (body: JobInput) => {
    const creating = editor === 'new';
    if (!creating && !tasksTrusted) throw new Error('任务列表尚未核对，草稿已保留。请先重新读取列表再保存修改。');
    if (creating) {
      setPendingCreate(body as PendingAutomation);
      recovery.rememberCreate(body as PendingAutomation);
      try { saveAutomationRequest(recoveryKey, body as PendingAutomation); }
      catch { throw new Error('浏览器无法保存任务恢复记录，尚未发送创建请求。草稿已保留，请保持页面打开并恢复存储后重试。'); }
    }
    try {
      const response = await send(creating ? '/automations' : `/automations/${(editor as AutomationJob).id}`, body, creating ? 'POST' : 'PATCH');
      const result = readAutomationSave(response, body, creating ? undefined : editor as AutomationJob);
      if (creating && body.requestId) forgetCreate(body.requestId);
      poll.invalidate(); setJobs(previous => [result.job, ...previous.filter(job => job.id !== result.job.id)]); setEditor(null); void load(); toast(result.replayed && result.job.revision > 1 ? '已找回原任务；该任务后来有更新，列表显示当前配置' : '任务计划已保存');
    } catch (cause) {
      if (creating && body.requestId && cause instanceof ApiError && cause.status === 400) forgetCreate(body.requestId);
      void load(); throw cause;
    }
  };
  return <div className="management-page deep-page">
    <div className="page-heading"><h1>{tab==='inbox'?t('消息中心','Inbox'):tab==='history'?t('执行历史','Run history'):t('定时提醒','Reminders')}</h1><div className="deep-actions"><button className="button" disabled={!!busy} onClick={() => void exportAll()}>{t('导出全部','Export all')}</button><button className="button" onClick={() => void load()} disabled={!!busy || refreshing} aria-busy={refreshing}><RefreshCw size={14} />{refreshing ? t('更新中','Refreshing') : t('刷新','Refresh')}</button><button className="button primary" disabled={recovery.blocked} onClick={() => openCreate()}><Plus size={15} />{t('新建任务','New task')}</button></div></div>
    {tab!=='inbox'&&<div className="deep-flow"><Clock3 size={15} /><span>{!tasksTrusted?t('调度状态待核对','Checking scheduler'):runtime?.running?t('调度运行中','Running'):t('调度已暂停','Paused')}</span>
      {runtime?.notice&&<span>{t(runtime.notice,'Text reminders only. Market reports and strategy checks are paused.')}</span>}
      <details><summary>{t('保留规则','Retention')}</summary>{t(`最多 ${AUTOMATION_JOB_LIMIT} 个任务、${AUTOMATION_RUN_LIMIT} 条执行记录及全部运行中任务、2,000 条消息、250 份报告。超限移除最早记录。暂停不影响已启动任务。`,`Up to ${AUTOMATION_JOB_LIMIT} tasks, ${AUTOMATION_RUN_LIMIT} runs plus active runs, 2,000 messages and 250 reports. Oldest records expire first. Pausing does not stop active runs.`)}</details>
    </div>}
    {error && <div className="error-banner" role="alert">{error}<button onClick={() => void load()}>{t("重试","Retry")}</button></div>}
    {recoveryNotice && <p className="warning-text" role="status">{recoveryNotice}</p>}
    {runtime?.recoveryPending && <p role="alert">{t('工作区空间不足，自动任务待恢复。请先导出并清理历史记录。','Workspace full. Export and trim history to resume scheduled jobs.')}</p>}
    {runtime?.storageRetries?.map(row => <p role="status" key={row.id}>{row.name} · {t('工作区空间不足，请先清理历史。最早重试时间：','Storage full. Trim history. Next retry after: ')}{date(row.at)}</p>)}
    <AutomationRecoveryPanel creates={recovery.creates} runs={recovery.runs} damaged={recovery.damaged} notice={recovery.notice} jobs={jobs} busy={!!busy||editorBusy} onReload={recovery.reload} onCreate={row=>void recoverCreate(row)} onRun={row=>void runJob({id:row.jobId,revision:'metadataMissing' in row?1:row.revision},row)} onForgetCreate={forgetCreate} onForgetRun={forgetRun} onDiscard={recovery.discard}/>
    {initialTab!=='inbox'&&<div className="deep-tabs" role="tablist" aria-label={t('任务','Tasks')}><button role="tab" aria-selected={tab === 'jobs'} className={tab === 'jobs' ? 'selected' : ''} onClick={() => setTab('jobs')}>{t('定时任务','Scheduled')} · {jobs.length}</button><button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'selected' : ''} onClick={() => setTab('history')}>{t('执行历史','Run history')}</button></div>}
    {!loading&&!tasksTrusted&&(tab==='jobs'||tab==='history'&&!historyJob)&&<p className="warning-text" role="status">{tasksLoaded?t('任务读取失败，以下保留上次列表。重新读取成功前暂停任务修改和新执行。',"Could not load tasks. Refresh before changing or running them."):t('任务尚未读取成功，请点击上方重试。',"Tasks unavailable. Retry above.")}</p>}
    {loading ? <div className="deep-loading"><Spinner />{t("加载任务与消息","Loading tasks and messages…")}</div> : tab === 'jobs' ? <div className="deep-job-list">
      {tasksTrusted&&!jobs.length && <Empty title={t("暂无定时任务","No scheduled tasks")} description={t("","Create a reminder to get started.")} action={<button className="button primary" disabled={recovery.blocked} onClick={() => openCreate()}>{t("创建定时任务","New task")}</button>} />}
      {jobs.map(job => <article className="deep-job" key={job.id}><header><h3>{job.name}</h3><span className={'status ' + (job.action==='reminder'&&job.enabled ? 'active' : 'cancelled')}>{job.action!=='reminder'?t('行情暂停',"Market paused"):job.enabled ? job.schedule.type === 'manual' ? t('可手动执行',"Manual") : t('已启用',"Enabled") : t('已暂停',"Paused")}</span></header><div className="deep-job-meta"><span>{actionNames[job.action]}</span><span><CalendarClock size={11} /> {describeSchedule(job.schedule)}</span><span>{job.schedule.timezone}</span>{job.action === 'market_report' && <span>{job.symbol} · {job.interval}</span>}{job.action === 'strategy_check' && <span>{t("关联：","Strategy: ")}{strategies.find(row => row.id === job.strategyId)?.name || '策略已删除或不可用'}</span>}</div><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{job.prompt || (job.action === 'market_report' ? '生成最近 30 根已收盘 K 线的行情摘要。' : '检查已确认个人策略的新收盘 K 线。')}</p><div className="deep-job-meta"><span>{t("下次：","Next: ")}{zoneDate(job.nextRunAt, job.schedule.timezone)}</span><span>{t("上次：","Last: ")}{date(job.lastRunAt)}</span><span>v{job.revision}</span></div><p className="muted">{job.schedule.type === 'manual' ? t('仅手动执行，没有自动计划或错过时段补跑。',"Manual runs only.") : automationMissedNotice(job.missedPolicy)}</p><footer><small>{t("结果写入工作区消息中心","Delivered to your inbox")}{job.action==='market_report'?job.reportMemoryOptions?.personalDataMode==='include'?t(' · 每次使用已授权的最新个人资料'," · Includes authorized personal data"):t(' · 全部排除已保存个人资料'," · Excludes personal data"):''}</small>{runningIds(job.id).map(runId=><button key={runId} type="button" className="button small" disabled={!!cancelBusy||!tasksTrusted} onClick={()=>void cancelRun(runId)}>{cancelBusy===runId?<Spinner/>:null}{t("取消本次运行","Cancel run")}</button>)}<button className="button small" disabled={!!busy || !tasksTrusted || (job.action!=='reminder'||recovery.blocked)&&!recovery.runs.some(row=>row.jobId===job.id) || runs.some(run => run.jobId === job.id && run.status === 'running')} onClick={() => void runJob(job)}>{busy === `run:${job.id}` ? <Spinner /> : <Play size={12} />}{recovery.runs.some(row=>row.jobId===job.id) ? t('确认执行结果',"Check result") : t('立即执行',"Run now")}</button><button className="button small" disabled={!!busy || !tasksTrusted || (job.action!=='reminder'&&!job.enabled)} onClick={() => void mutate(`toggle:${job.id}`, () => send(`/automations/${job.id}/${job.enabled ? 'pause' : 'resume'}`, { expectedRevision: job.revision }).then(value => readAutomationToggle(value, job, !job.enabled)), job.enabled ? '任务已暂停' : '任务已恢复')}>{job.enabled ? <Pause size={12} /> : <Play size={12} />}{job.enabled ? t('暂停',"Pause") : t('恢复',"Resume")}</button><button className="button small" onClick={() => { setHistoryJob(job.id); setTab('history'); }}><History size={12} />{t("历史","History")}</button><button className="icon-btn" title={`编辑任务 ${job.name}`} onClick={() => setEditor(job)} disabled={!!busy || !tasksTrusted || job.action!=='reminder'}><Pencil size={14} /></button><button className="icon-btn" title={`删除任务 ${job.name}`} onClick={() => setDeleting(job)} disabled={!!busy || !tasksTrusted}><Trash2 size={14} /></button></footer></article>)}
    </div> : tab === 'history' ? <section>
      <div className="deep-report-toolbar"><select aria-label={t("执行历史任务","Run history filter")} value={historyJob} onChange={e => setHistoryJob(e.target.value)}><option value="">{t("全部任务 · 最近 100 次和执行中","All tasks · Last 100 and active")}</option>{jobs.map(job => <option key={job.id} value={job.id}>{job.name}</option>)}</select><small className="muted">{historyJob ? t('所选任务最近 500 次',"Latest 500 runs") : t('包含执行中与已删除任务保留的记录',"Includes active runs and history of deleted tasks")}</small><button className="button small" disabled={!!busy||historyLoading||!!historyError||!tasksTrusted||!shownRuns.some(run=>run.status!=='running')} onClick={()=>setClearRuns(shownRuns.filter(run=>run.status!=='running').map(run=>run.id))}>{t("清理当前列表的已结束记录","Clear completed runs")}</button></div>
      {historyError && <p className="deep-error" role="alert">{historyError}</p>}{historyError&&shownRuns.length>0&&<p className="warning-text">{t("以下保留上次读取的执行历史。","Showing the last available history.")}</p>}{historyLoading && jobHistory?.jobId === historyJob && <p className="muted" role="status">{t("正在更新执行历史…","Refreshing history…")}</p>}{historyLoading && jobHistory?.jobId !== historyJob ? <div className="deep-loading"><Spinner />{t("读取执行历史","Loading run history…")}</div> : !shownRuns.length ? historyError||!historyJob&&!tasksTrusted ? null : <Empty title={t("还没有执行记录","No runs yet")} description={t("手动执行任务或等待计划触发，结果与失败原因都会保留。","Run a task now or wait for its schedule.")} /> : <div className="deep-inbox">{shownRuns.map(run => <article className="deep-message" key={run.id}><header><h3>{run.jobName}</h3><span className={'status ' + (run.status === 'succeeded' ? 'active' : run.status === 'failed' || run.status === 'interrupted' ? 'cancelled' : '')}>{runNames[run.status]}</span></header><div className="deep-job-meta"><time>{date(run.startedAt)}</time><span>{run.trigger === 'manual' ? t('手动触发',"Manual") : t('计划触发',"Scheduled")}</span>{run.scheduledFor && <span>{t("计划于","Scheduled for ")} {date(run.scheduledFor)}</span>}<span>{run.completedAt ? `${run.status === 'succeeded' ? '完成于' : '结束于'} ${date(run.completedAt)}` : t('等待完成',"Pending")}</span></div>{run.error && <p className="deep-error" role="alert">{run.error}</p>}{run.output && <div className="markdown"><ReactMarkdown>{run.output.length>700?run.output.slice(0,700)+'\n\n…':run.output}</ReactMarkdown></div>}<button className="button small" style={{marginTop:12}} onClick={()=>setDetails({kind:'run',id:run.id})}>{t("查看完整结果","View result")}</button>{run.status==='running'&&<button type="button" className="button small" disabled={!!cancelBusy||!tasksTrusted} onClick={()=>void cancelRun(run.id)}>{t("取消本次运行","Cancel run")}</button>}</article>)}</div>}
    </section> : <section>
      <div className="deep-report-toolbar"><button className="button small" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(value => !value)}>{unreadOnly ? <Mail size={13} /> : <MailOpen size={13} />}{unreadOnly ? t('仅看未读','Unread') : t('全部消息','All messages')}</button><button className="button small" disabled={!!busy || !inboxTrusted || !unread} onClick={() => void mutate('read-all', readLoadedNotifications,t('已将当前列表标为已读','Marked listed messages as read'))}><CheckCheck size={13} />{t('全部已读','Mark all read')}</button><small className="muted">{inboxTrusted ? t(`${unread} 条未读`,`${unread} unread`) : t('待核对','Unconfirmed')}</small></div>
      {!inboxTrusted&&<p className="warning-text" role="status">{inboxLoaded?t('消息读取失败，以下保留上次列表。重新读取成功前暂停标记和删除。',"Showing previous messages. Refresh before changing them."):t('消息尚未读取成功，请点击上方重试。',"Messages unavailable. Retry above.")}</p>}
      {!shownNotifications.length ? inboxTrusted && <Empty title={unreadOnly?t('没有未读消息','No unread messages'):t('暂无消息','No messages')} action={unreadOnly?<button className="button" onClick={()=>setUnreadOnly(false)}>{t('查看全部消息','Show all messages')}</button>:undefined}/> : <div className="terminal-inbox"><nav aria-label={t('消息列表','Messages')}>
        {shownNotifications.map(row=><button key={row.id} aria-current={row.id===message?.id} onClick={()=>{setSelection(row.id);if(row.kind==='announcement')void send('/ops/notice',{id:row.id,field:'seen'}).catch(()=>{})}}><small>{!row.read&&<i/>}{kindName(row.kind)} · {date(row.createdAt)}</small><strong>{row.title}</strong></button>)}
      </nav>
      {message?<article className="deep-message" key={message.id}><header><h3>{message.title}</h3><time>{date(message.createdAt)}</time></header><div className="markdown"><ReactMarkdown>{message.body}</ReactMarkdown></div><div className="deep-actions" style={{marginTop:12}}>
        {message.kind==='announcement'?message.path&&<a className="button small" href={message.path} onClick={()=>void send('/ops/notice',{id:message.id,field:'clicked'}).catch(()=>{})}>{message.button||t('前往查看','Open')}</a>:<button className="button small" onClick={()=>setDetails({kind:'notification',id:message.id})}>{t('查看详情','Details')}</button>}
        <button className="button small" disabled={!!busy || !inboxTrusted} onClick={() => void mutate(`read:${message.id}`, () => send(`/notifications/${encodeURIComponent(message.id)}`, { read: !message.read }, 'PATCH').then(value => readNotificationSaved(value, message, !message.read)), message.read ? t('已标为未读','Marked as unread') : t('已标为已读','Marked as read'))}>{message.read ? <Mail size={12} /> : <MailOpen size={12} />}{message.read ? t('标为未读','Mark unread') : t('标为已读','Mark read')}</button>
        <button className="icon-btn" title={t('删除消息','Delete')+' '+message.title} disabled={!!busy || !inboxTrusted} onClick={() => void mutate(`delete-message:${message.id}`, () => api(`/notifications/${encodeURIComponent(message.id)}`, { method: 'DELETE' }).then(value => readNotificationDeleted(value, message.id)),t('消息已删除','Deleted'))}><Trash2 size={14} /></button>
      </div></article>:<div className="terminal-empty"><MailOpen size={23}/>{t('未选择消息','No message selected')}</div>}</div>}
    </section>}
    {editor && <Modal title={editor === 'new' ? t('新建自动化任务',"New task") : t('编辑自动化任务',"Edit task")} wide onClose={() => { if (!editorBusy) setEditor(null); }}><AutomationForm initial={editor === 'new' ? undefined : editor} recovery={editor === 'new' ? pendingCreate ?? undefined : undefined} strategies={strategies} strategiesTrusted={strategiesTrusted} onBusy={setEditorBusy} onSave={saveJob} /></Modal>}
    {deleting && <Modal title={t("删除自动化任务","Delete task")} onClose={() => { if (!busy) setDeleting(null); }}><div className="deep-form"><p>{t("删除“","Deleting “")}{deleting.name}{t("”后将停止其计划，并取消尚未完成的结果提交。已有执行历史和消息仍可查看。","” stops future runs and cancels unfinished submissions. Past runs and messages remain available.")}</p><div className="deep-actions"><button className="button" onClick={() => setDeleting(null)} disabled={!!busy}>{t("取消","Cancel")}</button><button className="button primary" disabled={!!busy || !tasksTrusted} onClick={async () => { const id = deleting.id; if (await mutate(`delete:${id}`, () => send(`/automations/${id}`, { expectedRevision: deleting.revision }, 'DELETE').then(readAutomationDeleted), '任务已删除')) { if (historyJob === id) setHistoryJob(''); setDeleting(null); } }}>{!!busy && <Spinner />}{t("确认删除","Delete")}</button></div></div></Modal>}
    {clearRuns&&<Modal title={t("清理执行历史","Clear run history")} onClose={()=>{if(!busy)setClearRuns(null)}}><div className="deep-form"><p>{t("将清理当前列表中选定的","Clear the ")}{clearRuns.length}{t("条已结束记录。不会删除报告和消息；旧消息会说明执行记录已不可用。同一请求编号仍不会再次执行。清理后无法恢复，请先导出需要保留的资料。"," selected completed runs. Reports and messages remain. The same request ID will not run twice.")}</p><div className="deep-actions"><button className="button" disabled={!!busy} onClick={()=>setClearRuns(null)}>{t("取消","Cancel")}</button><button className="button" disabled={!!busy} onClick={()=>void exportAll()}>{t("先导出全部","Export first")}</button><button className="button primary" disabled={!!busy||!tasksTrusted} onClick={async()=>{const ids=clearRuns;if(await mutate('clear-runs',async()=>{const raw=await send('/automations/runs',{ids},'DELETE');const result=z.object({ok:z.literal(true),requestedIds:z.array(z.string()),ids:z.array(z.string())}).safeParse(raw);if(!result.success||result.data.requestedIds.length!==ids.length||result.data.requestedIds.some((id,i)=>id!==ids[i])||new Set(result.data.ids).size!==result.data.ids.length||result.data.ids.some(id=>!ids.includes(id)))throw new Error('尚未确认清理结果，请刷新核对。')},'选定执行历史已清理，报告和站内消息仍保留'))setClearRuns(null)}}>{t("确认清理","Clear ")}{clearRuns.length}{t("条"," runs")}</button></div></div></Modal>}
    {details&&<ResultDetails source={details} onClose={()=>setDetails(null)}/>} 
  </div>;
}

function AutomationForm({ initial, recovery, strategies, strategiesTrusted, onSave, onBusy }: { initial?: AutomationJob; recovery?: PendingAutomation; strategies: AutomationStrategyOption[]; strategiesTrusted: boolean; onSave: (input: JobInput) => Promise<void>; onBusy: (busy: boolean) => void }) { const tr=useText();
  const source = initial ?? recovery;
  const {actionNames,scheduleNames,weekdays}=taskLabels[getLanguage()];
  const [name, setName] = useState(source?.name ?? ''), [action, setAction] = useState<AutomationJob['action']>(source?.action ?? 'reminder'), [prompt, setPrompt] = useState(source?.prompt ?? ''), [symbol, setSymbol] = useState(source?.symbol ?? 'BTCUSDT'), [interval, setInterval] = useState<Interval>(source?.interval ?? '1h'), [strategyId, setStrategyId] = useState(source?.strategyId ?? '');
  const [scheduleType, setScheduleType] = useState<AutomationSchedule['type']>(source?.schedule.type ?? 'daily'), [timezone, setTimezone] = useState(source?.schedule.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Shanghai'), [value, setValue] = useState(source?.schedule.value ?? '09:30'), [enabled, setEnabled] = useState(source?.enabled ?? true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [reportMemoryOptions,setReportMemoryOptions]=useState<ReportMemorySelection>(()=>source?.reportMemoryOptions??publicReportMemory()),[memoryAuthorized,setMemoryAuthorized]=useState(()=>Boolean(initial?.reportMemoryConfirmedAt||recovery?.reportMemoryConfirmed));
  const selectedStrategy = strategies.find(row => row.id === strategyId);
  const [missedPolicy,setMissedPolicy]=useState<AutomationMissedPolicy>(()=>automationMissedPolicy(source?.missedPolicy)),[previewReady,setPreviewReady]=useState(false),[pickerOpen,setPickerOpen]=useState(false);
  const [requestId] = useState(() => recovery?.requestId ?? crypto.randomUUID()), [baseRevision] = useState(initial?.revision);
  const [conflict, setConflict] = useState(false);
  const submitted = useRef<JobInput | null>(recovery ?? null);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
  const input = (): JobInput => ({ name: name.trim(), action, prompt: prompt.trim(), symbol, interval, ...(action === 'strategy_check' ? { strategyId } : {}), schedule: { type: scheduleType, timezone, value: scheduleType === 'manual' ? '' : scheduleType === 'once' ? new Date(value).toISOString() : value.trim() }, missedPolicy, enabled, ...(action === 'market_report' ? {reportMemoryOptions,reportMemoryConfirmed:memoryAuthorized} : {}), ...(initial ? { expectedRevision: baseRevision } : { requestId }) });
  const changeSchedule = (type: AutomationSchedule['type']) => { setScheduleType(type); setValue(({ manual: '', once: new Date(Date.now() + 3600000).toISOString(), interval: 'PT15M', daily: '09:30', weekly: '1 09:30', cron: '0 9 * * 1-5' })[type]); };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (busy || conflict) return; setError('');
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone });
      if (!submitted.current && !previewReady) throw new Error('请等待当前计划预览核对成功后再保存。');
      if (!submitted.current && scheduleType === 'once' && (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) || !Number.isFinite(Date.parse(value)) || Date.parse(value) <= Date.now())) throw new Error('请输入带 Z 或时区偏移的未来 ISO 时间，例如 2026-11-04T09:30:00+08:00');
      if (!submitted.current && action === 'strategy_check' && !strategiesTrusted) throw new Error('关联策略列表尚未核对，请刷新任务列表后重试。');
      if (!submitted.current && action === 'strategy_check' && (!selectedStrategy || enabled && selectedStrategy.status !== 'active')) throw new Error('启用任务需关联正在监控的个人策略，也可先保存为暂停任务');
      if (!submitted.current && action === 'market_report' && reportMemoryOptions.personalDataMode === 'include' && !memoryAuthorized) throw new Error('请明确确认此任务每次运行的个人资料范围。');
      setBusy(true);
      submitted.current ??= input();
      await onSave(submitted.current);
    } catch (e) { setError((e as Error).message); if (e instanceof ApiError) { if (e.status === 409) setConflict(true); else if (e.status === 400 || e.status === 404) submitted.current = null; } } finally { setBusy(false); }
  };
  const intervalMatch = value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  return <form className="deep-form" onSubmit={submit}>
    <div className="deep-callout">{tr("研究服务运行期间按计划执行，结果进入工作区收件箱。暂停只停止后续调度；取消本次运行只停止本次结果等待与提交，不会停用后续计划。修改配置会取消旧配置尚未完成的结果提交。","Tasks run while the service is active. Pause stops future runs. Cancel only stops this run.")}</div>
    {recovery && <p className="warning-text" role="status">{tr("已恢复上次提交的内容。确认会取回同一任务；原时间已过期或关联策略已变化时，也会先核对保存结果。","Original request restored. Check the result even if the scheduled time or linked strategy has changed.")}</p>}
    <fieldset className="preferences-form-body" disabled={busy || Boolean(submitted.current)}>
    <Field label={tr("任务名称","Task name")}><input required maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder={tr("例如：每日 BTC 行情观察","e.g. Daily BTC review")} /></Field>
    <Field label={tr("任务动作","Action")}><select aria-label={tr("任务动作","Action")} value={action} onChange={e => setAction(e.target.value as AutomationJob['action'])}>{Object.entries(actionNames).map(([key, label]) => <option disabled={key!=='reminder'} key={key} value={key}>{label}{key==='reminder'?'':tr(' · 暂停'," · Paused")}</option>)}</select></Field>
    {action === 'market_report' && <div className="form-row"><Field label={tr("交易对","Market")}><input aria-label={tr("交易对","Market")} required minLength={3} maxLength={41} list="automation-market-symbols" value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} placeholder={tr("BTC/USDT 或 ETH/BTC","BTC/USDT or ETH/BTC")}/></Field><Field label={tr("K 线周期","Interval")}><select aria-label={tr("K 线周期","Interval")} value={interval} onChange={e => setInterval(e.target.value as Interval)}>{intervals.map(item => <option key={item}>{item}</option>)}</select></Field></div>}
    {action==='market_report'&&<><datalist id="automation-market-symbols">{SYMBOLS.map(item=><option key={item} value={item}/>)}</datalist><small className="muted">{tr("支持任意公开现货交易对；执行时核对实际行情来源和计价币种。","Public spot pairs only. Source and quote currency are checked when the task runs.")}</small><button type="button" className="button small" onClick={()=>setPickerOpen(value=>!value)}>{pickerOpen?tr('收起交易对目录',"Hide markets"):tr('从交易对目录选择',"Select market")}</button>{pickerOpen&&<MarketPicker current={symbol} onSelect={symbol=>{setSymbol(symbol);setPickerOpen(false)}}/>}</>}
    {action === 'strategy_check'&&!strategiesTrusted&&<p className="warning-text" role="status">{tr("关联策略列表尚未核对，暂不能提交新的策略检查任务。","Strategy list unavailable. New checks are paused.")}</p>}
    {action === 'strategy_check' && <Field label={tr("关联个人策略","Linked strategy")} hint={enabled ? tr('仅检查已确认且正在监控的策略；任务不会替你启用策略。',"Only monitored strategies are checked.") : tr('暂停任务可先关联已有策略；恢复任务前需确认并启用策略监控。',"Link a strategy now and enable monitoring before resuming.")}><select aria-label={tr("关联个人策略","Linked strategy")} required value={strategyId} onChange={e => setStrategyId(e.target.value)}><option value="">{enabled?tr('选择监控中的策略',"Select active strategy"):tr('选择已有策略',"Select strategy")}</option>{strategies.map(strategy => <option key={strategy.id} value={strategy.id} disabled={enabled && strategy.status !== 'active'}>{strategy.name} · {strategy.status === 'active' ? tr('监控中',"Monitoring") : strategy.status === 'draft' ? tr('待确认',"Pending") : tr('已暂停',"Paused")}</option>)}</select>{(enabled?!strategies.some(strategy => strategy.status === 'active'):!strategies.length) && <small className="warning-text">{enabled?tr('请先在个人策略工作室核对规则、确认并启用监控。',"Review the rules and enable monitoring in the strategy studio."):tr('还没有个人策略，请先创建并核对规则。',"Create and review a strategy first.")}</small>}</Field>}
    <Field label={action === 'reminder' ? tr('提醒内容',"Reminder") : tr('研究重点',"Focus")} hint={action === 'market_report' ? tr('行情报告需要已连接的模型，使用所选周期的收盘行情。',"Reports require a connected model and use closed candles.") : undefined}><textarea rows={3} required={action === 'reminder'} maxLength={action === 'reminder' ? 4000 : 8000} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder={action === 'reminder' ? tr('提醒自己检查持仓与风险预算…',"Review positions and risk budget…") : tr('例如：重点分析近期波动和需要继续观察的条件…',"e.g. Recent volatility and levels to watch…")} /></Field>
    {action === 'market_report' && <ReportMemoryOptions kind="market-observation" symbol={symbol} focus={prompt} value={reportMemoryOptions} onChange={value=>{setReportMemoryOptions(value);setMemoryAuthorized(false)}} disabled={busy||Boolean(submitted.current)} automatic authorized={memoryAuthorized} onAuthorize={setMemoryAuthorized}/>}
    <div className="form-row"><Field label={tr("执行计划","Schedule")}><select aria-label={tr("执行计划","Schedule")} value={scheduleType} onChange={e => changeSchedule(e.target.value as AutomationSchedule['type'])}>{Object.entries(scheduleNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field><Field label={tr("计划时区","Time zone")} hint={tr("使用 IANA 时区；夏令时跳过的时刻不补跑，重复的时刻只执行一次。","IANA zone. Missing DST times are skipped and repeated times run once.")}><input required maxLength={100} list="automation-timezones" value={timezone} onChange={e => setTimezone(e.target.value)} /><datalist id="automation-timezones">{['Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'UTC', 'America/New_York', 'Europe/London'].map(item => <option key={item} value={item} />)}</datalist></Field></div>
    {scheduleType === 'once' && <Field label={tr("执行时间（ISO，含时区偏移）","Time (ISO with offset)")} hint={tr("例如 2026-10-24T09:30:00+08:00。保存为同一个绝对时间点。","e.g. 2026-10-24T09:30:00+08:00. Stored as an absolute time.")}><input required value={value} onChange={e => setValue(e.target.value)} /></Field>}
    {scheduleType === 'interval' && <Field label={tr("间隔分钟","Interval (minutes)")} hint={tr("至少 5 分钟，最多 525600 分钟","5–525600 minutes")}><input type="number" required min={5} max={525600} step={1} value={intervalMatch ? Number(intervalMatch[1] || 0) * 60 + Number(intervalMatch[2] || 0) : ''} onChange={e => setValue(e.target.value ? `PT${e.target.value}M` : '')} /></Field>}
    {scheduleType === 'daily' && <Field label={tr("每天执行时间","Daily at")}><input type="time" required value={value} onChange={e => setValue(e.target.value)} /></Field>}
    {scheduleType === 'weekly' && <div className="form-row"><Field label={tr("星期","Weekday")}><select aria-label={tr("星期","Weekday")} value={value.split(' ')[0] || '1'} onChange={e => setValue(`${e.target.value} ${value.split(' ')[1] || '09:30'}`)}>{weekdays.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></Field><Field label={tr("执行时间","Run at")}><input aria-label={tr("执行时间","Run at")} type="time" required value={value.split(' ')[1] || '09:30'} onChange={e => setValue(`${value.split(' ')[0] || '1'} ${e.target.value}`)} /></Field></div>}
    {scheduleType === 'cron' && <Field label={tr("五段 Cron","Cron expression")} hint={tr("分钟 小时 日期 月份 星期（0或7为周日）。例如 0 9 * * 1-5：工作日09:00。日期和星期均指定时，满足任一项即执行。","Minute, hour, day, month, weekday. 0 or 7 is Sunday. Example: 0 9 * * 1-5 for weekdays at 09:00.")}><input required maxLength={120} value={value} onChange={e => setValue(e.target.value)} placeholder="0 9 * * 1-5" /></Field>}
    <label className="deep-checkbox"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />{scheduleType === 'manual' ? tr('启用任务（通过“立即执行”触发）',"Enable manual runs") : tr('保存后启用此计划',"Enable after saving")}</label>
    {scheduleType!=='manual'&&<div className="form-row"><Field label={tr("错过计划时","Missed runs")}><select aria-label={tr("错过计划时","Missed runs")} value={missedPolicy.mode} onChange={e=>setMissedPolicy(e.target.value==='skip'?{mode:'skip'}:{mode:'latest',maxLatenessSeconds:3600})}><option value="latest">{tr("窗口内只执行一次当前观察","Run once within the window")}</option><option value="skip">{tr("超过90秒就跳过","Skip if over 90 seconds late")}</option></select></Field>{missedPolicy.mode==='latest'&&<Field label={tr("最大延迟分钟","Maximum delay (minutes)")} hint={tr("5至1440分钟，超过窗口会记录为跳过。","5–1440 minutes. Later runs are marked skipped.")}><input type="number" required min={5} max={1440} step={1} value={missedPolicy.maxLatenessSeconds/60} onChange={e=>setMissedPolicy({mode:'latest',maxLatenessSeconds:Number(e.target.value)*60})}/></Field>}</div>}
    </fieldset>
    {!submitted.current&&<AutomationPlanPreview schedule={{type:scheduleType,timezone,value:scheduleType==='manual'?'':value.trim()}} enabled={enabled} missedPolicy={missedPolicy} onReady={setPreviewReady}/>}
    {error && <p className="deep-error" role="alert">{error}</p>}{conflict ? <p className="warning-text">{tr("当前表单已保留，请导出草稿，关闭后刷新列表，再打开最新任务核对。","Export this draft, close, refresh the list and check the latest task.")}</p> : error && submitted.current && <p className="warning-text">{tr("保存结果待确认；重试会使用同一份内容和请求编号。","Save unconfirmed. Retry uses the same content and request ID.")}</p>}
    <div className="deep-actions"><button type="button" className="button" disabled={busy || scheduleType === 'once' && !Number.isFinite(Date.parse(value))} onClick={() => download('Coink-automation-draft.json', JSON.stringify(submitted.current ?? input(), null, 2), 'application/json')}>{tr("导出任务草稿","Export task draft")}</button><button className="button primary" disabled={busy || conflict || !submitted.current&&!previewReady || !submitted.current&&action==='market_report'&&reportMemoryOptions.personalDataMode==='include'&&!memoryAuthorized || (!submitted.current && action === 'strategy_check' && (!strategiesTrusted || !selectedStrategy || enabled && selectedStrategy.status !== 'active'))}>{busy ? <Spinner /> : <CheckCheck size={14} />}{submitted.current && !conflict ? tr('确认保存结果',"Verify save") : initial ? tr('保存任务修改',"Save task") : tr('创建任务',"Create task")}</button></div>
  </form>;
}


