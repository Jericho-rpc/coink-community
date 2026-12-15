import {useEffect,useMemo,useState} from 'react';
import {Download,RefreshCw} from 'lucide-react';
import {api,date,download} from '../api';
import {Modal,Spinner} from './UI';
import Markdown from './Markdown';
import {ResearchReportContent} from './ResearchLibrary';
import {readAlertTrigger,readNotificationDetails,readRunDetails} from '../result-responses';
import {describeAlert,formatAlertValue,alertSamplingDescription} from '../../shared/alert-labels';
import AlertEvidenceChart from './AlertEvidenceChart';
import {formatMarketTime,marketTimeZoneLabel} from '../../shared/market-time';
import {nextCandleTime} from '../../shared/market-intervals';
import type {AlertTrigger} from '../../shared/types';
import type {AutomationRun,LocalNotification,NotificationDetails,RunDetails} from '../../shared/runtime';
import './ResearchReports.css';
import './ResultDetails.css';
import StrategySignalEvidence from './StrategySignalEvidence';
import MemoryUsage from './MemoryUsage';
import {lineGeometryDescription} from '../../shared/line-geometry';

export type ResultSource={kind:'notification';id:string}|{kind:'run';id:string}|{kind:'alert';id:string;trigger:AlertTrigger};
const runNames:Record<AutomationRun['status'],string>={running:'执行中',succeeded:'已完成',failed:'失败',cancelled:'已取消',interrupted:'服务中断',skipped:'逾期跳过'};
const actionNames={market_report:'行情研究报告',strategy_check:'个人策略检查',reminder:'工作区提醒'};
const scheduleNames={manual:'手动执行',once:'指定时间',interval:'固定间隔',daily:'每天',weekly:'每周',cron:'Cron 表达式'};
const metric=(condition:string,quote:string)=>condition.startsWith('rsi_')?'RSI(14)':condition.startsWith('macd_')?`MACD 主线−信号线 (${quote})`:condition.startsWith('trendline_')?`价格−趋势线 (${quote})`:condition==='volume_breakout'?'成交量−前3根最大量':condition==='change_above'?'24h 涨幅 (%)':`价格 (${quote})`;
export function AlertTriggerContent({trigger,recordedAt}:{trigger:AlertTrigger;recordedAt?:number}){
 const [showChart,setShowChart]=useState(false);
 const quote=trigger.evidence?.market.quote??'旧记录未保存报价单位';
 return <section className="result-evidence">
  <h3>{trigger.title||'条件预警'} · {trigger.symbol} · {trigger.interval}{trigger.revision!==undefined&&` · 配置 v${trigger.revision}`}</h3>
  <p>{trigger.evidence&&<>{trigger.evidence.market.exchange.toUpperCase()} 现货 · {trigger.evidence.market.unifiedSymbol} · {trigger.evidence.market.id}<br/></>}检测于 {formatMarketTime(trigger.checkedAt,'snapshot')} {marketTimeZoneLabel}<br/>行情采集于 {formatMarketTime(trigger.capturedAt,'snapshot')} {marketTimeZoneLabel} · {trigger.source.toUpperCase()}{trigger.marketPrice!==undefined&&` · 当时价格 ${formatAlertValue(trigger.marketPrice)} ${quote}`}<br/>采集到检测相隔 {Math.max(0,trigger.checkedAt-trigger.capturedAt)} 秒{recordedAt!==undefined&&<><br/>站内消息记录于 {formatMarketTime(recordedAt,'snapshot')} {marketTimeZoneLabel} · 检测到记录相隔 {Math.max(0,recordedAt-trigger.checkedAt)} 秒</>}</p>
  <p className="note">所有条件在同一轮检查满足，穿越事件不累计。目标检查间隔约30秒，实际可能延迟或漏过短暂穿越；检测时刻不等于成交时刻。{recordedAt===undefined?'此配置详情未提供站内消息入库时间，可到消息中心核对。':'站内记录不代表邮件、手机或其他外部渠道已投递。'}</p>
  {trigger.evidence?<><button type="button" className="button small" onClick={()=>setShowChart(value=>!value)}>{showChart?'收起冻结图表':'查看触发时的图表'}</button>{showChart&&<AlertEvidenceChart trigger={trigger}/>}<p className="muted">当前采样数值已按冻结行情核对；该校验不是行情签名或最后成交时刻证明。</p></>:<p className="note">旧记录未保存完整市场身份与原始K线窗口，无法重建冻结图表或重新核对全部指标；以下仅保留原始触发记录。</p>}
  {trigger.conditions.map((condition,i)=><article className="result-condition" key={i}>
   <h4>条件 {i+1} · {describeAlert(condition)} <span className="positive">已满足</span></h4>
   <p>{metric(condition.condition,quote)}：{formatAlertValue(condition.previousValue)} → <b>{formatAlertValue(condition.sampleValue)}</b></p>
   <p className="muted">{alertSamplingDescription(condition.condition,condition.trendline)}</p>
   <p className="muted">前次{condition.sampleKind==='candle'?'K线开盘':'采样'} {formatMarketTime(condition.previousSampleTime,'snapshot')}<br/>本次{condition.sampleKind==='candle'?'K线开盘':'采样'} {formatMarketTime(condition.sampleTime,'snapshot')} {marketTimeZoneLabel}{condition.sampleKind==='candle'&&<><br/>本次K线收盘 {formatMarketTime(nextCandleTime(condition.sampleTime,trigger.interval),'snapshot')} {marketTimeZoneLabel}</>}</p>
   {condition.sampleBasis==='exchange-quote'||condition.sampleBasis==='ticker-24h'?<p className="muted">报价样本为交易所时间字段，不能证明最后成交时间；样本到检测相隔 {Math.max(0,trigger.checkedAt-condition.sampleTime)} 秒。</p>:null}
   {condition.trendline&&<p>趋势线锚点：{formatMarketTime(condition.trendline.start.time,'snapshot')} / {formatAlertValue(condition.trendline.start.price)} → {formatMarketTime(condition.trendline.end.time,'snapshot')} / {formatAlertValue(condition.trendline.end.price)}。{lineGeometryDescription(condition.trendline,'infinite')}。复制后独立监控。</p>}
  </article>)}
 </section>;
}
function RunContent({run,report}:{run:AutomationRun;report:RunDetails['report']}){
 const saved=run.jobSnapshot;
 return <>
  <section className="result-evidence"><h3>{run.jobName} · {runNames[run.status]}</h3><p>{run.trigger==='manual'?'手动执行':'计划执行'} · 开始 {date(run.startedAt)}{run.completedAt&&` · ${run.status === 'succeeded' ? '完成' : '结束'} ${date(run.completedAt)}`}{run.scheduledFor&&<><br/>计划触发时间 {date(run.scheduledFor)}</>}</p>
   {run.error&&<p role="alert" className="negative">{run.error}</p>}
   {saved&&<details><summary>执行时的任务配置 · v{saved.revision}</summary>{saved.action==='market_report'&&<p>个人资料：{saved.reportMemoryOptions?.personalDataMode==='include'?'每次运行使用已授权的最新偏好与所选笔记':'全部排除已保存个人资料'}。旧执行缺少回执时，投递情况未知；不按当前记忆补写。</p>}<p>动作：{actionNames[saved.action]}{saved.action==='market_report'&&` · ${saved.symbol} ${saved.interval}`}<br/>计划时区：{saved.schedule.timezone}<br/>执行计划：{scheduleNames[saved.schedule.type]}{saved.schedule.value&&` · ${saved.schedule.value}`}</p>{saved.prompt&&<p className="result-plain">{saved.action==='reminder'?'提醒内容':'研究重点'}：{saved.prompt}</p>}</details>}
  </section>
  {!report&&saved?.action==='market_report'&&<section className="result-evidence" aria-label="无报告运行的个人资料回执"><h3>本次运行的个人资料回执</h3><p>尚无可用的已保存报告。以下仅说明该轮保存的资料范围与投递状态，不代表分析成功；已经提交的模型请求可能产生用量。</p><MemoryUsage memory={run.personalContext?.memory} usage="run"/></section>}
  {report?<><ResearchReportContent report={report}/><details className="result-evidence"><summary>查看本次执行保存的完整原文</summary><Markdown>{run.output}</Markdown></details></>:run.output?<section className="result-evidence"><h3>完整执行结果</h3><Markdown>{run.output}</Markdown></section>:null}
 </>;
}
function SignalContent({notification}:{notification:LocalNotification}){
 const signal=notification.strategySignal;
 if(!signal)return notification.kind==='strategy'?<p className="note">这条旧消息未保存逐项信号依据，原始内容保留如下。</p>:null;
 return <section className="result-evidence"><h3>{signal.name} · v{signal.revision}</h3><p>{signal.symbol} · {signal.interval} · {signal.direction==='long'?'做多':'做空'} · {signal.source.toUpperCase()}</p>
  <p>{signal.event.candleTime!==undefined&&`信号K线收盘于 ${formatMarketTime(nextCandleTime(signal.event.candleTime,signal.interval),'snapshot')} ${marketTimeZoneLabel}`}</p>
  <p>{signal.event.message}</p>
  {signal.event.evidence ? <StrategySignalEvidence event={signal.event} /> : <>{signal.event.checks?.map((check,i)=><p key={i}><b className={check.matched?'positive':'negative'}>条件 {i+1} · {check.matched?'满足':'未满足'}</b><br/>{check.detail}</p>)}<StrategySignalEvidence event={signal.event} /></>}
 </section>;
}
export default function ResultDetails({source,onClose}:{source:ResultSource;onClose:()=>void}){
 return <ResultDetailsBody key={JSON.stringify(source)} source={source} onClose={onClose}/>;
}
function ResultDetailsBody({source,onClose}:{source:ResultSource;onClose:()=>void}){
 const [result,setResult]=useState<NotificationDetails|RunDetails|null>(null),[loading,setLoading]=useState(source.kind!=='alert'),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const direct=useMemo(()=>{if(source.kind!=='alert')return null;try{return{trigger:readAlertTrigger(source.trigger,source.id),error:''}}catch(cause){return{trigger:null,error:(cause as Error).message}}},[source,retry]);
 useEffect(()=>{
  if(source.kind==='alert')return;
  const controller=new AbortController();setRefreshing(true);
  void api<NotificationDetails|RunDetails>(source.kind==='notification'?`/notifications/${source.id}`:`/automations/runs/${source.id}`,{signal:controller.signal})
   .then(data=>{if(!controller.signal.aborted){setResult(source.kind==='notification'?readNotificationDetails(data,source.id):readRunDetails(data,source.id));setError('')}})
   .catch(cause=>{if(!controller.signal.aborted)setError((cause as Error).message)})
   .finally(()=>{if(!controller.signal.aborted){setLoading(false);setRefreshing(false)}});
  return()=>controller.abort();
 },[source,retry]);
 useEffect(()=>{
  if(source.kind==='alert'||result?.run?.status!=='running'||refreshing)return;
  const refresh=()=>{if(!document.hidden)setRetry(value=>value+1)};
  const timer=window.setTimeout(refresh,5000);
  document.addEventListener('visibilitychange',refresh);
  return()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',refresh)};
 },[source,result,refreshing]);
 const notification=result&&'notification'in result?result.notification:null,run=result?.run,report=result?.report??null;
 const trigger=direct?.trigger??notification?.alertTrigger;
 const snapshot=source.kind==='alert'?direct?.trigger:result;
 const failure=direct?.error||error;
 return <Modal title={source.kind==='alert'?'预警触发依据':notification?.title??(source.kind==='run'?'完整执行结果':'消息详情')} wide onClose={onClose}>
  <div className="result-details">
   {loading?<div className="deep-loading"><Spinner/>正在读取完整结果</div>:<>
    {failure&&<div className="error-banner" role="alert">{failure}{result&&' 以下保留上次读取的记录。'}{source.kind!=='alert'&&<button disabled={refreshing} onClick={()=>setRetry(value=>value+1)}><RefreshCw size={13}/>重试</button>}</div>}
    {snapshot&&<div className="deep-actions">{source.kind!=='alert'&&<button className="button small" disabled={refreshing} onClick={()=>setRetry(value=>value+1)}>{refreshing?<Spinner/>:<RefreshCw size={13}/>}刷新结果</button>}<button className="button small" onClick={()=>download(`Coink-result-${source.kind==='alert'?source.trigger.alertId:source.id}.json`,JSON.stringify(snapshot,null,2),'application/json')}><Download size={13}/>私有导出本次记录</button></div>}
    {run?.status==='running'&&<p className="note" role="status">任务正在执行，页面可见时每 5 秒自动更新结果。</p>}
    {result?.notices.map(notice=><p key={notice} className="note">{notice}</p>)}
    {trigger&&<AlertTriggerContent trigger={trigger} recordedAt={notification?.createdAt}/>}
    {notification&&<SignalContent notification={notification}/>}
    {notification?.kind==='alert'&&!trigger&&<p className="note">这条旧消息未保存逐项触发依据，以下保留原始消息。</p>}
    {run&&<RunContent run={run} report={report}/>}
    {!run&&report&&<ResearchReportContent report={report}/>}
    {notification&&!run&&!report&&!trigger&&<section className="result-evidence"><h3>原始消息 · {date(notification.createdAt)}</h3><Markdown>{notification.body}</Markdown></section>}
   </>}
  </div>
 </Modal>;
}
