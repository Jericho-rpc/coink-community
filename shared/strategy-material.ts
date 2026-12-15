import { z } from 'zod';
import type { StrategySource } from './runtime.ts';

export const STRATEGY_TEXT_CHARS = 60_000;
export const STRATEGY_ATTACHMENT_BYTES = 60_000;
export const STRATEGY_SOURCE_COUNT = 3;
export const STRATEGY_RULE_COUNT = 12;
export const STRATEGY_QUESTION_COUNT = 20;

export const strategyAttachmentSchema = z.object({
  name: z.string().trim().min(1).max(200).regex(/\.(txt|md|csv|json)$/i, '仅支持 TXT、Markdown、CSV、JSON 文本附件'),
  text: z.string().max(STRATEGY_TEXT_CHARS).refine(text => Boolean(text.trim()), '附件内容为空')
    .refine(text => !text.includes('\0'), '附件不是有效的纯文本')
    .refine(text => new TextEncoder().encode(text).byteLength <= STRATEGY_ATTACHMENT_BYTES, '单份文本附件最多 60 KB（UTF-8）'),
}).strict();

const strategyFields = { name: z.string().trim().min(1).max(120), symbol: z.string().trim().toUpperCase().max(30), interval: z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']) };
export const strategyMaterialInputSchema = z.object({ ...strategyFields,
  text: z.string().max(STRATEGY_TEXT_CHARS).optional(), urls: z.array(z.string().url()).max(STRATEGY_SOURCE_COUNT).optional(),
  attachments: z.array(strategyAttachmentSchema).max(STRATEGY_SOURCE_COUNT).optional(), useModel: z.boolean().default(false),
}).strict();
export const strategyTemplateInputSchema = z.object({ ...strategyFields, name: strategyFields.name.optional(), templateId: z.string().max(80) }).strict();
export const strategyCreationSchema = z.discriminatedUnion('kind', [
  z.object({ requestId: z.string().uuid(), kind: z.literal('material'), input: strategyMaterialInputSchema }).strict(),
  z.object({ requestId: z.string().uuid(), kind: z.literal('template'), input: strategyTemplateInputSchema }).strict(),
]);
export type PendingStrategyCreation = z.infer<typeof strategyCreationSchema>;

/** Keep a blocking summary when all questions cannot fit in the editable spec. */
export function strategyReviewQuestions(questions: string[]): string[] {
  const unique = [...new Set(questions)];
  if (unique.length <= STRATEGY_QUESTION_COUNT) return unique;
  return [...unique.slice(0, STRATEGY_QUESTION_COUNT - 1), `共有 ${unique.length} 项待审阅问题，当前列出前 ${STRATEGY_QUESTION_COUNT - 1} 项。请核对全部原始资料及未覆盖的条件，建议拆分材料重新导入；不能仅移除可见问题就启用监控。`];
}

export function strategySourceQuestions(sources: StrategySource[]): string[] {
  return sources.filter(source => source.status === 'error' || source.warning).map(source =>
    `来源“${source.name.slice(0, 200)}”${source.status === 'error' ? '未读取' : '未完整读取'}：${(source.warning || '没有取得正文').slice(0, 240)}。请补齐材料或明确排除此来源并审阅规则。`);
}
