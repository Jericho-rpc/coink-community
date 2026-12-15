import type {Analysis} from '../../shared/types';
import {computeIndicators} from '../../shared/indicators';
import {continuousClosedCandles} from '../../shared/market-observation';
import {formatMarketTime,marketTimeZoneLabel} from '../../shared/market-time';
import {formatPrice} from '../../shared/price-format';
import {drawingSnapshotNote} from '../../shared/drawing-provenance';
import AiDrawingEvidence from './AiDrawingEvidence';
import './AnalysisReview.css';
const time=(n:number)=>formatMarketTime(n,'snapshot')+' '+marketTimeZoneLabel;
const number=(n:number|null|undefined)=>n===null||n===undefined?'未知':formatPrice(n);
export default function AnalysisReview({analysis:a,onView,onPrevious,disabled=false}:{analysis:Analysis;onView?:()=>void;onPrevious?:(id:string)=>void;disabled?:boolean}){
 const state=a.chart,candles=state?.snapshot.candles,closed=candles?continuousClosedCandles({candles,interval:a.interval,updatedAt:state!.snapshot.capturedAt}):[],computed=closed.length?computeIndicators(closed):null;
 const evolution=a.evolution,objects=state?.objects.filter(o=>!o.hidden)??[];
 return <details className="analysis-review"><summary>核对本次结论与变化</summary>
  {a.correction&&<section aria-label="原图纠错核对"><h4>原图纠错核对</h4><p>{a.correction.status==='accepted'?'接受并修改':a.correction.status==='unchanged'?'已重核，锚点无须修改':'未接受，原图保留'}：{a.correction.reason}</p><p>原版本 R{a.correction.sourceRevision} · {a.correction.sourceRunId}<br/>本轮 {a.correction.requestId}</p>{a.correction.revalidation.map(check=><p key={check.part}><b>{{geometry:'图形',conclusion:'文字与方向',scenarios:'条件情景',plan:'计划前提'}[check.part]}</b> · {{changed:'已更新','checked-unchanged':'重核后一致','preserved-rejection':'原记录保留',unavailable:'不具备计划条件'}[check.status]}<br/>{check.detail}</p>)}<p>{a.correction.planNotice}</p></section>}
  <section aria-label="本次结论核对"><h4>本次冻结依据</h4><p>{a.symbol} · {a.interval} · {a.method} · {a.dataSource}{a.isDemo?'（演示）':''}<br/>采集 {state?time(state.snapshot.capturedAt):'旧记录未保存'}<br/>快照编号 <code>{state?.snapshotId??'未保存'}</code></p>
   <p>{a.summary}</p><button type="button" disabled={disabled||!state||!onView} onClick={onView}>查看这次保存的图形</button>
   <details><summary>核对一：均线数值与规则</summary><p>只使用截至采集时刻已收盘的连续K线；本记录可核对 {closed.length} 根。EMA使用 2/(周期+1) 递推，初值为首个完整周期的简单平均；EMA20在EMA50上方只表示均线排列，不替代流派结构。</p>
    <table><thead><tr><th>项目</th><th>保存值</th><th>按原样本重算</th></tr></thead><tbody>{(['ema20','ema50'] as const).map(k=><tr key={k}><th>{k.toUpperCase()}</th><td>{number(a.indicators[k])}</td><td>{number(computed?.[k])}</td></tr>)}</tbody></table>
    <p>{!candles?'旧记录缺少原始K线，不能重算。':computed&&(['ema20','ema50'] as const).every(k=>computed[k]===a.indicators[k])?'两项与保存值一致。':'存在未知或差异，需要核对样本与原计算口径。'}</p>
   </details>
   <details><summary>核对二：参考位与原始K线</summary><p>以下是本次通用参考位，不自动代表流派入场。价格锚点和最早可观测时间分别列出。</p>{a.referenceLevels?.length?a.referenceLevels.map(s=><article key={s.id}><strong>{s.label}</strong><p>结构编号 <code>{s.id}</code> · {s.status==='confirmed'?'规则确认':'候选'} · 最早可观测 {time(s.confirmedAt)}</p>{s.points.map((p,i)=>{const bar=candles?.find(c=>c.time===p.time);return <p key={i}>锚点 {i+1}：{time(p.time)}，价 {number(p.price)}<br/>{bar?`对应原K线 开 ${number(bar.open)} / 高 ${number(bar.high)} / 低 ${number(bar.low)} / 收 ${number(bar.close)}`:'本快照未找到该时间的原K线，不能补造。'}</p>})}<p>{s.basis?.convention??s.explanation}</p><p>规则因素：{(s.basis?.factors??s.assessment?.factors??[]).join('；')||'旧记录未保存独立因素。'}</p><p>撤下条件：{s.basis?.invalidation??s.assessment?.invalidation??'未单独保存，不从通用止损推断。'}</p></article>):<p>本次没有可核对的通用参考位，不补造。</p>}</details>
   <details><summary>核对三：图形锚点与成立规则</summary><p>图形端点不一定是K线最高或最低；投射、区间边界和手动辅助价按各自形成规则解释。</p>{objects.length?objects.map(d=><article key={d.id}><strong>{d.label||d.type}</strong><p>图形编号 <code>{d.id}</code>{d.structureId&&<>；结构编号 <code>{d.structureId}</code></>}</p><p>{drawingSnapshotNote(state!,d)}</p>{d.points.map((p,i)=><p key={i}>端点 {i+1}：{time(p.time)} / {number(p.price)}</p>)}<p>{d.explanation??'旧记录未保存形成说明。'}</p><AiDrawingEvidence drawing={d}/></article>):<p>本轮没有可见图形；未匹配结构不等于数据缺失。</p>}</details>
  </section>
  <section aria-label="分析变化对照"><h4>与上次分析相比</h4>{evolution?<><p>{evolution.explanation}</p>{evolution.previous&&<><p>上次保存 {time(evolution.previous.savedAt)}<br/>上次结论：{evolution.previous.summary}<br/>上次快照 <code>{evolution.previous.snapshotId??'未保存'}</code></p><button type="button" disabled={disabled||!onPrevious} onClick={()=>onPrevious?.(evolution.previous!.messageId)}>查看上次保存的分析</button></>}<details><summary>逐项变化记录</summary><p>新纳入K线 {evolution.bars.added.length}，移出 {evolution.bars.removed.length}，修订 {evolution.bars.revised.length}，新收盘 {evolution.bars.newlyClosed.length}。</p>{(['added','removed','revised','newlyClosed'] as const).map(key=><p key={key}>{({added:'新纳入',removed:'移出',revised:'修订',newlyClosed:'新收盘'})[key]}：{evolution.bars[key].map(time).join('；')||'无'}</p>)}<p>结构新增：{evolution.structures.added.join('、')||'无'}<br/>本次未匹配：{evolution.structures.missing.join('、')||'无'}<br/>同编号变化：{evolution.structures.changed.join('、')||'无'}</p><p>来源或市场身份：{evolution.sourceChanged?'变化':'未检出变化'}；偏好或预算：{evolution.preferencesChanged?'变化':'未检出变化'}。{evolution.changedPreferenceFields.join('、')}</p>{evolution.limitations.map(t=><p key={t}>{t}</p>)}</details></>:<p>此旧记录没有保存逐次变化对照，不按当前资料回填；原结论和时间保留。</p>}</section>
 </details>;
}
