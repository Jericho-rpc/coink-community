import { Download, FileText } from 'lucide-react';
import { useMemo } from 'react';
import { download } from '../api';
import { attachmentSchema, type AnalysisAttachment } from '../../shared/attachment';
import './MessageAttachment.css';
import { AttachmentDraftScope } from './AttachmentUsage';

export default function MessageAttachment({ attachment }: { attachment: AnalysisAttachment }) {
  const safePreview = useMemo(() => attachmentSchema.safeParse(attachment).success, [attachment]);
  return <details className="message-attachment"><summary><FileText size={13} />附件：{attachment.name}</summary>
    <AttachmentDraftScope attachment={attachment} saved />
    {attachment.dataUrl ? safePreview ? <img loading="lazy" decoding="async" src={attachment.dataUrl} alt={`用户附件：${attachment.name}`} /> : <p>旧图片未通过当前尺寸与结构检查，已停用预览；原附件保留。</p> : <pre>{attachment.text}</pre>}
    {attachment.dataUrl ? <a download={attachment.name} href={attachment.dataUrl}><Download size={12} />下载原图</a>
      : <button type="button" onClick={() => download(attachment.name, attachment.text || '', 'text/plain;charset=utf-8')}><Download size={12} />下载原文</button>}
  </details>;
}
