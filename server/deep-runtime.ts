import { coinkEnv } from '../shared/legacy-coink.ts';
import {nextCandleTime,isCandleTimeAligned} from '../shared/market-intervals.ts';
import {marketSymbolSchema, marketRequestMatches} from '../shared/market-symbol.ts';
import { automationMissedPolicySchema, automationMissedPolicy, automationMissedNotice, AUTOMATION_TIMELY_SECONDS, AUTOMATION_RUN_LIMIT, AUTOMATION_JOB_LIMIT } from '../shared/automation-policy.ts';
import { resolveModelSettings } from './model-config.ts';
import { randomUUID } from 'node:crypto';
import type { Application, Request, Response } from 'express';
import { z } from 'zod';
import type { Interval, MarketData } from '../shared/types.ts';
import { liveSnapshotIssue } from '../shared/market-time.ts';
import type { AutomationJob, AutomationRun, AutomationRequest, AutomationSchedule, PersonalStrategy, RunDetails, StrategyEvent, StrategySimulation } from '../shared/runtime.ts';
import {addNotification} from './notifications.ts';
import { INTERVALS, SYMBOLS, getMarket, serverMarketDisabled } from './market.ts';
import { intervalSeconds } from './engine.ts';
import { isStoreWriteBlocked, WorkspaceStorageLimitError, type Store } from './store.ts';
import { validateAutomationSchedule as scheduleSchema, nextAutomationRun as nextRun, previewAutomationPlan } from './automation-schedule.ts';
import { RuntimeError } from './runtime-error.ts';
import { withWorkspace, workspaceId } from './workspace-context.ts';
import { withResourceLease } from './resource-lease.ts';
import { draftResearchWithModel, draftStrategyWithModel } from './model.ts';
import { createResearchDocument, MAX_RESEARCH_REPORTS, reserveResearchReportSlot } from './research-report.ts';
import { computeIndicators } from './engine.ts';
import { savedMarketIdentitySchema, savedMarketProvenanceSchema, savedMarketQualitySchema } from '../shared/market-metadata.ts';
import { researchReportMarkdown } from '../shared/research.ts';
import { reportMemoryOptionsSchema, reportMemoryOptions } from '../shared/report-memory.ts';
import { captureReportMemory, type ReportMemoryReader } from './report-memory.ts';
import { STRATEGY_TEMPLATES, strategyTemplateMaterial } from '../shared/strategy-templates.ts';
import { readPublicText } from './public-http.ts';
import { compileStrategyText, evaluateRules, fingerprint, ruleWarmup, simulateRules, strategyHash, strategySpecSchema } from './strategy-rules.ts';
import { STRATEGY_TEXT_CHARS, strategyMaterialInputSchema, strategyTemplateInputSchema, strategyReviewQuestions } from '../shared/strategy-material.ts';
import { afterBackgroundCursor, advanceBackgroundCursor, backgroundCursors, type BackgroundBudget } from './background-budget.ts';
import { makeStrategySignalEvent, strategyMonitor, strategyMonitoringSample } from './strategy-signal.ts';
import {strategyReviewIssues,strategyReviewMatches,strategyReviewInputSchema,strategySourceKey,strategyMeaningKey} from '../shared/strategy-review.ts';
import { freezeStrategySimulation } from '../shared/strategy-simulation.ts';

const now = () => Math.floor(Date.now() / 1000);
const ids = () => randomUUID();
const intervalSchema = z.enum(INTERVALS);
const symbolSchema = marketSymbolSchema;
const clean = (x: unknown, max: number) => String(x ?? '').replace(/\u0000/g, '').trim().slice(0, max);
const setError = (res: Response, status: number, message: string, code?: string) => res.status(status).json({ error: message, ...(code ? { code } : {}) });
function requireStrategyMaterialReview(strategy:PersonalStrategy){
 if(strategy.sources.some(s=>s.status==='ready'&&s.hash!==fingerprint(s.text)))throw new RuntimeError(409,'strategy_source_changed','材料与保存指纹不一致，请核对来源后重新起草。');
 if(strategyReviewIssues(strategy.sources,strategy.spec).length&&!strategyReviewMatches(strategy))throw new RuntimeError(409,'strategy_material_review_required','材料仍有未转换、未读取或规则映射差异；请在编辑规则中逐项记录改写或排除依据，再明确确认审阅。');
}
function htmlText(raw: string, html: boolean) {
  const stripped = html ? raw.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|article|section|main|li|h[1-6])>/gi, '\n').replace(/<[^>]+>/g, ' ') : raw;
  return stripped.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
async function fetchSource(value: string) {
  const response = await readPublicText(value);
  const text = htmlText(response.text, /html|xhtml/i.test(response.contentType));
  if (!text) throw new Error('页面中没有可读取文本');
  return { url: response.url, text: text.slice(0, STRATEGY_TEXT_CHARS), ...(text.length > STRATEGY_TEXT_CHARS ? { warning: `网页正文共 ${text.length} 字符，当前仅保留前 ${STRATEGY_TEXT_CHARS} 字符；请把剩余正文分段作为文本材料导入。` } : {}) };
}
function addEvent(store: Store, event: Omit<StrategyEvent, 'id' | 'createdAt'>) {
  store.data.strategyEvents.unshift({ ...event, id: ids(), createdAt: now() }); store.data.strategyEvents.length = Math.min(store.data.strategyEvents.length, 5000);
}
const runtime = { mode: coinkEnv(process.env, 'COINK_CLOUDFLARE') === '1' ? 'cloud' as const : 'local' as const, running: false, intervalSeconds: 30,
  notice: coinkEnv(process.env, 'COINK_CLOUDFLARE') === '1' ? '云端按持久游标分批检查，关闭电脑后继续运行；不保证固定30秒采样。行情或服务中断可能形成监测缺口；只读研究，不会下单。' : '本地服务运行期间监测；只读行情，不会下单、调用外部消息或保证离线覆盖。' };
const locks = new Set<string>();
function consumeOnceSchedule(job: AutomationJob) {
  if (job.schedule.type !== 'once' || !job.enabled) return;
  job.enabled = false; job.nextRunAt = null; job.revision++; job.updatedAt = now();
}
function rememberAutomationRun(store: Store, run: AutomationRun) {
  const rows = [run, ...store.data.automationRuns.filter(row => row.id !== run.id)];
  store.data.automationRuns = rows.filter((row, index) => index < AUTOMATION_RUN_LIMIT || row.status === 'running');
}
const parseMarket = async (get: (symbol: string, interval: Interval, limit: number) => Promise<MarketData>, symbol: string, interval: Interval) => {
  const market = await get(symbol, interval, 1000), step = intervalSeconds[interval];
  // Use the returned snapshot's capture time. A request started before a bar
  // closes can return after it closes; request-start time would drop that bar.
  const observedThrough = Math.min(market.updatedAt, now());
  return { market, candles: market.candles.filter(c => nextCandleTime(c.time, interval) <= observedThrough) };
};
function requireClosedMarket(market: MarketData, candles: MarketData['candles'], symbol: string, interval: Interval, minimum: number, allowDemo = false, requireFresh = true) {
  if (!marketRequestMatches(market, symbol) || market.interval !== interval) throw new RuntimeError(502, 'runtime_market_invalid', '行情交易对或周期不匹配。');
  if (market.market && (market.market.type !== 'spot' || market.market.exchange !== market.source || market.market.active === false))
    throw new RuntimeError(502, 'runtime_market_invalid', '行情来源、市场类型或交易状态不一致。');
  if (!allowDemo && (market.isDemo || market.source === 'demo')) throw new RuntimeError(502, 'runtime_market_unavailable', '真实行情不可用，本次未生成行情摘要或策略信号。');
  if (requireFresh) {
    const issue = liveSnapshotIssue({ capturedAt: market.updatedAt, interval, candles: market.candles }, now());
    if (issue) throw new RuntimeError(502, 'runtime_market_stale', issue);
  }
  const step = intervalSeconds[interval];
  if (candles.some((c, i) => !Number.isSafeInteger(c.time) || !isCandleTimeAligned(c.time, interval) || i > 0 && c.time !== nextCandleTime(candles[i - 1].time, interval)
    || ![c.open, c.high, c.low, c.close, c.volume].every(Number.isFinite) || c.low <= 0 || c.high < Math.max(c.open, c.close)
    || c.low > Math.min(c.open, c.close) || c.volume < 0))
    throw new RuntimeError(502, 'runtime_market_invalid', '行情存在缺口或无效K线，本次结果不可用。');
  if (candles.length < minimum) throw new RuntimeError(502, 'runtime_history_insufficient', `已收盘K线不足${minimum}根。`);
  if (requireFresh && now() >= nextCandleTime(nextCandleTime(candles.at(-1)!.time, interval), interval) + 30)
    throw new RuntimeError(502, 'runtime_market_stale', '最新已收盘行情滞后，请等待行情恢复后重试。');
}
const strategyEpochs = new WeakMap<PersonalStrategy, number>();
type StrategyCheckResult = { events: StrategyEvent[]; summary: string; source: MarketData['source']; candleTime: number };
const strategyChecks = new WeakMap<Store, Map<string, Promise<StrategyCheckResult>>>();
const invalidateStrategyCheck = (strategy: PersonalStrategy) => strategyEpochs.set(strategy, (strategyEpochs.get(strategy) ?? 0) + 1);

