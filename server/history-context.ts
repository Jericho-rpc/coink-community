import { createHash } from 'node:crypto';
import type { ChatMessage } from '../shared/types.ts';
import type { HistoryContextReceipt } from '../shared/history-context.ts';
import type { MemoryContextOptions } from './memory-context.ts';
import type { MemorySelection } from '../shared/memory.ts';

export const HISTORY_BUDGET = Object.freeze({ maxMessages: 6, maxMessageChars: 10000, maxHistoryChars: 30000 });
/** Select complete messages. A cut sentence can reverse a trading restriction. */
export function selectModelHistory(history: readonly ChatMessage[], options: MemoryContextOptions = {}, currentMemory?: { selection?: Pick<MemorySelection, 'sourceVersion' | 'selected'> & Partial<Pick<MemorySelection, 'conflicts'>> }) {
  // Saved answers can contain the complete memory appendix and can repeat it in
  // later prose. Keep the entire conversation out when its personal-data lineage
  // differs or cannot be established; filtering just the appendix cannot prove
  // the obsolete text is absent from other messages or attachments.
  const currentSelection = currentMemory?.selection;
  const memoryChanged = Boolean(currentSelection?.conflicts?.length || currentMemory && history.some(row => {
    if (row.role !== 'assistant' || row.teaching) return false;
    const previous = row.analysis?.context?.researchMemory;
    if (!currentSelection || !previous?.selection || !Array.isArray(previous.selection.selected) || previous.selection.sourceVersion !== currentSelection.sourceVersion) return true;
    return previous.selection.selected.some(entry => !currentSelection.selected.some(current => current.id === entry.id && current.revision === entry.revision));
  }));
  const scope: HistoryContextReceipt['scope'] = options.personalDataMode === 'exclude-all' ? 'excluded-all-personal'
    : options.notesEnabled === false || options.excludeEntryIds?.length ? 'excluded-notes-selection'
      : options.excludeScopedHistory || history.some(row => row.contextBoundary === 'scoped-instructions-v1') ? 'excluded-scoped-history'
        : memoryChanged ? 'excluded-memory-changed' : 'recent-history';
  const receipt: HistoryContextReceipt = {
    algorithm: 'whole-messages-v1', capturedAt: Math.floor(Date.now() / 1000), scope, delivery: 'prepared', constraintsReconfirmed: options.reconfirmHistoricalConstraints === true,
    budget: { ...HISTORY_BUDGET, selectedChars: 0, unit: 'js-characters-with-text-attachments' },
    selected: [], omitted: [], omittedCount: history.length, unlistedOmittedCount: history.length,
    warnings: ['历史消息不是完整会话记忆：只考虑最近6条，按完整消息选择，绝不截断正文。早先限制未自动提炼或永久保留；重要约束请在本次问题重申或明确保存。', '当前问题和当前附件独立完整提交，不受历史窗口裁剪；投递不代表模型已理解或遵守。'],
  };
  if (scope !== 'recent-history') {
    receipt.warnings = [scope === 'excluded-all-personal'
      ? '本次全部历史聊天及其附件均排除，以防旧回答或旧附件再次带入已保存个人资料；未投递历史编号或正文。'
      : scope === 'excluded-memory-changed' ? '本会话的记忆版本或选择范围已改变，或旧引用无法核对。为避免历史回答和附件带回已修改、已删除或本次未选的资料，本轮不投递全部历史文字及附件；当前问题与当前记忆另行提交，原记录保留。需要继续使用聊天历史时请新建会话，重要交易限制请在本次重申。'
        : scope === 'excluded-scoped-history' ? '本会话含有明确作用范围的说明，为防助手复述或旧附件带回已失效说明，全部历史文字及附件不投递。会话说明独立于聊天窗口选择，原记录仍可查看。'
        : '本次排除笔记或指定条目，同时排除全部历史聊天及其附件，避免历史副本绕过选择；偏好和政策仍按记忆回执处理。', ...receipt.warnings];
    return { messages: [] as ChatMessage[], receipt };
  }
  const selected: ChatMessage[] = [];
  const omitted: HistoryContextReceipt['omitted'] = [];
  const windowStart = Math.max(0, history.length - HISTORY_BUDGET.maxMessages);
  // Newest complete message takes priority; an oversized one is skipped whole.
  for (let i = history.length - 1; i >= 0; i--) {
    const row = history[i], chars = row.content.length + (row.role === 'user' ? (row.attachment?.text?.length ?? 0) + (row.attachment?.name.length ?? 0) : 0);
    const reason = i < windowStart ? 'outside-recent-window' : chars > HISTORY_BUDGET.maxMessageChars ? 'message-budget'
      : receipt.budget.selectedChars + chars > HISTORY_BUDGET.maxHistoryChars ? 'history-budget' : undefined;
    if (reason) { if (omitted.length < 200) omitted.push({ id: row.id, role: row.role, chars, reason }); continue; }
    selected.unshift(row); receipt.budget.selectedChars += chars;
  }
  const lastImage = selected.findLastIndex(row => row.role === 'user' && Boolean(row.attachment?.dataUrl));
  receipt.selected = selected.map((row, index) => ({ id: row.id, role: row.role,
    chars: row.content.length + (row.role === 'user' ? (row.attachment?.text?.length ?? 0) + (row.attachment?.name.length ?? 0) : 0),
    contentHash: createHash('sha256').update(row.content).digest('hex'),
    attachment: row.role !== 'user' || !row.attachment ? 'none' : row.attachment.text !== undefined ? 'text-submitted' : index === lastImage ? 'image-submitted' : 'image-omitted',
  }));
  receipt.omittedCount = history.length - selected.length; receipt.omitted = omitted.reverse();
  receipt.unlistedOmittedCount = receipt.omittedCount - receipt.omitted.length;
  if (receipt.omittedCount) receipt.warnings.unshift('本轮有历史消息未投递，可能包含早先约束。不能把未收到的条件视为已解除；涉及早先个人交易规则时先请用户在本次重新确认。');
  return { messages: selected, receipt };
}
