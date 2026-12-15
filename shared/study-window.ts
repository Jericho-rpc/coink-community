import type {StudyActivity,StudyWindow} from './market-study.ts';
import type {FlowSeriesFrame} from '../third-party/liquidity-mapper-fast/src/shared/flow.ts';
import type {CoverageInstrument} from '../third-party/liquidity-mapper-fast/src/shared/coverage.ts';

// Prices use exchange timestamps; the recorder advances on the device clock.
// Move the whole live window, never the trades or manually selected event times.
export function lastRecordedMinute(observed:number,received:number|undefined,through?:number):StudyWindow {
  const bound=Math.min(observed,received??observed);
  const end=through!=null&&through>=bound-2000?Math.min(observed,through):bound;
  const to=Math.floor(end/1000)*1000;
  return {from:to-60000,to};
}

/** Resolve in the chart's IANA timezone. Reject nonexistent or ambiguous clock times. */
export function questionWindow(text:string,now:number,zone:string):StudyWindow|undefined {
  const m=text.match(/(?:(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?\s*)?(\d{1,2})[:：](\d\d)(?:\s*(?:至|到|[-–~])\s*(\d{1,2})[:：](\d\d))?/);
  if(!m)return;
  const local=(at:number)=>{
    const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',hourCycle:'h23'}).formatToParts(at);
    const v=(k:string)=>Number(parts.find(x=>x.type===k)?.value);
    return Date.UTC(v('year'),v('month')-1,v('day'),v('hour'),v('minute'));
  };
  const day=m[1]?Date.UTC(+m[1],+m[2]-1,+m[3]):Math.floor(local(now)/86400000)*86400000-(/昨天|yesterday/i.test(text)?86400000:0);
  if(m[1]&&(new Date(day).getUTCDate()!==+m[3]||new Date(day).getUTCMonth()!==+m[2]-1))throw Error('日期无效 / Invalid date');
  const clock=(h:string,mm:string,nextDay=false)=>{
    if(+h>23||+mm>59)throw Error('时间无效 / Invalid time');
    const want=day+(nextDay?86400000:0)+(+h*60+ +mm)*60000;
    const possible=new Set([-86400000,0,86400000].map(delta=>want+(want+delta-local(want+delta))).filter(t=>local(t)===want));
    if(possible.size!==1)throw Error('请在图表中选取时段 / Select the window on the chart');
    return [...possible][0];
  };
  const from=clock(m[4],m[5]),to=m[6]?clock(m[6],m[7],+m[6]*60+ +m[7]<+m[4]*60+ +m[5]):from+60000;
  const until=Math.min(to,Math.floor(now/1000)*1000);
  if(until<=from)throw Error('请核对图表时间与日期 / Check chart date and time');
  return {from,to:until};
}

// FlowFrame is padded to minute boundaries. Padded zeroes are not observations.
export function bucketFlow(frame:FlowSeriesFrame|undefined,coverage:CoverageInstrument|undefined,window:StudyWindow,binMs?:number) {
  const bins:StudyActivity['bins']=[];
  let firstMove:StudyActivity['firstMove'],moveBase:StudyActivity['moveBase'];
  if(!frame)return {bins,firstMove,moveBase};
  const {from,to}=window,step=binMs??Math.max(10000,Math.ceil((to-from)/60000)*1000);
  for(let start=from;start<to;start+=step){
    const end=Math.min(to,start+step);let buy=0,sell=0,covered=0;
    for(let t=Math.max(frame.t0,Math.ceil(start/1000)*1000);t+1000<=Math.min(end,frame.t0+frame.buy.length*1000);t+=1000){
      const i=(t-frame.t0)/1000,b=frame.buy[i],s=frame.sell[i];
      if(!Number.isFinite(b+s)||b<0||s<0)continue;
      if(coverage?.spans.some(([a,z])=>a<=t&&z>=t+1000))covered+=1000;
      buy+=b;sell+=s;
      const px=frame.px?.[i];if(px&&px>0&&b+s>0){moveBase??=[t,px];if(!firstMove&&Math.abs(px/moveBase[1]-1)>=0.001)firstMove=[t,px];}
    }
    if(covered||buy+sell)bins.push({from:start,to:end,buy,sell,covered,recovered:!!coverage?.recovered.some(([a,z])=>a<end&&z>start)});
  }
  return {bins,firstMove,moveBase:firstMove?moveBase:undefined};
}
