import type { ExecutionPolicy, ResearchPreferences } from '../shared/preferences';

/** Explain capabilities, not whether a saved analysis passed a rule. */
export const personalPreferenceGuidance: Record<Exclude<keyof ResearchPreferences, 'executionPolicy'>, string> = {
  preferredSetups: '模型参考：说明偏好的策略或形态，不会强制找到该形态，也不会改变程序计算的证据。',
  preferredIntervals: '模型参考：说明常用周期，不会自动切换本次分析周期或验证其他周期。',
  maxOpenPositions: '报告对照：研究报告可比较当前手动台账条数与此上限；不读取完整交易所账户，也不阻止新建计划或实际开仓。',
  riskLimits: '模型参考：自由文本不会成为程序风险上限。需要限制含成本风险时，请审阅并保存上方的结构化单笔风险规则。',
  entryRules: '模型参考：文字中的“不允许”不会自动成为入场拦截，也不代表入场条件已经验证。',
  exitRules: '模型参考：记录离场要求，不会自动移动止损、修改止盈或执行平仓。',
  avoidConditions: '模型参考：记录应避免的情况，不会自动核验事件日历、趋势或成交行为，也不保证阻止相关预案。',
  notes: '模型参考：补充背景说明，不能覆盖已确认的结构化规则、程序校验或已计算数字。',
};

export const executionPolicyGuidance: Record<keyof ExecutionPolicy, { label: string; help: string }> = {
  allowNewTradePlans: { label: '只作行情研究', help: '程序约束：勾选并确认保存后，禁止生成和采用新的个性化交易计划，新建计划、修改计划数值和重新启用也会被拦截。关闭笔记或排除某条笔记不会解除；解除须取消勾选并确认保存。已有成交仍可如实记录。' },
  entryMode: { label: '入场方式', help: '偏好参考 · 尚未验证：左侧、右侧与做多做空无关。当前程序不能验证完整入场确认，不据此改动入场价。' },
  riskPercent: { label: '单笔风险比例', help: '程序约束：确认保存后，按参考余额计算含预估成本的止损风险和仓位；超出风险预算的新计划或数值修改不能保存。名义金额也不能超过参考余额。' },
  roundTripCostBps: { label: '往返手续费与预估滑点', help: '程序计算与保存门槛：计入仓位、含成本风险、净盈亏比和保本参考；计划成本不得低于已保存估计。1 bps = 0.01%，估计不保证实际成交费用。' },
  breakEvenTriggerR: { label: '保本触发 R', help: '人工建议：只计算包含预估成本的保本参考，不自动移动止损、修改已有计划或执行委托。' },
  minNetRiskReward: { label: '最低净盈亏比', help: '程序约束：通常检查目标 2；仅一档止盈时检查目标 1。低于已保存门槛会醒目标为不建议采用，不能直接添加计划，保存新计划或数值修改时也会拦截。' },
  analysisStyle: { label: '分析方式', help: '表达偏好：供模型参考；不改变已计算的价位和仓位，也不是交易拦截条件。风险冲突和未知项仍需保留。' },
  analysisSections: { label: '分析栏目', help: '表达偏好：供模型组织栏目时参考；不保证每次输出都完整采用。缺少证据的栏目保留未知，不据此补造交易参数。' },
  disciplines: { label: '补充交易纪律', help: '有限核对：各项作用见下方说明；未验证不等于通过。当前预案发现纪律冲突时会醒目提示并阻止直接采用该分析来源。' },
};

export const disciplineGuidance: Record<ExecutionPolicy['disciplines'][number], string> = {
  no_loss_add: '有限冲突检查：当前币种手动台账有同方向浮亏时标为不建议采用；未发现该类浮亏时，仍因缺少完整账户、加仓关联与委托证据而保留尚未验证。',
  no_countertrend: '偏好参考 · 尚未验证：缺少用户确认的逆势定义和完整多周期趋势核对，不能认定已满足。',
  no_major_event: '偏好参考 · 尚未验证：未接入宏观事件日历和禁止开仓时间窗，不能认定已避开重大数据。',
  no_chasing: '偏好参考 · 尚未验证：没有已确认的量化阈值及完整成交行为，不能认定已避免追涨杀跌。',
};
