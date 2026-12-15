import {useEffect,useRef} from 'react';
import {CandlestickSeries,LineSeries,LineStyle,createChart,type UTCTimestamp,type AutoscaleInfo} from 'lightweight-charts';
import {chartCrosshairTime,chartTickTime} from '../chart-time';
import {formatPrice,chartPriceFormat} from '../../shared/price-format';
import type {AlertTrigger} from '../../shared/types';
import {describeAlert} from '../../shared/alert-labels';
import {refreshNarrowPriceAxis,type NarrowPriceAxis} from '../price-axis';
import {lineVisiblePoints,lineExtentNames} from '../../shared/line-geometry';

/** Archived view only: no market subscriptions, history backfill or drawing writes. */
export default function AlertEvidenceChart({trigger}:{trigger:AlertTrigger}){
 const host=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const e=trigger.evidence;if(!host.current||!e)return;
  const chart=createChart(host.current,{autoSize:true,height:280,layout:{background:{color:'#ffffff'},textColor:'#596575',attributionLogo:true},localization:{timeFormatter:chartCrosshairTime},timeScale:{timeVisible:true,tickMarkFormatter:chartTickTime}});
  const priceFormat=chartPriceFormat(e.candles.flatMap(c=>[c.open,c.high,c.low,c.close]),e.priceScale);
  const levels=[e.ticker.price,...trigger.conditions.flatMap(c=>['above','below','cross_above','cross_below'].includes(c.condition)&&c.value!==undefined?[c.value]:[])];
  const series=chart.addSeries(CandlestickSeries,{upColor:'#159b76',downColor:'#de6266',borderVisible:false,wickUpColor:'#159b76',wickDownColor:'#de6266',priceFormat,
   autoscaleInfoProvider:(base:()=>AutoscaleInfo|null)=>{const info=base();if(!info?.priceRange)return info;return {...info,priceRange:{minValue:Math.min(info.priceRange.minValue,...levels),maxValue:Math.max(info.priceRange.maxValue,...levels)}};}});
  series.setData(e.candles.map(c=>({...c,time:c.time as UTCTimestamp})));
  series.createPriceLine({price:e.ticker.price,color:'#159b76',lineWidth:1,lineStyle:LineStyle.Dotted,axisLabelVisible:true,title:'触发报价'});
  // Quotes can arrive after the opening time of the last frozen candle.
  // Include those archived observation times without fabricating extra bars.
  const sampleTimes=trigger.conditions.flatMap(c=>[c.previousSampleTime,c.sampleTime]);
  const first=Math.min(e.candles[0].time,...sampleTimes),last=Math.max(e.candles.at(-1)!.time,...sampleTimes);
  for(const condition of trigger.conditions){
   if(['above','below','cross_above','cross_below'].includes(condition.condition)&&condition.value!==undefined)series.createPriceLine({price:condition.value,color:'#5368b8',lineWidth:1,lineStyle:LineStyle.Dashed,axisLabelVisible:true,title:describeAlert(condition)});
   if(condition.trendline){
    const line=condition.trendline;
    const data=lineVisiblePoints(line,{from:first,to:last},'infinite').map(p=>({time:p.time as UTCTimestamp,value:p.price}));
    if(data.length===2&&data.every(p=>Number.isFinite(p.value)&&p.value>0)){
     const overlay=chart.addSeries(LineSeries,{color:'#5368b8',lineWidth:2,lineStyle:LineStyle.Dashed,title:lineExtentNames[line.extent??'infinite'],lastValueVisible:false,priceLineVisible:false,priceFormat});overlay.setData(data);
    }
   }
  }
  let axis:NarrowPriceAxis={prices:[],lines:[]},frame:number|null=null;
  const refreshAxis=()=>{if(frame!==null)return;frame=requestAnimationFrame(()=>{frame=null;axis=refreshNarrowPriceAxis(series,
    chart.panes()[0]?.getHeight()??280,priceFormat,chart.priceScale('right').options().mode,false,axis);});};
  chart.timeScale().subscribeVisibleLogicalRangeChange(refreshAxis);
  const observer=new ResizeObserver(refreshAxis);observer.observe(host.current);
  host.current.addEventListener('pointermove',refreshAxis,{passive:true});host.current.addEventListener('wheel',refreshAxis,{passive:true});
  const element=host.current;
  chart.timeScale().fitContent();refreshAxis();
  return()=>{if(frame!==null)cancelAnimationFrame(frame);observer.disconnect();element.removeEventListener('pointermove',refreshAxis);
    element.removeEventListener('wheel',refreshAxis);chart.timeScale().unsubscribeVisibleLogicalRangeChange(refreshAxis);chart.remove();};
 },[trigger]);
 const e=trigger.evidence;
 return e?<figure className="alert-evidence-chart"><div ref={host} role="img" aria-label={`${e.market.exchange.toUpperCase()} ${e.market.unifiedSymbol} ${trigger.interval}触发时冻结K线，报价${formatPrice(e.ticker.price)}`}/><figcaption>触发时保存的 {e.candles.length} 根K线 · {e.market.exchange.toUpperCase()} 现货 {e.market.unifiedSymbol} · 非实时行情。虚线按保存的几何类型和有效区间显示监控副本；原始数值见下方条件及导出。</figcaption></figure>:null;
}
