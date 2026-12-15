import {z} from 'zod';
import {levelKinds,tapeKinds} from './study-archive.ts';
export const metrics=['bands','prints','forced','sizes','whale','footprint','absorption','absorptionProfile','iceberg','book','heat','oiProfile','funding','ratio','recover','candles','coverage','oi'] as const;
const stamp=z.number().int().positive().max(8640000000000000),num=z.number().finite().min(-1e24).max(1e24);
export const selection={metric:z.enum(metrics).optional(),from:stamp.optional(),to:stamp.optional(),low:num.positive().optional(),high:num.positive().optional(),radius:num.positive().max(100).optional(),step:num.positive().optional(),minUsd:num.nonnegative().optional(),side:z.enum(['buy','sell','long','short']).optional(),population:z.enum(['accounts','topAccounts','topPositions']).optional(),cohort:z.enum(['all','profitable','losing']).optional()};
export const taskSchema=z.object({...selection,tool:z.enum(['inspect','levels','marketHistory']),kind:z.enum([...levelKinds,...tapeKinds]).optional(),market:z.string().max(90),tf:z.string().max(4),from:stamp,to:stamp,offset:z.number().int().nonnegative(),take:z.number().int().min(1).max(40)}).strict();
export type Task=z.infer<typeof taskSchema>;
export const challenge=z.object({id:z.string().uuid(),snapshot:z.string().uuid(),base:z.string().max(20),cut:stamp,observed:stamp,task:taskSchema}).strict();
export type Challenge=z.infer<typeof challenge>;
export const rowSchema=z.object({from:stamp,to:stamp,p:num.positive().optional(),v:z.array(num).min(1).max(16),known:stamp.optional()}).strict();
export type Datum=z.infer<typeof rowSchema>;
export const pageSchema=z.object({rows:z.array(rowSchema).max(40),more:z.boolean(),total:num.int().nonnegative(),gaps:z.array(z.tuple([stamp,stamp])).max(40),
 note:z.enum(['samples','compressed','incomplete','unavailable','timeout','unrecorded','unsupported','cancelled','precision','partial']).optional(),
 stats:z.array(num).max(12).optional(),archive:z.unknown().optional()}).strict();
export type Page=z.infer<typeof pageSchema>;
export const blank=(note:Page['note']='unavailable'):Page=>({rows:[],more:false,total:0,gaps:[],note});
export function summarize(values:number[]){
 const n=values.length;if(n<2)return [];
 const first=values[0],last=values[n-1],prior=values.slice(0,-1),avg=prior.reduce((a,b)=>a+b,0)/prior.length;
 const sigma=Math.sqrt(prior.reduce((a,b)=>a+(b-avg)**2,0)/prior.length);
 return [first,last,last-first,prior.filter(x=>x<=last).length/prior.length*100,...(first?[100*(last-first)/Math.abs(first)]:[]),...(first&&sigma&&n>=6?[(last-avg)/sigma]:[])];
}
