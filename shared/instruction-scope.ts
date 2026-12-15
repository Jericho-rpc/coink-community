import { z } from 'zod';

const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1);
const time = z.number().int().positive().max(8_640_000_000_000);
export const instructionTextSchema = z.string().min(1).max(2000).refine(value => Boolean(value.trim()), '补充说明不能只有空白');
export const sessionInstructionStateSchema = z.object({
  revision,
  note: z.object({ text: instructionTextSchema, expiresAt: time.nullable(), confirmedAt: time }).strict().nullable(),
}).strict();
export type SessionInstructionState = z.infer<typeof sessionInstructionStateSchema>;
export const instructionOptionsSchema = z.object({ requestText: instructionTextSchema.optional(), expectedSessionRevision: revision.optional() }).strict();
export type InstructionOptions = z.infer<typeof instructionOptionsSchema>;
export const scopedInstructionsSchema = z.object({
  schema: z.literal(1), capturedAt: time, sessionId: z.string().uuid(),
  sessionStatus: z.enum(['absent', 'active', 'expired', 'withdrawn', 'excluded']),
  sessionRevision: revision.nullable(), sessionExpiresAt: time.nullable(), sessionNote: sessionInstructionStateSchema.shape.note,
  requestText: instructionTextSchema.nullable(), scopeHint: z.enum(['temporary', 'long-term']).nullable(),
  historyExcluded: z.boolean(), hasScopedInput: z.boolean(),
  delivery: z.object({ model: z.enum(['not-sent', 'submitted', 'unknown']), reason: z.string().max(1200) }).strict(),
  warnings: z.array(z.string().max(1000)).max(8),
}).strict().superRefine((value, ctx) => {
  if ((value.sessionStatus === 'active') !== Boolean(value.sessionNote)
    || (value.sessionStatus === 'excluded') !== (value.sessionRevision === null)
    || value.sessionStatus === 'excluded' && value.sessionExpiresAt !== null
    || value.sessionNote && value.sessionNote.expiresAt !== value.sessionExpiresAt
    || value.sessionNote?.expiresAt != null && value.sessionNote.expiresAt <= value.capturedAt
    || value.hasScopedInput !== Boolean(value.sessionNote || value.requestText || value.scopeHint)
    || value.hasScopedInput && !value.historyExcluded
    || value.sessionStatus === 'absent' && (value.sessionRevision !== 0 || value.sessionExpiresAt !== null)
    || ['active', 'expired', 'withdrawn'].includes(value.sessionStatus) && !(Number(value.sessionRevision) > 0)
    || value.sessionStatus === 'expired' && (value.sessionExpiresAt === null || value.sessionExpiresAt > value.capturedAt)
    || value.sessionStatus === 'withdrawn' && value.sessionExpiresAt !== null) ctx.addIssue({ code: 'custom', message: '补充说明快照不一致' });
});
export type ScopedInstructions = z.infer<typeof scopedInstructionsSchema>;
/** Limited UI hints only: never an interpretation or a persistence permission. */
export function instructionScopeHint(text: string): ScopedInstructions['scopeHint'] {
  if (/以后都|今后都|长期记住|永远记住|from now on|always remember/i.test(text)) return 'long-term';
  // “这次上涨” identifies a market event, not an instruction limited to one answer.
  // Check the rest of the request as well: “这次上涨，仅本轮…” still sets a boundary.
  if (/(?:本次|这次)(?!的?(?:上涨|下跌|突破|回撤|拉升|跳水|强平|爆仓|异动))|仅本轮|今天|今日|this time|\btoday\b/i.test(text)) return 'temporary';
  return null;
}
export const instructionScopeBoundary = 'scoped-instructions-v1' as const;
export const instructionScopeWarning = '本次与会话补充说明是用户提供的模型参考，不会修改程序风控、已确认政策、冻结行情或工具权限。长期保存需另到个人记忆明确确认；提交不代表模型实际采用。';
