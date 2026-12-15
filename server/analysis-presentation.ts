import { executionPolicySchema, type ExecutionPolicy } from '../shared/preferences.ts';
import type { AnalysisContext } from '../shared/types.ts';

export type AnalysisPresentation = Pick<ExecutionPolicy, 'analysisStyle' | 'analysisSections'>;

/** Read expression settings without changing frozen evidence or risk calculations. */
export function confirmedAnalysisPresentation(memory: AnalysisContext['researchMemory']): AnalysisPresentation | null {
  if (memory?.preferencesConfirmed !== true || !memory.preferences) return null;
  const parsed = executionPolicySchema.safeParse(memory.preferences.executionPolicy);
  return parsed.success ? { analysisStyle: parsed.data.analysisStyle, analysisSections: parsed.data.analysisSections } : null;
}

export function analysisPresentationInstruction(presentation: AnalysisPresentation | null): string {
  const priority = '本轮表达设置以本段为准，冻结资料与历史对话中的旧详略设置不作为本轮表达偏好。本轮提问明确要求的详略和栏目优先于已保存的表达偏好，但不能省略相关风险、规则冲突、未知项与证据局限，也不能改变已计算数字或图形。';
  if (!presentation) return priority + '本轮未采用已确认的表达偏好，按当前问题组织回答。';
  const style = presentation.analysisStyle === 'detailed'
    ? '已保存的分析方式为详细：展开与当前问题相关的形成依据、条件和局限，不受简洁篇幅建议限制。'
    : '已保存的分析方式为简洁：先给结论，再简述直接相关的依据；存在规则冲突或高风险时展开原因，不为缩短篇幅隐藏风险或未知项。';
  const sections = presentation.analysisSections === 'full'
    ? '已保存的完整栏目偏好仅用于持仓复盘与交易计划：覆盖仓位健康度、风险校验、关键价位、入场条件、止损、止盈、仓位大小和失效条件；缺资料明确未知。持仓复盘只审视已有持仓与原入场记录，不补造新入场计划；普通问答和纯画线解释仍围绕本轮问题，不因此生成交易计划或无关栏目。'
    : '已保存的栏目偏好为按当前问题选择；纯画线只说明实际图形依据，普通问答不主动生成交易计划，持仓复盘不改成新入场建议。';
  return priority + style + sections;
}
