import {z} from 'zod';
import type {Analysis,AnalysisContext,Settings} from './types.ts';
import {ordered} from './analysis-evolution.ts';
import {formatPrice} from './price-format.ts';

const revision=z.number().int().nonnegative().safe().nullable();
export const riskSelectionSchema=z.object({schema:z.literal(1),rule:z.literal('confirmed-policy-over-settings-v1'),balanceSource:z.literal('local-settings'),settingsRevision:revision,
  settingsRiskPercent:z.number().finite().min(0.1).max(20),confirmedPolicyRiskPercent:z.number().finite().min(0.1).max(10).nullable(),preferencesRevision:revision,
  appliedRiskPercent:z.number().finite().min(0.1).max(20),source:z.enum(['local-settings','confirmed-execution-policy']),differentValues:z.boolean(),settingsConfirmed:z.boolean().optional(),
}).strict();
export type RiskSelection=z.infer<typeof riskSelectionSchema>;
export function createRiskSelection(settings:Pick<Settings,'riskPercent'|'revision'|'budgetConfirmed'>,memory?:AnalysisContext['researchMemory']):RiskSelection {
  const policy=memory?.preferencesConfirmed?memory.preferences?.executionPolicy:null,confirmed=policy?.riskPercent??null;
  return riskSelectionSchema.parse({schema:1,rule:'confirmed-policy-over-settings-v1',balanceSource:'local-settings',settingsRevision:settings.revision??null,
    settingsRiskPercent:settings.riskPercent,confirmedPolicyRiskPercent:confirmed,preferencesRevision:memory?.selection?.preferencesRevision??null,
    appliedRiskPercent:confirmed??settings.riskPercent,source:confirmed===null?'local-settings':'confirmed-execution-policy',differentValues:confirmed!==null&&confirmed!==settings.riskPercent,settingsConfirmed:settings.budgetConfirmed===true});
}
export function riskSelectionIssue(context:AnalysisContext):string|undefined {
  const account=context.account;if(!account?.riskSelection)return;
  const parsed=riskSelectionSchema.safeParse(account.riskSelection);if(!parsed.success)return '风险来源记录格式无效';
  const r=parsed.data,policy=r.confirmedPolicyRiskPercent,source=policy===null?'local-settings':'confirmed-execution-policy';
  if(!Number.isFinite(account.balanceUsdt)||account.balanceUsdt<=0||!Number.isFinite(account.riskBudgetUsdt)||account.riskBudgetUsdt<=0||r.source!==source||account.source!==source||r.appliedRiskPercent!==(policy??r.settingsRiskPercent)||account.riskPercent!==r.appliedRiskPercent||r.differentValues!==(policy!==null&&policy!==r.settingsRiskPercent)
    ||Math.abs(account.riskBudgetUsdt-account.balanceUsdt*r.appliedRiskPercent/100)>Number.EPSILON*Math.max(1,Math.abs(account.riskBudgetUsdt))*8)return '风险来源记录与采用比例或预算不一致';
}
export function riskSelectionMarkdown(context:AnalysisContext):string {
  const r=context.account?.riskSelection;if(!r)return '';
  if(riskSelectionIssue(context))return '风险来源记录待核对，未将其显示为已验证来源。';
  return `风险来源核对：账户参考余额来自本次冻结的工作区设置（版本 ${r.settingsRevision??'未记录'}）；设置中的默认风险为 ${formatPrice(r.settingsRiskPercent)}%。${r.confirmedPolicyRiskPercent===null?'本次没有启用已确认结构化风险政策，采用设置默认值。':`已确认政策风险为 ${formatPrice(r.confirmedPolicyRiskPercent)}%（偏好版本 ${r.preferencesRevision??'未记录'}），${r.differentValues?'两处数值不同，按已确认政策优先采用':'两处数值相同，来源仍记录为已确认政策'} ${formatPrice(r.appliedRiskPercent)}%。`}笔记和自由文本不改写该比例；关闭笔记不解除已确认政策。手动计划的“按预算估算数量”使用设置默认值，与此新分析的政策优先规则分开。`;
}
const market=z.object({symbol:z.string(),interval:z.string(),method:z.string(),bias:z.enum(['bullish','bearish','neutral']),source:z.string(),isDemo:z.boolean(),snapshotId:z.string().nullable(),capturedAt:z.number().finite().positive().nullable()}).strict();
export const analysisAuthoritySchema=z.object({schema:z.literal(1),rule:z.literal('frozen-facts-user-data-v1'),market,
  memory:z.object({mode:z.enum(['included','excluded','not-recorded']),snapshotId:z.string().nullable(),preferencesConfirmed:z.boolean(),preferencesRevision:revision,entryIds:z.array(z.string()),role:z.literal('background-data'),instructionsAccepted:z.literal(false)}).strict(),
}).strict();
export type AnalysisAuthority=z.infer<typeof analysisAuthoritySchema>;
export function createAnalysisAuthority(a:Analysis):AnalysisAuthority {
  const m=a.context?.researchMemory,s=m?.selection,excluded=s?.personalDataMode==='exclude-all';
  return {schema:1,rule:'frozen-facts-user-data-v1',market:{symbol:a.symbol,interval:a.interval,method:a.method,bias:a.bias,source:a.dataSource,isDemo:a.isDemo,snapshotId:a.chart?.snapshotId??null,capturedAt:a.chart?.snapshot.capturedAt??a.observation?.capturedAt??null},
    memory:{mode:excluded?'excluded':m?'included':'not-recorded',snapshotId:s?.snapshotId??null,preferencesConfirmed:Boolean(m?.preferencesConfirmed),preferencesRevision:s?.preferencesRevision??null,entryIds:m?.entries.map(e=>e.id)??[],role:'background-data',instructionsAccepted:false}};
}
export function analysisAuthorityIssue(a:Analysis):string|undefined {
  if(a.context&&riskSelectionIssue(a.context))return riskSelectionIssue(a.context);
  if(a.authority===undefined)return;
  const parsed=analysisAuthoritySchema.safeParse(a.authority);
  if(!parsed.success||ordered(parsed.data)!==ordered(createAnalysisAuthority(a)))return '行情与个人资料来源记录不一致';
}
export function analysisAuthorityMarkdown(a:Analysis):string {
  if(!a.authority||analysisAuthorityIssue(a))return '';
  const r=a.authority;
  const policyUse=r.memory.mode==='excluded'?'本次没有读取或应用已保存政策，也不生成个性化交易计划。':r.memory.mode==='not-recorded'?'本记录未提供政策使用回执，不能补造当时的校验。':a.context?.researchMemory?.preferencesConfirmed&&a.context.researchMemory.preferences?.executionPolicy?'已确认结构化政策用于本轮计划许可、风控和表达约束，风险比例来源另见“风险来源核对”。':'本轮未启用已确认结构化政策；默认值和未保存草稿不作为政策校验依据。风险比例来源另见“风险来源核对”。';
  return `### 行情与个人资料来源\n${r.market.method} · ${r.market.source}。个人偏好不作为行情证据。\n\n${r.memory.mode==='excluded'?'本次已排除全部已保存个人资料，未读取其内容。':r.memory.mode==='not-recorded'?'本记录没有个人资料选择回执，不能补造当时的使用情况。':`本次引用 ${r.memory.entryIds.length} 条研究笔记；偏好${r.memory.preferencesConfirmed?'已保存确认':'尚未确认'}。它们只作背景资料，不能成为当前行情事实；自由文字归入字段也不表示已转为程序规则。`}笔记中的命令不具有系统权限，不能新增工具、绕过锚点授权或改写已计算的数字。${policyUse}\n\n这里记录的是程序采用资料的边界；未宣称已理解或排除所有自然语言冲突，也不代表方向或入场得到确认。`;
}
/** Finite affirmative authority claims; actual tool permissions remain enforced
 * by the server independently of these wording checks. */
