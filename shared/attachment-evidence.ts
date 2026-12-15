import { z } from 'zod';
import type { AnalysisAttachment } from './attachment.ts';
import { readImageMetadata } from './image-metadata.ts';

const count = z.number().int().nonnegative().safe();
export const attachmentInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), format: z.enum(['TXT', 'Markdown', 'CSV', 'JSON', '文本']), characters: count, utf8Bytes: count,
    lines: count, truncated: z.literal(false), reading: z.literal('raw-text') }).strict(),
  z.object({ kind: z.literal('image'), format: z.enum(['png', 'jpeg', 'gif', 'webp']), bytes: count, width: count.positive(), height: count.positive(),
    truncated: z.literal(false), reading: z.literal('original-image') }).strict(),
]);
export const attachmentReceiptSchema = z.object({ schema: z.literal(1), name: z.string().min(1).max(250), input: attachmentInputSchema,
  target: z.object({ symbol: z.string().min(1), interval: z.string().min(1) }).strict(),
  delivery: z.enum(['not-sent', 'submitted', 'unknown']), reason: z.string().min(1),
  understanding: z.literal('not-verified'), screenshotIdentity: z.literal('not-verified'),
}).strict();
export type AttachmentReceipt = z.infer<typeof attachmentReceiptSchema>;

/** Counts the accepted payload, not model comprehension or the source before upload. */
export function attachmentInput(attachment: AnalysisAttachment): z.infer<typeof attachmentInputSchema> {
  if (attachment.text !== undefined) {
    const extension = attachment.name.split('.').at(-1)?.toLowerCase();
    const formats: Record<string, 'TXT' | 'Markdown' | 'CSV' | 'JSON'> = { txt: 'TXT', md: 'Markdown', csv: 'CSV', json: 'JSON' };
    return { kind: 'text', format: formats[extension ?? ''] ?? '文本', characters: Array.from(attachment.text).length,
      utf8Bytes: new TextEncoder().encode(attachment.text).length, lines: attachment.text.split(/\r\n|\r|\n/).length, truncated: false, reading: 'raw-text' };
  }
  const match = attachment.dataUrl!.match(/^data:image\/(png|jpeg|gif|webp);base64,(.+)$/)!;
  const bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0));
  const metadata = readImageMetadata(bytes, match[1] as 'png' | 'jpeg' | 'gif' | 'webp');
  return { kind: 'image', ...metadata, bytes: bytes.length, truncated: false, reading: 'original-image' };
}
export function attachmentInputSummary(input: z.infer<typeof attachmentInputSchema>): string {
  return input.kind === 'text'
    ? `${input.format} 原始文本 · ${input.characters} 字符 · ${input.utf8Bytes} UTF-8 字节 · ${input.lines} 文本行；本系统未截断。CSV/JSON 按原文提交，不执行公式或推断隐藏单元格；上传前已删去的内容无法判断。`
    : `${input.format.toUpperCase()} 原图 · ${input.width} × ${input.height} · ${input.bytes} 字节；本系统未裁切。模型可能缩放图片，细字、模糊或图外内容无法保证识别；没有独立 OCR 或像素事实核验。`;
}
export function createAttachmentReceipt(attachment: AnalysisAttachment, symbol: string, interval: string): AttachmentReceipt {
  return { schema: 1, name: attachment.name, input: attachmentInput(attachment), target: { symbol, interval }, delivery: 'not-sent',
    reason: '附件随对话保存；本地规则不解析附件。', understanding: 'not-verified', screenshotIdentity: 'not-verified' };
}
export function attachmentReceiptIssue(value: unknown, target: { symbol: string; interval: string }, attachment?: AnalysisAttachment): string | undefined {
  if (value === undefined) return;
  const parsed = attachmentReceiptSchema.safeParse(value);
  if (!parsed.success || parsed.data.target.symbol !== target.symbol || parsed.data.target.interval !== target.interval) return '附件回执与本轮目标不一致';
  if (attachment) {
    try { if (parsed.data.name !== attachment.name || Object.entries(attachmentInput(attachment)).some(([key, expected]) => (parsed.data.input as Record<string, unknown>)[key] !== expected)) return '附件回执与保存的原附件不一致'; }
    catch { return '附件回执的原附件不可核对'; }
  }
}
export function attachmentReceiptMarkdown(receipt: AttachmentReceipt): string {
  const delivery = { 'not-sent': '未向模型提交', submitted: '模型已响应，附件随请求提交', unknown: '已尝试提交，模型未完整成功；是否处理未知' }[receipt.delivery];
  return `### 附件读取范围\n${receipt.name.replace(/[\r\n]/g, ' ')}：${attachmentInputSummary(receipt.input)}\n\n${delivery}；不代表逐字读懂。${receipt.reason}\n\n当前行情与绘图目标：${receipt.target.symbol} · ${receipt.target.interval}。${receipt.input.kind === 'image' ? '图片中的交易对、周期、计价单位尚未独立核实。截图观察不能替代行情快照或授权新价位。' : '文本附件是用户材料，不替代行情快照。'}`;
}

