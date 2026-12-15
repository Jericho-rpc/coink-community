import type {Fact} from '../../shared/market-study';

function ink(text:string,tone:Fact['tone']|'risk'){
  return tone==='flat'||tone==='unknown'?text:<span className={'sd-ink sd-'+tone}>{text}</span>;
}

// Use the fact's unit/metric, never a word in the answer. Slice the original
// reading so source precision, separators and coverage remain intact.
export function StudyValue({fact:f,compact=false}:{fact:Fact;compact?:boolean}){
  const metric=f.metric?.replace(/^history:/,'')??'';
  if(f.coverage==='missing')return ink(f.value,'risk');
  const value=compact&&metric==='oi'?f.value.replace(/(-?\d+\.\d{4,})%$/,(full,n)=>
    Math.abs(Number(n))>=0.001?`${Number(Number(n).toFixed(3))}%`:full):f.value;
  const pair=metric.startsWith('delta:')||metric==='large:sample'||metric.startsWith('detail:')||metric==='obi'||metric==='footprint';
  if(pair){
    const match=/([\d.,]+) \/ ([\d.,]+)/.exec(value);
    if(match){
      const prefix=value.slice(0,match.index),rest=value.slice(match.index+match[0].length);
      const delta=/Δ [+-]?[\d.,]+/.exec(rest);
      return <>{metric==='obi'&&prefix.endsWith(' · ')?<>{ink(prefix.slice(0,-3),f.tone)} · </>:prefix}{ink(match[1],'up')} / {ink(match[2],'down')}
        {delta?<>{rest.slice(0,delta.index)}{ink(delta[0],f.tone)}{rest.slice(delta.index+delta[0].length)}</>:rest}</>;
    }
  }
  const arrow=value.indexOf(' → ');
  if(arrow>=0){
    const change=['oi','pace','speed','cvd-rate'].includes(metric)?f.change:undefined;
    const tone=change==null?f.tone:change>0?'up':change<0?'down':'flat';
    const suffix=value.indexOf(' · ',arrow);
    const end=suffix<0?value.length:suffix;
    const diff=/^ · (Δ [^·]+|[+-]?[\d.,]+%)/.exec(value.slice(end));
    return <>{value.slice(0,arrow+3)}{ink(value.slice(arrow+3,end),tone)}
      {diff?<> · {ink(diff[1],tone)}{value.slice(end+diff[0].length)}</>:value.slice(end)}</>;
  }
  if(!metric||metric.startsWith('prior:'))return value;
  const boundary=value.search(/ · | \/ | @ /);
  if(metric.startsWith('liq:'))return ink(value,f.tone);
  if(boundary<0)return ink(value,f.tone);
  return <>{ink(value.slice(0,boundary),f.tone)}{value.slice(boundary)}</>;
}