function checkStrategy(store: Store, strategy: PersonalStrategy, get: typeof getMarket): Promise<StrategyEvent[]> {
  return checkStrategyResult(store, strategy, get).then(result => result.events);
}

function checkStrategyResult(store: Store, strategy: PersonalStrategy, get: typeof getMarket): Promise<StrategyCheckResult> {
  const epoch = strategyEpochs.get(strategy) ?? 0, revision = strategy.revision;
  const key = `${store.path}:${strategy.id}:${revision}:${epoch}`;
  let pending = strategyChecks.get(store);
  if (!pending) { pending = new Map(); strategyChecks.set(store, pending); }
  const existing = pending.get(key);
  if (existing) return existing;
  const requireCurrent = () => {
    if (store.data.strategies.find(s => s.id === strategy.id) !== strategy || strategy.revision !== revision
      || strategy.status !== 'active' || (strategyEpochs.get(strategy) ?? 0) !== epoch)
      throw new RuntimeError(409, 'strategy_changed', '检查期间策略已暂停、修改或删除，本次结果已取消。');
  };
  const request = performStrategyCheck(store, strategy, get, requireCurrent);
  pending.set(key, request);
  const release = () => { if (pending.get(key) === request) pending.delete(key); };
  void request.then(release, release);
  return request;
}

