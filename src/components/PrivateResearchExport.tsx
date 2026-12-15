import { useEffect, useState } from 'react';
import { download } from '../api';
import { useText } from '../language';
import { onStorageScopeChange, storageScopeVersion } from '../storage';
import { Modal } from './UI';
import './PrivateResearchExport.css';

type ExportFile = { title: string; name: string; content: string; type: string; scope: string };
export function usePrivateResearchExport() {
  const t = useText();
  const [file, setFile] = useState<(ExportFile & { version: number }) | null>(null);
  useEffect(() => onStorageScopeChange(() => setFile(null)), []);
  const openExport = (value: ExportFile) => setFile({ ...value, version: storageScopeVersion() });
  const dialog = file && <Modal title={t('核对私有导出','Review private export')} onClose={() => setFile(null)} wide><div className="private-research-export">
    <div className="export-preview" tabIndex={0} role="region" aria-label={t('私有导出内容预览','Private export preview')}>
      <h3>{file.title}</h3><p>{file.scope}</p>
      <p>{t('只下载到本机，不创建共享链接。转发前请检查文件中的对话、附件和个人笔记。','Saved locally without a sharing link. Check conversations, attachments and personal notes before sharing.')}</p>
      <p className="muted">{file.name} · {new TextEncoder().encode(file.content).byteLength.toLocaleString()} {t('字节','bytes')}</p>
      {file.content.length > 16000 && <p className="muted">{t('仅预览前 16,000 个字符，下载包含全部内容。','Preview limited to 16,000 characters. The download includes the full file.')}</p>}
      <pre>{file.content.slice(0, 16000)}</pre>
    </div>
    <div className="deep-actions"><button className="button" onClick={() => setFile(null)}>{t('取消','Cancel')}</button><button className="button primary" onClick={() => {
      if (file.version === storageScopeVersion()) download(file.name, file.content, file.type);
      setFile(null);
    }}>{t('下载到本机','Download')}</button></div>
  </div></Modal>;
  return { openExport, dialog };
}
