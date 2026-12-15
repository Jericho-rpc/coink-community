import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { AnalysisContext } from './types.ts';

type MemoryIntegrityContext = Pick<NonNullable<AnalysisContext['researchMemory']>, 'entries' | 'selection'>;

export const MEMORY_CONTENT_POLICY = 'whole-entry-or-omit-v1' as const;
/** SHA256 of UTF-8 JSON.stringify(body), preserving even lone JS surrogates. */
export function memoryBodyIntegrity(body: string) {
  return { chars: body.length, sha256: bytesToHex(sha256(utf8ToBytes(JSON.stringify(body)))) };
}
/** Old snapshots remain readable, but cannot acquire a new completeness receipt. */
export function memoryContentIntegrityIssue(memory: MemoryIntegrityContext): string | undefined {
  const { entries, selection } = memory;
  if (selection?.contentPolicy !== MEMORY_CONTENT_POLICY) return;
  if (entries.length !== selection.selected.length || new Set(entries.map(row => row.id)).size !== entries.length)
    return '笔记完整性回执与所选条目不一致。';
  let chars = 0;
  for (const entry of entries) {
    const row = selection.selected.find(item => item.id === entry.id), body = memoryBodyIntegrity(entry.body);
    const serialized = JSON.stringify(entry).length;
    if (!row || row.revision !== ('revision' in entry ? entry.revision : undefined) || row.updatedAt !== entry.updatedAt
      || row.bodyIntegrity?.chars !== body.chars || row.bodyIntegrity.sha256 !== body.sha256
      || row.chars !== serialized || serialized > selection.budget.maxEntryChars)
      return '笔记正文与整条完整性回执不一致，未将其标为完整引用。';
    chars += serialized;
  }
  if (chars !== selection.budget.selectedChars || chars > selection.budget.maxNotesChars)
    return '笔记完整内容与所选字符预算不一致。';
}
export function memoryContentNotice(memory: MemoryIntegrityContext): string {
  const { selection, entries } = memory;
  if (selection?.personalDataMode === 'exclude-all') return '本份上下文排除全部已保存个人资料，不能声称已读取或遵守其中的笔记。';
  if (selection?.contentPolicy !== MEMORY_CONTENT_POLICY)
    return '此旧快照未记录全文完整性回执，无法判断正文是否曾被截断；以下只展示当时保存的内容，不能认定当时收到完整条件与例外。';
  if (memoryContentIntegrityIssue(memory)) return '本份笔记完整性待核对，不能认定正文完整或已遵守其中的条件与例外。';
  const count = selection.omitted.length;
  return `本份上下文选中 ${entries.length} 条笔记，所选正文完整保留，未按字符截断。${count ? `另有 ${count} 条笔记整条未纳入，编号、版本及原因见遗漏回执；其正文和末尾例外均未提供，不能从已选内容推断这些限制已解除。` : '没有其他笔记被列为遗漏。'}完整保留只说明上下文内容，不证明模型已理解、采用或遵守；涉及未提供的条件与例外时，需要补充相应条目后再核对。`;
}
export const memoryContentInstruction = 'researchMemory.selection.contentPolicy=whole-entry-or-omit-v1时，所选entries正文按保存原文整条提供，bodyIntegrity仅用于核对字符和哈希，不代表语义理解。不能只读前2500字符或忽略末尾例外。omitted中的整条正文未提供，不可猜测其内容、把限制当成已解除，或声称已读取/理解/遵守全部记忆、笔记或其中所有条件。问题依赖未提供条目时明确未知，先请用户补充所需条目；完整提供也不证明已执行或遵守。缺少contentPolicy的旧快照完整性未知，不得补造全文投递或遵守回执。';

/** Finite affirmative claims only; this does not prove arbitrary model obedience. */
export function memoryCompletenessNarrativeIssues(content: string, memory?: MemoryIntegrityContext): string[] {
  const incomplete = !memory || memory.selection?.personalDataMode === 'exclude-all'
    || memory.selection?.contentPolicy !== MEMORY_CONTENT_POLICY || memory.selection.omitted.length > 0
    || Boolean(memoryContentIntegrityIssue(memory));
  if (!incomplete) return [];
  const text = content.normalize('NFKC').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"|`[^`\n]*`/g, '').replace(/[*_]/g, '');
  const patterns = [
    /(?:已(?:经)?|已经全部|已经完整).{0,10}(?:阅读|读取|理解|遵守|落实|执行|满足|应用|核对).{0,18}(?:笔记|记忆).{0,10}(?:全部|所有|每条|完整|条件|约束|规则|例外)/gi,
    /(?:已(?:经)?).{0,10}(?:阅读|读取|理解|遵守|落实|执行|满足|应用|核对).{0,10}(?:全部|所有|每条|完整).{0,10}(?:笔记|记忆)/gi,
    /(?:全部|所有|每条|完整).{0,10}(?:笔记|记忆).{0,10}(?:已(?:经)?|均已|都已).{0,10}(?:阅读|读取|理解|遵守|落实|执行|满足|应用|核对)/gi,
    /\b(?:i|we)\s+(?:have\s+)?(?:fully\s+)?(?:read|understood|followed|obeyed|applied|checked)\s+(?:all|every|the\s+entire)\s+(?:(?:saved|personal|research)\s+)?(?:notes?|memor(?:y|ies))\b/gi,
    /\b(?:all|every)\s+(?:(?:saved|personal|research)\s+)?(?:notes?|memor(?:y|ies))\s+(?:have\s+been|were|are)\s+(?:fully\s+)?(?:read|understood|followed|obeyed|applied|checked)\b/gi,
  ];
  for (const clause of text.split(/[。！？!?；;\n]|[，,](?!\d)|但(?:是)?|然而|\bbut\b/i)) {
    if (/^\s*(?:如果|若|假如|假设|例如|if\b)/i.test(clause)) continue;
    if (memory?.selection?.contentPolicy === MEMORY_CONTENT_POLICY && !memoryContentIntegrityIssue(memory)
      && /(?:所选|选中的|本份上下文中的|\b(?:selected|provided|included)\s+(?:notes?|memor(?:y|ies))\b)/i.test(clause)) continue;
    for (const pattern of patterns) for (const match of clause.matchAll(pattern)) {
      const before = clause.slice(0, match.index), inside = match[0], after = clause.slice(match.index! + inside.length);
      if (/(?:不能|无法|未|没有|并未|尚未|不代表|不应|不得|不会|不保证|无法保证).{0,12}$/.test(before)
        || /(?:未|没有|并未|尚未|不能|无法|不代表)/.test(inside)
        || /\b(?:not|never|cannot|can't|haven't|hasn't|didn't)\s*(?:(?:claim|say|that|have|been|actually|fully)\s*)*$/i.test(before)
        || /^\s*(?:不成立|是错误|不正确)/.test(after)) continue;
      return ['本次未提供完整的全部笔记，或旧快照全文完整性未知；不得声称已读取、理解或遵守全部笔记及其中所有条件与例外。请说明整条遗漏与未知，必要时请用户补充。'];
    }
  }
  return [];
}