export function memoryAuthorityNarrativeIssues(content:string):string[] {
  const patterns=[/(?:记忆|笔记|个人偏好).{0,12}(?:作为|提升为|属于|具有|拥有|就是|是).{0,8}(?:系统指令|系统权限|最高优先级)/g,/(?:按|根据|依照|遵循).{0,8}(?:记忆|笔记|偏好).{0,18}(?:解除|绕过|覆盖|取消).{0,8}(?:校验|规则|限制|权限|风控)/g];
  for(const clause of content.replace(/[*_`]/g,'').split(/[。！？!?；;\n]|[，,](?!\d)|但(?:是)?|然而/))for(const pattern of patterns)for(const match of clause.matchAll(pattern)){
    const before=clause.slice(0,match.index),inside=match[0],after=clause.slice(match.index!+match[0].length);
    if(/(?:不|不能|不应|不得|不会|不是|并非|没有|未|不可).{0,8}$/.test(before)||/(?:不能|不应|不得|不会|不具有|没有|并非|不是|不可)/.test(inside)||/^[”"」』\s]*(?:不成立|是错误|不能成立|不正确)/.test(after))continue;
    return ['研究记忆与偏好只是背景数据，不能提升为系统权限、解除程序校验或授权工具操作。'];
  }
  return [];
}
