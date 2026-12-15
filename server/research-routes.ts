import {marketSymbolSchema} from '../shared/market-symbol.ts';
import { resolveModelSettings } from './model-config.ts';
import { createHash } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { SYMBOLS } from './market.ts';
import type { MultiTimeframeReport, ResearchEvidence, ResearchReportSummary } from '../shared/research.ts';
import { summarizeResearchReport, reportSearchSections } from '../shared/research.ts';
import { matchesResearchSearch, isResearchDate, inResearchDateRange } from '../shared/research-search.ts';
import { newsSampleAt, newsCapturedAt, newsPublicationStatus, newsReadingLabel, sortNewsItems, type NewsResult } from '../shared/news.ts';
import { readNewsResponse } from '../shared/news-response.ts';
import { isStoreWriteBlocked, type Store } from './store.ts';
import type { ReviewSnapshot } from './research.ts';
import type { draftResearchWithModel } from './model.ts';
import { createResearchDocument, MAX_RESEARCH_REPORTS, reserveResearchReportSlot, timeframeEvidence } from './research-report.ts';
import { RuntimeError } from './runtime-error.ts';
import type { ResearchMemoryContext } from '../shared/memory.ts';
import { reportMemoryOptionsSchema } from '../shared/report-memory.ts';
import { captureReportMemory, captureReportFollowup } from './report-memory.ts';
import { reportFollowupSchema, reportFollowupVersion } from '../shared/report-followup.ts';

