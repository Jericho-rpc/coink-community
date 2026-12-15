import { z } from 'zod';
import { attachmentSchema } from '../shared/attachment';
import { MARKET_INTERVALS } from '../shared/market-intervals';
import { memoryRequestOptionsSchema, readMemoryRequestOptions } from '../shared/memory-scope';
export const EXPIRING_ACCOUNT='coink:account-expiring';
const schema=z.object({schema:z.literal(1),owner:z.string().uuid(),savedAt:z.number().int().positive(),symbol:z.string().regex(/^[A-Z0-9]{2,30}$/),interval:z.enum(MARKET_INTERVALS),sessionId:z.string().uuid().nullable(),method:z.string().min(1).max(80),content:z.string().max(20000),requestText:z.string().max(2000),attachment:attachmentSchema.nullable(),attachmentOmitted:z.boolean(),memoryOptions:memoryRequestOptionsSchema.refine(value=>Boolean(readMemoryRequestOptions(value))).optional()}).strict();
export type ExpiredDraft=z.infer<typeof schema>;
export type ExpiringDetail={userId:string;result?:'saved'|'text-only'|'memory-only'|'empty'|'failed'};
const memory=new Map<string,ExpiredDraft>();
const key=(owner:string)=>'coink:expired-draft:v1:'+z.string().uuid().parse(owner);
export function readExpiredDraft(owner:string):ExpiredDraft|null {
 const name=key(owner);if(memory.has(owner))return memory.get(owner)!;
 const raw=window.sessionStorage.getItem(name);if(!raw)return null;
 const parsed=schema.safeParse(JSON.parse(raw));
 if(!parsed.success||parsed.data.owner!==owner)throw new Error('本人草稿格式待核对，未自动载入。');
 return parsed.data;
}
export function saveExpiredDraft(value:Omit<ExpiredDraft,'interval'>&{interval:string}):'saved'|'text-only'|'memory-only' {
 const parsed=schema.parse(value),name=key(parsed.owner);
 try{window.sessionStorage.setItem(name,JSON.stringify(parsed));memory.delete(parsed.owner);return 'saved'}catch{
  if(parsed.attachment)try{window.sessionStorage.setItem(name,JSON.stringify({...parsed,attachment:null,attachmentOmitted:true}));memory.delete(parsed.owner);return 'text-only'}catch{/* Retain the complete draft in this page's account-bound memory. */}
  memory.set(parsed.owner,parsed);return 'memory-only';
 }
}
export function clearExpiredDraft(owner:string){window.sessionStorage.removeItem(key(owner));memory.delete(owner)}
export function preserveExpiringDraft(userId:string){const detail:ExpiringDetail={userId};window.dispatchEvent(new CustomEvent(EXPIRING_ACCOUNT,{detail}));return detail.result??'empty'}
