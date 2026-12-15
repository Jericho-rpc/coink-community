import type { AnalysisContext } from './types.ts';

/** Finite, affirmative source claims. This is not arbitrary semantic filtering. */
export function memoryExclusionNarrativeIssues(content: string, memory?: AnalysisContext['researchMemory']): string[] {
  const selection = memory?.selection;
  if (!selection) return [];
  const all = selection.personalDataMode === 'exclude-all', noNotes = !selection.notesEnabled;
  const excluded = new Set([...(selection.requestOptions?.excludeEntryIds ?? []), ...selection.omitted.map(row => row.id)]);
  const text = content.normalize('NFKC').replace(/[*_]/g, '');
  for (const clause of text.split(/[。！？!?；;\n]|但(?:是)?|然而|\bbut\b/i)) {
    if (/(?:没有|并未|尚未|不能|无法|未曾|不代表|不应|不会|未读取|未使用|未采用)|\b(?:not|never|cannot|can't|didn't|haven't)\b/i.test(clause)
      || /^\s*(?:如果|若|假设|例如|if\b)/i.test(clause)) continue;
    const claimsUse = /(?:根据|依据|参考了|使用了|采用了|已(?:经)?(?:读取|阅读|参考|使用|采用|应用|遵守))|\b(?:used|read|applied|followed|based on)\b/i.test(clause);
    if (!claimsUse) continue;
    const saved = /(?:已保存|保存的|私人|个人|你的|您的|saved|private|personal)/i.test(clause);
    const note = /(?:笔记|记忆|notes?|memor(?:y|ies))/i.test(clause);
    if (all && saved && /(?:偏好|政策|预算|台账|持仓|历史聊天|笔记|记忆|preferences?|polic(?:y|ies)|budget|positions?|history|notes?|memor(?:y|ies))/i.test(clause)
      || noNotes && saved && note
      || note && /(?:被?排除|未投递|关闭的|excluded|withheld|disabled)/i.test(clause)
      || [...excluded].some(id => clause.includes(id)))
      return ['模型声称读取或采用本次未提供的已保存资料，未将该声明作为有效结果；提交不等于采用。'];
  }
  return [];
}