export const attachmentEvidenceInstruction = '附件读取回执只证明投递范围，不证明理解。文本按原文读取，不能声称执行了CSV公式或读到被截去的源文件内容。图片回答必须分别使用“截图观察”和“当前行情”两个小节；截图观察中说明可辨识的交易对、周期、计价单位，不清楚就写未知。截图的转录数字必须写明“模型识别、未核实”，估计必须写明估计或约，不可用精确口吻补造模糊/裁切/缺轴信息。看不清时请求清晰原图或转用当前真实行情。当前行情只引用冻结快照并写出目标；截图目标冲突时分别说明。不得把截图数值冒充当前价、计算证据或工具锚点，不能声称已独立核实截图身份或完整理解。';

/** Finite contradiction checks; these do not OCR or prove arbitrary visual claims. */
export function attachmentNarrativeIssues(text: string, attachment?: AnalysisAttachment, requireSections = true): string[] {
  if (!attachment) return [];
  const issues = new Set<string>();
  if (text.split(/[。；;\n]/).some(clause => !/不能|无法|未能|没有|尚未|不代表|不保证|不等于/.test(clause) && /(?:完整|全部|逐字|完全)(?:地)?(?:阅读|读懂|理解|分析)(?:了)?(?:整个|全部|这份|该|所上传的)?(?:附件|文件|图片|截图)|(?:附件|文件|图片|截图).{0,8}(?:已(?:经)?全部读懂|已完整理解)/i.test(clause)))
    issues.add('不能由附件投递声称已完整理解；请明确真实输入范围与理解局限。');
  if (!attachment.dataUrl) return [...issues];
  const screenshot = text.match(/(?:^|\n)\s*#{0,6}\s*截图观察[^\n]*\n([\s\S]*?)(?=\n\s*#{0,6}\s*当前行情|$)/)?.[1];
  if (requireSections && (screenshot === undefined || !/(?:^|\n)\s*#{0,6}\s*当前行情/.test(text))) issues.add('图片回答必须分开截图观察与当前行情，不能混用目标。');
  if (screenshot !== undefined) {
    if (requireSections && (!/交易对|币种|资产/.test(screenshot) || !/周期|时间轴/.test(screenshot) || !/单位|计价/.test(screenshot))) issues.add('截图观察需分别说明可辨识的交易对、周期和计价单位；看不清的字段写未知。');
    for (const clause of screenshot.replace(/[*_`]/g, '').split(/[。；;\n]/).filter(Boolean)) {
      if (/\d/.test(clause) && !/未核实|模型识别|估计|大约|约为|未知|看不清|无法辨认/.test(clause)) issues.add('截图数字必须注明模型识别且未核实或估计，不可冒充已核验事实。');
      if (/模糊|看不清|无法辨认|缺(?:少)?(?:时间|价格|坐标)?轴|裁切/.test(clause) && /(?:精确|准确|确定)(?:价格|价位|时间|读数|为|是|在)/.test(clause)) issues.add('看不清或缺失坐标的图片不能补出精确读数；请请求原图或改用真实行情。');
    }
  }
  const outside = screenshot === undefined ? text : text.replace(screenshot, '');
  for (const clause of outside.replace(/[*_`]/g, '').split(/[。；;\n]/)) {
    if (/(?:截图|图片|图中|图上|screenshot|image).{0,30}(?:价格|价位|成交量|读数|K线时间|日期|时间|price|volume|time).{0,15}\d/i.test(clause)
      && !/不能|无法|未能|没有|不代表|不得|不要|不应|不把|不可/.test(clause))
      issues.add('截图读数必须留在截图观察并标记未核实或估计，不能移到当前行情段冒充快照事实。');
  }
  if (/(?:截图|图片).{0,18}(?:已(?:经)?(?:核实|验证)|(?:等同|就是|作为)当前(?:行情|价格|图表证据))/.test(text)) issues.add('截图身份与数值没有独立核实，不能作为当前行情证据。');
  return [...issues];
}

/** User text can supply coordinates, but attributing them to an image does not bind them to this chart. */
export function screenshotCoordinateIssue(message: string, hasImage = false): string | undefined {
  const source = /截图|图片|screenshot|image/i;
  const reference = source.test(message) || hasImage && /这张图|上图|附件/.test(message);
  const current = /(?:当前|本轮)(?:的)?(?:图表|行情|交易对)|\bcurrent\s+chart\b/i;
  const confirmed = current.test(message) && /(?:我指定|我确认)(?:的)?(?:价位|价格|坐标)/.test(message);
  // A separate instruction can bind user-supplied coordinates to the current
  // chart. Merely saying "copy screenshot price onto current chart" cannot.
  const separate = message.split(/[，。；;\n]|,(?!\d)/).some(clause => current.test(clause) && /\d/.test(clause)
    && /画|绘|标注|标出|添加|连接|draw|plot|mark|add|connect/i.test(clause) && !/截图|图片|这张图|上图|附件|screenshot|image/i.test(clause));
  if (reference && !confirmed && !separate) return '截图中的交易对、周期和单位尚未核实，未把图片价位画到当前图。请明确当前图表的目标及你指定的坐标，或要求按当前行情计算结构。';
}
