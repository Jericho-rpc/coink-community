import { useState } from 'react';
import { useText } from '../../src/language';
import { browserCoverage, collectBrowserResearch, inspectBrowserBackup, restoreBrowserResearch } from '../../src/browser-research-export';
import ResearchDataControls from '../../src/components/ResearchDataControls';
import { migrationReport, type MigrationReport } from '../../shared/backup-plan';
import { API_CONTRACT_VERSION } from '../../shared/api-contract';
import product from '../../package.json';
import './migration.css';

type BrowserSummary = Awaited<ReturnType<typeof inspectBrowserBackup>>;
type Coverage = ReturnType<typeof browserCoverage>;
const inspect = 'node --import tsx server/local-recovery.ts inspect-community --data-dir data --report-file ../inventory.json';

export function Migration() {
  const t = useText();
  const [report, setReport] = useState<MigrationReport>();
  const [browser, setBrowser] = useState<BrowserSummary>();
  const [current, setCurrent] = useState<Coverage>();
  const [note, message] = useState('');
  const [busy, setBusy] = useState(false);
  const coverage = report?.coverage;
  const source = report?.stage === 'inventory';
  const phase = report?.stage === 'verified' ? t('验档报告','Verification report') : t('旧目录清单','Source inventory');
  const rows = [
    [t('研究记录','Research'), coverage?.workspace, 'workspace.json'],
    [t('研究记忆','Memory'), coverage?.memory, 'memory.json'],
    [t('订单与数据源','Orders and providers'), coverage?.orders, 'news.sqlite'],
    [t('自定义模型目录','Custom model list'), coverage?.models, 'local-models.json'],
    [t('历史行情','Recorded prices'), coverage?.history, 'history.sqlite'],
    [t('历史深度','Recorded depth'), coverage?.depth, 'depth-v2.sqlite'],
    [t('历史多空比','Recorded ratios'), coverage?.ratios, 'long-short.sqlite'],
  ] as const;
  const estimate = (n?: number) => n == null ? '—' : t(`${n} 项`,`${n} keys`);
  function countLocal() {
    try { setCurrent(browserCoverage(collectBrowserResearch().items)); message(''); }
    catch { setCurrent(undefined); message(t('无法读取此浏览器的资料。检查本地存储权限或容量。','Check browser storage access and size.')); }
  }
  async function read(file: File, action: 'report' | 'check' | 'restore') {
    if (busy) return;
    setBusy(true); message('');
    if (action === 'report') setReport(undefined);
    if (action === 'check') setBrowser(undefined);
    try {
      if (file.size > (action === 'report' ? 65536 : 32*1024*1024)) throw Error();
      const text = await file.text();
      if (action === 'report') {
        const r = migrationReport.parse(JSON.parse(text));
        if (r.stage !== 'inventory' && r.stage !== 'verified') throw Error();
        setReport(r);
      } else if (action === 'check') {
        setBrowser(await inspectBrowserBackup(text));
        countLocal();
      } else {
        const count = await restoreBrowserResearch(text, n => confirm(t(
          `将覆盖 ${n} 项同名资料并重新加载。请先导出旧资料、保存草稿并关闭其他标签。确认恢复？`,
          `Replace ${n} matching items and reload? Export existing data, save drafts and close other tabs first.`)));
        if (count) location.reload();
      }
    } catch {
      message(action === 'report' ? t('请选择 inspect-community 或 verify 生成的报告 JSON，不要选择密钥或档案。','Select the JSON report from inspect-community or verify, not a key or archive.')
        : t('请检查浏览器备份文件、工作区和剩余空间。研究正文导出文件不能导入。','Check the browser archive, workspace and free storage. Server research exports cannot be imported.'));
    } finally { setBusy(false); }
  }
  const picker = (action: Parameters<typeof read>[1], label: string) => <label className="migration-pick">{label}
    <input type="file" accept=".json" disabled={busy} onChange={e => {
      const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void read(file,action);
    }}/></label>;
  return <section className="preference-section migration-center">
    <h3>{t('备份与迁机','Backup and migration')}</h3>
    <p>{t('升级前分别核对数据目录、浏览器资料和原 .env。下方检查只在本机读取所选文件，不上传，也不会恢复数据。',
      'Check the data folder, browser and original .env separately. File checks run locally without upload or restore.')}</p>
    <details>
      <summary>{t('升级助手 · 从旧安装开始','Upgrade assistant · start with the old installation')}</summary>
      <ol>
        <li>{t('先导出浏览器资料，另存原 .env。保留原安装与源码。在支持此命令的安装中检查旧目录；使用自定义 DATA_DIR 时替换 data。',
          'Export browser data, keep the original .env and old installation. On a supported version, inspect the old directory. Replace data with your DATA_DIR.')}
          <pre>{inspect}</pre></li>
        <li>{t('停止工作区与录制器，在原版本创建、校验加密档案。导入 verify 报告查看实际覆盖。远端录制需要另行备份。',
          'Stop the server and recorder. Create and verify an encrypted archive with the original version. Open its verify report here. Back up remote recorders separately.')}</li>
        <li>{t('在原源码下迁出到空目录，复制到新安装，恢复原 .env 后再启动。核对对话和未决订单，最后恢复浏览器资料。',
          'Migrate with the original source into a new folder. Copy to the new install and restore .env before starting. Check chats and pending orders before restoring browser data.')}</li>
      </ol>
      <a href="/guide.html#backup" target="_blank" rel="noreferrer">{t('备份、验档、迁出命令与旧版升级办法','Backup, verification, migration and legacy upgrade commands')}</a>
    </details>
    {picker('report',t('打开旧目录清单或验档报告','Open an inventory or verification report'))}
    {report && <div role="status">
      <strong>{phase} · v{report.version} · {new Date(report.checkedAt).toLocaleString()}</strong>
      <p>{report.files} {t('个文件','files')} · {(report.bytes/1048576).toFixed(2)} MiB · {t('录制配置','Recorder files')} {report.coverage.recorderSettings}</p>
      {report.createdAt && <p>{t('备份时间','Backup created')} · {new Date(report.createdAt).toLocaleString()} · {report.backupId}</p>}
      <p>{report.version !== product.version || report.apiContract !== API_CONTRACT_VERSION
        ? t(`本机 v${product.version} 与报告版本或接口不一致。请先用原源码迁出。`,`Version or API differs from v${product.version}. Migrate using the original source.`)
        : t('版本号和接口一致。实际兼容性以原源码离线校验为准。','Version and API match. Exact compatibility requires offline verification with the original source.')}</p>
      {source && <p>{t('只统计文件，尚未核验备份。','Inventory only. No backup verified.')}</p>}
      {report.issues.length > 0 ? <p className="form-error">{report.issues.includes('large-json')
        ? t(`最大 JSON 约 ${report.oversizedMiB} MiB，超过 24 MiB。不可直接迁入；请见指南的完整目录复制方案。`,`Largest JSON: ${report.oversizedMiB} MiB, over 24 MiB. Use the full directory copy procedure in the guide.`)
        : t('该目录或档案不满足直接迁入条件。请核实独立社区工作区、档案类型与容量。','Not eligible for direct migration. Check the standalone workspace, archive type and size limits.')}</p>
        : !source && <p>{t('报告显示档案已校验，可用原源码迁出。请确认报告对应本次档案。','Report indicates a verified, migratable archive. Match it to this backup before migrating.')}</p>}
    </div>}
    <dl>{rows.map(([label,found,file]) => <div key={file}><dt>{label}<small>{file}</small></dt>
      <dd>{found == null ? t('未检查','Unchecked') : !found ? t('未列入','Not listed') : source ? t('已发现','Present') : t('档案包含','In archive')}</dd></div>)}</dl>
    <p>{t('只列文件范围，不代表每条记录可用。自定义目录未列入时，仍须核对工作区模型设置。原 .env 与备份密钥单独保管。',
      'File coverage does not confirm every record. Check model settings in the workspace separately. Keep .env and the backup key apart.')}</p>
    <ResearchDataControls/>
    <button type="button" className="button" disabled={busy} onClick={countLocal}>{t('检查当前浏览器','Inspect this browser')}</button>
    {picker('check',t('仅校验浏览器备份','Check a browser export without restoring'))}
    {browser && <p role="status">{t('浏览器文件校验通过','Browser archive verified')} · {browser.exportedAt ? new Date(browser.exportedAt*1000).toLocaleString() : ''}</p>}
    <dl><div><dt>{t('保存项','Storage keys')}</dt><dd>{t('当前 / 备份','Current / Backup')}</dd></div>
      {([['drawings', t('画线','Drawings')],['layouts',t('布局','Layouts')],['total',t('全部含收藏及提醒','All incl. favorites and alerts')]] as const).map(([key,label]) =>
        <div key={key}><dt>{label}</dt><dd>{estimate(current?.[key])} / {estimate(browser?.[key])}</dd></div>)}</dl>
    <p>{t('数量为存储项数，不等于画线条数。浏览器缓存的历史行情不随文件迁移。','Counts are storage keys, not drawing counts. Browser history caches are excluded.')}</p>
    <details><summary>{t('恢复浏览器资料','Restore browser data')}</summary>
      {picker('restore',t('选择原浏览器备份并确认恢复','Choose the original export and confirm restore'))}</details>
    {note && <p className="form-error" role="alert">{note}</p>}
  </section>;
}
