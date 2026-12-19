import { toolLabel } from '../../shared/tool-labels';
import { QuoteInvitation } from './QuoteInvitation';
import { useMemo, useRef } from 'react';
import type { AgentRecord } from '../../shared/agent';
import type { StudyFocus } from '../../shared/market-study';
import Markdown from './Markdown';
import { getLanguage } from '../language';
import './AgentAnswer.css';
export function AgentAnswer({
  agent: a,
  content,
  locate,
  onSelect,
}: {
  onSelect?: (compare: boolean) => void;
  agent: AgentRecord;
  content: string;
  locate: (s: StudyFocus) => void;
}) {
  const zh = getLanguage() === 'zh';
  const refs = useRef(new Map<string, HTMLDetailsElement>());
  const citations = useMemo(() => new Set(a.evidence.map((e) => e.id)), [a.evidence]);
  function reveal(id: string) {
    const row = refs.current.get(id);
    if (row) {
      row.open = true;
      row.querySelector('summary')?.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
    }
  }
  return (
    <section className="agent-result">
      {a.tools.length > 0 && (
        <details className="agent-foot">
          <summary>
            {zh ? '调查过程' : 'Investigation'} · {a.tools.length}
          </summary>
          {a.tools.map((t, i) => (
            <div key={i}>
              {t.state === 'ok' ? '✓' : zh ? '未完成' : 'Incomplete'} {toolLabel(t.name, zh, t.params)} · {t.ms} ms
            </div>
          ))}
        </details>
      )}
      <div className="study-answer markdown sd-prose">
        <Markdown sourceLinksOnly citations={citations} onCitation={reveal}>
          {content}
        </Markdown>
      </div>
      {a.notes.map((n, i) => (
        <small key={i}>
          {zh ? '本会话已记录：' : 'Saved in this chat: '}
          {n.text}
        </small>
      ))}
      {a.offer && <QuoteInvitation key={a.requestId} id={a.requestId} offer={a.offer} />}
      {a.warnings.map((w, i) => (
        <p key={i} className="agent-warn">
          {w}
        </p>
      ))}
      {a.evidence.length > 0 && (
        <div className="agent-evidence">
          {a.evidence.map((item, i) => (
            <details
              key={item.id}
              ref={(el) => {
                if (el) refs.current.set(item.id, el);
                else refs.current.delete(item.id);
              }}
            >
              <summary>
                [{i + 1}] {toolLabel(item.name, zh)} · {item.source}
              </summary>
              <small>
                {zh ? '获取时间' : 'Received'} · {new Date(item.at).toISOString()}{' '}
              </small>
              {item.focus && (
                <button type="button" onClick={() => locate(item.focus!)}>
                  {zh ? '定位图表' : 'Locate'}
                </button>
              )}
              <details>
                <summary>{zh ? '诊断 · 原始资料' : 'Diagnostics · raw data'}</summary>
                <pre>{item.data}</pre>
              </details>
            </details>
          ))}
        </div>
      )}
      <details className="agent-foot">
        <summary>
          {zh ? '用量与诊断' : 'Usage & diagnostics'} · {a.calls} {zh ? '次调用' : 'calls'} ·{' '}
          {(a.duration / 1000).toFixed(1)}s{' '}
          {a.cost !== undefined
            ? ' · ¥' + a.cost.toFixed(4)
            : a.flashCeiling != null
              ? (zh ? ' · 估算上限 ¥' : ' · est. max ¥') + (Math.ceil(a.flashCeiling * 10000) / 10000).toFixed(4)
              : zh
                ? ' · 费用未知'
                : ' · cost unknown'}
        </summary>
        <div>
          {zh ? '输入 / 输出' : 'In / Out'} {a.input ?? '—'} / {a.output ?? '—'} tokens · {a.status}{' '}
          {a.stopReason ?? ''}{' '}
          {a.firstMs != null && (
            <span>
              {' '}
              · {zh ? '首字' : 'First text'} {(a.firstMs / 1000).toFixed(1)}s
            </span>
          )}
        </div>
        <div>
          {a.reuse ? (zh ? '原快照' : 'Snapshot') + ' · ' : ''}
          {a.market} {a.cutoff && new Date(a.cutoff).toISOString()}
        </div>
        {a.tools.map((t, i) => (
          <details key={i}>
            <summary>
              {t.step} · {t.name} · {t.state} · {t.ms}ms
            </summary>
            <pre>{t.params}</pre>
          </details>
        ))}
      </details>
      {onSelect && a.evidence.length > 0 && (
        <div className="agent-next">
          <button type="button" onClick={() => onSelect(false)}>
            {zh ? '追问原快照' : 'Follow up'}
          </button>
          <button type="button" onClick={() => onSelect(true)}>
            {zh ? '对比现在' : 'Compare now'}
          </button>
        </div>
      )}
    </section>
  );
}
