import { historyContextSchema } from '../../shared/history-context';

const reasons = { 'outside-recent-window': '最近六条以外', 'message-budget': '完整消息（含文本附件）超出单条预算', 'history-budget': '完整消息超出本轮总预算' };
const attachments = { none: '', 'text-submitted': ' · 文本附件已提交', 'image-submitted': ' · 图片已提交', 'image-omitted': ' · 较早图片未提交' };
export default function HistoryUsage({ value }: { value?: unknown }) {
  if (!value) return <details className="deep-callout"><summary>历史上下文 · 无本轮投递回执</summary><p>本地规则不向模型投递聊天历史；旧版模型记录缺少回执时，无法据此认定当时收到了哪些消息。</p></details>;
  const parsed = historyContextSchema.safeParse(value);
  if (!parsed.success) return <p role="alert">历史上下文回执不完整，请保留原记录核对；未显示为已验证投递。</p>;
  const receipt = parsed.data;
  return <details className="deep-callout memory-usage"><summary>本轮历史上下文 · 保留 {receipt.selected.length} 条 · 未投递 {receipt.omittedCount} 条</summary>
    <p>投递状态：{receipt.delivery === 'submitted' ? '请求已响应，所列消息已提交；不代表模型理解或采用。' : receipt.delivery === 'unknown' ? '请求未完整成功，是否已处理未知；未自动重试。' : '已选择，尚无成功投递回执。'}</p>
    <p>范围：{receipt.scope === 'excluded-all-personal' ? '全部历史及附件排除' : receipt.scope === 'excluded-notes-selection' ? '因笔记排除而停发全部历史及附件' : receipt.scope === 'excluded-memory-changed' ? '记忆版本或选择范围改变、旧引用无法核对，全部历史及附件停发' : receipt.scope === 'excluded-scoped-history' ? '因作用范围隔离而停发全部历史及附件' : '最近六条中的完整消息'}。历史交易限制本次重新确认：{receipt.constraintsReconfirmed ? '用户已明确确认' : '未确认'}。</p>
    <p>历史正文不截断；预算按字符和文本附件计数 {receipt.budget.selectedChars}/{receipt.budget.maxHistoryChars}，单条上限 {receipt.budget.maxMessageChars}；图片不计入字符预算，仅提交所选历史中最后一张图片。当前问题和当前附件另行完整提交。</p>
    {!!receipt.selected.length && <ul>{receipt.selected.map(row => <li key={row.id}>{row.role === 'user' ? '用户' : '助手'}消息 {row.id} · {row.chars} 字符{attachments[row.attachment]}</li>)}</ul>}
    {!!receipt.omitted.length && <details><summary>查看未投递原因</summary><ul>{receipt.omitted.map(row => <li key={row.id}>{row.id} · {reasons[row.reason]}</li>)}</ul></details>}
    {!!receipt.unlistedOmittedCount && <p>另有 {receipt.unlistedOmittedCount} 条未投递，未逐条列编号（隐私排除或回执只保留最近200条遗漏）。</p>}
    {receipt.warnings.map((warning,index) => <p key={index}>{warning}</p>)}
  </details>;
}
