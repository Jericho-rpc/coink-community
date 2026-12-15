import { useText } from '../language';
import { useState } from 'react';
import { ChevronDown, Database, Download } from 'lucide-react';
import { api, download } from '../api';
import { readResearchArchive } from '../research-archive-responses';
import { storageScopeVersion } from '../storage';
import { collectBrowserResearch } from '../browser-research-export';
import { z } from 'zod';
import { storageUsageSchema } from '../../shared/storage-budget';

const researchStorageSchema = z.object({ workspace: storageUsageSchema, memory: storageUsageSchema }).strict().superRefine((value, ctx) => {
  if (value.workspace.kind !== 'workspace' || value.memory.kind !== 'memory') ctx.addIssue({ code: 'custom', message: '保存用量类型不匹配' });
});
type ResearchStorage = z.infer<typeof researchStorageSchema>;
function size(bytes: number) { return (bytes / 1024 / 1024).toFixed(2) + ' MiB'; }

export default function ResearchDataControls() { const tr=useText();
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(false);
  const [usage, setUsage] = useState<ResearchStorage | null>(null), [usageBusy, setUsageBusy] = useState(false), [usageError, setUsageError] = useState('');
  const hosted = typeof __COINK_BUILD_EDITION__ !== 'undefined' && __COINK_BUILD_EDITION__ === 'commercial';
  async function checkUsage() {
    if (usageBusy) return;
    const scope = storageScopeVersion();
    setUsageBusy(true); setUsageError(''); setUsage(null);
    try {
      const parsed = researchStorageSchema.safeParse(await api('/data/storage'));
      if (!parsed.success) throw Error('保存用量响应不完整，请稍后重试。');
      if (scope !== storageScopeVersion()) throw Error('账户已切换，请在当前账户重新查询。');
      setUsage(parsed.data);
    } catch (cause) { setUsageError((cause as Error).message); }
    finally { setUsageBusy(false); }
  }
  async function exportBrowser() {
    if (busy) return;
    const scope = storageScopeVersion();
    setBusy(true); setError(''); setSaved(false);
    try {
      const payload = collectBrowserResearch();
      const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)));
      if (scope !== storageScopeVersion()) throw Error('账户已切换，请在当前账户重新导出。');
      const value = Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
      download('coink-browser-research-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify({payload,digest:{algorithm:'sha256',value,scope:'JSON.stringify(payload)'}},null,2),'application/json;charset=utf-8');
      setSaved(true);
    } catch(cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  async function exportData() {
    if (busy) return;
    const scope = storageScopeVersion();
    setBusy(true); setError(''); setSaved(false);
    try {
      const archive = readResearchArchive(await api('/data/export'));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(archive.payload)));
      const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (scope !== storageScopeVersion()) throw Error('账户已切换，请在当前账户重新导出。');
      if (actual !== archive.digest.value) throw Error('导出资料完整性检查失败，未下载。请重新尝试。');
      download('coink-research-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(archive, null, 2), 'application/json;charset=utf-8');
      setSaved(true);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <details className="research-data-controls">
    <summary><Database size={15}/>{tr('研究资料与保存位置','Research data and storage')}<ChevronDown size={15}/></summary>
    <p>{hosted ? tr('已保存的分析、图表快照、笔记、报告、计划和台账保存在当前账户的云端工作区。',"Saved research, snapshots, notes, reports, plans and ledger entries are in your account workspace.") : tr('已保存的研究资料保存在本机运行服务的数据目录。关闭浏览器后仍在；更换电脑需要自行迁移。',"Research is saved in the local server data directory. Transfer it manually when changing computers.")}</p>
    <p>{tr("收藏、手绘图形和图表偏好保存在当前浏览器，请使用下方单独的浏览器资料导出。未保存草稿和仅留在页面中的改动不包含在导出中。","Favorites, drawings and chart preferences are stored in this browser. Export them separately. Unsaved changes and drafts are excluded.")}</p>
    <p>{tr("导出保留已保存正文及附件，可能包含你自行输入的敏感信息，请妥善保管。文件附完整性校验；不包含系统保存的登录凭据、模型或行情配置密钥、credits账本。当前仅供取回资料，不提供在线覆盖导入或整站灾难恢复。","Exports may include sensitive text and attachments. Keep them private. The integrity-checked file excludes credentials, keys and the credits ledger. It is not a full restore image.")}</p>
    <button type="button" className="button" disabled={usageBusy} onClick={() => void checkUsage()}>{usageBusy ? tr('正在查询…',"Checking…") : tr('查询已保存资料用量',"Check storage usage")}</button>
    {usageError && <p className="form-error" role="alert">{usageError}</p>}
    {usage && <div role="status">{[usage.workspace, usage.memory].map(item => <p key={item.kind}>
      {item.kind === 'workspace' ? tr('工作区研究资料',"Research") : tr('个人记忆',"Memory")}：{size(item.usedBytes)} / {size(item.limitBytes)}
      {item.enforcement === 'hard-limit' ? tr('（保存上限）'," (limit)") : tr('（容量警戒线）'," (warning threshold)")}{item.overLimit ? tr(' · 已超出'," · Over limit") : ''}。
      {tr('超限后仍可读取和导出已有资料。请先备份，再清理。','Additional data is rejected above the limit. Export a backup before removing records.')}
    </p>)}<p>{tr("这里只统计当前工作区研究资料与个人记忆；其他云端数据、订单流和浏览器资料另计。","Only saved research and memory are counted here. Other cloud, order flow and browser data are separate.")}</p></div>}
    <button type="button" className="button" disabled={busy} onClick={() => void exportData()}><Download size={14}/>{busy ? tr('正在校验导出…',"Verifying export…") : tr('导出服务端已保存研究资料',"Export server research")}</button>
    <button type="button" className="button" disabled={busy} onClick={() => void exportBrowser()}><Download size={14}/>{tr("导出此浏览器的收藏与手绘资料","Export browser favorites and drawings")}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <p role="status">{tr("资料已通过完整性校验并发起下载，请检查浏览器下载列表。","Integrity check passed. See your browser downloads.")}</p>}
  </details>;
}
