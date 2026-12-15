import { z } from 'zod';
import { readImageMetadata } from './image-metadata.ts';

export const IMAGE_ATTACHMENT_BYTES = 4_000_000;
export const TEXT_ATTACHMENT_BYTES = 20_000;
const imageData = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;
const makeAttachmentSchema = (checkDimensions: boolean) => z.object({
  name: z.string().trim().min(1).max(250).default('附件'),
  type: z.string().max(100).optional(),
  dataUrl: z.string().max(Math.ceil(IMAGE_ATTACHMENT_BYTES / 3) * 4 + 40).optional(),
  text: z.string().min(1).max(TEXT_ATTACHMENT_BYTES).optional(),
}).strict().superRefine((value, context) => {
  if ((value.dataUrl !== undefined) === (value.text !== undefined)) {
    context.addIssue({ code: 'custom', message: '附件必须且只能包含一张图片或一份文本' }); return;
  }
  if (value.text !== undefined && new TextEncoder().encode(value.text).length > TEXT_ATTACHMENT_BYTES)
    context.addIssue({ code: 'custom', path: ['text'], message: '文本附件最大 20 KB' });
  if (checkDimensions && value.text !== undefined && !/\.(txt|md|csv|json)$/i.test(value.name))
    context.addIssue({ code: 'custom', path: ['name'], message: '文本附件支持 TXT、Markdown、CSV、JSON；请转换后上传' });
  if (value.dataUrl !== undefined) {
    const match = value.dataUrl.match(imageData), encoded = match?.[2] ?? '';
    const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
    if (!match || encoded.length % 4 || encoded.length / 4 * 3 - padding > IMAGE_ATTACHMENT_BYTES) {
      context.addIssue({ code: 'custom', path: ['dataUrl'], message: '图片必须为有效的 PNG、JPG、WEBP 或 GIF，最大 4 MB' }); return;
    }
    const prefix = atob(encoded.slice(0, Math.min(32, encoded.length)));
    const signature = match[1] === 'png' ? prefix.startsWith('\x89PNG\r\n\x1a\n')
      : match[1] === 'jpeg' ? prefix.startsWith('\xff\xd8\xff')
      : match[1] === 'gif' ? /^GIF8[79]a/.test(prefix)
      : prefix.startsWith('RIFF') && prefix.slice(8, 12) === 'WEBP';
    if (!signature || value.type && value.type !== `image/${match[1]}`) {
      context.addIssue({ code: 'custom', path: ['dataUrl'], message: '图片内容与格式不匹配，请重新选择原始图片文件' });
      return;
    }
    if (!checkDimensions) return;
    try {
      const raw = atob(encoded), bytes = Uint8Array.from(raw, character => character.charCodeAt(0));
      readImageMetadata(bytes, match[1] as 'png' | 'jpeg' | 'webp' | 'gif');
    } catch (error) { context.addIssue({ code: 'custom', path: ['dataUrl'], message: error instanceof Error ? error.message : '图片结构或尺寸无效，请选择静态原图' }); }
  }
});
export const attachmentSchema = makeAttachmentSchema(true);
/** Preserve pre-existing records; unsafe legacy images are withheld by the viewer. */
export const archivedAttachmentSchema = makeAttachmentSchema(false);
export type AnalysisAttachment = z.infer<typeof attachmentSchema>;
export const attachmentPrompt = '请分析附件内容，并结合当前图表说明观察、依据与局限。';

export function attachmentMarkdown(attachment?: AnalysisAttachment): string {
  if (!attachment) return '';
  // Text is enclosed by a fence longer than any fence in the uploaded document.
  const name = attachment.name.replace(/[\r\n]/g, ' ');
  if (attachment.text !== undefined) {
    const longest = Math.max(0, ...Array.from(attachment.text.matchAll(/`+/g), match => match[0].length));
    const fence = '`'.repeat(Math.max(3, longest + 1));
    return `附件：${name}\n\n${fence}text\n${attachment.text}\n${fence}`;
  }
  return attachmentSchema.safeParse(attachment).success ? `附件：${name}\n\n![用户上传图片](${attachment.dataUrl})` : `附件：${name}\n\n旧图片未通过当前尺寸与结构检查，未嵌入预览。原记录保留，可从附件下载原文件。`;
}
