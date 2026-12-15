import { coinkStorage } from './storage';
import { z } from 'zod';

export const developerScopes = ['market:read','evidence:read','analysis:run'] as const;
export const developerKeySchema = z.object({id:z.string().uuid(),name:z.string(),prefix:z.string(),scopes:z.array(z.enum(developerScopes)),createdAt:z.number(),expiresAt:z.number(),revokedAt:z.number().nullable()});
const pendingSchema = z.object({requestId:z.string().uuid(),name:z.string().trim().min(1).max(60),scopes:z.array(z.enum(developerScopes)).min(1).max(3).refine(scopes=>new Set(scopes).size===scopes.length),expiresInDays:z.number().int().min(1).max(365),createdAt:z.number().int().positive()}).strict();
export type PendingDeveloperKey = z.infer<typeof pendingSchema>;
export type DeveloperKeyRecovery = PendingDeveloperKey | {requestId:string;metadataMissing:true};
const uuid = z.string().uuid();

export function readPendingDeveloperKeys(prefix:string):DeveloperKeyRecovery[] {
  const records:DeveloperKeyRecovery[]=[];
  for (const key of coinkStorage.keys()) {
   if(!key?.startsWith(prefix))continue;
    const id=key.slice(prefix.length);if(!uuid.safeParse(id).success)continue;
    const raw=coinkStorage.getItem(key);if(raw===null)continue;
    let value:unknown;try{value=JSON.parse(raw)}catch{/* Keep its request identity reachable. */}
    const parsed=pendingSchema.safeParse(value);
    records.push(parsed.success&&parsed.data.requestId===id?parsed.data:{requestId:id,metadataMissing:true});
  }
  return records.sort((a,b)=>a.requestId.localeCompare(b.requestId));
}
export function savePendingDeveloperKey(prefix:string,input:PendingDeveloperKey){
  const value=pendingSchema.parse(input),key=prefix+value.requestId,raw=JSON.stringify(value),existing=coinkStorage.getItem(key);
  if(existing!==null&&existing!==raw)throw new Error('待核对的密钥创建请求不能更改。');
  coinkStorage.setItem(key,raw);
  if(coinkStorage.getItem(key)!==raw)throw new Error('本机未能保存恢复记录，创建请求尚未发送。');
}
export function clearPendingDeveloperKey(prefix:string,id:string){
  const key=prefix+uuid.parse(id);coinkStorage.removeItem(key);
  if(coinkStorage.getItem(key)!==null)throw new Error('本机恢复记录尚未清除，请重试。');
}
export function readDeveloperKeyCreated(value:unknown,expected:PendingDeveloperKey){
  const result=z.object({requestId:uuid,token:z.string().regex(/^ck_[A-Za-z0-9_-]{43}$/),key:developerKeySchema,replayed:z.boolean()}).parse(value);
  const key=result.key;
  if(result.requestId!==expected.requestId||key.id!==expected.requestId||key.name!==expected.name.trim()||key.revokedAt!==null
    ||key.expiresAt-key.createdAt!==expected.expiresInDays*86400||key.prefix!==result.token.slice(0,11)
    ||JSON.stringify([...key.scopes].sort())!==JSON.stringify([...expected.scopes].sort()))throw new Error('密钥创建响应与本次请求不一致，请恢复同一次请求核对。');
  return result;
}
