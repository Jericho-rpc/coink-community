import { useEffect, useState, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { api, send, type AnalysisEvent } from '../api';
import type { AnalysisRecoveryRequest } from '../analysis-recovery';
import type { AnalysisRecoveryState } from './useAnalysisRecovery';
import { useText } from '../language';
export default function AnalysisRecovery({
  request,
  state,
  checking,
  verify,
  finish,
  open,
  resume,
  auto,
}: {
  request: AnalysisRecoveryRequest;
  state?: AnalysisRecoveryState;
  checking: boolean;
  verify: () => void;
  finish: () => void;
  open: (result: AnalysisEvent) => Promise<void>;
  resume?: () => void;
  auto?: boolean;
}) {
  const t = useText(),
    [error, set] = useState(''),
    [opening, wait] = useState(false),
    [confirm, ask] = useState(false),
    once = useRef(false);
  const s = state?.status ?? 'unknown';
  const original = 'message' in request ? request : undefined;
  const title = {
    running: t('原研究仍在运行', 'Research is running'),
    unknown: t('正在核对连接', 'Checking connection'),
    failed: t('研究未完成', 'Research failed'),
    interrupted: t('研究已中断', 'Research interrupted'),
    saved: t('已找到保存的研究', 'Saved result found'),
    deleted: t('研究记录已删除', 'Research was deleted'),
    not_found: t('未找到原请求', 'Request not found'),
  }[s];
  const restore = async () => {
    if (!state?.result || opening) return;
    wait(true);
    try {
      await open(state.result);
    } catch (e) {
      set((e as Error).message);
    } finally {
      wait(false);
    }
  };
  useEffect(() => {
    if (auto && s === 'saved' && !once.current && state?.result?.message?.agent) {
      once.current = true;
      void restore();
    }
  }, [s, auto]);
  const terminal = ['failed', 'interrupted', 'deleted', 'not_found'].includes(s);
  return (
    <section className="analysis-recovery" aria-label={title}>
      <strong>{title}</strong>{' '}
      <small>
        {original ? original.symbol + ' · ' + original.interval : ''} · {request.requestId.slice(0, 8)}
      </small>
      {state?.draft && (
        <details>
          <summary>{t('查看中断前草稿 · 未核验', 'Unverified draft')}</summary>
          <p>{state.draft}</p>
        </details>
      )}
      {original && (
        <details>
          <summary>{t('原问题', 'Original question')}</summary>
          <p>{original.message}</p>
        </details>
      )}
      <p>
        {s === 'unknown' || s === 'running'
          ? t('AI_LOST · 自动核对中，不会重复提交。', 'AI_LOST · Checking automatically. No resubmission.')
          : s === 'failed' || s === 'interrupted'
            ? t(
                'AI_STOP · 请核对用量。续答将使用已有资料，可能产生新的模型费用。',
                'AI_STOP · Check usage. Continuing from available context may incur model fees.',
              )
            : null}
      </p>
      {error && <p role="status">{error}</p>}
      <div>
        <button disabled={checking || opening} onClick={verify}>
          <RefreshCw size={13} />
          {t('立即核对', 'Check now')}
        </button>
        {s === 'saved' && (
          <button disabled={opening} onClick={restore}>
            {t('打开结果', 'Open')}
          </button>
        )}
        {terminal && resume && (
          <button disabled={opening || checking} onClick={() => (confirm ? resume() : ask(true))}>
            {confirm ? t('确认可能收费，继续', 'Confirm and continue') : t('从断点续答', 'Continue')}
          </button>
        )}
        {(terminal || s === 'saved') && (
          <button disabled={opening} onClick={finish}>
            {t('结束核对', 'Dismiss')}
          </button>
        )}
        {s === 'unknown' && (
          <button
            onClick={async () => {
              try {
                await api('/edition');
                set(t('网站已连接', 'Site reachable'));
                verify();
              } catch {
                set(
                  navigator.onLine
                    ? t('无法连接网站，请检查网络或代理', 'Check network or proxy')
                    : t('浏览器离线', 'Browser offline'),
                );
              }
            }}
          >
            {t('网络自检', 'Network check')}
          </button>
        )}
        {s !== 'saved' && (
          <button
            onClick={async () => {
              try {
                await send('/contact/private', {
                  body: 'AI recovery · ' + s + ' · ' + request.requestId.slice(0, 8),
                });
                set(t('已发送故障编号', 'Reference sent'));
              } catch {
                set(t('报告未发送，请稍后重试', 'Report failed. Retry later'));
              }
            }}
          >
            {t('发送故障编号', 'Report issue')}
          </button>
        )}
      </div>
    </section>
  );
}
