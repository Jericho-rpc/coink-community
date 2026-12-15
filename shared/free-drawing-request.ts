import {readExplicitChartPrices} from './chart-price.ts';
import {requestedLineExtent} from './line-request.ts';
import type {LineExtent} from './line-geometry.ts';
import type {ChartPoint,AiDrawing} from './chart.ts';

const quotes=/“[^”]*”|「[^」]*」|"[^"\n]*"|`[^`\n]*`/g;
export const stripDrawingQuotes=(text:string)=>text.replace(quotes,match=>' '.repeat(match.length));
export function protectDrawingQuotes(text:string){
  let prefix='\uE000DRAWING_QUOTE_';while(text.includes(prefix))prefix+='_';
  const values:string[]=[];
  const masked=text.replace(quotes,value=>{values.push(value);return prefix+(values.length-1)+'\uE001'});
  return {masked,restore:(part:string)=>values.reduce((s,value,i)=>s.replaceAll(prefix+i+'\uE001',value),part)};
}
export class FreeDrawingRequestError extends Error { readonly code='drawing_request_invalid'; }
export type FreeDrawingRequest={type:AiDrawing['type'];points?:ChartPoint[];pivot?:'high'|'low';label:string;lineExtent?:LineExtent};
const fail=(message:string):never=>{throw new FreeDrawingRequestError(message+' 未创建替代图形。')};
const names={horizontal:'用户指定水平线',trend:'用户指定几何线',rectangle:'用户指定矩形',arrow:'用户指定箭头',text:'用户指定文字',path:'用户指定路径'};

