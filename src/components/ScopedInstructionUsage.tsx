import { scopedInstructionsSchema } from '../../shared/instruction-scope';
import { formatMarketEvidenceTime } from '../../shared/market-time';

const statusNames = { absent: '未保存', active: '本轮有效', expired: '本轮已到期', withdrawn: '本轮已撤回', excluded: '本轮排除全部已保存个人资料' };
export default function ScopedInstructionUsage({ value }: { value?: unknown }) {
  if (value === undefined) return <details className="deep-callout"><summary>补充说明 · 旧记录作用范围未知</summary><p>旧记录没有本轮快照，不能从回答文字推断当时保存或提交了哪些说明。</p></details>;
  const parsed = scopedInstructionsSchema.safeParse(value);
  if (!parsed.success) return <p role="alert">补充说明回执不完整，未显示为已验证提交，请保留原记录核对。</p>;
  const receipt = parsed.data;
  return <details className="deep-callout memory-usage"><summary>本轮补充说明 · 本次{receipt.requestText ? '已填写' : '未填写'} · 会话{statusNames[receipt.sessionStatus]}</summary>
    <p>这是原回答的历史快照，不能证明当前会话说明仍有效。冻结时间：{formatMarketEvidenceTime(receipt.capturedAt)}。</p>
    <p>本次说明：{receipt.requestText ? '仅用于此请求' : '未填写'}</p>{receipt.requestText && <pre className="scoped-instruction-text">{receipt.requestText}</pre>}
    <p>会话说明：{statusNames[receipt.sessionStatus]}{receipt.sessionRevision !== null ? ` · 版本 ${receipt.sessionRevision}` : ''}。</p>
    {receipt.sessionNote && <><pre className="scoped-instruction-text">{receipt.sessionNote.text}</pre><p>用户保存于 {formatMarketEvidenceTime(receipt.sessionNote.confirmedAt)}；此时间只表示明确保存，不表示模型理解。</p></>}
    {receipt.sessionStatus !== 'excluded' && !['absent','withdrawn'].includes(receipt.sessionStatus) && <p>截止：{receipt.sessionExpiresAt === null ? '未设截止；保存后仅在本会话有效，直到明确撤回' : formatMarketEvidenceTime(receipt.sessionExpiresAt)}。</p>}
    <p>模型提交：{receipt.delivery.model === 'submitted' ? '已尝试提交' : receipt.delivery.model === 'unknown' ? '处理结果未知' : '未提交'}。{receipt.delivery.reason}</p>
    {receipt.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
  </details>;
}