async function performStrategyCheck(store: Store, strategy: PersonalStrategy, get: typeof getMarket, requireCurrent: () => void): Promise<StrategyCheckResult> {
  const priorError = strategy.lastError;
  try {
    requireCurrent();
    requireStrategyMaterialReview(strategy);
    const { market, candles } = await parseMarket(get, strategy.symbol, strategy.interval);
    requireCurrent();
    const spec = strategySpecSchema.parse(strategy.spec);
    const required = Math.max(60, ...spec.entryRules.map(rule => ruleWarmup(rule) + 1));
    requireClosedMarket(market, candles, strategy.symbol, strategy.interval, required);
    const current = candles.at(-1)!, sample = strategyMonitoringSample(strategy, market, candles);
    const monitor = strategyMonitor(strategy, sample.specHash), watermark = monitor.watermarks.find(row => row.key === sample.key);
    const result = (summary: string, events: StrategyEvent[] = []): StrategyCheckResult => ({events,summary,source:market.source,candleTime:current.time});
    const activate = (through: number, matched: boolean) => {
      monitor.lastMarketKey = sample.key; strategy.monitorState = monitor;
      strategy.lastCandle = through; strategy.lastSource = market.source; strategy.lastMatched = matched;
      strategy.lastCheckAt = now(); strategy.lastError = null;
    };
    // Never move a durable watermark backwards, including after pause, restart,
    // clock regression or deletion/trimming of visible events and notifications.
    if (watermark && current.time <= watermark.through) {
      activate(watermark.through, watermark.matched); store.save();
      return result(current.time < watermark.through ? '收到已处理时点之前的行情，保留去重进度，本次不回退或重发信号。' : '此市场与策略版本的K线已处理，本次不重复通知。');
    }
    const switched = monitor.lastMarketKey !== null && monitor.lastMarketKey !== sample.key;
    const baseline = !watermark || monitor.lastMarketKey !== sample.key || strategy.lastCandle === null
      || current.time !== nextCandleTime(watermark.through, strategy.interval);
    if (!watermark && monitor.watermarks.length >= 16) throw new RuntimeError(409, 'strategy_market_limit', '策略已保留16个市场身份的去重进度，未丢弃旧进度或继续生成信号；请核对市场配置。');
    const priorMatched = watermark?.matched ?? false;
    if (watermark) { watermark.through = current.time; watermark.matched = sample.matched; }
    else monitor.watermarks.push({ key: sample.key, through: current.time, matched: sample.matched });
    activate(current.time, sample.matched);
    if (baseline) {
      const summary = switched ? '完整市场身份已切换，重建基线；本根不回补或追溯信号。'
        : watermark ? '监测恢复或出现收盘K线间隔，重建基线；本根不回补信号。' : '已建立完整市场身份的只读基线；记录本根条件状态，不生成追溯信号。';
      addEvent(store,{strategyId:strategy.id,kind:watermark || switched ? 'gap' : 'baseline',message:summary,candleTime:current.time}); store.save(); return result(summary);
    }
    const events: StrategyEvent[] = [];
    if (sample.matched && !priorMatched) {
      const event = makeStrategySignalEvent(strategy, sample);
      if (!store.data.strategyEvents.some(row => row.evidence?.eventKey === event.evidence!.eventKey)
        && !store.data.notifications.some(row => row.strategySignal?.event.evidence?.eventKey === event.evidence!.eventKey)) {
        store.data.strategyEvents.unshift(event); store.data.strategyEvents.length = Math.min(store.data.strategyEvents.length, 5000); events.push(event);
        addNotification(store,{kind:'strategy',title:`策略信号：${strategy.name}`,body:`${sample.market.unifiedSymbol} · ${sample.market.exchange.toUpperCase()} 现货 · ${strategy.interval} · ${strategy.spec.direction==='long'?'做多':'做空'}条件于 ${new Date(nextCandleTime(current.time,strategy.interval)*1000).toISOString()} 收盘由未全部满足变为全部满足。规则 v${strategy.revision}，仅站内研究信号，不会下单。`,strategyId:strategy.id,
          strategySignal:{name:strategy.name,symbol:strategy.symbol,interval:strategy.interval,revision:strategy.revision,version:strategy.version??strategy.revision,direction:strategy.spec.direction,source:market.source,event:structuredClone(event)}});
      }
    }
    store.save();
    return result(events.length ? `发现 ${events.length} 个新信号。` : sample.matched ? '入场条件持续满足，未重复发送信号。' : '已评估新收盘K线，入场条件未全部满足。', events);
  } catch (error) {
    if (isStoreWriteBlocked(error) || error instanceof RuntimeError && error.status === 409) throw error;
    requireCurrent();
    strategy.lastCandle = null; strategy.lastSource = null; strategy.lastMatched = false;
    if (strategy.monitorState) strategy.monitorState.lastMarketKey = null;
    strategy.lastCheckAt = now(); strategy.lastError = error instanceof RuntimeError ? error.message : '行情检查失败，未生成策略信号，请稍后重试。';
    addEvent(store,{strategyId:strategy.id,kind:'error',message:strategy.lastError});
    if (priorError !== strategy.lastError) addNotification(store,{kind:'error',title:`策略监控异常：${strategy.name}`,body:strategy.lastError,strategyId:strategy.id});
    store.save();
    throw new RuntimeError(502, 'strategy_check_failed', strategy.lastError);
  }
}
function makeRuntime(store: Store, get: typeof getMarket, options: { intervalMs?: number; reportModel?: typeof draftResearchWithModel; memory?: ReportMemoryReader } = {}) {
  const marketChecksEnabled = get !== getMarket;
  let timer: NodeJS.Timeout | null = null, ticking = false, stopped = false, generation = 0, inFlightJobs = 0;
  const running = { ...runtime, running: false, marketChecksEnabled, notice: marketChecksEnabled ? runtime.notice : '服务端行情已停用。行情报告和策略监测暂停，定时文字提醒仍可运行。' };
  const activeRuns = new Map<string, AbortController>();
  const retryAt = new Map<string, number>();
  const status = () => ({ ...running, recoveryPending, storageRetries: [...retryAt].flatMap(([id,at]) => {
    const job = store.data.automations.find(j => j.id === id && j.enabled);
    return job ? [{ id, name: job.name, at }] : [];
  }) });
  function finishReminder(job: AutomationJob, run: AutomationRun, request?: AutomationRequest) {
    // Nothing leaves the process. Publish the occurrence, result, request receipt
    // and local notification together, never a separately committed running row.
    const at = now(), after = { ...job, lastRunAt: at, updatedAt: at };
    consumeOnceSchedule(after);
    after.nextRunAt = after.enabled ? nextRun(after.schedule, at, at) : null;
    const policy = automationMissedPolicy(job.missedPolicy);
    const window = policy.mode === 'skip' ? AUTOMATION_TIMELY_SECONDS : policy.maxLatenessSeconds;
    const late = run.scheduledFor === undefined ? 0 : at - run.scheduledFor;
    run.completedAt = at;
    if (late > window) {
      run.status = 'skipped';
      run.error = '计划延迟 ' + late + ' 秒，超过 ' + window + ' 秒窗口，本次已跳过。' + automationMissedNotice(policy);
    } else {
      run.status = 'succeeded';
      run.output = clean(job.prompt,4000);
    }
    const data = store.data;
    const notice = {
      id: ids(), createdAt: at, read: false, kind: 'automation' as const, jobId: job.id, runId: run.id,
      title: (run.error ? '任务跳过：' : '任务完成：') + job.name,
      body: run.error ?? (run.output.length > 1000 ? run.output.slice(0,1000) + '\n\n内容较长，查看详情可读取完整结果。' : run.output),
    };
    store.commitReminder({
      automations: data.automations.map(j => j === job ? after : j),
      automationRuns: [run,...data.automationRuns].filter((row,i) => i < AUTOMATION_RUN_LIMIT || row.status === 'running'),
      notifications: [notice,...data.notifications].slice(0,2000),
      ...(request ? { automationRequests: [request,...(data.automationRequests ?? [])] } : {}),
    });
    retryAt.delete(job.id);
    return run;
  }
  function cancelRun(runId: string) {
    const run = store.data.automationRuns.find(row => row.id === runId);
    if (!run) throw new RuntimeError(404, 'automation_run_missing', '执行记录不存在或已超出保留范围。');
    if (run.status !== 'running') return { run, replayed: true };
    const controller = activeRuns.get(`${store.path}:${runId}`);
    run.status = controller ? 'cancelled' : 'interrupted'; run.completedAt = now(); run.output = '';
    run.errorCode = controller ? 'automation_cancelled' : 'automation_interrupted'; run.errorStatus = 409;
    run.error = controller ? '已取消本次运行的结果等待与提交；后续计划保持原状。已经发出的模型请求及其用量可能无法撤回，独立策略监控继续运行。'
      : '未找到仍在运行的实例，已记录为中断；原外部请求结果未知，没有重新执行。';
    addNotification(store, {kind:'error',title:`任务${controller ? '取消' : '中断'}：${run.jobName}`,body:run.error,jobId:run.jobId,runId:run.id});
    store.save();
    // Save the user's intent before aborting. A rejected write must not cancel work.
    controller?.abort(new RuntimeError(409, 'automation_cancelled', run.error));
    return {run, replayed:false};
  }
  async function executeJob(job: AutomationJob, trigger: 'manual'|'schedule', scheduledFor?: number, request?: AutomationRequest): Promise<AutomationRun> {
    if (!marketChecksEnabled && job.action !== 'reminder') throw serverMarketDisabled();
    const lock = `${store.path}:${job.id}`, startedGeneration = generation;
    const controller = new AbortController(); let run: AutomationRun | undefined;
    if (locks.has(lock)) throw new RuntimeError(409, 'automation_busy', '此任务已有运行中的实例，请等待本次执行结束。');
    const requireCurrent = () => {
      controller.signal.throwIfAborted();
      // Configuration edits replace the job object. Pause/resume only change
      // scheduling state and do not cancel an execution already in progress.
      if (stopped || generation !== startedGeneration || store.data.automations.find(j => j.id === job.id) !== job)
        throw new RuntimeError(409, 'automation_changed', '执行期间任务已修改、删除或服务已停止，本次结果已取消。');
    };
    requireCurrent(); locks.add(lock); inFlightJobs++;
    try {
      run = { id: request?.resourceId ?? ids(), jobId: job.id, jobName: job.name, trigger, ...(scheduledFor ? { scheduledFor } : {}), status: 'running', createdAt: now(), startedAt: now(), completedAt: null, output: '', jobSnapshot: structuredClone(job) };
      if (job.action === 'reminder') return finishReminder(job, run, request);
      activeRuns.set(`${store.path}:${run.id}`, controller);
      // Receipts outlive display history so an old request can never execute again.
      if (request) (store.data.automationRequests ??= []).unshift(request);
      rememberAutomationRun(store, run);
      // Reserve this occurrence with its run before starting external work.
      // A restart cannot safely retry an external request of unknown outcome.
      consumeOnceSchedule(job);
      if (trigger === 'schedule' && job.enabled && job.schedule.type !== 'once')
        job.nextRunAt = nextRun(job.schedule, now(), job.lastRunAt);
      store.save();
      try {
        const policy = automationMissedPolicy(job.missedPolicy), maxLateness = policy.mode === 'skip' ? AUTOMATION_TIMELY_SECONDS : policy.maxLatenessSeconds;
        if (trigger === 'schedule' && scheduledFor !== undefined && now() - scheduledFor > maxLateness) {
          run.status = 'skipped'; run.completedAt = now(); run.error = `计划已延迟 ${now() - scheduledFor} 秒，超过本任务的 ${maxLateness} 秒窗口，本次已跳过。${automationMissedNotice(policy)}`;
          addNotification(store, {kind:'automation',title:`任务跳过：${job.name}`,body:run.error,jobId:job.id,runId:run.id});
        }
        else if (job.action === 'strategy_check') {
          const strategy = store.data.strategies.find(s => s.id === job.strategyId);
          if (!strategy || strategy.status !== 'active') throw new RuntimeError(409, 'strategy_not_active', '关联策略不存在或未启用，任务不会隐式激活策略。');
          const result = await checkStrategyResult(store, strategy, get);
          requireCurrent();
          run.output = `${strategy.name} · ${strategy.symbol} ${strategy.interval}：检查完成。${result.summary}\n\n来源：${result.source.toUpperCase()}。最近K线收盘时间：${new Date((nextCandleTime(result.candleTime,strategy.interval)) * 1000).toISOString()}。只读监测，不会下单。`;
        } else {
          const settings = resolveModelSettings({ ...store.data.settings });
          if (settings.provider === 'local') throw new RuntimeError(409, 'research_model_required', '模型未连接，未生成报告。');
          if (store.data.reports.length >= MAX_RESEARCH_REPORTS)
            throw new RuntimeError(409, 'report_limit', '报告库已满，请先导出并删除不再需要的报告。');
          const memoryOptions = reportMemoryOptions(job.reportMemoryOptions);
          if (memoryOptions.personalDataMode === 'include' && !job.reportMemoryConfirmedAt) throw new RuntimeError(409, 'report_memory_confirmation_required', '此任务尚未确认个人资料授权；请编辑并明确保存，未请求模型。');
          const scope = captureReportMemory({ kind: 'market-observation', symbol: job.symbol, focus: clean(job.prompt, 8000), options: memoryOptions, automatic: true }, options.memory);
          if (scope) run.personalContext = scope.context;
          const validateScope = () => { requireCurrent(); scope?.validate(); };
          const { market, candles } = await parseMarket(get, job.symbol, job.interval);
          validateScope();
          requireCurrent();
          requireClosedMarket(market, candles, job.symbol, job.interval, 30);
          const rows = candles.slice(-30), first = rows[0], last = rows.at(-1)!, high = Math.max(...rows.map(x => x.high)), low = Math.min(...rows.map(x => x.low));
          const summary = `${job.symbol} ${job.interval} 公开现货行情观察：最近30根收盘 ${first.close} → ${last.close}（${((last.close/first.close-1)*100).toFixed(2)}%），样本区间最低 ${low}、最高 ${high}。来源：${market.source}。最近收盘时间：${new Date((nextCandleTime(last.time,job.interval)) * 1000).toISOString()}。`;
          {
            const identity = savedMarketIdentitySchema.safeParse(market.market), provenance = savedMarketProvenanceSchema.safeParse(market.provenance), quality = savedMarketQualitySchema.safeParse(market.quality);
            if (!identity.success || !provenance.success || !quality.success || identity.data.exchange !== market.source || identity.data.active === false
              || provenance.data.verification !== 'server-fetched' || !['live','partial'].includes(quality.data.status) || quality.data.mode !== 'live'
              || quality.data.observedAt !== market.updatedAt || provenance.data.fetchedAt !== market.updatedAt)
              throw new RuntimeError(502, 'research_market_identity_missing', '行情缺少一致的市场身份、采集来源或实时状态，未请求模型。');
            if (candles.length < 50) throw new RuntimeError(502, 'research_data_missing', '连续已收盘行情不足50根，未生成 AI 行情研究。');
            const evidenceBars = candles.slice(-120), indicator = computeIndicators(evidenceBars);
            const indicatorDetail = `${identity.data.exchange.toUpperCase()} 现货 ${identity.data.unifiedSymbol}（计价 ${identity.data.quote}）· ${job.interval}；以 A3 的 ${evidenceBars.length} 根已收盘K线计算：EMA20=${indicator.ema20}；EMA50=${indicator.ema50}；RSI14=${indicator.rsi}。指标仅描述这个冻结窗口，不含形成中K线，不代表方向概率。${market.warning ?? ''}`;
            const releaseSlot = reserveResearchReportSlot(store);
            try {
              const report = await createResearchDocument(settings, { id: run.id, kind: 'market-observation', symbol: job.symbol, days: null,
                focus: clean(job.prompt, 8000), snapshotAt: market.updatedAt, isDemo: false, requestKey: `automation:${run.id}`,
                origin: { type: 'automation', jobId: job.id, jobName: job.name }, evidence: [
                  { id: 'A1', label: '最近30根已收盘K线统计', detail: summary },
                  { id: 'A2', label: '同一冻结窗口的已收盘指标', detail: indicatorDetail },
                  { id: 'A3', label: '冻结市场身份与原始已收盘K线', detail: JSON.stringify({market:identity.data,source:market.source,interval:job.interval,capturedAt:market.updatedAt,provenance:provenance.data,quality:quality.data,candles:evidenceBars}) },
                ], personalContext: scope!.context }, { model: options.reportModel, signal: controller.signal, validateScope, beforeDispatch: () => { requireCurrent(); scope!.beforeDispatch(); } });
              requireCurrent();
              if (store.data.reports.length >= MAX_RESEARCH_REPORTS) throw new RuntimeError(409, 'report_limit', '报告库已满，本次结果未保存。');
              validateScope();
              store.data.reports.unshift(report); run.reportId = report.id; run.output = researchReportMarkdown(report);
            } finally { releaseSlot(); }
          }
        }
        requireCurrent();
        if (run.status === 'running') {
          run.status = 'succeeded'; run.completedAt = now();
          const report = run.reportId ? store.data.reports.find(row=>row.id===run!.reportId) : undefined;
          const body = report ? `${job.symbol} · ${job.interval} 行情报告已保存。\n\n${report.draft.summary}\n\n查看详情可核对完整报告、来源与冻结依据。`
            : run.output.length>1000 ? `${run.output.slice(0,1000)}\n\n内容较长，查看详情可读取完整结果。` : run.output;
          addNotification(store,{kind:'automation',title:`任务完成：${job.name}`,body,jobId:job.id,runId:run.id,...(run.reportId?{reportId:run.reportId}:{})});
        }
      } catch (error) {
        if (isStoreWriteBlocked(error)) throw error;
        if (run.status !== 'cancelled') {
        try { requireCurrent(); } catch (changed) { error = changed; }
        const cancelled = error instanceof RuntimeError && ['automation_changed', 'automation_cancelled', 'strategy_changed'].includes(error.code);
        run.status = cancelled ? 'cancelled' : 'failed'; run.output = '';
        run.error = error instanceof RuntimeError ? error.message : '任务执行失败，请检查行情连接后重试。'; run.completedAt = now();
        if (error instanceof RuntimeError && error.status >= 400 && error.status <= 599) {
          run.errorCode = error.code; run.errorStatus = error.status;
          if (error.retryAfterSeconds !== undefined) run.retryAfterSeconds = error.retryAfterSeconds;
        }
        addNotification(store,{kind:'error',title:`任务${cancelled ? '取消' : '失败'}：${run.jobName}`,body:run.error,jobId:job.id,runId:run.id});
        }
      }
      // A result from an old configuration must never overwrite a replacement plan.
      if (!stopped && generation === startedGeneration && store.data.automations.find(j => j.id === job.id) === job) {
        job.lastRunAt = now(); job.updatedAt = now();
        job.nextRunAt = job.enabled && !stopped ? nextRun(job.schedule, now(), job.lastRunAt) : null;
      }
      rememberAutomationRun(store, run); store.save(); return run;
    } finally { if (run) activeRuns.delete(`${store.path}:${run.id}`); locks.delete(lock); inFlightJobs--; }
  }
  const tick = (budget?: BackgroundBudget) => withResourceLease(() => performTick(budget));
  async function performTick(budget?: BackgroundBudget) {
    if(ticking || stopped)return; ticking=true;
    const available = () => !stopped && (budget?.shouldContinue?.() ?? true);
    try {
      if (recoveryPending) { initialize(true); if (recoveryPending) return; }
      const cursors = budget ? backgroundCursors(store.path) : undefined;
      const active = marketChecksEnabled ? store.data.strategies.filter(strategy => strategy.status === 'active') : [];
      const strategies = budget ? afterBackgroundCursor(active, cursors?.strategies).slice(0, budget.maxStrategies ?? Infinity) : active;
      for (const strategy of strategies) {
        if (!available()) return;
        if (budget) advanceBackgroundCursor(store.path, 'strategies', strategy.id);
        try { await checkStrategy(store,strategy,get); } catch (error) {
          // Editing/pausing a strategy cancels its stale sample. It is not a
          // supplier failure and must not back off the entire workspace.
          if (isStoreWriteBlocked(error) || budget && !(error instanceof RuntimeError && error.status === 409)) throw error;
        }
      }
      for (const [id,at] of retryAt) if (at <= now() || !store.data.automations.some(j => j.id === id && j.enabled)) retryAt.delete(id);
      const due = store.data.automations.filter(j => !retryAt.has(j.id) && (marketChecksEnabled || j.action === 'reminder') && j.enabled && j.nextRunAt !== null && j.nextRunAt <= now());
      const jobs = budget ? afterBackgroundCursor(due, cursors?.jobs).slice(0, budget.maxJobs ?? Infinity) : due;
      for (const job of jobs) {
        if (!available()) return;
        if (budget) advanceBackgroundCursor(store.path, 'jobs', job.id);
        if (store.data.automations.includes(job) && job.enabled && job.nextRunAt !== null && job.nextRunAt <= now() && !locks.has(`${store.path}:${job.id}`)) {
          let run: AutomationRun;
          try { run = await executeJob(job,'schedule',job.nextRunAt); }
          catch (error) {
            if (job.action !== 'reminder' || !(error instanceof WorkspaceStorageLimitError)) throw error;
            retryAt.set(job.id, now() + 30);
            continue;
          }
          if (budget && run.status === 'failed') throw new RuntimeError(503, 'background_job_failed', '后台任务未完成，已保存失败记录；本次执行不会自动重试。');
        }
      }
    } finally {ticking=false;}
  }
  function recoverRuns() {
    let changed = false;
    for (const run of store.data.automationRuns) {
      // Older releases consumed a once-only plan only after completion. Preserve
      // later edits while repairing an occurrence already started by that version.
      const job = store.data.automations.find(job => job.id === run.jobId);
      if (job?.schedule.type === 'once' && job.enabled && (run.jobSnapshot
        ? run.jobSnapshot.revision === job.revision
        : run.trigger === 'schedule' && run.scheduledFor === job.nextRunAt)) { consumeOnceSchedule(job); changed = true; }
      if (run.status === 'running' && !locks.has(`${store.path}:${run.jobId}`)) {
        // Repair older releases which advanced recurring schedules only after
        // completion. Preserve a user's later edit and skip the unknown run.
        if (job?.enabled && job.schedule.type !== 'once' && run.trigger === 'schedule' && run.scheduledFor !== undefined
          && run.jobSnapshot?.revision === job.revision && job.nextRunAt !== null && job.nextRunAt <= run.scheduledFor)
          job.nextRunAt = nextRun(job.schedule, now(), job.lastRunAt);
        changed = true;
        run.status = 'interrupted'; run.completedAt = now(); run.error = '服务重启时任务尚未确认完成，未自动重试本次执行。请核对原结果后再决定是否重新执行。';
        addNotification(store,{kind:'error',title:`任务中断：${run.jobName}`,body:run.error,jobId:run.jobId,runId:run.id});
      }
    }
    return changed;
  }
  function restoreSchedules() {
    let changed = false;
    for (const job of store.data.automations) if (job.enabled && (marketChecksEnabled || job.action === 'reminder')) {
      try {
        const previous = job.nextRunAt;
        automationMissedPolicy(job.missedPolicy);
        // Both hosts preserve the next durable occurrence. Tick applies the same
        // bounded lateness policy, rather than silently discarding it on Node.
        const next = nextRun(job.schedule, now(), job.lastRunAt);
        if (job.schedule.type === 'manual') job.nextRunAt = null;
        else if (job.nextRunAt === null) job.nextRunAt = job.schedule.type === 'once' ? Math.ceil(Date.parse(job.schedule.value) / 1000) : next;
        if (job.nextRunAt !== null && (!Number.isSafeInteger(job.nextRunAt) || job.nextRunAt <= 0)) throw new Error('Invalid occurrence');
        changed ||= previous !== job.nextRunAt;
      } catch {
        changed = true;
        job.enabled = false; job.nextRunAt = null;
        addNotification(store,{kind:'error',title:`任务计划已暂停：${job.name}`,body:'原计划无效，请编辑计划后恢复。',jobId:job.id});
      }
    }
    return changed;
  }
  let recoveryPending = false;
  function initialize(resetMarket: boolean) {
    recoveryPending = store.overLimit;
    if (recoveryPending) return;
    let changed = recoverRuns();
    if (resetMarket && marketChecksEnabled) for (const s of store.data.strategies) if (s.status === 'active') {
      changed ||= s.lastCandle !== null || s.lastSource !== null || s.lastMatched !== false;
      s.lastCandle = null; s.lastSource = null; s.lastMatched = false;
    }
    if (restoreSchedules() || changed || store.needsInitialization) {
      try { store.save(); }
      catch (error) {
        if (!(error instanceof WorkspaceStorageLimitError)) throw error;
        recoveryPending = true;
      }
    }
  }
  return { running, status, executeJob, cancelRun, tick, get busy() { return ticking || inFlightJobs > 0 || [...(strategyChecks.get(store)?.keys() ?? [])].some(key => key.startsWith(store.path + ':')); }, startExternal() {
    stopped = false; generation++; running.running = true;
    initialize(false);
  }, start() {
    if (timer) return () => this.stop(); stopped = false; generation++; running.running = true;
    initialize(true);
    void tick().catch(() => {}); timer = setInterval(() => { void tick().catch(() => {}); }, options.intervalMs ?? 30000); timer.unref();
    return () => this.stop();
  }, stop() { if (timer) clearInterval(timer); timer = null; stopped = true; generation++; running.running = false; for (const controller of activeRuns.values()) controller.abort(new RuntimeError(409, 'automation_changed', '服务已停止，本次结果已取消；外部用量可能已经产生。')); for (const strategy of store.data.strategies) invalidateStrategyCheck(strategy); } };
}

