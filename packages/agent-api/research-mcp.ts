import type { Application, Request } from 'express';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { ResearchRequestError, RuntimeError } from '../../server/runtime-error.ts';
import { analysisBody, derivativeQuery, evidenceQuery, researchInput, researchQuery, validateResearchResponse, type ApiScope, type ResearchService } from '../../server/research-api.ts';
import { researchResponseSchemas } from '../../shared/research-response.ts';
import { z } from 'zod';

const tools = [
  { name: 'coink_market', kind: 'market' as const, scope: 'market:read' as const, schema: researchQuery, description: '获取真实现货 OHLCV、订单簿和指标快照，含数据来源及时间。' },
  { name: 'coink_derivatives', kind: 'derivatives' as const, scope: 'market:read' as const, schema: derivativeQuery, description: '获取 Binance/OKX USDT 永续资金费率、结算间隔及依据、USDT标记价和逐来源持仓量。OKX oiCcy为币，Binance openInterest保留原生数量（币/张未核实）；不跨口径合计，缺失为null。' },
  { name: 'coink_evidence', kind: 'evidence' as const, scope: 'evidence:read' as const, schema: evidenceQuery, description: '计算市场结构、关键位、失效条件与经校验的绘图指令；规则计算，不调用 AI。' },
  { name: 'coink_analysis', kind: 'analysis' as const, scope: 'analysis:run' as const, schema: analysisBody, description: '调用真实 AI 基于公共冻结快照给出分析，并返回已校验的绘图指令。不读取个人记忆、聊天、账户预算或私有持仓；不支持个人资料参数。消耗站点模型额度，每个密钥每日有调用上限。网站版必须预先生成UUID放入requestId；同编号同正文跨REST/MCP取回原结果，不重复执行或计量。' },
];
const definitions: Tool[] = tools.map(tool => ({
  name: tool.name, description: tool.description,
  // Match the SDK's default schema dialect, including fixed order-book tuples.
  inputSchema: z.toJSONSchema(tool.schema, { target: 'draft-07', io: 'input' }) as Tool['inputSchema'],
  outputSchema: z.toJSONSchema(researchResponseSchemas[tool.kind], { target: 'draft-07' }) as NonNullable<Tool['outputSchema']>,
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: tool.kind !== 'analysis', openWorldHint: true },
}));

