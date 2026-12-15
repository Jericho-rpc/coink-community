import type { AiDrawing } from '../../shared/chart';
import { smcEventFacts, smcEventIssue, smcEventNames } from '../../shared/smc-structure';

export default function SmcEvidence({drawing}:{drawing:AiDrawing}){
 if(!['structure-break','bos','choch','liquidity-sweep'].includes(drawing.category??''))return null;
 if(!drawing.smc)return <section aria-label="局部结构事件依据"><h4>局部结构事件依据</h4><p>此旧记录未保存结构级别、原拐点和事件K线，不能从名称或当前行情补造当时的突破方向。</p></section>;
 if(smcEventIssue(drawing))return <section aria-label="局部结构事件依据"><h4>局部结构事件依据</h4><p>保存的局部结构依据与图形不一致，目前无法核验。</p></section>;
 return <section className="ai-comparison" aria-label="局部结构事件依据"><h4>{smcEventNames[drawing.smc.event]}</h4><ul>{smcEventFacts(drawing.smc).map(f=><li key={f}>{f}</li>)}</ul><p>规则：本周期左右各2根确认的局部拐点；仅对应本图形保存的原快照。交易时段和Kill Zone条件尚未检测。</p></section>;
}