/** Only explicit auxiliary geometry. Computed school structures keep their own selectors. */
export function readFreeDrawingRequest(message:string,method='',latestTime?:number):FreeDrawingRequest|undefined {
  const protectedText=protectDrawingQuotes(message);
  const positive=protectedText.masked.split(/，|,(?!\d)|。|；|;|\n/).filter(part=>!/(?:不要|不用|无需|禁止|别|请勿|\b(?:do\s+not|don['’]t|without)\b)/i.test(part)).map(protectedText.restore).join('，');
  const text=stripDrawingQuotes(positive);
  if(!/画|绘|标注|标出|写|添加|连接|\b(?:draw|plot|mark|annotate|write|add|connect)\b/i.test(text))return;
  const prices=readExplicitChartPrices(text),extent=requestedLineExtent(text,method);
  const hasCoordinates=prices.prices.length>0||/(?:UTC|时间戳|timestamp)|(?:价格|价位|\bprice\b)/i.test(text);
  const structural=/FVG|订单块|order[ -]?block|中枢|江恩|矩形(?:整理|形态)|rectangle\s+pattern|离开.*回(?:试|测)|走势(?:类型)?路径/i.test(text);
  const kinds:AiDrawing['type'][]=[];
  if(/水平线|\bhorizontal(?:\s+line)?\b/i.test(text))kinds.push('horizontal');
  const horizontal=/水平线|\bhorizontal(?:\s+line)?\b/i.test(text);
  const pivot=/最近|最后|\b(?:latest|last)\b/i.test(text)&&/两个|两|2|\btwo\b/i.test(text)
    ? /低点|\blows?\b/i.test(text)?'low':/高点|\bhighs?\b/i.test(text)?'high':undefined:undefined;
  if((extent&&!horizontal)||/趋势线|\btrend\s*line\b/i.test(text)||pivot&&!structural&&method!=='缠论')kinds.push('trend');
  if(/矩形|\brectangle\b/i.test(text)&&(!structural||hasCoordinates))kinds.push('rectangle');
  if(/箭头|\barrow\b/i.test(text))kinds.push('arrow');
  if(/路径|折线|\b(?:path|polyline)\b/i.test(text)&&(!structural||hasCoordinates))kinds.push('path');
  // A quoted label on another shape is decoration, not a second shape request.
  if(!kinds.length&&/文字|文本|\btext\b/i.test(text))kinds.push('text');
  // Legacy "在价格100画线" explicitly requests a fixed level.
  if(!kinds.length&&prices.prices.length&&!structural&&/画线|画(?:出)?(?:指定)?价位线|(?:画|绘制|标出|标注)\s*(?:价格|价位)|(?:价格|价位|在).{0,25}画(?:一条)?线|\b(?:draw|plot)\s+(?:a\s+)?line\b/i.test(text)&&!/趋势线|射线|线段/i.test(text))kinds.push('horizontal');
  if(!kinds.length)return;
  if(new Set(kinds).size!==1)fail('同一绘图步骤包含多种图形，请分成“画矩形…；再画箭头…”并分别给出锚点。');
  const type=kinds[0];if(prices.issue)fail(prices.issue);
  const labelMatch=positive.match(/(?:文字|文本|标签|\btext\b|\blabel\b)\s*(?:原文|内容|为|是|[:：=])?\s*(?:“([^”]*)”|「([^」]*)」|"([^"\n]*)"|`([^`\n]*)`)/i);
  const label=labelMatch?.slice(1).find(value=>value!==undefined)??names[type];
  if(type==='text'&&!labelMatch)fail('文字标注需用引号明确给出原文，例如“文字「等待确认」”。');
  if(!label.trim()||label.length>120)fail('图形文字须为1–120个字符，不能只有空白。');
  const tokens=[...text.matchAll(/(?:UTC\s*(?:时间|time)?|时间戳|timestamp)\s*[:：=]?\s*([^\s，,;；]+)/gi)];
  const points:ChartPoint[]=[];
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i],value=token[1],time=Number(value);
    const following=prices.prices.filter(p=>p.start>=token.index!+token[0].length&&p.start<(tokens[i+1]?.index??text.length));
    if(!/^\d+$/.test(value)||!Number.isSafeInteger(time)||time<=0||time>1e11||following.length!==1)fail('每个锚点须给出完整的UTC秒时间戳及紧随其后的一个正价位。');
    points.push({time,price:following[0].value});
  }
  if(tokens.length&&prices.prices.length!==tokens.length)fail('时间与价位未一一对应，请为每个UTC时间只填写一个价位。');
  const lineExtent=type==='trend'?extent??'segment':type==='horizontal'?'infinite':undefined;
  if(type==='trend'&&!points.length&&pivot)return {type,pivot,label,lineExtent};
  if(type==='horizontal'&&!tokens.length){if(!prices.prices.length)fail('水平线需要明确的正价位。');const time=latestTime??fail('无法定位本次快照的时间锚点。');for(const p of prices.prices)points.push({time,price:p.value});}
  if(type==='text'&&!tokens.length&&/最新K线|当前K线|快照末根|\b(?:latest|last|current)\s+candle\b/i.test(text)&&prices.prices.length===1&&latestTime!==undefined)points.push({time:latestTime,price:prices.prices[0].value});
  const required=type==='text'?1:type==='path'?null:type==='horizontal'?null:2;
  if(required!==null&&points.length!==required||type==='path'&&(points.length<2||points.length>64)||type==='horizontal'&&!points.length)fail(type==='text'?'文字需要一个明确的UTC时间和价位；也可明确指定“最新K线”。':type==='path'?'路径需要按行进顺序给出2–64组UTC时间与价位。':'该图形需要两个明确的UTC时间及各自价位，或明确请求连接最近两个确认拐点。');
  if((type==='trend'||type==='arrow'||type==='rectangle')&&points[0].time===points[1].time)fail('两个端点时间不能相同。');
  if(type==='rectangle'&&points[0].price===points[1].price)fail('矩形的两个边界价位不能相同。');
  // Arrow direction and path traversal deliberately preserve the supplied order.
  return {type,points,label,...(lineExtent?{lineExtent}:{})};
}
