import { attachmentInput, attachmentInputSummary, attachmentReceiptSchema } from '../../shared/attachment-evidence';
import type { AnalysisAttachment } from '../../shared/attachment';
import './MessageAttachment.css';

export function AttachmentDraftScope({ attachment, saved = false }: { attachment: AnalysisAttachment; saved?: boolean }) {
  try { return <p className="attachment-scope">{attachmentInputSummary(attachmentInput(attachment))} {saved ? '原附件保留；本轮投递状态见回答前的回执。' : '尚未发送；接收模型的理解程度无法由上传确认。'}</p>; }
  catch { return <p className="attachment-scope">原附件保留，当前无法读取范围信息；未声称已解析。</p>; }
}
export default function AttachmentUsage({ value }: { value: unknown }) {
  if (value === undefined) return null;
  const parsed = attachmentReceiptSchema.safeParse(value);
  if (!parsed.success) return <p className="attachment-scope" role="alert">附件回执无效，请保留原记录并核对。</p>;
  const r = parsed.data;
  const status = { 'not-sent': '未向模型提交', submitted: '模型已响应；附件随请求提交', unknown: '已尝试提交，处理结果未知' }[r.delivery];
  return <section className="attachment-scope" aria-label="本轮附件读取范围"><strong>{r.name} · {status}</strong><p>{attachmentInputSummary(r.input)}</p><p>{r.reason} 投递不代表完整理解。</p><p>当前行情与绘图：{r.target.symbol} · {r.target.interval}。{r.input.kind === 'image' ? '截图交易对、周期与单位未独立核实；图片观察与行情证据分开。' : '文本附件作为用户材料，不替代行情证据。'}</p></section>;
}
