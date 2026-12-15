import type { Analysis } from '../api';

export default function AnalysisTaskDrafts({analysis,disabled,onOpen}:{analysis:Analysis;disabled:boolean;onOpen:(draft:Record<string,unknown>)=>void}) {
  return <>{analysis.taskResults?.filter(task=>task.alertDraft).map(task=><div className="message-actions" key={task.id}><button disabled={disabled} onClick={()=>{
    const conditions=structuredClone(task.alertDraft!.conditions),first=conditions[0];
    onOpen({symbol:analysis.symbol,interval:analysis.interval,source:analysis.chart?.snapshot.source,market:analysis.chart?.snapshot.market,title:task.request.slice(0,120),conditions,condition:first.condition,value:first.value??0});
  }}>核对提醒草稿 · {task.id}</button><small>尚未保存或启用；请核对当前市场、周期和阈值。</small></div>)}</>;
}
