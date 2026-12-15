import { z } from 'zod';
import { sessionInstructionStateSchema, scopedInstructionsSchema, type SessionInstructionState } from '../shared/instruction-scope';

export function readSessionInstructions(value: unknown, sessionId: string, expected?: SessionInstructionState): SessionInstructionState {
  const result = z.object({ sessionId: z.string().uuid(), state: sessionInstructionStateSchema }).strict().safeParse(value);
  if (!result.success || result.data.sessionId !== sessionId || expected && JSON.stringify(result.data.state) !== JSON.stringify(expected))
    throw new Error('会话说明回执与保存内容不符，请保留草稿并核对已保存版本。');
  return result.data.state;
}
export function validScopedReceipt(value: unknown, sessionId?: string) {
  if (value === undefined) return true; // A legacy record is unknown, not inferred from text.
  const result = scopedInstructionsSchema.safeParse(value);
  return result.success && (sessionId === undefined || result.data.sessionId === sessionId);
}
