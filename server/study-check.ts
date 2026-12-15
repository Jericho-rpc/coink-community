import {outputIssue} from '../shared/research-output.ts';
import {blockRefs,blockText,opinionSchema,type StudyBlock,type Fact,type StudyOpinion} from '../shared/market-study.ts';
import {readStudyAnswer} from './study-verification.ts';

// Match quantities, including rounded display units (e.g. 49.6 万 vs 495729).
// Ignore timeframe names, table row numbers, clocks, indicator names and citation IDs.
function quantities(source:string){
  const text=source.normalize('NFKC').replace(/[−–]/g,'-').replace(/(?<=\d),(?=\d{3}(?!\d))/g,'')
    .replace(/\[?\bf\d+\]?|\d{1,4}:\d{2}(?::\d{2})?|\d{4}[-/]\d\d?[-/]\d\d?|\b(?:EMA|SMA|RSI|VWAP|MA)\s*\d+|\d+\s*(?:秒钟?|分钟|小时|天|周|个月|ms\b|[mhdws]\b)|^\s*\d+[.)、]\s+/gim,' ');
  return [...text.matchAll(/(?<![a-zA-Z\d.])([+-]?\d+(?:\.\d+)?)\s*(万亿|万|亿|[KMB]\b)?\s*(%|美元|美金|USDT|USDC|USD|BTC|ETH|元)?/gi)].map(m=>{
    const scale=({万:1e4,亿:1e8,万亿:1e12,K:1e3,M:1e6,B:1e9} as Record<string,number>)[m[2]?.toUpperCase()]??1;
    const decimals=m[1].split('.')[1]?.length??0;
    const unit=m[3]?.toUpperCase().replace(/美金|美元/,'USD');
    return {n:Number(m[1])*scale,unit,tolerance:.5*scale*10**-decimals,raw:m[0].trim(),signed:/^[+-]/.test(m[1])};
  });
}
function unsupported(text:string,refs:Fact[]){
  const values=refs.filter(f=>f.group!=='news').flatMap(f=>quantities(f.value+(f.members?' '+f.label:'')));
  return quantities(text).find(x=>!values.some(y=>{
    if(x.unit&&y.unit&&x.unit!==y.unit||x.unit==='%'&&y.unit!=='%')return false;
    if(x.n===0||y.n===0)return x.n===y.n;
    return Math.abs(x.n-(x.signed?y.n:Math.abs(y.n)))<=x.tolerance+1e-10;
  }));
}
export function checkedOpinion(blocks:StudyBlock[]):StudyOpinion|undefined{
  if(!blocks.length)return;
  const p=opinionSchema.safeParse({blocks,refs:blockRefs(blocks),explanation:blockText(blocks),counter:null,watch:null});
  return p.success?p.data:undefined;
}
export function checkBlocks(reply:Record<string,unknown>,visible:Map<string,Fact>,zh:boolean){
  const errors:string[]=[],kept:StudyBlock[]=[];
  const raw=Array.isArray(reply.blocks)?reply.blocks:[reply];
  const fail=(n:number,cn:string,en:string)=>errors.push(zh?`第 ${n} 块：${cn}`:`Block ${n}: ${en}`);
  if(!raw.length||raw.length>128)return {errors:[zh?'回答格式无效':'Invalid answer format'],kept};
  for(const [i,part] of raw.entries()){
    if(!part||typeof part!=='object'||Array.isArray(part)||['text','answer','explanation'].some(key=>part[key]!=null&&typeof part[key]!=='string')){
      fail(i+1,'正文必须是文本','Expected a text field');continue;
    }
    const b=readStudyAnswer({blocks:[part]},visible)?.blocks?.[0];
    if(!b||b.unresolved||Array.isArray(part?.refs)&&part.refs.some((r:unknown)=>typeof r!=='string'||!b.refs.includes(r))){
      fail(i+1,'编号不可用，请只引用已查事实','Use only returned references');continue;
    }
    const refs=b.refs.map(id=>visible.get(id)!);
    if(b.text&&outputIssue(b.text)){fail(i+1,'格式错误或含收益承诺','Invalid format or return guarantee');continue;}
    if(b.compareFlow){fail(i+1,'成交方向与引用不符','Flow direction conflicts with evidence');continue;}
    const inline=[...b.text.matchAll(/\[(f\d+)\]/g)];
    if(inline.some(m=>!b.refs.includes(m[1]))){fail(i+1,'正文编号与 refs 不一致','Inline citation does not match refs');continue;}
    const missing=unsupported(b.text,refs);
    if(missing){fail(i+1,`数值 ${missing.raw.slice(0,36)} 无对应引用，请改用数据卡或原值`,`Unverified number ${missing.raw.slice(0,36)}; cite a matching value or use a data block`);continue;}
    if(!refs.length&&/净买入|净卖出|买盘占优|卖盘占优|\bnet (?:buy|sell)/i.test(b.text)&&!/[?？]/.test(b.text)){
      fail(i+1,'成交判断缺少引用','Missing trade reference');continue;
    }
    kept.push(b);
  }
  if(!errors.length&&!kept.some(b=>b.refs.length)&&!kept.every(b=>/[?？]\s*$/.test(b.text))){
    fail(1,'请关联使用的事实编号','Attach evidence IDs for market claims');kept.length=0;
  }
  return {errors,kept};
}
