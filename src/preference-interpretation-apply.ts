import { researchPreferencesSchema, type PreferenceInterpretation, type ResearchPreferencePatch, type ResearchPreferences } from '../shared/preferences';

export const unresolvedPreferenceHeading = '未识别、待确认原文（未解释、未转为程序规则）';

/** Keep unresolved clauses in the ordinary review/draft/save path. Build the
 * complete patch before changing the form, so a full notes field loses nothing. */
export function preferenceInterpretationPatch(current: ResearchPreferences, result: PreferenceInterpretation): ResearchPreferencePatch {
  if (!result.unresolved.length) return { ...result.patch };
  const notes = [
    current.notes,
    result.patch.notes,
    unresolvedPreferenceHeading + '\n' + result.unresolved.join('\n'),
  ].filter(value => value !== undefined && value !== '').join('\n\n');
  if (!researchPreferencesSchema.shape.notes.safeParse(notes).success) {
    throw new Error('其他说明容纳不下现有备注、本次备注和全部未识别原文，本次没有填入任何字段。请先导出完整偏好原文，再手动整理其他说明后重试。');
  }
  return { ...result.patch, notes };
}
