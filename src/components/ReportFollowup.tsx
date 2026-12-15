import { useEffect, useState } from 'react';
import type { PublicResearchReport } from '../research-responses';
import { reportFollowupNotice, reportFollowupVersion } from '../../shared/report-followup';
import { memoryScopeText, memoryPriorityReasonIssue } from '../../shared/memory-scope';
import { useResearchGeneration } from './useResearchGeneration';
import { ResearchReportContent } from './ResearchLibrary';

export default function ReportFollowup({ report }: { report: PublicResearchReport }) {
  const [question, setQuestion] = useState(''), [saved, setSaved] = useState<PublicResearchReport | null>(null), [acknowledged, setAcknowledged] = useState(false);
  const generation = useResearchGeneration(setSaved);
  useEffect(() => { setAcknowledged(false); }, [generation.request?.requestId, generation.status]);
  const original = generation.request && !('metadataMissing' in generation.request) ? generation.request : null;
  const scopeIssue = report.personalContext ? memoryPriorityReasonIssue(report.personalContext.memory.selection, report.personalContext.options) : '原报告缺少资料范围回执，不能直接追问；请另建报告并核对资料。';
  const sendQuestion = () => {
    if (scopeIssue) return;
    if (generation.request) { if (original) void generation.generate(original); return; }
    if (!report.personalContext || !question.trim()) return;
    void generation.generate({ kind: report.kind, symbol: report.symbol ?? 'BTCUSDT', days: report.days ?? 7, focus: question,
      memoryOptions: report.personalContext.options, expectedMemoryVersion: report.personalContext.version,
      followup: { reportId: report.id, version: reportFollowupVersion(report) } });
  };
  return <section className="deep-callout" aria-label="报告追问">
    <h3>追问这份报告</h3><p>{reportFollowupNotice}</p>
    <p>原报告编号：{report.id}。{memoryScopeText(report.personalContext?.options)}</p>
    {scopeIssue && <p role="alert">{scopeIssue}</p>}
    {report.personalContext?.sources.manualJournal && <p>追问只沿用这份报告已冻结的台账样本，不读取当前新增的台账或持仓。</p>}
    <label>报告追问问题<textarea aria-label="报告追问问题" maxLength={2000} value={question} disabled={generation.locked || Boolean(scopeIssue)} onChange={e => setQuestion(e.target.value)}/></label>
    <button className="button primary" disabled={generation.locked || Boolean(scopeIssue) || !question.trim()} onClick={sendQuestion}>{generation.busy ? '追问生成中…' : '按原范围发送追问'}</button>
    {generation.error && <p role="alert">{generation.error}</p>}{generation.storageNotice && <p role="alert">{generation.storageNotice}</p>}
    {generation.request && <div role="status"><b>原报告请求待核对 · {generation.request.requestId}</b>
      <p>{original ? `原问题：${original.focus}；追问来源：${original.followup?.reportId ?? '原新建报告'}。${memoryScopeText(original.memoryOptions)}` : '原请求资料不完整，仅按原编号查询，不会按当前表单重发。'}</p>
      <p>这里只查询原结果。连接中断后不会自动重发；恢复原请求保留原范围与来源。</p>
      <button className="button small" disabled={generation.busy || generation.checking} onClick={generation.verify}>核对原报告结果</button>
      <button className="button small" disabled={generation.busy || generation.checking || generation.status !== 'retryable' || !original || Boolean(scopeIssue)} onClick={sendQuestion}>继续原报告请求</button>
      {['retryable', 'failed', 'interrupted', 'deleted'].includes(generation.status) && <><label><input type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)}/>我已核对报告库和模型用量</label><button className="button small" disabled={!acknowledged || generation.busy || generation.checking} onClick={generation.forget}>结束本机恢复</button></>}
    </div>}
    {generation.damagedRecord && <p role="alert">有无法识别编号的旧报告记录；请前往研究报告页面核对恢复信息，再新建追问。</p>}
    {saved && <details open><summary>已保存追问结果 · {saved.draft.title}</summary><ResearchReportContent key={saved.id} report={saved}/></details>}
  </section>;
}