export type McpAuthorization = {
  extensions?:{tools:{name:string;description:string;inputSchema:{type:'object';properties:Record<string,unknown>;required:string[]}}[];call:(name:string,raw:unknown)=>Promise<unknown>};
  allow(scope: ApiScope): void | Promise<void>;
  record?(scope: ApiScope, success: boolean): void;
  /** Bind execution to the verified key owner; protocol callbacks may cross async contexts. */
  withIdentity?<T>(action: () => Promise<T>): Promise<T>;
  /** Hosted editions persist one account-scoped analysis across transports. */
  runAnalysis?(input: unknown): Promise<unknown>;
};
export function attachResearchMcp(app: Application, service: ResearchService, authorize: (request: Request) => McpAuthorization) {
  app.post('/api/v1/mcp', async (request, response) => {
    const permission = authorize(request);
    const server = new Server({ name: 'coink', version: '1.0.0' }, { capabilities: { tools: {} }, instructions: '公开加密市场研究工具。优先使用 coink_market 查询行情、coink_derivatives 查询合约、coink_evidence 检查规则证据；需要模型解释时再调用 coink_analysis，后者消耗模型额度。每个新请求独立冻结行情；网站版同编号重试取回原时刻结果。以返回的来源、时间和 snapshotId 为准，不能把不同调用说成同一快照。SMT 的 data.referenceMarket 是实际参考币快照；订单流只描述返回的有界成交样本，缺失值不可推测。绘图 points 使用 UTC 秒（几何投影端点可含小数秒）与 USDT 价格，evidenceIds 对应本次 data.evidence，结构评分不是概率。网站版 coink_analysis 必须提交 UUID requestId；同账户跨 REST/MCP 共用编号，相同编号及正文重试取回原结果不重复计量。断线后可查询 /api/v1/analysis-requests/原编号；处理中409，内容冲突409，删除或30天过期410；编号记录保留90天，此后同编号可能重新执行。失败或待确认不自动重发，新任务才换新编号。社区版没有上述持久幂等保证。只有 retryable=true 的错误可重试；限流时至少等待 error.retryAfterSeconds 秒。参数错误须修正后另行提交，不能原样重试。不会读取账户持仓、下单或操作钱包。' });
    server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...(permission.extensions?.tools??[]),...definitions.map((tool, i) => {
      let description = tool.description;
      try { service.assertAvailable(tools[i].kind); }
      catch { description = '服务器行情已停用。网站版已有分析结果可用原请求编号查询。'; }
      const replay = permission.runAnalysis && tool.name === 'coink_analysis';
      return { ...tool, description, ...(replay ? { inputSchema: { ...tool.inputSchema, required: [...new Set([...(tool.inputSchema.required ?? []), 'requestId'])] } } : {}) };
    })] }));
    // Validate inside the public SDK handler so argument failures keep the same
    // machine-readable contract as execution failures, before quota consumption.
    server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
      const tool = tools.find(candidate => candidate.name === request.params.name);
      if(!tool&&permission.extensions?.tools.some(x=>x.name===request.params.name)){
        try{const v=await permission.extensions.call(request.params.name,request.params.arguments??{});return {content:[{type:'text' as const,text:JSON.stringify(v)}]}}
        catch(e){return {isError:true,content:[{type:'text' as const,text:JSON.stringify({error:e instanceof RuntimeError?e.code:'invalid_request'})}]}}}
      if (!tool) throw new McpError(ErrorCode.InvalidParams, '未知的 Coink 研究工具');
      if (request.params.task) throw new McpError(ErrorCode.InvalidParams, 'Coink 不支持任务增强，请使用普通工具调用');
      let allowed = false, managed = false;
      const signal=AbortSignal.any([extra.signal,AbortSignal.timeout(180000)]);
      try {
        const parsed = researchInput(tool.kind, request.params.arguments ?? {});
        if(tool.kind==='analysis'&&permission.runAnalysis){
          managed=true;
          const result=validateResearchResponse(tool.kind,await permission.runAnalysis(parsed));
          return {content:[{type:'text' as const,text:JSON.stringify(result)}],structuredContent:result as Record<string,unknown>};
        }
        service.assertAvailable(tool.kind);
        await permission.allow(tool.scope); allowed = true;
        const execute = () => service.run(tool.kind, parsed, signal);
        const result = validateResearchResponse(tool.kind, await (permission.withIdentity ? permission.withIdentity(execute) : execute()));
        permission.record?.(tool.scope, true);
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structuredContent: result };
      } catch (error) {
        if (allowed) permission.record?.(tool.scope, false);
        const invalidInput = !allowed && error instanceof z.ZodError;
        const message = invalidInput ? '请求参数无效：' + error.issues.slice(0, 5).map(issue => `${issue.path.join('.') || 'arguments'}: ${issue.message}`).join('；').slice(0, 1500)
          : error instanceof RuntimeError ? error.message : allowed && tool.kind === 'analysis'
          ? '本次 AI 请求未完成；模型可能已处理请求，未自动重试。请核对调用记录后再决定是否新建请求。'
          : '研究请求未完成，请稍后重试。';
        const status=invalidInput?400:error instanceof RuntimeError?error.status:extra.signal.aborted?499:signal.aborted?504:503;
        const code=invalidInput?'invalid_research_input':error instanceof RuntimeError?error.code:extra.signal.aborted?'request_cancelled':signal.aborted?'request_timeout':'research_unavailable';
        const mayHaveRunModel=(allowed||managed)&&tool.kind==='analysis'&&status!==429;
        const retryable=error instanceof ResearchRequestError?error.retryable:!mayHaveRunModel&&(status===429||status===504||status===503&&!['server_market_disabled','model_not_configured','invalid_research_response','inconsistent_research_evidence','inconsistent_market_snapshot'].includes(code));
        // Errors have no structuredContent: the declared outputSchema describes
        // successful research envelopes only.
        return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({error:{code,message,status,retryable,...(error instanceof ResearchRequestError?{requestId:error.requestId,requestStatus:error.requestStatus}:{}),...(error instanceof RuntimeError && error.retryAfterSeconds !== undefined ? {retryAfterSeconds:error.retryAfterSeconds} : {})}}) }] };
      }
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    response.once('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  });
  app.all('/api/v1/mcp', (_request, response) => { response.set('Allow', 'POST').status(405).json({ error: '本服务为无会话 Streamable HTTP，请使用 POST。' }); });
}
