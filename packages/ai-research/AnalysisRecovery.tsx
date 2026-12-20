import { useEffect, useState, useRef } from 'react';
import { RefreshCw,X } from 'lucide-react';
import { type AnalysisEvent } from '../../src/api';
import type { AnalysisRecoveryRequest } from '../../src/analysis-recovery';
import type { AnalysisRecoveryState } from '../../src/components/useAnalysisRecovery';
import { useText } from '../../src/language';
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
    once = useRef(false);
  const s = state?.status ?? 'unknown';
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
  if (!state || s==='deleted' || s==='not_found') return null;
  if (s==='failed' || s==='interrupted') {
    if (!state.draft && !resume) return null;
    return <div className="research-tail">
      {state.draft && <details><summary>{t('未完成的草稿','Partial answer')}</summary><p>{state.draft}</p></details>}
      {resume && <button type="button" onClick={resume}><RefreshCw size={13}/>{s==='failed'?t('重试','Retry'):t('继续生成','Continue')}</button>}
      <button type="button" onClick={finish} aria-label={t('收起','Dismiss')}><X size={14}/></button>
    </div>;
  }
  if (auto && s==='saved' && !error && state.result?.message?.agent) return null;
  return <div className="research-tail" role="status">
    {error || (s==='running'?t('研究进行中…','Research in progress…'):s==='unknown'?t('正在同步研究…','Syncing research…'):null)}
    {s==='saved' && <button disabled={opening} onClick={restore}>{t('查看结果','Show result')}</button>}
    {s==='unknown' && state.error && <button disabled={checking} onClick={verify}>{t('重试','Retry')}</button>}
  </div>;
}
