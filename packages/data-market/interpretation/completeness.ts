import {isRow,readResult} from '../result-reader.ts';
import {compatible,describeField,normalized} from './registry.ts';
import type {EndpointInterpretationRule,MarketReport} from './types.ts';

type Node = {path:string[];value:unknown};
// Walk exactly the groups reachable from the reader, including off-page records.
// Compare each cell to its original, independently of whether we know its meaning.
export function inspectReport(data:unknown, rule?:EndpointInterpretationRule):MarketReport {
  const present=new Set<string>(), changed=new Set<string>(), unknown=new Set<string>();
  const completeness={fields:0,elements:0,leaves:0,accessible:true};
  const stack:Node[]=[{path:[],value:data}];
  function account(path:string[],value:unknown){
    if(isRow(value))completeness.fields+=Object.keys(value).length;
    else if(Array.isArray(value))completeness.elements+=value.length;
    else completeness.leaves++;
    const key=normalized(path);
    if(!key)return;
    const field=rule && Object.hasOwn(rule.fields,key)?rule.fields[key]:undefined;
    if(!compatible(field,value)||field?.enum && value!=null && !field.enum.some(v=>String(v)===String(value)))changed.add(key);
    if(!present.has(key) && !describeField(rule,path,value,'zh').verified)unknown.add(key);
    present.add(key);
  }
  function cell(path:string[],value:unknown){
    if(isRow(value)||Array.isArray(value))stack.push({path,value});else account(path,value);
  }
  while(stack.length){
    const node=stack.pop()!;
    const report=readResult(node.value,rule?.id,node.path);
    account(node.path,node.value);
    for(const child of report.groups)account(child.path,child.value);
    report.metadata.forEach(([,v],i)=>cell(report.metadataPaths[i],v));
    const payload=report.data;
    if(!isRow(payload)&&!Array.isArray(payload))continue;
    const records=Array.isArray(payload);
    if(records && payload.length!==report.rows.length)completeness.accessible=false;
    const visible=new Set(report.keys);
    report.rows.forEach((row,i)=>{
      const source=records?payload[i]:payload;
      if(records)account([...report.path,String(i)],source);
      if(!isRow(source)&&!Array.isArray(source)){
        if(row.value!==source || !visible.has('value'))completeness.accessible=false;
        return;
      }
      if(Object.keys(source).length!==Object.keys(row).length)completeness.accessible=false;
      for(const [key,value] of Object.entries(row)){
        const path=report.fieldPath(i,key);
        const actual=Array.isArray(source)?source[Number(path.at(-1))]:source[key];
        if(!visible.has(key)||!Object.is(actual,value))completeness.accessible=false;
        cell(path,value);
      }
    });
  }
  const absent=Object.keys(rule?.fields??{}).filter(k=>rule!.fields[k].required && !present.has(k) &&
    (!k.includes('.') || present.has(k.slice(0,k.lastIndexOf('.')))));
  return {data,completeness,coverage:{defined:[...present].filter(k=>!unknown.has(k)&&!changed.has(k)).length,
    unknown:[...unknown],absent,changed:[...changed]}};
}
