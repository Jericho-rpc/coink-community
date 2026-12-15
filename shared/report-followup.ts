import { z } from 'zod';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { SavedResearchReport } from './research.ts';
export const reportFollowupSchema = z.object({ reportId: z.string().uuid(), version: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export type ReportFollowup = z.infer<typeof reportFollowupSchema>;
const ordered = (value: unknown): string => Array.isArray(value) ? '[' + value.map(ordered).join(',') + ']'
  : value && typeof value === 'object' ? '{' + Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => JSON.stringify(k) + ':' + ordered(v)).join(',') + '}' : JSON.stringify(value);
export function reportFollowupVersion(report: Omit<SavedResearchReport, 'requestKey'>): string {
  const { requestKey: _key, ...publicReport } = report as SavedResearchReport;
  return bytesToHex(sha256(utf8ToBytes(ordered(publicReport))));
}
export const reportFollowupNotice = '按原报告的冻结资料与个人资料范围追问，生成一份独立保存的新报告；原报告保留。不会刷新行情、补读台账、聊天历史、会话说明或账户预算。原报告的判断只是待核对的文字，不是新增事实依据。若需要改变范围或更新资料，请另建报告并重新预览确认。';
