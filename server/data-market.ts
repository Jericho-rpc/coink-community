import type {Application,Request} from 'express';
import {randomUUID,createHash,randomBytes} from 'node:crypto';
import {join,dirname} from 'node:path';
import {z} from 'zod';
import {decodePaymentRequiredHeader,decodePaymentResponseHeader,encodePaymentSignatureHeader} from '@x402/core/http';
import {openDatabase,mkdirSync,type SyncDatabase} from './platform-storage.ts';
import {assertRequestAccess} from './request-access.ts';
import {chain,origin402,check402,dataUrl,reviewed402,fields402,type Route402,type Quote402} from '../shared/data-market.ts';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const address=/^0x[a-fA-F0-9]{40}$/;
const input=z.object({path:z.string().max(150),params:z.record(z.string().max(50),z.string().regex(/^[a-zA-Z0-9_.,:/-]{1,80}$/))}).strict();
const catalogItem=z.object({path:z.string().max(250),provider:z.string().max(100),method:z.string().max(12),category:z.string().max(150).default('Other'),description:z.string().max(3000).default(''),description_en:z.string().max(3000).default(''),price_usdc:z.string().max(30).default(''),allowed_params:z.array(z.string().max(64)).default([]),required_params:z.array(z.string().max(64)).default([]),configured:z.boolean().optional(),payment_scheme:z.string().optional(),pricing_mode:z.string().optional()});
const fail=(error:string)=>{throw Error(error)};
// Only bounded, public market fields can leave the result viewer for research.
function projectMarketData(raw:unknown){
 const allowed=/^(time|timestamp|date|t|open|high|low|close|volume|price|amount|value|usd|long|short|longUsd|shortUsd|longLiquidation|shortLiquidation|fundingRate|openInterest|inflow|outflow|netInflow|aum|total)$/i;
 const rows:Record<string,number>[]=[];
 function visit(data:unknown,depth:number){
   if(depth>4||rows.length>=200||!data||typeof data!=='object')return;
   if(Array.isArray(data)){for(const item of data.slice(0,200))visit(item,depth+1);return;}
   const row:Record<string,number>={};
   for(const [k,v] of Object.entries(data)){
     if(/^(data|rows|list|items|result)$/i.test(k))visit(v,depth+1);
     else if(allowed.test(k)&&(typeof v==='number'||typeof v==='string'&&/^-?\d{1,20}(?:\.\d{1,18})?$/.test(v))&&Number.isFinite(Number(v)))row[k]=Number(v);
   }
   if(Object.keys(row).some(k=>!/^(time|timestamp|date|t)$/i.test(k)))rows.push(row);
 }
 visit(raw,0);return rows.length?JSON.stringify(rows):'';
}
async function readJson(r:Response,limit=2000000){
 const reader=r.body?.getReader();if(!reader)throw Error();let text='',n=0;const decoder=new TextDecoder();
 try{for(;;){const part=await reader.read();if(part.done)break;n+=part.value.length;if(n>limit)throw new Error('size');text+=decoder.decode(part.value,{stream:true});}return JSON.parse(text+decoder.decode());}finally{await reader.cancel().catch(()=>{});}
}
async function query<T>(url:string,read:(r:Response)=>Promise<T>,proof?:string){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
   const r=await globalThis.fetch(url,{method:'GET',redirect:'manual',signal:controller.signal,headers:proof?{'PAYMENT-SIGNATURE':proof,Accept:'application/json'}:{Accept:'application/json'}});
   return await read(r);
 }finally{clearTimeout(timer)}
}
export function dataMarket(app:Application,path:string,admin:(req:Request)=>boolean,buyer:(req:Request)=>boolean=admin){
 const dbPath=join(dirname(path),'news.sqlite');
 const db=<T>(fn:(d:SyncDatabase)=>T)=>{mkdirSync(dirname(path),{recursive:true});const d=openDatabase(dbPath);try{
  d.exec(`CREATE TABLE IF NOT EXISTS coink_feedback(id TEXT PRIMARY KEY,owner TEXT,proof TEXT,body TEXT,reply TEXT,created INTEGER);
    CREATE TABLE IF NOT EXISTS coink_orders(id TEXT PRIMARY KEY, owner TEXT, fingerprint TEXT, state TEXT, amount TEXT, created INTEGER, tx TEXT, nonce TEXT UNIQUE);`);return fn(d);
 }finally{d.close();}};
 let cache:{at:number;routes:Route402[]}|undefined,pending:Promise<void>|undefined;
 const approvals=(key:string)=>new Set((process.env[key]??'').split(',').map(v=>v.trim()).filter(Boolean));
 const recipients=approvals('COINK_402_PAYEES');
 const update=async()=>{
  const raw=await query(origin402+'/api/v1/catalog',async r=>{
    if(!r.ok)throw new Error('HTTP '+r.status);
    return readJson(r,8000000);
  });
  if(!Array.isArray(raw?.routes))throw new Error('format');
  const routes:Route402[]=[];
  for(const item of raw.routes){const result=catalogItem.safeParse(item);if(!result.success)continue;
    const {payment_scheme,pricing_mode,configured,...row}=result.data;
    const fixed=raw.network===chain&&raw.asset==='USDC'&&configured===true&&row.method==='GET'&&payment_scheme==='exact'&&(!pricing_mode||pricing_mode==='fixed')&&/^\d+(\.\d{1,6})?$/.test(row.price_usdc)&&Number(row.price_usdc)>0;
    const enabled=fixed&&row.provider==='coinank'&&reviewed402.includes(row.path)&&recipients.size>0&&approvals('COINK_402_DISPLAY').has(row.path);
    routes.push({...row,fixed,enabled,save:enabled&&approvals('COINK_402_SAVE').has(row.path),ai:enabled&&approvals('COINK_402_AI').has(row.path)});
  }
  if(!routes.length)throw new Error('schema');cache={routes,at:Date.now()};
 };
 async function catalog(){if(!cache||Date.now()-cache.at>900000){pending??=update().finally(()=>pending=undefined);try{await pending;}catch(error){if(!cache)throw error;}}return cache!;}

 const feedbackLimit=new Map<string,number>();
 function submit(req:Request,res:import('express').Response,owner:string|null){
   const v=z.object({body:z.string().trim().min(3).max(3000)}).strict().parse(req.body);
   const key=hash(req.ip??'local'),now=Date.now();if((feedbackLimit.get(key)??0)>now)return void res.status(429).json({error:'请稍后提交 / Try later'});
   for(const [k,t] of feedbackLimit)if(t<now)feedbackLimit.delete(k);feedbackLimit.set(key,now+30000);
   const id=randomUUID(),token=randomBytes(24).toString('hex');
   db(d=>d.prepare('INSERT INTO coink_feedback VALUES (?,?,?,?,?,?)').run(id,owner,hash(token),v.body,null,now));res.json({id,token});
 }
 app.post('/api/contact/private',(req,res)=>submit(req,res,null));
 app.post('/api/contact/status',(req,res)=>{
   const {id,token}=z.object({id:z.string().uuid(),token:z.string().length(48)}).parse(req.body);
   const item=db(d=>d.prepare('SELECT id,reply,created FROM coink_feedback WHERE id=? AND proof=?').get(id,hash(token)));
   if(!item)return void res.status(404).json({error:'编号或凭证不匹配 / Not found'});res.json(item);
 });
 const readings=new Map<string,{owner:string;path:string;expires:number;data:string}>();
 const quotes=new Map<string,{q:Quote402;owner:string;key:string}>();
 function mount(owner:()=>string){
  app.get('/api/data-market/catalog',async(_req,res)=>{try{const result=await catalog();res.json({...result,stale:Date.now()-result.at>900000});}catch(error){const reason=error instanceof Error&&/^(HTTP \d{3}|format|size|schema)$/.test(error.message)?error.message:error instanceof SyntaxError?'JSON':error instanceof Error&&error.name==='AbortError'?'timeout':'network';res.status(503).json({error:'数据目录暂不可用 / Catalog unavailable · '+reason});}});
  app.post('/api/contact/mine',(req,res)=>submit(req,res,hash(owner())));
  app.get('/api/contact/mine',(_req,res)=>res.json(db(d=>d.prepare('SELECT id,body,reply,created FROM coink_feedback WHERE owner=? ORDER BY created DESC LIMIT 100').all(hash(owner())))));
  app.get('/api/data-market/account',(req,res)=>{const allowed=buyer(req);res.json({allowed,admin:admin(req),orders:allowed?db(d=>d.prepare('SELECT id,state,amount,created,tx FROM coink_orders WHERE owner=? ORDER BY created DESC LIMIT 100').all(hash(owner()))):[]});});
  app.get('/api/contact/admin',(req,res)=>{if(!admin(req))return void res.sendStatus(403);res.json(db(d=>d.prepare('SELECT id,body,reply,created FROM coink_feedback ORDER BY created DESC LIMIT 100').all()));});
  app.post('/api/contact/admin',(req,res)=>{if(!admin(req))return void res.sendStatus(403);const {id,reply}=z.object({id:z.string().uuid(),reply:z.string().trim().min(1).max(2500)}).parse(req.body);db(d=>d.prepare('UPDATE coink_feedback SET reply=? WHERE id=?').run(reply,id));res.json({ok:true});});
  app.post('/api/data-market/quote',async(req,res)=>{
   if(!buyer(req))return void res.status(403).json({error:'请登录或使用本机工作区 / Sign in or use a local workspace'});
   const {path,params}=input.parse(req.body);let issue='route';
   try{
    const list=await catalog(),row=list.routes.find(r=>r.path===path);
    if(!row?.fixed||row.provider!=='coinank'||!reviewed402.includes(path)||Date.now()-list.at>900000||Object.keys(params).some(k=>!fields402.some(f=>f===k)||!row.allowed_params.includes(k))||row.required_params.some(k=>!params[k]))throw Error();
    const url=dataUrl(path,params);issue='gateway';
    const {h,required}=await query(url,async r=>{
      issue='HTTP '+r.status;if(r.status!==402)throw Error();
      const h=r.headers.get('payment-required');
      return {h,required:h?decodePaymentRequiredHeader(h):await readJson(r)};
    });
    issue='v'+Number(required.x402Version)+' · '+(h?'header':'body');
    if(required.x402Version!==2||typeof required.resource?.url!=='string')throw Error();
    const resource=new URL(required.resource.url,origin402);
    issue='resource origin';if(resource.username||resource.password||resource.hash)throw Error();
    // The HTTPS gateway sometimes describes its own resource as http://claw402.ai.
    // Normalize only that metadata. Neither the initial request nor proof follows a supplied URL.
    if(resource.origin==='http://claw402.ai')resource.protocol='https:';
    if(resource.origin!==origin402)throw Error();
    issue='resource path';if(resource.pathname!==path)throw Error();
    resource.searchParams.sort();issue='resource parameters';if(resource.href!==url)throw Error();
    const requirements=(required.accepts as Quote402['requirements'][]).find(check402);
    if(!requirements){const base=(required.accepts as Quote402['requirements'][]).find(v=>v.network===chain);issue=!base?'network':base.asset.toLowerCase()!== '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'?'asset':base.scheme!=='exact'?'scheme':'USDC · '+Number(base.maxTimeoutSeconds)+'s · '+(base.extra?.name==='USD Coin'?'name':'domain')+' · '+(String(base.extra?.version)==='2'?'v2':'version');throw Error();}
    assertRequestAccess();for(const [k,v] of quotes)if(v.q.expires<=Date.now())quotes.delete(k);
    if(quotes.size>=200)throw Error();
    const q:Quote402={id:randomUUID(),url,requirements,enabled:row.enabled&&recipients.has(requirements.payTo.toLowerCase()),ai:row.ai,save:row.save,expires:Date.now()+Math.min(600,requirements.maxTimeoutSeconds)*1000};
    if(q.enabled)quotes.set(q.id,{q,owner:hash(owner()),key:hash(url)});res.json(q);
   }catch{res.status(503).json({error:'未取得可核验的 Base USDC 固定报价，未付款 / No verified quote. No payment. · '+issue});}
  });
  app.post('/api/data-market/pay',async(req,res)=>{
   if(!buyer(req))return void res.sendStatus(403);
   const payload=z.object({id:z.string().uuid(),authorization:z.object({from:z.string().regex(address),to:z.string().regex(address),value:z.string().regex(/^\d{1,12}$/),nonce:z.string().regex(/^0x[\da-fA-F]{64}$/),validAfter:z.string().regex(/^\d{1,12}$/),validBefore:z.string().regex(/^\d{1,12}$/)}).strict(),signature:z.string().regex(/^0x[\da-fA-F]{130}$/)}).strict().parse(req.body);
   const {id,authorization:a,signature}=payload,order=quotes.get(id),who=hash(owner()),now=Date.now();
   if(!order||order.owner!==who||order.q.expires<=now||!order.q.enabled)return void res.status(409).json({error:'报价失效 / Expired'});
   const {q,key}=order,r=q.requirements;
   if(!check402(r)||a.to.toLowerCase()!==r.payTo.toLowerCase()||a.value!==r.amount||Number(a.validAfter)*1000>now||Number(a.validBefore)*1000<=now||Number(a.validBefore)*1000>q.expires)return void res.status(400).json({error:'付款授权不匹配 / Mismatch'});
   quotes.delete(id);
   assertRequestAccess();
   const accepted=db(d=>d.prepare(`INSERT OR IGNORE INTO coink_orders SELECT ?,?,?, 'pending',?,?,NULL,? WHERE NOT EXISTS (SELECT 1 FROM coink_orders WHERE owner=? AND fingerprint=? AND (state='pending' OR created>?))`).run(id,who,key,r.amount,now,hash(a.nonce.toLowerCase()),who,key,now-600000));
   if(!Number(accepted.changes))return void res.status(409).json({error:'请核对已有付款 / Check previous purchase'});
   let tx='';try{
     const proof=encodePaymentSignatureHeader({x402Version:2,accepted:r,resource:{url:q.url,description:'',mimeType:'application/json'},payload:{signature,authorization:a}});
     const json=await query(q.url,async response=>{
     const receipt=decodePaymentResponseHeader(response.headers.get('payment-response')??'');
     if(!receipt.success||receipt.network!==chain||!/^0x[\da-f]{64}$/i.test(receipt.transaction)||receipt.payer&&receipt.payer.toLowerCase()!==a.from.toLowerCase())fail('unverified');
     tx=receipt.transaction;if(!response.ok)throw Error();return readJson(response);
     },proof);
     if(!json||typeof json!=='object'||json.success===false||json.error||!Object.keys(json).length||json.data===null)throw Error();
     db(d=>d.prepare('UPDATE coink_orders SET state=?,tx=? WHERE id=?').run('confirmed',tx,id));assertRequestAccess();
     if(q.ai){
       for(const [k,v] of readings)if(v.expires<=Date.now())readings.delete(k);
       const data=projectMarketData(json);
       if(data&&data.length<=24000&&readings.size<100)readings.set(id,{owner:who,path:new URL(q.url).pathname,expires:Date.now()+600000,data});
     }
     res.json({id,tx,json,readable:readings.has(id)});
   }catch{if(tx)db(d=>d.prepare('UPDATE coink_orders SET state=?,tx=? WHERE id=?').run('paid_no_data',tx,id));res.status(502).json({error:tx?'已付但无可用数据 / Paid without usable data':'付款待核对，请勿重试 / Payment pending, do not retry'});}
  });
 }
 return {mount,available:(req:Request)=>buyer(req)&&recipients.size?reviewed402.filter(route=>approvals('COINK_402_DISPLAY').has(route)):[],
  // An invitation to review a quote is not permission to disclose a purchase to a model.
  offerRoute:async(req:Request,route:string)=>{
    if(!buyer(req)||!reviewed402.includes(route))return;
    const list=await catalog().catch(()=>undefined);
    if(list&&Date.now()-list.at<=900000&&buyer(req))return list.routes.find(row=>row.path===route&&row.enabled);
  },
  receipt:(id:string,scope:string)=>{const r=readings.get(id);if(r?.owner===hash(scope)&&r.expires>Date.now())return {path:r.path,data:r.data};}};
}
