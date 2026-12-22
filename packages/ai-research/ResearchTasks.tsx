import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ListChecks } from 'lucide-react';
import { Modal } from '../../src/components/UI';
import { useText } from '../../src/language';
import { localAnalysisFlight, type PendingAnalysis } from '../../src/analysis-recovery';
import type { useAnalysisRecovery } from './useAnalysisRecovery';
import { useResearchHistory } from './useResearchHistory';
import { ResearchMark } from '../ui/ResearchMark';
import './history.css';

type Props = {
  recovery: ReturnType<typeof useAnalysisRecovery>;
  busy: boolean;
  open: (id: string | undefined, request?: PendingAnalysis) => Promise<void>;
  cancel: (id: string) => Promise<boolean>;
  canResume: (request: PendingAnalysis) => boolean;
  resume: (request: PendingAnalysis) => void;
};

export function ResearchTasks(props: Props) {
  const t = useText();
  const [open, show] = useState(false);
  const title = t('研究任务', 'Research tasks');
  const count = props.recovery.allRequests.length;
  // The same tools are also available without a composer (read-only history).
  const [inComposer, setInComposer] = useState(false);
  const identifyComposer = useCallback((el: HTMLButtonElement | null) => {
    if (el) setInComposer(!!el.closest('.composer-bottom'));
  }, []);
  return <>
    {inComposer && <ResearchMark small/>}
    <button ref={identifyComposer} type="button" className="icon-btn rd-task-trigger" title={title} aria-label={title} aria-haspopup="dialog"
      onClick={() => { props.recovery.verify(); show(true); }}>
      <ListChecks size={16}/>{count > 0 && <span>{count}</span>}
    </button>
    {open && createPortal(<Modal title={title} onClose={() => show(false)}>
      <TaskList {...props} close={() => show(false)} />
    </Modal>, document.querySelector('.app') ?? document.body)}
  </>;
}

function TaskList({ recovery, busy, open, cancel, canResume, resume, close }: Props & { close: () => void }) {
  const t = useText();
  const [notice, say] = useState('');
  const [working, wait] = useState(false);
  const pending = useRef(false);
  const completed = useResearchHistory('');
  const labels = {
    unknown: t('核对中', 'Checking'), running: t('运行中', 'Running'), saved: t('已完成', 'Completed'),
    failed: t('未完成', 'Failed'), interrupted: t('已中断', 'Interrupted'),
    deleted: t('已删除', 'Deleted'), not_found: t('未找到回执', 'No receipt found'),
  };
  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    wait(true); say('');
    try { await action(); }
    catch { say(t('操作未确认，请重新核对。', 'Action not confirmed. Check the task again.')); }
    finally { pending.current = false; wait(false); }
  }
  const showSession = (id: string | undefined, request?: PendingAnalysis) => run(async () => {
    await open(id, request);
    close();
  });
  const localSaved = new Set(Object.values(recovery.states).map(s => s.result?.sessionId).filter(Boolean));
  return <div className="rd-task-list">
    <header><strong>{t('此浏览器的任务', 'Tasks in this browser')}</strong>
      <button type="button" disabled={working || recovery.checking} onClick={() => { say(''); recovery.verify(); completed.refresh(); }}>
        {recovery.checking ? t('核对中…', 'Checking…') : t('刷新', 'Refresh')}
      </button>
    </header>
    {(notice || recovery.storageError || recovery.notice) && <p role="status">{notice || recovery.storageError || recovery.notice}</p>}
    {!recovery.allRequests.length && !recovery.storageError && <p>{t('没有待处理的本机请求。', 'No pending requests on this device.')}</p>}
    {[...recovery.allRequests].reverse().map(row => {
      const id = row.requestId;
      const state = recovery.states[id];
      const status = localAnalysisFlight(id) ? 'running' : state?.status ?? 'unknown';
      const request = 'message' in row ? row : undefined;
      const interrupted = status === 'failed' || status === 'interrupted';
      return <section key={id}>
        <div><strong>{labels[status]}</strong> · {request ? `${request.symbol} · ${request.interval} · ${new Date(request.createdAt * 1000).toLocaleString()}` : t('本机记录不完整，单独核对中', 'Incomplete local record, checked separately')}</div>
        <p>{request?.message || id.slice(0, 8)}</p>
        {state?.draft && <details><summary>{t('查看草稿', 'Partial answer')}</summary><p>{state.draft}</p></details>}
        {status === 'running' && <button type="button" disabled={working} onClick={() => void run(async () => {
          try {
            const sent = await cancel(id);
            say(sent ? t('已请求停止，正在核对结果。', 'Stop requested. Checking the result.') : t('未确认停止，请在发起任务的标签页操作。', 'Stop not confirmed. Use the tab that started this task.'));
          } finally { recovery.verify(); }
        })}>{t('停止生成', 'Stop generation')}</button>}
        {status === 'saved' && state?.result?.sessionId && <button type="button" disabled={working || busy} onClick={() => void showSession(state.result!.sessionId)}>{t('查看结果', 'View result')}</button>}
        {interrupted && request && state?.canResume && (canResume(request) ?
          <button type="button" disabled={working || busy} onClick={() => { close(); resume(request); }}>{t('从断点继续', 'Resume from checkpoint')}</button> :
          <button type="button" disabled={working || busy} onClick={() => void showSession(request.sessionId, request)}>{t('切回原会话与市场', 'Return to original chat and market')}</button>)}
        {interrupted && (!state?.canResume || !request) && <small>{t('没有可用断点，可在原会话重新提问。', 'No checkpoint. Ask again in the original chat.')}</small>}
        {interrupted && request?.sessionId && !state?.canResume && <button type="button" disabled={working || busy} onClick={() => void showSession(request.sessionId)}>{t('打开原会话', 'Open chat')}</button>}
        {status !== 'running' && status !== 'unknown' && <button type="button" disabled={working} onClick={() => {
          if (!interrupted || confirm(t('移除此设备上的恢复入口？已保存的研究不受影响。', 'Remove recovery on this device? Saved research will remain.'))) recovery.complete(id);
        }}>{t('移除本机记录', 'Dismiss locally')}</button>}
      </section>;
    })}
    <header><strong>{t('已完成 · 按会话', 'Completed · by chat')}</strong></header>
    {completed.result?.items.filter(s => !localSaved.has(s.id)).map(s => <button type="button" className="rd-task-session" key={s.id}
      disabled={working || busy} onClick={() => void showSession(s.id)}>{s.title || s.symbol}<small>{new Date(s.updatedAt * 1000).toLocaleString()}</small></button>)}
    {completed.busy ? <p role="status">{t('读取中…', 'Loading…')}</p> : completed.failed ? <button type="button" onClick={completed.retry}>{t('读取失败，重试', 'Retry loading')}</button> : completed.more ?
      <button type="button" onClick={completed.next}>{t('加载更多', 'Load more')}</button> : !completed.result?.items.length && <p>{t('暂无已保存会话。', 'No saved chats.')}</p>}
  </div>;
}