const liveRuntimes = new Map<string, ReturnType<typeof makeRuntime>>();
export function createLocalRuntime(store: Store, get: typeof getMarket = getMarket, options: { intervalMs?: number; reportModel?: typeof draftResearchWithModel; memory?: ReportMemoryReader } = {}) {
  const worker = makeRuntime(store, get, options), workspacePath = store.path, workspace = workspaceId();
  const scoped = <T>(action: () => T) => workspace ? withWorkspace(workspace, action) : withResourceLease(action);
  const stop = () => { scoped(() => worker.stop()); if (liveRuntimes.get(workspacePath) === worker) liveRuntimes.delete(workspacePath); };
  return {
    running: worker.running, status: () => scoped(worker.status),
    get busy() { return scoped(() => worker.busy); },
    executeJob: (...args: Parameters<typeof worker.executeJob>) => scoped(() => worker.executeJob(...args)),
    cancelRun: (id: string) => scoped(() => worker.cancelRun(id)),
    tick: (budget?: BackgroundBudget) => scoped(() => worker.tick(budget)),
    startExternal() { scoped(() => worker.startExternal()); liveRuntimes.set(workspacePath, worker); return stop; },
    stop,
    start() {
      scoped(() => worker.start());
      liveRuntimes.set(workspacePath, worker);
      return stop;
    },
  };
}

