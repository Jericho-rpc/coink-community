import {z} from 'zod';
import type {Tool,ToolContext} from '../../third-party/tradingagents/v103/tools/tool.ts';
import {ToolRefusalError,refable as upstreamRef} from '../../third-party/tradingagents/v103/tools/tool.ts';
import {indicatorsOf,INDICATOR_NAMES} from '../../third-party/tradingagents/v103/compute/indicators.ts';
import {questionWindow} from '../../shared/study-window.ts';
import {validTimeZone} from '../../shared/market-time.ts';
export const skills={
 'market-brief':'根据问题选用最新成交、行情和市场广度。标清时间、市场和未覆盖部分，勿把主图当成整个市场。',
 'trend-analysis':'辨别结构与动量的周期差异。尚未收盘的价格不代表突破确认，同源指标不是独立投票。',
 'event-investigation':'核对时区与基准窗口，比较现货、合约、强平、盘口与消息先后。事后公开的消息不能作为前置原因。',
 'order-flow':'区分主动买卖额、总量、速度与价格响应。大额成交不能证明同一人或开平仓，吸收仅表示候选。',
 'liquidity-analysis':'在相同价区和精度比较深度与挂单持续时间。聚合均值不是逐笔撤挂，挂单减少不一定是成交。',
 derivatives:'区分持仓量与成交，费率须注明结算周期及已结算或预测，多空比注明账户或仓位口径。',
 'liquidation-analysis':'区分 Hyperliquid 潜在价位和已发生强平，累计半径不能相加。标明采样与公开延迟。',
 'cross-market':'同币种同时间比较，区分现货、合约、报价币与成交单位，误差或缺口大于时间差时不能确定领先。',
 'technical-analysis':'依据已有结构和确认时间，区分候选与已确认。只有用户明确要求才写入图形。',
 'news-investigation':'对照事件和首次公开时间，合并转载，区分事实、传闻和事后评论，无法核对时不要归因。',
 'thesis-review':'检查核心假设，寻找最强相反解释及可观测失效信号。用户质疑不是新证据。',
 'research-review':'先区分旧快照和新增资料。用同口径对照，说明什么改变了；后续表现不能倒推原始判断一定正确。'
};
export const refuse=(msg:string):never=>{throw new ToolRefusalError(msg)};
export type Register=<S extends z.ZodRawShape>(name:string,description:string,shape:S,fn:(a:z.infer<z.ZodObject<S>>,c:ToolContext)=>unknown,kind?:'data'|'compute'|'control',serial?:boolean)=>void;
// Registry dereferences compute inputs before Zod validation. Reject unresolved objects here.
function refable<T extends z.ZodType>(schema:T){return upstreamRef(schema).transform(v=>schema.parse(v))}
const scalar=refable(z.number().finite());
const array=refable(z.array(z.number().finite()).min(1).max(10000));
const avg=(v:number[])=>v.reduce((a,b)=>a+b,0)/v.length;
function corr(a:number[],b:number[]){
 if(a.length!==b.length||a.length<3)return refuse('Require aligned series with at least 3 points');
 const x=avg(a),y=avg(b);let xy=0,xx=0,yy=0;
 a.forEach((v,i)=>{xy+=(v-x)*(b[i]-y);xx+=(v-x)**2;yy+=(b[i]-y)**2});
 return xx*yy?xy/Math.sqrt(xx*yy):null;
}
export function computeTools(add:Register,at:number,zone:string){
 add('use_skill','Optional research guide; not mandatory',{name:z.enum(Object.keys(skills) as [keyof typeof skills,...(keyof typeof skills)[]])},({name})=>skills[name],'control');
 add('resolve_time','Resolve clock time (YYYY-MM-DD HH:mm or HH:mm-HH:mm) or minutes ago to UTC ms',{time:z.string().optional(),minutesAgo:z.number().int().nonnegative().optional(),zone:z.string().optional()},a=>{
   const tz=a.zone??zone;if(!validTimeZone(tz))return refuse('Unknown IANA zone');
   const range=a.minutesAgo!=null?{from:at-a.minutesAgo*60000,to:at}:questionWindow(a.time??'',at,tz);
   return range?{...range,zone:tz}:refuse('Ambiguous or unavailable time');
 },'compute');
 add('get_evidence','Read data or a slice by {ref:"e1",path:"candles[-5:]"}',{value:z.unknown()},a=>({value:a.value}),'compute');
 add('calc','Arithmetic, division by zero unavailable',{op:z.enum(['+','-','*','/','^']),a:scalar,b:scalar},({a,b,op})=>{
   const value={'+':a+b,'-':a-b,'*':a*b,'/':a/b,'^':a**b}[op];return Number.isFinite(value)?{value}:refuse('Not finite');
 },'compute');
 add('compare','Change of two comparable values in the specified unit',{before:scalar,after:scalar,unit:z.string()},({before,after,unit})=>({before,after,unit,delta:after-before,percent:before?(after-before)/Math.abs(before)*100:null}),'compute');
 add('percentile','Empirical percentile (<=), mean and population z-score',{values:array,value:scalar},({values,value})=>{
   const mean=avg(values),sd=Math.sqrt(avg(values.map(v=>(v-mean)**2)));return {n:values.length,mean,percentile:100*values.filter(v=>v<=value).length/values.length,z:sd?(value-mean)/sd:null};
 },'compute');
 add('aggregate','Sum/mean/min/max; group by aligned window, price, venue or tier labels',{values:array,groups:refable(z.array(z.union([z.string(),z.number()])).max(10000)).optional()},({values,groups})=>{
   if(groups&&groups.length!==values.length)return refuse('Group count mismatch');const bins=new Map<string|number,number[]>();values.forEach((v,i)=>{const key=groups?.[i]??'all';if(!bins.has(key))bins.set(key,[]);bins.get(key)!.push(v)});
   return {rows:[...bins].map(([group,v])=>({group,n:v.length,sum:v.reduce((x,y)=>x+y,0),mean:avg(v),min:Math.min(...v),max:Math.max(...v)}))};
 },'compute');
 add('returns_risk','Ordered positive closes: return, drawdown and per-bar volatility (%)',{closes:array},({closes})=>{
   if(closes.length<2||closes.some(v=>v<=0))return refuse('Need at least two positive prices');let high=0,drawdown=0;
   for(const v of closes){high=Math.max(high,v);drawdown=Math.min(drawdown,v/high-1)}const r=closes.slice(1).map((v,i)=>v/closes[i]-1),m=avg(r);
   return {returnPct:(closes.at(-1)!/closes[0]-1)*100,drawdownPct:drawdown*100,volatilityPct:Math.sqrt(avg(r.map(v=>(v-m)**2)))*100};
 },'compute');
 add('correlation','Pearson r on aligned observations',{a:array,b:array},({a,b})=>({r:corr(a,b),n:a.length}),'compute');
 add('lead_lag','Cross-correlation on aligned changes. Positive lag means a leads b, not causality.',{a:array,b:array,maxLag:z.number().int().min(1).max(60)},({a,b,maxLag})=>{
   if(a.length!==b.length||a.length<maxLag+5)return refuse('Insufficient aligned data');const results=[];
   for(let lag=-maxLag;lag<=maxLag;lag++){const n=a.length-Math.abs(lag),i=Math.max(0,-lag),j=Math.max(0,lag);results.push({lag,n,r:corr(a.slice(i,i+n),b.slice(j,j+n))})}return {results};
 },'compute');
 add('indicators','Closed OHLCV tuples [ms,O,H,L,C,V], prefer {ref:"e1",path:"candles"}; EMA20, RSI14, MACD, ATR, ADX, VWAP etc.',{candles:refable(z.array(z.tuple([z.number(),z.number(),z.number(),z.number(),z.number(),z.number()])).min(2).max(10000)),indicators:z.array(z.string().max(24)).min(1).max(12)},({candles,indicators})=>{
   const dx=candles[1][0]-candles[0][0];if(dx<=0||candles.some((r,i)=>i&&r[0]-candles[i-1][0]!==dx))return refuse('Gaps or uneven spacing; select a continuous range');
   const asks=indicators.map(v=>v.toLowerCase()).filter(v=>v!=='vwap').map(v=>{const m=v.match(/^([a-z]+)(\d+)?$/),name=INDICATOR_NAMES.find(k=>k===m?.[1]);if(!name||m?.[2]&&(+m[2]<2||+m[2]>500))return refuse('Invalid indicator or period');return {name,periods:m?.[2]?[+m[2]]:undefined}});
   const bars={dates:candles.map(r=>new Date(r[0]).toISOString()),highs:candles.map(r=>r[2]),lows:candles.map(r=>r[3]),closes:candles.map(r=>r[4])};
   const volume=candles.reduce((a,r)=>a+r[5],0);return {results:indicatorsOf(bars,asks,0).results,windowVWAP:volume?candles.reduce((a,r)=>a+r[5]*(r[2]+r[3]+r[4])/3,0)/volume:null,through:bars.dates.at(-1)};
 },'compute');
}
