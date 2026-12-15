import { resolveAnalysisRequest, analysisRequestSummary } from '../../shared/analysis-request';
import { isChartEditRequest, isChartExplanationRequest } from '../../shared/chart-edit';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import { requestedAnalysisMethod } from '../../shared/analysis-method';
import { isChartCorrectionRequest } from '../../shared/chart-correction';

export default function RequestPurpose(props: {message:string;symbol:string;interval:string;method:string;snapshot?:{capturedAt:number;available:boolean;method?:string};onPrepare?:(message:string)=>void;disabled?:boolean}) {
  if(!props.message.trim())return null;
  const usingSavedChart=isChartEditRequest(props.message)||isChartExplanationRequest(props.message);
  const snapshot=props.snapshot;
  const result=resolveAnalysisRequest(props.message,{...props,method:usingSavedChart&&snapshot?.method?snapshot.method:props.method});
  const requested=snapshot?.method?requestedAnalysisMethod(props.message,snapshot.method):undefined;
  const differentSchool=!result.issue&&result.scope!.purpose!=='teaching'&&usingSavedChart&&snapshot?.method&&requested&&!requested.issue&&requested.method!==snapshot.method;
  if(differentSchool)return <section className="request-purpose" aria-label="本轮请求范围" role="status">
    <p>请选择本轮用途：原图按{snapshot!.method}形成，不能把原对象改称{requested!.method}结构。</p>
    <small>原图解释沿用原快照与定义；新对照使用当前行情，创建独立分析并保留历史原图。</small>
    {props.onPrepare&&<div className="request-purpose-actions">
      <button type="button" disabled={props.disabled||!snapshot!.available} onClick={()=>props.onPrepare!(`解释这张图的原始${snapshot!.method}依据，不修改图形。`)}>准备原图解释</button>
      <button type="button" disabled={props.disabled} onClick={()=>props.onPrepare!(`使用${requested!.method}分析当前${props.symbol}行情，K线周期${props.interval}，作为新的流派对照。`)}>准备{requested!.method}新对照</button>
    </div>}
    <small>选择会替换输入框中的问题，尚未发送。{!snapshot!.available?'原图快照不可用，暂不能解释原图。':''}</small>
  </section>;
  return <section className="request-purpose" aria-label="本轮请求范围" role="status">
    {result.issue?<p>{result.issue}</p>:<><p>将执行：{analysisRequestSummary(result.scope!)}</p>{result.scope!.notices.map(notice=><small key={notice}>{notice}</small>)}</>}
    {isChartCorrectionRequest(props.message)&&<small>请指定原图AI图形ID、第几个锚点及正确的UTC时刻，或要求按原快照重核。纠错不读取当前行情、不调用模型；接受或拒绝的理由会保存到新版本。</small>}
    {!result.issue&&result.scope!.purpose!=='teaching'&&snapshot&&<small>{usingSavedChart
      ? snapshot.available
        ? `数据依据：所选分析快照（${formatMarketTime(snapshot.capturedAt,'snapshot')} ${marketTimeZoneLabel}）。本轮沿用原行情，不读取实时行情。`
        : '所选图形的原始快照不可用，请先重新分析。'
      : '数据依据：当前行情。本轮会创建新的分析，已保存的历史研究保留。'}</small>}
  </section>;
}
