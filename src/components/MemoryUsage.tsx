import { readMemoryContext } from '../memory-responses';
import type { MemoryOmissionReason } from '../../shared/memory';
import './MemoryUsage.css';
import MemoryProvenance from './MemoryProvenance';
import MemoryLifetime from './MemoryLifetime';
import { disciplineGuidance, executionPolicyGuidance, personalPreferenceGuidance } from '../preference-guidance';
import type { MemoryCorrectionTarget } from '../memory-correction';
import { memoryConflictWarning } from '../../shared/memory-conflicts';
import { MEMORY_CONTENT_POLICY, memoryContentNotice } from '../../shared/memory-integrity';
import { memoryPriorityNotice } from '../../shared/memory-priority';

const omissionNames: Record<MemoryOmissionReason, string> = {
  'other-symbol': '其他交易对', archived: '已归档', expired: '已过期', excluded: '本次排除',
  'notes-disabled': '本次不使用笔记', 'entry-budget': '单条完整内容超出预算', 'context-budget': '完整条目总预算不足',
  'count-budget': '条数预算不足', 'no-query-match': '市场观察未匹配本次关键词',
  'unresolved-conflict': '待核对冲突 · 整组正文未采用',
  'priority-replaced': '按用户确认的版本与范围替代，正文未采用',
};
const reasonNames: Record<string, string> = { 'user-marked-important': '用户标记重要', 'same-symbol': '相同交易对', 'general-scope': '通用记录', 'query-term-match': '关键词匹配', 'scope-fallback': '按范围补充', 'saved-decision': '决策记录' };
/** Always inspect the context saved with this analysis, never today's memory library. */
export default function MemoryUsage({ memory, preview = false, usage = 'analysis', onCorrect, correctionDisabled = false }: { memory?: unknown; preview?: boolean; usage?: 'analysis' | 'report' | 'run'; onCorrect?: (target: MemoryCorrectionTarget) => void; correctionDisabled?: boolean }) {
  if (!memory) return <details className="deep-callout memory-usage"><summary>个人记忆 · 该记录未保存引用快照</summary><p>无法据此判断当时是否使用过记忆。旧记录不会按当前记忆补写历史引用。</p></details>;
  if (typeof memory === 'object' && !('selection' in memory)) return <details className="deep-callout memory-usage"><summary>个人记忆 · 旧版引用信息</summary><p>该记录缺少完整的选择、遗漏与版本回执，不能将它认定为“没有使用记忆”。当前记忆不会反向替换此记录。</p></details>;
  let context;
  try { context = readMemoryContext(memory); }
  catch { return <section className="deep-callout memory-usage" role="alert"><strong>个人记忆快照待核对</strong><p>引用信息不完整，未显示为已验证记忆。请保留原分析并重新读取。</p></section>; }
  const { selection, entries } = context;
  const excluded = selection.personalDataMode === 'exclude-all';
  const research = usage !== 'analysis';
  return <details className="deep-callout memory-usage">
    <summary>{preview ? '将选择的记忆预览' : usage === 'run' ? '本次运行保存的记忆快照' : usage === 'report' ? '本报告保存的记忆快照' : '本条分析保存的记忆快照'} · {excluded ? '全部已保存个人资料已排除' : `${entries.length} 条笔记 · 偏好版本 ${selection.preferencesRevision}`}</summary>
    <p>{preview ? '这只是选择预览，没有调用模型、没有写入分析或保存新记忆。' : usage === 'run' ? '以下是本次运行保存的资料回执，不代表已生成有效报告；选择与提交不代表模型逐条采用。' : usage === 'report' ? '以下是本报告当时保存的资料，不是当前记忆库；选择与提交不代表模型逐条采用。' : '以下是本条分析保存的在途上下文，不是当前记忆库；选择条目不代表模型逐条采用，原图编辑可能沿用历史上下文。'}快照时间 {new Date(selection.capturedAt * 1000).toISOString()}。</p>
    {!preview && <p>模型投递回执：{selection.delivery?.model === 'submitted' ? '这份上下文已随模型请求提交，不代表每条笔记都被采用。' : selection.delivery?.model === 'not-sent' ? '本轮未向模型投递这份完整记忆。' : '该记录没有完整的模型投递回执，是否投递未知。'}{selection.delivery?.reason || ''}</p>}
    <p>{research ? '报告仅将明确允许的偏好和笔记用作研究参考，不执行个性化仓位或程序硬风控；未继承聊天、会话说明及账户预算。' : excluded ? '确定性计算：未使用已保存账户预算、持仓或政策，未生成个性化仓位。偏好、笔记和历史聊天也已排除；模型如何理解当前问题仍需核对。' : <>已确认结构化执行政策：{selection.executionPolicyAlwaysIncluded ? '完整保留，优先于笔记与自由文本；风险、成本与最低净盈亏比由程序校验，其他字段的作用见下方说明' : '未确认或未设置'}。{selection.notesEnabled ? '研究笔记已启用。' : '本次研究笔记未投递。'}</>}</p>
    {context.preferences && <details><summary>当时偏好 · {context.preferencesConfirmed ? '已保存确认' : '未确认默认值'}</summary>
      <p>{context.preferencesConfirmed ? '以下是本次选择的偏好原文；模型是否收到请核对投递回执，不能据此认定模型逐项采用。' : '以下只是未确认的默认值，不代表你已保存的个人偏好或交易规则。'}</p>
      {!preview && !research && !excluded && onCorrect && <div><button type="button" className="button small" disabled={correctionDisabled} onClick={() => onCorrect({ kind: 'preferences', revision: selection.preferencesRevision })}>修改当前偏好</button><small>进入个人记忆读取当前版本；修改只影响后续新请求，不改这条分析的快照。</small></div>}
      <dl style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>
        <dt>偏好策略 / 形态</dt><dd>{context.preferences.preferredSetups.join('\n') || '未设置'}<small>{personalPreferenceGuidance.preferredSetups}</small></dd>
        <dt>常用周期</dt><dd>{context.preferences.preferredIntervals.join('、') || '未设置'}<small>{personalPreferenceGuidance.preferredIntervals}</small></dd>
        <dt>最多同时持仓数</dt><dd>{context.preferences.maxOpenPositions}<small>{personalPreferenceGuidance.maxOpenPositions}</small></dd>
        <dt>风险限制</dt><dd>{context.preferences.riskLimits || '未设置'}<small>{personalPreferenceGuidance.riskLimits}</small></dd>
        <dt>入场规则</dt><dd>{context.preferences.entryRules || '未设置'}<small>{personalPreferenceGuidance.entryRules}</small></dd>
        <dt>离场规则</dt><dd>{context.preferences.exitRules || '未设置'}<small>{personalPreferenceGuidance.exitRules}</small></dd>
        <dt>避免交易的条件</dt><dd>{context.preferences.avoidConditions || '未设置'}<small>{personalPreferenceGuidance.avoidConditions}</small></dd>
        <dt>其他说明</dt><dd>{context.preferences.notes || '未设置'}<small>{personalPreferenceGuidance.notes}</small></dd>
      </dl>
      {context.preferences.executionPolicy && !research && !excluded && <details><summary>结构化规则的作用说明 · 当前能力</summary><p>以下说明当前程序能力，不是本条分析的通过回执；实际状态请看本条分析保存的交易规则评估。未确认的规则不会因此启用，也不会按今天的规则重算旧记录。</p><dl>{Object.entries(executionPolicyGuidance).map(([key, value]) => <div key={key}><dt>{value.label}</dt><dd>{value.help}</dd></div>)}{Object.entries(disciplineGuidance).map(([key, value]) => <div key={key}><dt>{({no_loss_add:'不允许亏损加仓',no_countertrend:'不做逆势交易',no_major_event:'重大数据前不开仓',no_chasing:'不追涨杀跌'} as Record<string,string>)[key]}</dt><dd>{value}</dd></div>)}</dl></details>}
      <details><summary>完整偏好与结构化政策原始记录</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(context.preferences,null,2)}</pre></details>
    </details>}
    <p>检索：确定性关键词、币种和重要标记排序；没有使用语义嵌入。预算按序列化字符计算：笔记 {selection.budget.selectedChars}/{selection.budget.maxNotesChars}，总上下文 {selection.budget.totalChars}/{selection.budget.maxContextChars}，最多 {selection.budget.maxEntries} 条。</p>
    <p>{memoryContentNotice(context)}</p>
    <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{memoryPriorityNotice(context)}</p>
    {!!entries.length && <ul>{entries.map(entry => {
      const receipt = selection.selected.find(item => item.id === entry.id)!;
      return <li key={entry.id}><strong>{entry.title}</strong> · v{entry.revision} · {entry.symbol || '通用'} · {receipt.reasons.map(reason => reasonNames[reason] || reason).join('、')}<details><summary>{selection.contentPolicy === MEMORY_CONTENT_POLICY ? '本次选择的完整正文' : '当时保存的内容 · 全文完整性未知'}</summary><MemoryProvenance value={entry.provenance}/>{entry.lifecycle ? <MemoryLifetime value={entry.lifecycle}/> : <p>此旧快照未记录生命周期判定，未按今天的规则补写。</p>}<p style={{ whiteSpace: 'pre-wrap' }}>{entry.body}</p><small>记录编号 {entry.id} · 更新于 {new Date(entry.updatedAt * 1000).toISOString()}{receipt.bodyIntegrity && selection.contentPolicy === MEMORY_CONTENT_POLICY ? ` · 正文 ${receipt.bodyIntegrity.chars} 字符（JS UTF-16），完整性核对通过` : ''}</small></details>{!preview && !research && !excluded && onCorrect && <div><button type="button" className="button small" disabled={correctionDisabled} onClick={() => onCorrect({ kind: 'entry', entryId: entry.id, revision: entry.revision })}>纠正这条记忆的当前版本</button><small>先核对当前保存版本；已删除的条目不会从历史快照重新创建。</small></div>}</li>;
    })}</ul>}
    {!!selection.omitted.length && <details><summary>未选择 {selection.omitted.length} 条</summary><ul>{selection.omitted.map(item => <li key={item.id}>{item.id} · v{item.revision} · {omissionNames[item.reason]}</li>)}</ul><p>遗漏回执只记录编号、版本和原因，不向模型投递这些笔记的标题或正文。</p></details>}
    {!!selection.conflicts.length && <p className="warning-text" role="alert">有 {selection.conflicts.length} 组待核对冲突。{selection.conflicts.every(group => group.state === 'unresolved-withheld') ? memoryConflictWarning : '此旧快照仅记录潜在冲突警告，不能据此认定当时已暂停正文。请进入个人记忆核对当前版本。'}</p>}
    {selection.warnings.map((warning,index) => <p key={index}>{warning}</p>)}
    <p>笔记和自由文本是个人资料，不能覆盖程序规则或当成当前行情事实。{research ? '运行中资料改变或到期会使本次报告作废；已保存的报告保留原快照，不会按今天的资料追改。' : '后续修改、删除或归档只影响下一次请求；已保存的快照不会被追改。本次所选资料若在处理期间到期，会停止继续投递或提交新结果；此前模型处理与用量可能已发生。'}</p>
    <small>快照 {selection.snapshotId} · 记忆源版本 {selection.sourceVersion}</small>
  </details>;
}
