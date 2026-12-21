import {z} from 'zod';
import {studyPreferences,studyRequest,steps,type StudyFocus} from './market-study.ts';
import {validTimeZone} from './market-time.ts';
const time=z.number().int().positive().max(8640000000000000);
const windowSchema=z.object({from:time,to:time}).strict().refine(w=>w.from<w.to);
export const agentInput=z.object({
  resume:z.string().uuid().optional(),version:z.literal(4),language:z.enum(['zh','en']),zone:z.string().max(80).refine(validTimeZone),
  market:z.string().max(96),tf:z.enum(Object.keys(steps) as [string,...string[]]),observed:time.optional(),
  range:windowSchema.optional(),chart:studyRequest.shape.chartRef,selectedMethod:z.boolean(),
  reuse:z.string().uuid().optional(),compare:z.string().uuid().optional(),receipt:z.string().uuid().optional(),
  preferences:studyPreferences,freeOnly:z.boolean(),instructions:z.string().max(4000).optional(),
}).strict();
export type AgentInput=z.infer<typeof agentInput>;
export const agentChallenge=z.object({id:z.string().uuid(),request:z.string().uuid(),market:z.string().max(96),tf:z.string().max(5),observed:time,range:windowSchema.optional()}).strict();
export type AgentChallenge=z.infer<typeof agentChallenge>;
export const agentRecord=z.object({version:z.literal(4),requestId:z.string().uuid(),sessionId:z.string().uuid(),symbol:z.string(),interval:z.string(),model:z.string(),at:time,external:z.boolean().optional(),market:z.string().optional(),cutoff:time.optional(),reuse:z.string().uuid().optional(),
 verification:z.enum(['none','quote-matched','unverified']).optional(),
 stopReason:z.string().optional(),status:z.enum(['completed','capped','partial']),calls:z.number().int().nonnegative(),duration:z.number().nonnegative(),firstMs:z.number().optional(),
 input:z.number().nullable(),output:z.number().nullable(),cost:z.number().optional(),flashCeiling:z.number().optional(),warnings:z.array(z.string()),
 publicSummary:z.string().optional(),tools:z.array(z.object({result:z.string().optional(),source:z.string().optional(),at:z.number().optional(),reused:z.boolean().optional(),name:z.string(),state:z.string(),ms:z.number(),step:z.number(),params:z.string().optional()})),
 evidence:z.array(z.object({id:z.string().regex(/^e\d+$/),name:z.string(),source:z.string(),data:z.string(),at:time,inputs:z.array(z.string()),focus:z.object({market:z.string(),interval:z.string(),from:time,to:time,price:z.number().optional()}).optional()})),
 notes:z.array(z.object({type:z.enum(['note','observation']),text:z.string().max(1200)})),
 offer:z.object({path:z.string(),purpose:z.string(),expires:time,params:z.record(z.string(),z.string())}).optional(),
 focus:z.object({market:z.string(),interval:z.string(),from:time,to:time,price:z.number().optional()}).optional()
});
export type AgentRecord=z.infer<typeof agentRecord>;