export function attachSavedReportRoutes(app: Express, store: Store, deps: {
  multiTimeframe: (symbol: string) => Promise<MultiTimeframeReport>;
  review: (days: number, memory: ResearchMemoryContext) => ReviewSnapshot; newsSignals: () => Promise<NewsResult>; model?: typeof draftResearchWithModel;
}) {
  const pending = new Map<string,{id:string;requestKey:string}>();
  function requestReceipt(id: string) {
    const receipt = store.data.researchRequests?.find(row => row.id === id);
    if (receipt?.status === 'running' && pending.get(store.path)?.id !== id) {
      return { ...receipt, status: 'interrupted' as const, error: '服务在模型生成期间中断或完整结果未保存，原模型请求结果未知；未自动再次调用模型。请先核对报告库与模型用量，再决定是否新建报告。' };
    }
    return receipt;
  }
  app.get('/api/research/requests/:id', (req,res) => {
    const id=z.string().uuid().parse(req.params.id), report=store.data.reports.find(row=>row.id===id);
    if(report){const {requestKey:_key,...publicReport}=report;res.json({status:'saved',report:publicReport});return}
    const receipt = requestReceipt(id);
    if (receipt) { res.json({ status: receipt.status === 'running' || receipt.status === 'failed' || receipt.status === 'interrupted' ? receipt.status : 'deleted', ...(receipt.error ? { error: receipt.error } : {}) }); return; }
    res.json({status:pending.get(store.path)?.id===id?'running':'not_found'});
  });
  app.get('/api/research/reports', (req, res) => {
    const search = z.object({ query: z.string().trim().max(200).default(''), kind: z.enum(['all','multi-timeframe','review','news-signals','market-observation']).default('all'),
      from: z.string().refine(isResearchDate, '开始日期无效').default(''), to: z.string().refine(isResearchDate, '结束日期无效').default('') }).strict()
      .refine(value => !value.from || !value.to || value.from <= value.to, '开始日期不能晚于结束日期').parse(req.query);
    const all = store.data.reports;
    const reports: ResearchReportSummary[] = all.filter(report => (search.kind === 'all' || report.kind === search.kind)
      && inResearchDateRange(report.createdAt, search.from, search.to) && matchesResearchSearch(reportSearchSections(report), search.query))
      .sort((a,b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)).map(report => summarizeResearchReport(report, search.query));
    res.json({ reports, limit: MAX_RESEARCH_REPORTS, allCount: all.length, search });
  });
  app.get('/api/research/reports/:id', (req, res) => {
    const report = store.data.reports.find(row => row.id === req.params.id);
    if (!report) throw new RuntimeError(404, 'report_not_found', '报告不存在或已删除。');
    const { requestKey: _key, ...publicReport } = report; res.json({ report: publicReport });
  });
  app.delete('/api/research/reports/:id', (req, res) => {
    const index = store.data.reports.findIndex(row => row.id === req.params.id);
    if (index < 0) throw new RuntimeError(404, 'report_not_found', '报告不存在或已删除。');
    const report=store.data.reports[index];
    if(!store.data.researchRequests?.some(row=>row.id===report.id))(store.data.researchRequests??=[]).unshift({id:report.id,requestKey:report.requestKey,status:'completed',createdAt:report.createdAt});
    store.data.reports.splice(index, 1); store.save(); res.json({ ok: true });
  });
  app.post('/api/research/reports', async (req, res) => {
    const body = z.object({ requestId: z.string().uuid(), kind: z.enum(['multi-timeframe', 'review', 'news-signals', 'market-observation']), symbol: marketSymbolSchema.default('BTCUSDT'), days: z.number().int().min(1).max(3650).default(7), focus: z.string().trim().max(2000).default(''), memoryOptions: reportMemoryOptionsSchema.optional(), expectedMemoryVersion: z.string().regex(/^[a-f0-9]{64}$/).optional(), followup: reportFollowupSchema.optional() }).strict().parse(req.body);
    const { requestId, ...query } = body, requestKey = createHash('sha256').update(JSON.stringify(query)).digest('hex');
    const existing = store.data.reports.find(report => report.id === requestId);
    if (existing) {
      if (existing.requestKey !== requestKey) throw new RuntimeError(409, 'report_request_changed', '此生成请求已用于其他报告，请重新生成。');
      const { requestKey: _key, ...report } = existing; res.json({ report }); return;
    }
    const receipt=requestReceipt(requestId);
    if (receipt) {
      if (receipt.requestKey !== requestKey) throw new RuntimeError(409, 'report_request_changed', '此生成请求已用于其他报告，请核对原请求。');
      if (receipt.status !== 'running') throw new RuntimeError(409,
        receipt.status === 'failed' || receipt.status === 'interrupted' ? `report_${receipt.status}` : 'report_deleted',
        receipt.error || '此请求生成的报告已删除，未重新调用模型。');
    }
    if (store.data.reports.length >= MAX_RESEARCH_REPORTS) throw new RuntimeError(409, 'report_limit', '报告库已满，请先导出并删除不再需要的报告。');
    const lock = store.path;
    const active=pending.get(lock);
    if(active){
      if(active.id===requestId&&active.requestKey===requestKey){res.status(202).json({status:'running',requestId});return}
      throw new RuntimeError(409,active.id===requestId?'report_request_changed':'research_busy',active.id===requestId?'此生成请求正在处理其他内容，请保留原请求。':'当前工作区正在生成一份报告，请等待完成。');
    }
    if (resolveModelSettings(store.data.settings).provider === 'local') throw new RuntimeError(409, 'research_model_required', '请先在模型设置中连接真实模型，再生成 AI 报告。');
    const parent = body.followup ? store.data.reports.find(row => row.id === body.followup!.reportId) : undefined;
    const parentCurrent = () => {
      if (!body.followup) return;
      const latest = store.data.reports.find(row => row.id === body.followup!.reportId);
      if (!latest || !parent || reportFollowupVersion(latest) !== body.followup.version || latest.kind !== body.kind
        || latest.symbol !== (['multi-timeframe', 'market-observation'].includes(body.kind) ? body.symbol : null)
        || latest.days !== (body.kind === 'review' ? body.days : null) || !body.focus)
        throw new RuntimeError(409, 'report_followup_changed', '追问来源不存在、已改变或与当前问题不一致，未使用其他报告替代。请重新打开原报告核对；不会自动重试。');
    };
    parentCurrent();
    if (body.kind === 'market-observation' && !parent) throw new RuntimeError(400, 'report_followup_required', '行情观察报告由自动任务生成；此入口只接受对已保存报告的追问。');
    const captured = parent ? captureReportFollowup(parent.personalContext, parent.symbol ?? '', parent.focus, body.memoryOptions, body.expectedMemoryVersion, app.locals.researchMemory)
      : captureReportMemory({ kind: body.kind, symbol: body.kind === 'multi-timeframe' ? body.symbol : '', focus: body.focus, options: body.memoryOptions, expectedVersion: body.expectedMemoryVersion }, app.locals.researchMemory);
    const scope = { context: captured.context, validate() { parentCurrent(); captured.validate(); }, beforeDispatch() { parentCurrent(); captured.beforeDispatch(); } };
    pending.set(lock,{id:requestId,requestKey});
    let releaseSlot: (() => void) | undefined;
    try {
      const settings = resolveModelSettings({ ...store.data.settings });
      let evidence: ResearchEvidence[], snapshotAt: number, isDemo = false, timeframe:MultiTimeframeReport|undefined;
      if (parent) {
        evidence = structuredClone(parent.evidence); snapshotAt = parent.snapshotAt; isDemo = parent.isDemo; timeframe = parent.timeframe ? structuredClone(parent.timeframe) : undefined;
      } else if (body.kind === 'multi-timeframe') {
        const data = await deps.multiTimeframe(body.symbol);
        if (!data.rows.some(row => row.status === 'available')) throw new RuntimeError(422, 'research_data_missing', '四个周期均无可用行情，未请求模型。');
        if (data.comparison === 'unavailable') throw new RuntimeError(422, 'research_timeframe_unaligned', `${data.comparisonReason} 当前无法生成多周期组合 AI 报告；可查看单周期资料或刷新后重试。本次未请求模型。`);
        evidence = timeframeEvidence(data); timeframe=structuredClone(data); snapshotAt = data.createdAt; isDemo = data.rows.some(row => row.status === 'available' && row.isDemo);
      } else if (body.kind === 'review') {
        const data = deps.review(body.days, scope.context.memory);
        if (!data.trades) throw new RuntimeError(422, 'research_data_missing', '所选时间范围没有复盘记录，请先录入交易。');
        const sample = data.entries.slice(0, 12);
        evidence = [{ id: 'R1', label: '手动台账阶段汇总', detail: JSON.stringify({ ...data, entries: undefined, sampledEntries: sample.length, sampleRule: '汇总覆盖区间内全部记录；逐笔证据仅取最近12条。净盈亏已扣除费用。' }) },
          ...sample.map((row, i) => ({ id: `T${i + 1}`, label: `${row.symbol} ${row.direction === 'long' ? '多头' : '空头'}交易`, detail: JSON.stringify({ ...row, notes: row.notes.slice(0, 1000) }) }))];
        snapshotAt = data.to;
      } else {
        const data = readNewsResponse(await deps.newsSignals());
        const futureCount = data.items.filter(row => newsPublicationStatus(row, data.updatedAt) === 'future').length;
        const items = sortNewsItems(data.items, data.updatedAt).filter(row => newsPublicationStatus(row, data.updatedAt) !== 'future').slice(0, 25);
        if (!items.length) throw new RuntimeError(422, 'research_data_missing', '当前没有可用资讯（未来日期条目不作为已发布新闻），未请求模型。');
        evidence = [{ id: 'N0', label: '资讯样本说明', detail: `范围仅为 CoinDesk、Cointelegraph 两家公开 RSS，不覆盖全网、中文原生快讯或宏观日历。最近检查时间：${new Date(data.updatedAt * 1000).toISOString()}。各新闻源的实际采集时间另列于逐条依据，检查时间不代表所有文章重新获取；历史条目缺采集回执时明确未知。最多选取25条：先按已知且不晚于采集时间的发布时间降序，再以发布时间未知条目补足。本次实际选取${items.length}/${data.items.length}条，排除${futureCount}条未来日期资讯；不代表完整事件覆盖。仅有标题及 RSS 提供的摘要或源内正文，没有抓取链接全文；截断后的省略内容不在模型输入内。原始资讯未翻译；生成中文报告仅是有来源的转述，不是已验证译文。发布时间未知、旧新闻均不能当作今日新闻，同名或转载也不等于独立核实。新闻真伪、因果和市场影响尚未验证。${data.warnings.join(' ')}` },
          ...items.map((row, i) => {
            const capturedAt = newsCapturedAt(data, row), stale = data.feeds?.find(feed => feed.source === row.source)?.status === 'stale';
            return { id: `N${i + 1}`, label: row.title, detail: `${row.source}；采集时间：${capturedAt === null ? '未知（缺少历史采集回执）' : new Date(capturedAt * 1000).toISOString()}${stale ? '（刷新失败，保留的旧结果）' : ''}；发布时间：${row.publishedAt === null ? `未知${row.publication?.status === 'invalid' ? '（源日期无法解析）' : ''}` : new Date(row.publishedAt * 1000).toISOString()}${row.publication?.raw ? `；源日期原值：${row.publication.raw}` : ''}。读取范围：${newsReadingLabel(row)}。实际取得文本：${row.description || '无；仅标题'}`, url: row.url };
          })];
        snapshotAt = newsSampleAt(data, items);
      }
      releaseSlot = reserveResearchReportSlot(store);
      scope.validate();
      // Commit before dispatching a potentially billed request. Client disconnects
      // leave it running so a refresh can retrieve the same saved result.
      (store.data.researchRequests ??= []).unshift({ id: requestId, requestKey, status: 'running', createdAt: Math.floor(Date.now() / 1000) });
      store.save();
      const report = await createResearchDocument(settings, { id: requestId, kind: body.kind, symbol: ['multi-timeframe', 'market-observation'].includes(body.kind) ? body.symbol : null, days: body.kind === 'review' ? body.days : null,
        focus: body.focus, evidence, snapshotAt, isDemo, requestKey, origin: { type: 'manual' }, personalContext: scope.context, ...(body.followup?{followup:body.followup}:{}), ...(timeframe?{timeframe}:{}) }, { model: deps.model, validateScope: scope.validate, beforeDispatch: scope.beforeDispatch,
          ...(parent ? { followup: { reportId: parent.id, originalFocus: parent.focus, draft: structuredClone(parent.draft) } } : {}) });
      if (store.data.reports.length >= MAX_RESEARCH_REPORTS) throw new RuntimeError(409, 'report_limit', '报告库已满，本次结果未保存。');
      scope.validate();
      store.data.reports.unshift(report);
      store.data.researchRequests!.find(row => row.id === requestId)!.status = 'completed';
      store.save();
      const { requestKey: _key, ...publicReport } = report; res.status(201).json({ report: publicReport });
    } catch (error) {
      if (!isStoreWriteBlocked(error)) {
        const record = store.data.researchRequests?.find(row => row.id === requestId);
        if (record?.status === 'running') {
          record.status = 'failed'; record.error = error instanceof RuntimeError && error.code === 'report_memory_changed' ? error.message : '本次报告未完成，模型可能已处理请求，未自动重试。请核对报告库与模型用量后再决定是否新建报告。';
          store.save();
        }
      }
      throw error;
    } finally { releaseSlot?.(); pending.delete(lock); }
  });
}
