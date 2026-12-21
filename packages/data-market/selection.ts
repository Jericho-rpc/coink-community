import { z } from 'zod';
import type {Coverage} from './coverage.ts';

export type Reading = { owner:string; path:string; expires:number; data:string; coverage:Coverage;
  question?:string; sources?:string[] };
export const choice = z.object({
  id:z.string().uuid(),compare:z.string().uuid().optional(),question:z.string().trim().max(700).optional(),
  from:z.number().int().min(1).optional(),to:z.number().int().min(1).optional(),
  fields:z.array(z.string().min(1).max(64)).nonempty().max(40).optional(),
}).strict();

type Input = z.infer<typeof choice>;
// Only project the server-owned sample. Never use client-provided values or prolong its lifetime.
export function selectReading(input:Input, lookup:(id:string)=>Reading|undefined) {
  const a=lookup(input.id);
  if(!a || a.sources || input.compare===input.id)return;
  const subset=input.from!=null||input.to!=null||input.fields!=null;
  const sources=[input.id];
  let {data,coverage,expires}=a;
  if(input.compare){
    const b=lookup(input.compare);
    if(subset||!b||b.sources||a.owner!==b.owner)return;
    sources.push(input.compare);
    expires=Math.min(expires,b.expires);
    data=JSON.stringify([a,b].map(v=>({route:v.path,sample:JSON.parse(v.data),coverage:v.coverage})));
    coverage={rows:a.coverage.rows+b.coverage.rows,fields:[...new Set([...a.coverage.fields,...b.coverage.fields])],
      fromMs:null,toMs:null,timedRows:0,truncated:a.coverage.truncated||b.coverage.truncated,
      omitted:a.coverage.omitted||b.coverage.omitted,windowComplete:'unknown'};
  } else if(subset){
    const rows:Record<string,number>[]=JSON.parse(data);
    const from=input.from??1,to=input.to??rows.length,fields=input.fields??coverage.fields;
    if(from>to||to>rows.length||fields.some(k=>!coverage.fields.includes(k)))return;
    const selected=rows.slice(from-1,to).map(row=>Object.fromEntries(Object.entries(row).filter(([k])=>fields.includes(k))));
    if(selected.some(row=>Object.keys(row).length===0))return;
    data=JSON.stringify(selected);
    coverage={...coverage,rows:selected.length,fields:[...new Set(selected.flatMap(row=>Object.keys(row)))],
      omitted:true,timedRows:0,fromMs:null,toMs:null};
  }
  return {owner:a.owner,path:a.path,expires,data,coverage,sources,question:input.question};
}
