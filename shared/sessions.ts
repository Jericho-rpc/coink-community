import type { Session, ChatMessage } from './types.ts';
import { attachmentMarkdown } from './attachment.ts';
import { researchDateText, researchSearchPreview } from './research-search.ts';

export const sessionMessageText = (message: ChatMessage) => [message.content, message.attachment?.name, message.attachment?.text].filter(Boolean).join('\n');

export type SessionSummary = Omit<Session, 'messages'> & { messageCount: number; preview: string };
export type SessionLibraryResult = {
  items: SessionSummary[]; total: number; allCount: number; page: number; pageSize: number; pageCount: number;
  facets: { symbols: string[]; methods: string[] };
};

export function sessionSearchSections(session: Session): string[] {
  return [session.title, `${session.symbol} ${session.interval} ${session.method}`, session.id,
    researchDateText(session.createdAt), researchDateText(session.updatedAt),
    ...session.messages.flatMap(message => [sessionMessageText(message), ...(message.analysis ? [
      `${message.analysis.symbol} ${message.analysis.interval} ${message.analysis.method}`,
      message.analysis.summary, message.analysis.chart?.snapshotId ?? '',
    ] : [])])];
}

export function newSessionTitle(symbol: string, interval: string, method: string, topic: string) {
  const subject = topic.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64);
  return `${symbol} · ${interval} · ${method}${subject ? ' · ' + subject : ''}`.slice(0, 160);
}

export function summarizeSession(session: Session, query = ''): SessionSummary {
  const { messages, ...metadata } = session;
  const last = messages.findLast(message => message.role === 'assistant') ?? messages.at(-1);
  return { ...metadata, messageCount: messages.length, preview: researchSearchPreview([
    ...messages.map(sessionMessageText), ...sessionSearchSections(session),
  ], query, last?.analysis?.summary ?? last?.content ?? '') };
}

export function compareSessions(a: Pick<Session, 'pinnedAt' | 'updatedAt' | 'id'>, b: Pick<Session, 'pinnedAt' | 'updatedAt' | 'id'>) {
  return (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0) || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id);
}

export function sessionMarkdown(session: Session): string {
  const timestamp = (value: number) => new Date(value * 1000).toISOString();
  return [
    `# ${session.title}`, '',
    `Coink · ${session.symbol} · ${session.interval} · ${session.method}`, '',
    `创建于 ${timestamp(session.createdAt)} · 最近分析 ${timestamp(session.updatedAt)}`, '',
    '私有本机导出：包含本会话对话及附件文字，不创建公开链接。图形快照请同时保存 JSON。', '',
    ...session.messages.flatMap(message => [
      '---', '', `## ${message.role === 'user' ? '用户' : 'Coink AI'} · ${timestamp(message.createdAt)}`, '', message.content, '', attachmentMarkdown(message.attachment), '',
    ]),
  ].join('\n');
}
