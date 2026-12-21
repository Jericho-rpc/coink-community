import { INTERVALS, SYMBOLS } from '../../server/market.ts';
import { METHODS } from '../../server/engine.ts';
import { RESEARCH_ROUTES } from '../../server/research-api.ts';
import { researchResponseComponentNames, researchResponseJsonSchemas } from '../../shared/research-response.ts';
import { DEVELOPER_REQUEST_POLICY } from '../../shared/developer-request.ts';

/** Generated from the same supported markets and route list as the running service. */
export function researchOpenApi(edition: 'community' | 'commercial', paymentsEnabled = false, marketEnabled = edition === 'community') {
  const common = { symbol:{type:'string',minLength:3,maxLength:41,default:'BTCUSDT',examples:[...SYMBOLS,'ETH/BTC'],description:'现货交易对名称；支持紧凑格式和 BASE/QUOTE。'},interval:{type:'string',enum:INTERVALS,default:'1h'},limit:{type:'integer',minimum:60,maximum:500,default:300} };
  const method = { type:'string',enum:METHODS,default:'道氏理论',description:'选择订单流时使用同一 Binance 现货快照时刻之前的最多 1000 条聚合成交。Delta 为样本买减卖，CVD 从样本起点累计。' };
  const paths:Record<string,unknown>={};
  for (const route of RESEARCH_ROUTES) {
    const properties=route.kind==='derivatives'?{symbol:{type:'string',default:'BTCUSDT',description:'USDT 永续，如 ETHUSDT 或 ETH/USDT。'}}:route.kind==='evidence'||route.kind==='analysis'?{...common,method}:common;
    const billingDescription=edition==='commercial'?'原已结算查询可用相同付款签名取回原结果。未知结算按原授权核验。':'';
    const operation:Record<string,unknown>={operationId:'coink_'+route.kind,summary:route.label,description:(marketEnabled ? '使用公开市场数据，须具备对应权限。' : '服务端行情已停用，新请求返回 503 server_market_disabled。')+billingDescription,security:edition==='commercial'?[{BearerAuth:[]},paymentsEnabled?{X402Payment:[]}:{X402Receipt:[]}]:[],
      responses:{'200':{description:'研究结果。provenance.snapshotId 与 data.analysis.chart.snapshotId 一致。',content:{'application/json':{schema:{$ref:'#/components/schemas/ResearchEnvelope'}}}},'400':{description:'无效参数'},'401':{description:'密钥无效、过期或已撤销'},'402':{description:'需要 x402 付款（仅在收费已开放时）',headers:{'PAYMENT-REQUIRED':{schema:{type:'string'},description:'base64 编码的 x402 v2 PaymentRequired'}}},'403':{description:'权限不足或 Origin 不允许'},'409':{description:'付款重放或并发冲突'},'429':{description:'速率或每日额度超限'},'503':{description:'数据、模型或支付不可用；结算不确定时请保留 receiptId，不要重新付款'}}};
    const responses=operation.responses as Record<string,Record<string,unknown>>;
    delete responses['402'];
    operation['x-coink-required-scope']=route.scope;
    responses['200'].content={'application/json':{schema:{$ref:'#/components/schemas/'+researchResponseComponentNames[route.kind]}}};
    responses['200'].headers={'PAYMENT-RESPONSE':{schema:{type:'string'},description:'仅 x402 已结算请求返回：base64 编码的结算凭证。同签名重试返回原始快照，保留30天；修改价格或暂停新收费不影响取回。'}};
    for(const status of ['400','401','403','409','429','503']) responses[status].content={'application/json':{schema:{$ref:'#/components/schemas/ResearchError'}}};
    responses['429'].headers={'Retry-After':{schema:{type:'integer',minimum:1},description:'并发或当前分钟/每日额度恢复前建议等待的秒数，响应正文同时返回retryAfterSeconds。分析请求还应检查retryable和requestStatus；已受理后失败不因429自动重跑。'}};
    responses['503'].headers={'Retry-After':{schema:{type:'integer',minimum:1},description:'结算待确认时建议的重试间隔（秒）。'},'X-Coink-Payment-State':{schema:{const:'uncertain'},description:'不要换新签名重复付款。服务自动核对 Base 最终确认的授权和 USDC 转账；用原始请求和原始 PAYMENT-SIGNATURE 重试。'}};
    if (edition === 'community') {
      operation.description = {
        market: '按需读取 Binance 公开现货行情、订单簿和 K 线指标。',
        derivatives: '按交易所返回 Binance/OKX USDT 永续观测，缺失字段为空，不混合持仓量单位。',
        evidence: '基于公开现货 K 线生成规则证据，不调用模型。',
        analysis: '使用本机配置的模型生成分析，可能产生费用，断线不要自动重试。',
      }[route.kind];
      delete operation['x-coink-required-scope'];
      delete responses['200'].headers;
      responses['200'].description = route.label;
      responses['503'] = { description: '行情或模型不可用。', content: responses['503'].content };
      delete responses['409'];
    }
    if(route.method==='GET') operation.parameters=Object.entries(properties).map(([name,schema])=>({name,in:'query',required:false,schema}));
    else operation.requestBody={required:true,content:{'application/json':{schema:{type:'object',additionalProperties:false,properties:{...properties,message:{type:'string',maxLength:8000,default:'分析当前市场结构并画出有依据的关键位',description:'提问明确要求的交易对和周期必须与 symbol、interval 一致；冲突返回 400 research_target_mismatch，未读取行情或运行模型。'}}}}}};
    paths[route.path]={[route.method.toLowerCase()]:operation};
    if (marketEnabled && route.kind === 'evidence') operation.description += ' 订单流见 data.analysis.orderFlow。主动成交缺失时查看 warnings 和 status，未知值不等于零。';
    if (marketEnabled && route.kind === 'analysis') responses['503'].description += ' 订单流缺少有效主动成交、滞后逾 30 秒或样本断档，返回 order_flow_unavailable，未调用模型。';
    if(route.kind==='analysis'){
      const schema=((operation.requestBody as any).content['application/json'].schema);
      schema.properties.requestId={type:'string',format:'uuid',description:edition==='commercial'?'必填，同账户跨 REST/MCP 共用。相同编号和正文取回原结果，不重复执行；冲突409，结果删除或过期410。':'可选，仅关联返回结果编号；社区版不提供网站版的持久幂等契约。'};
      if(edition==='commercial'){
        schema.required=['requestId'];
        responses['409'].description='同编号内容冲突或仍在处理；处理中请查询请求状态。';
        responses['410']={description:'结果已删除或过期；编号记录期内不会重新执行。'};
        responses['410'].content={'application/json':{schema:{$ref:'#/components/schemas/ResearchError'}}};
      }
    }
  }
  if(edition==='commercial')paths['/api/v1/analysis-requests/{requestId}']={
    parameters:[{name:'requestId',in:'path',required:true,schema:{type:'string',format:'uuid'}}],
    get:{operationId:'coink_analysis_request',summary:'查询原分析状态与已保存结果',description:'需要 analysis:run 权限和同一账户的有效密钥。成功结果包含 result；其余状态不会执行分析。',security:[{BearerAuth:[]}],responses:{'200':{description:'running/completed/rejected/failed/uncertain/deleted/expired；completed另含原result'},'401':{description:'密钥失效'},'403':{description:'权限不足'},'404':{description:'非本账户请求或超出记录期限'},'429':{description:'查询频率超限'}}},
    delete:{operationId:'coink_delete_analysis_result',summary:'删除结果并保留编号记录',description:'需要 analysis:run；处理中409。删除不会取消任务、退还额度或允许同编号重跑。',security:[{BearerAuth:[]}],responses:{'200':{description:'deleted及receiptExpiresAt'},'401':{description:'密钥失效'},'403':{description:'权限不足'},'404':{description:'请求不存在'},'409':{description:'仍在处理'},'429':{description:'查询频率超限'}}},
  };
  const channels = { type: 'object', properties: Object.fromEntries([
    'browserChart','legacyMarket','agentSpot','agentDerivatives','agentOrderFlow','historyRecorder','hostedHistory',
  ].map(name => [name, {type:'object', properties: {
    status:{type:'string',enum:['enabled','disabled','optional']}, mode:{type:'string'},
    observation:{type:'string',enum:['not-probed','not-applicable','stale','available','partial','unavailable']},
    observedAt:{type:['string','null'],format:'date-time'},
  }}])) };
  paths['/api/v1/catalog']={get:{operationId:'coink_catalog',summary:'支持的市场、方法、额度与当前支付配置',security:[],responses:{'200':{
    description:'marketAvailability.channels 与 /api/health 的 capabilities 对应。enabled 仅代表适配器可用，不表示上游已连接。',
    content:{'application/json':{schema:{type:'object',properties:{marketAvailability:{type:'object',properties:{channels}}}}}},
  }}}};
  paths['/api/health']={get:{operationId:'coink_health',summary:'工作区与分渠道能力，不主动请求上游',
    description:'旧 layers.market 只对应停用的 /api/market 等旧路由。实时主图由浏览器直连；外部研究使用 /api/v1。observation 仅反映当前服务实例近期请求，超过 90 秒标记 stale。',
    responses:{'200':{description:'本地可用性和最近观测',content:{'application/json':{schema:{type:'object',properties:{capabilities:channels}}}}}}}};
  return {openapi:'3.1.0',info:{title:'Coink Research API',version:'1.0.0',description:edition==='community'?'仅供本机访问。公开行情与规则证据无需模型，分析使用本机配置的模型服务。':marketEnabled?'公开市场行情、合约、证据与授权分析。分析须使用独立请求编号；断线后按原编号查询。':'旧版研究接口。新分析使用工作台图表提交的快照，已有网站版请求与结果仍可查询。'},servers:[{url:'/'}],paths,
    'x-coink-billing':{newPaymentsEnabled:false,creditsCharged:false},
    'x-coink-analysis-requests':edition==='commercial'?DEVELOPER_REQUEST_POLICY:null,
    components:{securitySchemes:{BearerAuth:{type:'http',scheme:'bearer',description:'在网站的 API 与智能体页面创建，按 scope 授权。'},...(edition==='commercial'?(paymentsEnabled?{X402Payment:{type:'apiKey',in:'header',name:'PAYMENT-SIGNATURE',description:'按 402 PAYMENT-REQUIRED 返回的条款签名；只支持 Base 主网原生 USDC exact/EIP-3009。'}}:{X402Receipt:{type:'apiKey',in:'header',name:'PAYMENT-SIGNATURE',description:'仅以原始签名取回同一历史已结算查询或核验原未知结算，不支持新查询付款。'}}):{})},schemas:{...researchResponseJsonSchemas(),ResearchError:{type:'object',required:['error'],properties:{error:{type:'string'},code:{type:'string'},requestId:{type:'string',format:'uuid'},requestStatus:{type:'string',enum:['running','completed','rejected','failed','uncertain','deleted','expired']},retryable:{type:'boolean',description:'仅rejected的429可等待后以同编号重新受理。已受理的终态失败即使429也为false；同编号不会重跑。'},retryAfterSeconds:{type:'integer',minimum:1,description:'限流窗口重置前需等待的秒数，与 Retry-After 响应头一致。'},receiptId:{type:'string',pattern:'^[0-9a-f]{64}$',description:'结算待确认时返回，保留原始签名并重试原查询；此编号不能单独用于取得结果。'}}},ResearchEnvelope:{type:'object',required:['schemaVersion','requestId','generatedAt','data','warnings'],properties:{schemaVersion:{const:'1.0'},requestId:{type:'string',format:'uuid'},generatedAt:{type:'string',format:'date-time'},provenance:{type:'object',properties:{source:{enum:['binance','okx','bybit']},snapshotId:{type:'string'},capturedAt:{type:'string',format:'date-time'},isDemo:{const:false}}},data:{type:'object',description:'market: MarketData；derivatives: venues[].{fundingRate,openInterest,markPrice}，每个观测含 value/unit/observedAt 或为 null；evidence/analysis: {requestId,mode,analysis,content,evidence}，绘图位于 analysis.chart.objects，证据位于 evidence。'},warnings:{type:'array',items:{type:'string'}}}}}}};
}
