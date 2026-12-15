import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api, ApiError, send } from '../api';
import { backgroundStatusSchema, type BackgroundStatus } from '../../shared/background-status';
import { formatMarketTime } from '../../shared/market-time';
import { storageScopeVersion } from '../storage';

export default function BackgroundStatusControls() {
  const [status, setStatus] = useState<BackgroundStatus | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [local, setLocal] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  async function load(resume = false) {
    if (busy || resume && needsRefresh) return;
    const scope = storageScopeVersion();
    setBusy(true); setError('');
    try {
      const raw = resume ? await send('/background/resume', {}) : await api('/background/status');
      const result = backgroundStatusSchema.safeParse(raw);
      if (!result.success) throw new Error('后台状态响应不完整，未确认调度状态，请重新查询。');
      if (scope !== storageScopeVersion()) throw new Error('账户已切换，请在当前账户重新查询。');
      setStatus(result.data); setLocal(false); setNeedsRefresh(false);
    } catch (cause) {
      if (scope !== storageScopeVersion()) {
        setStatus(null); setLocal(false); setNeedsRefresh(true);
        setError('账户已切换，请在当前账户重新查询。');
      } else if (!resume && cause instanceof ApiError && cause.status === 404) {
        setLocal(true); setStatus(null); setNeedsRefresh(false);
      } else {
        setNeedsRefresh(true);
        setError((cause as Error).message + (resume ? ' 请先查询当前状态，再决定是否重试。' : ''));
      }
    } finally { setBusy(false); }
  }
  const time = (value: number | null) => value === null ? '尚无记录' : formatMarketTime(value / 1000);
  return <section className="research-data-controls">
    <h3>后台调度</h3>
    <p>云端预警和定时研究采用分批采样；实际检查间隔会受人数、排队和数据源影响，可能错过两次采样之间的短暂穿越。</p>
    <button type="button" className="button" disabled={busy} onClick={() => void load()}><RefreshCw size={14}/>{busy ? '正在处理…' : '查询当前账户后台状态'}</button>
    {local && <p role="status">当前服务未提供云端分批调度状态接口。本机版本需要保持服务运行；关闭电脑后不会继续检查。</p>}
    {status && <div role="status">
      {needsRefresh && <p>以下为最近一次成功读取的状态，当前状态尚未确认，请先重新查询。</p>}
      <p>{status.paused ? '后台已暂停，需要核对原因后手动恢复。' : status.retryAt ? '后台等待重试。' : '后台调度未暂停；这不代表每个任务均已完成。'}</p>
      <p>最近检查：{time(status.lastCheckedAt)} · 连续失败：{status.failures}{status.retryAt ? ' · 下次重试不早于 '+time(status.retryAt) : ''}</p>
      <p>{status.paused ? '下一次检查：后台已暂停，恢复后重新安排；当前没有自动检查时刻。' : status.retryAt ? `下一次检查：等待工作区重试，不早于 ${time(status.retryAt)}；此时间不是单条预警的下次检查计划。` : '下一次检查：由云端按队列分批安排，当前无法确定每条预警的下次检查时刻。'}</p>
      {status.lastErrorCode && <p>最近错误码：{status.lastErrorCode}</p>}
      <p>{status.notice}</p>
      {status.paused && <button type="button" className="button" disabled={busy || needsRefresh} onClick={() => void load(true)}>恢复后台调度</button>}
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
