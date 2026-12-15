import type { Session, Analysis } from '../shared/types.ts';
import { instructionOptionsSchema, instructionScopeHint, instructionScopeWarning, sessionInstructionStateSchema, scopedInstructionsSchema, type InstructionOptions, type ScopedInstructions, type SessionInstructionState } from '../shared/instruction-scope.ts';
import { RuntimeError } from './runtime-error.ts';

export function readSessionInstructions(session?: Session): SessionInstructionState {
  if (session?.instructionState === undefined) return { revision: 0, note: null };
  const parsed = sessionInstructionStateSchema.safeParse(session.instructionState);
  if (!parsed.success) throw new RuntimeError(503, 'instruction_scope_saved_invalid', '已保存的会话说明无法核对，未忽略或覆盖原始资料，请先检查会话数据。');
  return structuredClone(parsed.data);
}
export function prepareScopedInstructions(session: Session | undefined, sessionId: string, message: string, options: InstructionOptions = {}, excluded = false, capturedAt = Math.floor(Date.now() / 1000)): ScopedInstructions {
  options = instructionOptionsSchema.parse(options);
  const state = excluded ? null : readSessionInstructions(session);
  if (state && (options.expectedSessionRevision !== undefined && options.expectedSessionRevision !== state.revision
    || state.revision > 0 && options.expectedSessionRevision === undefined)) throw new RuntimeError(409, 'instruction_scope_revision_conflict', '会话补充说明已变化或尚未核对，请保留草稿并重新读取；未调用模型。');
  const active = state?.note && (state.note.expiresAt === null || state.note.expiresAt > capturedAt) ? state.note : null;
  const requestText = options.requestText ?? null, scopeHint = instructionScopeHint(message);
  const hasScopedInput = Boolean(active || requestText || scopeHint);
  const historyExcluded = hasScopedInput || Boolean(session?.messages.some(row => row.contextBoundary === 'scoped-instructions-v1'));
  return {
    schema: 1, capturedAt, sessionId, sessionStatus: excluded ? 'excluded' : active ? 'active' : state?.note ? 'expired' : state?.revision ? 'withdrawn' : 'absent',
    sessionRevision: state?.revision ?? null, sessionExpiresAt: state?.note?.expiresAt ?? null, sessionNote: structuredClone(active), requestText, scopeHint, historyExcluded, hasScopedInput,
    delivery: { model: 'not-sent', reason: '本轮尚未提交模型；本地规则不会执行这些自由文本说明。' },
    warnings: [instructionScopeWarning,
      ...(historyExcluded ? ['本会话出现了带明确作用范围的说明。为防旧回答、附件或后续复述带回已失效说明，本轮不投递全部历史文字及附件；原记录仍可只读查看，会话说明独立选择。'] : []),
      ...(scopeHint ? ['当前文字含有限关键词识别的临时或长期表述，仅提示作用范围候选；没有自动保存到会话或长期记忆，也不代表理解了全部语义。'] : []),
      ...(excluded ? ['已保存会话说明随全部个人资料排除；当前新填写的本次说明仍属于本次主动输入。'] : []),
    ],
  };
}
export function assertScopedInstructionsCurrent(session: Session | undefined, snapshot: ScopedInstructions, attempts = 0, at = Math.floor(Date.now() / 1000)): void {
  if (snapshot.sessionStatus === 'excluded') return;
  const state = readSessionInstructions(session);
  if (state.revision !== snapshot.sessionRevision || snapshot.sessionNote?.expiresAt != null && snapshot.sessionNote.expiresAt <= at) {
    throw new RuntimeError(409, 'instruction_scope_changed', '会话说明在处理期间变化或到期，未继续发送或保存此结果。' + (attempts ? `此前已尝试提交 ${attempts} 次模型请求，已发生的处理和用量无法撤回；未自动重试。` : '本轮尚未向模型提交。'));
  }
}
export function assertScopedChartContext(analysis: Analysis, current: ScopedInstructions): void {
  const saved = analysis.scopedInstructions;
  if (!saved) {
    if (current.historyExcluded) throw new RuntimeError(409, 'instruction_scope_saved_chart_retired', '本会话已启用说明作用范围隔离，但旧图没有可核对的作用范围快照。原记录仍可只读查看；本轮未读取旧图或调用模型，请发起新分析。');
    return; // Legacy records remain unknown, never retroactively labelled.
  }
  if (!scopedInstructionsSchema.safeParse(saved).success || saved.sessionId !== current.sessionId) throw new RuntimeError(409, 'instruction_scope_saved_chart_retired', '原图的说明作用范围记录不完整或会话不符，未猜测有效性；原记录保留，请发起新分析。');
  if (saved.requestText || saved.scopeHint || saved.sessionNote && (current.sessionStatus !== 'active' || current.sessionRevision !== saved.sessionRevision
    || JSON.stringify(current.sessionNote) !== JSON.stringify(saved.sessionNote))) throw new RuntimeError(409, 'instruction_scope_saved_chart_retired', '原图含仅本次或已撤回、变化、过期的会话说明。为避免旧文字和标注带回这些说明，本轮未读取旧图、未调用模型。原回答仍可查看，请发起新的行情分析。');
}