const taskFieldsSchema = z.object({ name: z.string().trim().min(1).max(120), action: z.enum(['market_report','strategy_check','reminder']), prompt: z.string().trim().max(8000), symbol: symbolSchema, interval: intervalSchema, strategyId: z.string().uuid().optional(), schedule: z.unknown(), missedPolicy: automationMissedPolicySchema.optional(), reportMemoryOptions: reportMemoryOptionsSchema.optional(), reportMemoryConfirmed: z.boolean().optional(), enabled: z.boolean() });
const taskInputSchema = taskFieldsSchema.extend({ prompt: taskFieldsSchema.shape.prompt.default(''), symbol: symbolSchema.default('BTCUSDT'), interval: intervalSchema.default('1h'), enabled: z.boolean().default(true) });
const taskSchema = taskInputSchema.superRefine((value, ctx) => { if (value.action === 'strategy_check' && !value.strategyId) ctx.addIssue({code:'custom',path:['strategyId'],message:'策略检查任务必须关联个人策略'}); if (value.action === 'reminder' && (!value.prompt || value.prompt.length > 4000)) ctx.addIssue({code:'custom',path:['prompt'],message:'提醒内容需为1至4000字'}); });
const taskRevisionSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1);
const taskMutationSchema = z.object({ expectedRevision: taskRevisionSchema }).strict();
const taskPatchSchema = taskFieldsSchema.partial().extend({ expectedRevision: taskRevisionSchema }).strict().refine(value => Object.keys(value).some(key => key !== 'expectedRevision'), '请提供要修改的任务字段');
function requireJobRevision(job: AutomationJob, expectedRevision: number) {
  if (job.revision !== expectedRevision) throw new RuntimeError(409, 'automation_conflict', '任务已在其他页面更新，未覆盖最新设置。请保留草稿并刷新后重新核对。');
}
const strategyMutationSchema = z.object({ expectedVersion: taskRevisionSchema }).strict();
const strategyVersion = (strategy: PersonalStrategy) => strategy.version ?? strategy.revision;
function requireStrategyVersion(strategy: PersonalStrategy, expectedVersion: number) {
  if (strategyVersion(strategy) !== expectedVersion) throw new RuntimeError(409, 'strategy_conflict', '策略已在其他页面更新，未覆盖最新规则或监控状态。请保留草稿并刷新后重新核对。');
}
function touchStrategy(strategy: PersonalStrategy) {
  strategy.version = strategyVersion(strategy) + 1;
  strategy.updatedAt = now();
}
export function attachDeepRuntimeRoutes(app: Application, store: Store, get: typeof getMarket = getMarket) {
  const requireMarketChecks = () => { if (get === getMarket) throw serverMarketDisabled(); };
  const fallbackWorker = makeRuntime(store,get,{memory:(...args)=>app.locals.researchMemory(...args)}), worker = () => liveRuntimes.get(store.path) ?? fallbackWorker; const getStrategy = (req: Request,res: Response) => { const value = store.data.strategies.find(x => x.id === req.params.id); if (!value) setError(res,404,'策略不存在'); return value; };
  const creations = new Map<string, Promise<PersonalStrategy>>();
  function creationStatus(requestId: string) {
    const receipt = store.data.strategyRequests?.find(row => row.id === requestId);
    if (receipt?.status === 'running' && !creations.has(`${store.path}:${requestId}`)) {
      return { ...receipt, status: 'interrupted' as const, error: '服务在策略创建期间中断或完整结果未保存，原模型请求结果未知；没有自动再次调用模型。请先核对策略列表及模型用量，再决定是否重新创建。' };
    }
    return receipt;
  }
  async function createStrategy(kind: 'material' | 'template', requestId: string, input: unknown, build: (id: string) => PersonalStrategy | Promise<PersonalStrategy>) {
    const hash = fingerprint({kind,input}), key = `${store.path}:${requestId}`, receipt = creationStatus(requestId);
    if (receipt) {
      if (receipt.kind !== kind || receipt.fingerprint !== hash) throw new RuntimeError(409, 'strategy_request_changed', '此创建编号已用于不同材料或模板，未重新创建策略。请先核对原请求。');
      if (receipt.status === 'completed') {
        const strategy = store.data.strategies.find(row => row.id === requestId);
        if (!strategy) throw new RuntimeError(409, 'strategy_request_deleted', '原请求创建的策略已删除，没有重新创建。');
        return {strategy,replayed:true};
      }
      const active = creations.get(key);
      if (receipt.status === 'running' && active) return {strategy:await active,replayed:true};
      throw new RuntimeError(409, `strategy_creation_${receipt.status}`, receipt.error || '原创建未完成，请先核对原请求，未再次调用模型。');
    }
    if (store.data.strategies.some(row => row.id === requestId)) throw new RuntimeError(409, 'strategy_request_changed', '此编号已有策略，请先刷新并核对。');
    const record = {id:requestId,kind,fingerprint:hash,status:'running' as const,createdAt:now()};
    (store.data.strategyRequests ??= []).unshift(record); store.save();
    const promise = Promise.resolve().then(async () => {
      try {
        const strategy = await build(requestId);
        const current = store.data.strategyRequests!.find(row => row.id === requestId)!;
        store.data.strategies.unshift(strategy);
        addEvent(store,{strategyId:strategy.id,kind:'prepared',message:kind === 'template' ? `从内置模板创建“${strategy.name}”草案，请审阅参数后确认监控。` : `已保存 ${strategy.sources.length} 条材料；策略仍为草稿。`});
        current.status = 'completed'; store.save(); return strategy;
      } catch (error) {
        if (isStoreWriteBlocked(error)) throw error;
        const current = store.data.strategyRequests!.find(row => row.id === requestId)!;
        current.status = 'failed'; current.error = '策略创建未完成，未自动重新调用模型。请保留材料并核对策略列表后再决定是否重试。'; store.save();
        throw error;
      }
    });
    creations.set(key,promise);
    try { return {strategy:await promise,replayed:false}; }
    finally { if (creations.get(key) === promise) creations.delete(key); }
  }
  async function understand(strategy:PersonalStrategy,useModel:boolean){
    const material=strategy.sources.filter(s=>s.status==='ready').map(s=>s.text).join('\n\n');
    let spec:ReturnType<typeof compileStrategyText>;
    if(useModel){
      if(resolveModelSettings(store.data.settings).provider==='local')throw new RuntimeError(409,'model_not_configured','模型未连接，未生成策略草稿。');
      try{spec=strategySpecSchema.parse(await draftStrategyWithModel({...store.data.settings},material));spec.provenance='model';}
      catch(error){if(error instanceof RuntimeError)throw error;throw new RuntimeError(502,'strategy_model_incomplete','模型起草未完成或规则无效，未保存草稿。');}
    }else spec=compileStrategyText(material);
    spec.questions = strategyReviewQuestions([...strategyReviewIssues(strategy.sources,spec).map(issue=>issue.message), ...spec.questions]);
    return {spec,modelWarning:undefined};
  }
  function guardStrategyChange(strategy:PersonalStrategy) {
    const revision=strategy.revision,version=strategyVersion(strategy),epoch=strategyEpochs.get(strategy)??0;
    return () => {
      if(store.data.strategies.find(s=>s.id===strategy.id)!==strategy||strategy.revision!==revision||strategyVersion(strategy)!==version||(strategyEpochs.get(strategy)??0)!==epoch)
        throw new RuntimeError(409,'strategy_changed','处理期间策略已修改、暂停或删除，请重新操作。');
    };
  }
  app.get('/api/strategies', (_req,res) => res.json({strategies:store.data.strategies,runtime:worker().running}));
  app.get('/api/strategies/creation/:requestId', (req,res) => {
    const requestId = z.string().uuid().parse(req.params.requestId), request = creationStatus(requestId);
    if (!request) return setError(res,404,'此创建编号尚无服务端记录，可使用原编号继续提交。','strategy_creation_missing');
    const strategy = request.status === 'completed' ? store.data.strategies.find(row => row.id === requestId) : undefined;
    res.json({request:{id:request.id,kind:request.kind,status:request.status === 'completed' && !strategy ? 'deleted' : request.status,...(request.error ? {error:request.error} : {})},strategy:strategy ?? null});
  });
  app.get('/api/strategies/templates', (_req, res) => res.json({ templates: STRATEGY_TEMPLATES }));
  app.post('/api/strategies/from-template', async (req, res) => {
    const {requestId,...body} = strategyTemplateInputSchema.extend({symbol:symbolSchema,requestId:z.string().uuid()}).parse(req.body);
    const template = STRATEGY_TEMPLATES.find(row => row.id === body.templateId);
    if (!template) throw new RuntimeError(404, 'template_not_found', '策略模板不存在。');
    const result = await createStrategy('template',requestId,body,id => {
      const spec = strategySpecSchema.parse(structuredClone(template.spec)), timestamp = now();
      const text = strategyTemplateMaterial(spec);
      const strategy: PersonalStrategy = { id, name: body.name ?? template.name, symbol: body.symbol, interval: body.interval, status: 'draft', revision: 1,
      sources: [{ id: ids(), kind: 'text', name: `内置模板：${template.name}`, text, status: 'ready', hash: fingerprint(text) }], spec,
      simulation: null, createdAt: timestamp, updatedAt: timestamp, confirmedAt: null, lastCheckAt: null, lastCandle: null, lastSource: null, lastMatched: false, lastError: null };
      return strategy;
    });
    res.status(result.replayed ? 200 : 201).json(result);
  });
  app.post('/api/strategies/prepare', async (req,res) => {
    const {requestId,...body} = strategyMaterialInputSchema.extend({symbol:symbolSchema,requestId:z.string().uuid()}).parse(req.body);
    if (!body.text?.trim() && !body.attachments?.length && !body.urls?.length) return setError(res,400,'请提供策略文本、公开网页链接或附件提取文本');
    const result = await createStrategy('material',requestId,body,async id => {
    const sources: PersonalStrategy['sources'] = [], rawText = clean(body.text,STRATEGY_TEXT_CHARS); if (rawText) sources.push({id:ids(),kind:'text',name:'策略材料',text:rawText,status:'ready',hash:fingerprint(rawText)});
    for (const attachment of body.attachments ?? []) { const text = attachment.text.trim(); sources.push({id:ids(),kind:'attachment',name:attachment.name,text,status:'ready',hash:fingerprint(text)}); }
    for (const value of [...new Set(body.urls ?? [])]) { try { const {url, text, warning} = await fetchSource(value); sources.push({id:ids(),kind:'url',name:url.hostname,url:url.href,text,status:'ready',hash:fingerprint(text),...(warning ? {warning} : {})}); } catch (error) { let url = ''; try { const candidate = new URL(value); url = `${candidate.protocol}//${candidate.host}${candidate.pathname}`; } catch {} sources.push({id:ids(),kind:'url',name:url || '无效链接',url: url || undefined,text:'',status:'error',warning:String(error instanceof Error ? error.message : '链接读取失败').slice(0,240),hash:fingerprint(value)}); } }
    const strategy: PersonalStrategy = {id,name:body.name,symbol:body.symbol,interval:body.interval,status:'draft',revision:1,sources,spec:compileStrategyText(sources.filter(s=>s.status==='ready').map(s=>s.text).join('\n\n')),simulation:null,createdAt:now(),updatedAt:now(),confirmedAt:null,lastCheckAt:null,lastCandle:null,lastSource:null,lastMatched:false,lastError:null};
    Object.assign(strategy,await understand(strategy,body.useModel)); return strategy;
    });
    res.status(result.replayed ? 200 : 201).json(result);
  });
  app.post('/api/strategies/:id/understand', async (req,res) => {
    const strategy=getStrategy(req,res); if(!strategy)return; const body=strategyMutationSchema.extend({useModel:z.boolean().default(false)}).parse(req.body);requireStrategyVersion(strategy,body.expectedVersion);
    const requireCurrent=guardStrategyChange(strategy),draft=await understand(strategy,body.useModel);requireCurrent();
    invalidateStrategyCheck(strategy);touchStrategy(strategy);Object.assign(strategy,draft);delete strategy.materialReview;strategy.status='draft';strategy.confirmedAt=null;strategy.lastCandle=null;strategy.lastSource=null;strategy.lastMatched=false;strategy.lastError=null;strategy.revision++; delete strategy.monitorState; strategy.simulation=null; addEvent(store,{strategyId:strategy.id,kind:'understood',message:`已用${strategy.spec.provenance==='model'?'配置的模型起草并校验':'本地规则解析'}策略材料；待确认项见结构化策略。`}); store.save(); res.json({strategy});
  });
  app.patch('/api/strategies/:id', (req,res) => {
    const strategy=getStrategy(req,res); if(!strategy)return;
    const body=strategyMutationSchema.extend({name:z.string().trim().min(1).max(120).optional(),symbol:symbolSchema.optional(),interval:intervalSchema.optional(),spec:strategySpecSchema.optional(),review:strategyReviewInputSchema.optional()}).strict().refine(value=>Object.keys(value).some(key=>key!=='expectedVersion'),'请提供要修改的策略字段').parse(req.body);requireStrategyVersion(strategy,body.expectedVersion);
    const nextScope={symbol:body.symbol??strategy.symbol,interval:body.interval??strategy.interval};
    const nextSpec=body.spec??strategy.spec,issues=strategyReviewIssues(strategy.sources,nextSpec);
    if(body.review&&(body.review.sourceKey!==strategySourceKey(strategy.sources)||body.review.meaningKey!==strategyMeaningKey(nextSpec,nextScope)))throw new RuntimeError(409,'strategy_material_review_required','审阅确认与当前材料或规则不一致，请重新核对后确认。');
    const materialReview=body.review?{version:'material-review-v1' as const,sourceKey:strategySourceKey(strategy.sources),meaningKey:strategyMeaningKey(nextSpec,nextScope),issues,resolutions:body.review.resolutions,reviewedAt:now(),revision:strategy.revision+1}:strategy.materialReview;
    const matches=strategyReviewMatches({...nextScope,sources:strategy.sources,spec:nextSpec,materialReview});
    if(body.review&&!matches)throw new RuntimeError(400,'strategy_review_incomplete','请逐项填写当前材料问题的改写或排除依据；未读取或部分读取的来源只能明确排除，不能声称已补全。');
    if(issues.length&&!nextSpec.questions.length&&!matches)throw new RuntimeError(409,'strategy_material_review_required','仅清空问题列表不能确认材料。请逐项记录改写或排除依据并确认审阅。');
    invalidateStrategyCheck(strategy);touchStrategy(strategy);
    if(body.name!==undefined)strategy.name=body.name;if(body.symbol)strategy.symbol=body.symbol;if(body.interval)strategy.interval=body.interval;if(body.spec)strategy.spec=body.spec;
    if(matches)strategy.materialReview=materialReview;else delete strategy.materialReview;
    strategy.revision++;delete strategy.monitorState;strategy.status='draft';strategy.simulation=null;strategy.confirmedAt=null;strategy.lastCandle=null;strategy.lastSource=null;strategy.lastMatched=false;strategy.lastError=null;strategy.updatedAt=now();addEvent(store,{strategyId:strategy.id,kind:'edited',message:'策略配置已修改，旧模拟失效，需重新模拟并确认。'});store.save();res.json({strategy});
  });
  app.post('/api/strategies/:id/simulate', async (req,res) => {
    const strategy=getStrategy(req,res); if(!strategy)return;const body=strategyMutationSchema.extend({limit:z.number().int().min(100).max(1000).default(1000),feeBps:z.number().min(0).max(500).default(10)}).parse(req.body);requireStrategyVersion(strategy,body.expectedVersion);
    requireMarketChecks();
    if(strategy.status!=='draft')return setError(res,409,'请先编辑为草案，再运行模拟；已确认的监控配置不会被重新模拟覆盖。','strategy_not_draft');
    if(strategy.spec.questions.length)return setError(res,409,'策略仍有待确认问题，请先编辑并解决。','strategy_questions');
    requireStrategyMaterialReview(strategy);
    const requireCurrent=guardStrategyChange(strategy);
    const {market,candles}=await parseMarket(get,strategy.symbol,strategy.interval);requireCurrent();if(candles.length<body.limit&&candles.length<100)return setError(res,422,'可用历史K线不足100根。','history_insufficient');
    const selected=candles.slice(-body.limit);if(selected.length<100)return setError(res,422,'模拟至少需要100根已收盘K线。','history_insufficient');
    requireClosedMarket(market,selected,strategy.symbol,strategy.interval,100,true,false);
    const specHash=strategyHash(strategy),result=simulateRules(selected,strategy.spec,body.feeBps),simulation:StrategySimulation={...result,id:ids(),revision:strategy.revision,specHash,candleHash:fingerprint(selected),createdAt:now(),source:market.source,isDemo:market.isDemo,symbol:strategy.symbol,interval:strategy.interval,candleCount:selected.length,period:{from:selected[0].time,to:selected.at(-1)!.time},feeBps:body.feeBps};
    strategy.simulation=simulation;touchStrategy(strategy);addEvent(store,{strategyId:strategy.id,kind:'simulated',simulation:freezeStrategySimulation(strategy,simulation),message:`回测完成：${simulation.tradeCount} 笔，收益 ${simulation.returnPercent.toFixed(2)}%，来源 ${market.source}${market.isDemo?'（演示行情）':''}。`});store.save();res.json({strategy,simulation});
  });
  app.post('/api/strategies/:id/confirm', (req,res) => {
    const strategy=getStrategy(req,res);if(!strategy)return;const body=strategyMutationSchema.extend({confirm:z.literal(true),simulationId:z.string().uuid(),acceptDemo:z.boolean().default(false)}).parse(req.body);requireStrategyVersion(strategy,body.expectedVersion);
    requireMarketChecks();
    if(strategy.status!=='draft')return setError(res,409,'只能确认当前草案；已暂停策略请使用恢复监控。','strategy_not_draft');
    requireStrategyMaterialReview(strategy);
    if(!strategy.simulation||strategy.simulation.id!==body.simulationId||strategy.simulation.revision!==strategy.revision||strategy.simulation.specHash!==strategyHash(strategy))return setError(res,409,'策略已变化或模拟已过期，请重新运行模拟。','simulation_stale');
    if(strategy.spec.questions.length)return setError(res,409,'策略仍有待确认问题，不能启用。','strategy_questions');if(strategy.simulation.isDemo&&!body.acceptDemo)return setError(res,409,'当前模拟使用演示行情，显式确认接受演示数据后才可启用。','demo_confirmation_required');
    invalidateStrategyCheck(strategy);touchStrategy(strategy);strategy.status='active';strategy.confirmedAt=now();strategy.lastCandle=null;strategy.lastSource=null;strategy.lastMatched=false;strategy.lastError=null;addEvent(store,{strategyId:strategy.id,kind:'confirmed',message:'用户显式确认策略；监测待建立新行情基线，不会下单。'});store.save();res.json({strategy});
  });
  app.post('/api/strategies/:id/pause', (req,res) => { const s=getStrategy(req,res);if(!s)return;const body=strategyMutationSchema.parse(req.body);requireStrategyVersion(s,body.expectedVersion);if(s.status!=='active')return setError(res,409,'只有监控中的策略可暂停。','strategy_not_active');invalidateStrategyCheck(s);touchStrategy(s);s.status='paused';s.lastCandle=null;s.lastMatched=false;addEvent(store,{strategyId:s.id,kind:'paused',message:'策略监测已暂停。'});store.save();res.json({strategy:s}); });
  app.post('/api/strategies/:id/resume', (req,res) => { const s=getStrategy(req,res);if(!s)return;const body=strategyMutationSchema.parse(req.body);requireStrategyVersion(s,body.expectedVersion);requireMarketChecks();if(s.status!=='paused'||!s.confirmedAt||!s.simulation||s.simulation.revision!==s.revision||s.simulation.specHash!==strategyHash(s))return setError(res,409,'策略缺少当前版本的有效模拟与确认。','strategy_not_confirmed');requireStrategyMaterialReview(s);invalidateStrategyCheck(s);touchStrategy(s);s.status='active';s.lastCandle=null;s.lastSource=null;s.lastMatched=false;addEvent(store,{strategyId:s.id,kind:'resumed',message:'策略监测已恢复；新基线之后才评估新K线。'});store.save();res.json({strategy:s}); });
  app.delete('/api/strategies/:id',(req,res)=>{const s=getStrategy(req,res);if(!s)return;const body=strategyMutationSchema.parse(req.body);requireStrategyVersion(s,body.expectedVersion);invalidateStrategyCheck(s);store.data.strategies=store.data.strategies.filter(x=>x.id!==s.id);store.data.strategyEvents=store.data.strategyEvents.filter(x=>x.strategyId!==s.id);store.data.automations=store.data.automations.map(j=>j.strategyId===s.id?{...j,enabled:false,nextRunAt:null,revision:j.revision+1,updatedAt:now()}:j);store.save();res.json({ok:true});});
  app.get('/api/strategies/:id/events',(req,res)=>{const s=getStrategy(req,res);if(!s)return;const limit=Math.min(500,Math.max(1,Number(req.query.limit)||100));res.json({events:store.data.strategyEvents.filter(e=>e.strategyId===s.id).slice(0,limit)});});
  app.post('/api/strategies/:id/check',async(req,res)=>{const s=getStrategy(req,res);if(!s)return;const body=strategyMutationSchema.parse(req.body);requireStrategyVersion(s,body.expectedVersion);requireMarketChecks();if(s.status!=='active')return setError(res,409,'只有已启用策略可监测。','strategy_not_active');await checkStrategy(store,s,get);res.json({strategy:s,events:store.data.strategyEvents.filter(e=>e.strategyId===s.id).slice(0,30)});});
  app.get('/api/strategies/:id/export',(req,res)=>{const strategy=getStrategy(req,res);if(!strategy)return;res.json({product:'Coink',exportedAt:now(),strategy,events:store.data.strategyEvents.filter(e=>e.strategyId===strategy.id)});});

  const getJob=(req:Request,res:Response)=>{const job=store.data.automations.find(x=>x.id===req.params.id);if(!job)setError(res,404,'自动化任务不存在');return job;};
  const makeJob=(input:unknown,prior?:AutomationJob):AutomationJob=>{
    const parsed=taskSchema.parse(prior?{...prior,...input as object}:input),schedule=scheduleSchema(parsed.schedule);
    if (parsed.enabled && parsed.action !== 'reminder') requireMarketChecks();
    if(parsed.action==='strategy_check') {
      const strategy=store.data.strategies.find(s=>s.id===parsed.strategyId);
      if(!strategy)throw new RuntimeError(400,'strategy_not_found','关联策略不存在');
      if(parsed.enabled&&strategy.status!=='active')throw new RuntimeError(409,'strategy_not_active','关联策略未启用，请先确认并启用策略，或保存为暂停任务。');
    }
    const memory = reportMemoryOptions(parsed.reportMemoryOptions), include = parsed.action === 'market_report' && memory.personalDataMode === 'include';
    const preservedConsent = prior?.action === 'market_report' && prior.reportMemoryConfirmedAt && JSON.stringify(reportMemoryOptions(prior.reportMemoryOptions)) === JSON.stringify(memory);
    if (include && (parsed.reportMemoryConfirmed === false || parsed.reportMemoryConfirmed !== true && !preservedConsent)) throw new RuntimeError(409, 'report_memory_confirmation_required', '请明确确认此任务每次运行可读取最新偏好与所选笔记，再保存任务。');
    if (parsed.action !== 'market_report' && parsed.reportMemoryOptions?.personalDataMode === 'include') throw new RuntimeError(400, 'report_memory_action_unsupported', '提醒和策略检查不支持读取研究记忆；请关闭此选项。');
    const time=now();return{id:prior?.id??ids(),name:parsed.name,action:parsed.action,prompt:parsed.prompt,symbol:parsed.symbol,interval:parsed.interval,...(parsed.action==='strategy_check'?{strategyId:parsed.strategyId}:{}),...(parsed.action==='market_report'?{reportMemoryOptions:memory,...(include?{reportMemoryConfirmedAt:preservedConsent?prior!.reportMemoryConfirmedAt:time}:{})}:{}),schedule,missedPolicy:automationMissedPolicy(parsed.missedPolicy),enabled:parsed.enabled,revision:(prior?.revision??0)+1,nextRunAt:parsed.enabled?nextRun(schedule,time,null):null,lastRunAt:prior?.lastRunAt??null,createdAt:prior?.createdAt??time,updatedAt:time};
  };
  app.get('/api/automations',(_req,res)=>res.json({jobs:store.data.automations,runs:store.data.automationRuns.filter((run,index)=>index<100||run.status==='running'),runtime:worker().status(),
    retention:{jobs:store.data.automations.length,jobLimit:AUTOMATION_JOB_LIMIT,runs:store.data.automationRuns.length,runLimit:AUTOMATION_RUN_LIMIT,notifications:store.data.notifications.length,notificationLimit:2000}}));
  app.post('/api/automations/preview',(req,res)=>res.json(previewAutomationPlan(z.object({schedule:z.unknown(),enabled:z.boolean(),missedPolicy:automationMissedPolicySchema.optional()}).strict().parse(req.body))));
  app.get('/api/automations/export',(_req,res)=>res.json({schema:'coink-automation-export-v1',exportedAt:now(),jobs:store.data.automations,runs:store.data.automationRuns,notifications:store.data.notifications,
    reports:store.data.reports.filter(report=>report.origin.type==='automation').map(({requestKey:_key,...report})=>report),
    retention:{runLimit:AUTOMATION_RUN_LIMIT,notificationLimit:2000,notice:'导出当前仍保留的全部任务、执行、站内消息与关联报告；被删除或已超限淘汰的内容不可从此导出恢复。'}}));
  app.post('/api/automations/runs/:id/cancel',(req,res)=>{z.object({}).strict().parse(req.body);res.json(worker().cancelRun(req.params.id as string));});
  app.delete('/api/automations/runs',(req,res)=>{
    const {ids:requestedIds}=z.object({ids:z.array(z.string().uuid()).min(1).max(AUTOMATION_RUN_LIMIT).refine(rows=>new Set(rows).size===rows.length)}).strict().parse(req.body),requested=new Set(requestedIds);
    if(store.data.automationRuns.some(run=>requested.has(run.id)&&run.status==='running'))throw new RuntimeError(409,'automation_run_active','清理列表包含执行中的记录，请先取消本次运行并重新核对。');
    const removed=store.data.automationRuns.filter(run=>requested.has(run.id)).map(run=>run.id);
    store.data.automationRuns=store.data.automationRuns.filter(run=>!requested.has(run.id));store.save();res.json({ok:true,requestedIds,ids:removed});
  });
  app.post('/api/automations',(req,res)=>{
    const {requestId,...input}=taskInputSchema.extend({requestId:z.string().uuid()}).strict().parse(req.body),hash=fingerprint(input);
    const receipt=store.data.automationRequests?.find(row=>row.id===requestId);
    if(receipt){
      if(receipt.kind!=='create'||receipt.fingerprint!==hash)throw new RuntimeError(409,'automation_request_changed','此请求编号已用于其他内容，请重新打开新建任务。');
      const job=store.data.automations.find(row=>row.id===receipt.resourceId);
      if(!job)throw new RuntimeError(409,'automation_request_deleted','此请求创建的任务已删除，没有重新创建。');
      res.json({job,replayed:true});return;
    }
    if(store.data.automations.some(row=>row.id===requestId))throw new RuntimeError(409,'automation_request_changed','任务编号已存在，请重新打开新建任务。');
    if(store.data.automations.length>=AUTOMATION_JOB_LIMIT)throw new RuntimeError(409,'automation_job_limit',`自动任务已达到${AUTOMATION_JOB_LIMIT}个，请先导出并删除不再需要的任务。`);
    const job={...makeJob(input),id:requestId};store.data.automations.unshift(job);
    (store.data.automationRequests??=[]).unshift({id:requestId,kind:'create',fingerprint:hash,resourceId:job.id});
    store.save();res.status(201).json({job});
  });
  app.patch('/api/automations/:id',(req,res)=>{const job=getJob(req,res);if(!job)return;const {expectedRevision,...input}=taskPatchSchema.parse(req.body);requireJobRevision(job,expectedRevision);const updated=makeJob(input,job);store.data.automations[store.data.automations.indexOf(job)]=updated;store.save();res.json({job:updated});});
  app.post('/api/automations/:id/run',async(req,res)=>{
    const {requestId,expectedRevision}=taskMutationSchema.extend({requestId:z.string().uuid()}).parse(req.body),hash=fingerprint({jobId:req.params.id,expectedRevision});
    const receipt=store.data.automationRequests?.find(row=>row.id===requestId);
    if(receipt&&(receipt.kind!=='run'||receipt.fingerprint!==hash))throw new RuntimeError(409,'automation_request_changed','此执行请求已用于其他任务或版本，未再次执行。');
    const existing=store.data.automationRuns.find(row=>row.id===requestId);
    const respond=(run:AutomationRun,replayed=false)=>{
      if(run.retryAfterSeconds!==undefined)res.set('Retry-After',String(run.retryAfterSeconds));
      return res.status(run.status==='running'?202:run.status==='succeeded'?200:['cancelled','interrupted'].includes(run.status)?409:run.errorStatus??502)
        .json({run,...(replayed?{replayed:true}:{}),...(run.error?{error:run.error}:{}),...(run.errorCode?{code:run.errorCode}:{}),...(run.retryAfterSeconds===undefined?{}:{retryAfterSeconds:run.retryAfterSeconds})});
    };
    if(existing){if(existing.jobId!==req.params.id||existing.jobSnapshot?.revision!==expectedRevision)throw new RuntimeError(409,'automation_request_changed','此执行编号已用于其他任务或版本。');respond(existing,true);return;}
    if(receipt)throw new RuntimeError(409,'automation_run_expired','该执行记录已超出保留范围，未再次执行。');
    const job=getJob(req,res);if(!job)return;requireJobRevision(job,expectedRevision);
    respond(await worker().executeJob(job,'manual',undefined,{id:requestId,kind:'run',fingerprint:hash,resourceId:requestId}));
  });
  app.post('/api/automations/:id/pause',(req,res)=>{const job=getJob(req,res);if(!job)return;const {expectedRevision}=taskMutationSchema.parse(req.body);requireJobRevision(job,expectedRevision);if(job.enabled){job.enabled=false;job.nextRunAt=null;job.revision++;job.updatedAt=now();store.save();}res.json({job});});
  app.post('/api/automations/:id/resume',(req,res)=>{
    const job=getJob(req,res);if(!job)return;const {expectedRevision}=taskMutationSchema.parse(req.body);requireJobRevision(job,expectedRevision);
    if (job.action !== 'reminder') requireMarketChecks();
    if(job.action==='strategy_check'&&!store.data.strategies.some(strategy=>strategy.id===job.strategyId&&strategy.status==='active'))throw new RuntimeError(409,'strategy_not_active','关联策略不存在或未启用，不能恢复任务。');
    const next=nextRun(job.schedule,now(),job.lastRunAt);if(job.schedule.type==='once'&&next===null)throw new RuntimeError(409,'automation_expired','一次性任务时间已过期，请编辑为未来时间后恢复。');
    if(!job.enabled){job.enabled=true;job.nextRunAt=next;job.revision++;job.updatedAt=now();store.save();}res.json({job});
  });
  app.delete('/api/automations/:id',(req,res)=>{const job=getJob(req,res);if(!job)return;const {expectedRevision}=taskMutationSchema.parse(req.body);requireJobRevision(job,expectedRevision);store.data.automations=store.data.automations.filter(x=>x.id!==job.id);store.save();res.json({ok:true});});
  app.get('/api/automations/:id/runs',(req,res)=>{const job=getJob(req,res);if(!job)return;res.json({runs:store.data.automationRuns.filter(x=>x.jobId===job.id).slice(0,500)});});
  const reportDetails = (id?:string): RunDetails['report'] => {
    const saved=store.data.reports.find(report=>report.id===id);
    if (!saved) return null;
    const {requestKey:_key,...report}=saved;return report;
  };
  const runNotices = (run:AutomationRun,report:RunDetails['report']) => [
    ...(!store.data.automations.some(job=>job.id===run.jobId)?['原任务已删除，以下执行记录仍保留。']:[]),
    ...(!run.jobSnapshot?['此旧执行记录未保存当时配置；当前任务设置不能代表这次执行。']:[]),
    ...(run.reportId&&!report?['关联报告已删除或不可用，仍可查看本次执行保存的完整输出。']:[]),
  ];
  app.get('/api/automations/runs/:id',(req,res)=>{
    const run=store.data.automationRuns.find(row=>row.id===req.params.id);
    if(!run)return setError(res,404,'执行记录不存在或已超出保留数量。');
    const report=reportDetails(run.reportId);res.json({run,report,notices:runNotices(run,report)});
  });
  app.get('/api/notifications',(req,res)=>{
    const notifications=[...(app.locals.siteInbox?.list(req)??[]),...store.data.notifications].sort((a,b)=>b.createdAt-a.createdAt).slice(0,2000);
    res.json({notifications,unreadCount:notifications.filter(n=>!n.read).length});
  });
  app.get('/api/notifications/:id',(req,res)=>{
    const notification=store.data.notifications.find(row=>row.id===req.params.id);
    if(!notification)return setError(res,404,'消息不存在或已删除。');
    const run=store.data.automationRuns.find(row=>row.id===notification.runId)??null,report=reportDetails(notification.reportId??run?.reportId);
    const notices=[...(run?runNotices(run,report):[]),
      ...(notification.runId&&!run?['执行记录已清理或超出保留范围，以下保留原始消息。']:[]),
      ...(notification.reportId&&!report&&!run?['关联报告不存在或已删除。']:[]),
      ...(notification.alertId&&!store.data.alerts.some(alert=>alert.id===notification.alertId)?['原预警配置已删除，触发时的记录仍保留。']:[]),
      ...(notification.strategyId&&!store.data.strategies.some(strategy=>strategy.id===notification.strategyId)?['原策略已删除，已保存的信号依据仍保留。']:[]),
    ];
    res.json({notification,run,report,notices});
  });
  app.patch('/api/notifications/:id',(req,res)=>{const item=store.data.notifications.find(n=>n.id===req.params.id);if(!item)return setError(res,404,'通知不存在');item.read=z.object({read:z.boolean()}).parse(req.body).read;store.save();res.json({notification:item});});
  app.post('/api/notifications/read-all',(req,res)=>{
    if (req.body?.ids === undefined) throw new RuntimeError(409,'notification_list_required','请重新加载消息中心，再标记当前列表为已读。');
    const {ids:requestedIds}=z.object({ids:z.array(z.string().max(200).refine(value=>Boolean(value.trim()))).max(2000).refine(values=>new Set(values).size===values.length,'消息编号不能重复')}).strict().parse(req.body);
    const requested=new Set(requestedIds),ids:string[]=[];
    for(const item of store.data.notifications)if(requested.has(item.id)){item.read=true;ids.push(item.id);}
    for(const id of requestedIds)if(id.startsWith('site-')&&app.locals.siteInbox?.read(req,id))ids.push(id);
    store.save();res.json({ok:true,read:true,requestedIds,ids});
  });
  app.delete('/api/notifications/:id',(req,res)=>{const i=store.data.notifications.findIndex(n=>n.id===req.params.id);if(i<0)return setError(res,404,'通知不存在');const [deleted]=store.data.notifications.splice(i,1);store.save();res.json({ok:true,id:deleted.id});});
  return { worker: fallbackWorker, start: () => fallbackWorker.start() };
}

export { scheduleSchema as validateAutomationSchedule, nextRun as nextAutomationRun, checkStrategy };
