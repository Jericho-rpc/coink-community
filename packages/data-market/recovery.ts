import type { SyncDatabase } from '../../server/platform-storage.ts';
import { databaseTransaction } from '../../server/platform-storage.ts';
import { randomUUID, createHash } from 'node:crypto';
import { checkBase } from './reconcile-base.ts';
import { quoteTarget } from '../../shared/providers17.ts';

// The original owner also binds encrypted API credentials. Keep that identity, not its path.
export function localOwner(db: SyncDatabase, original: string) {
  db.exec(`CREATE TABLE IF NOT EXISTS coink_local_identity(singleton INTEGER PRIMARY KEY CHECK(singleton=1), owner TEXT NOT NULL)`);
  const prior = db.prepare('SELECT owner FROM coink_local_identity WHERE singleton=1').get();
  if (prior) return String(prior.owner);
  const owners = new Set<string>();
  for (const name of ['coink_orders','coink_source_keys','coink_source_consent','coink_query_log','coink_feedback']) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)) continue;
    for (const row of db.prepare(`SELECT DISTINCT owner FROM ${name} WHERE owner!='platform'`).all()) {
      if (/^[a-f0-9]{64}$/.test(String(row.owner))) owners.add(String(row.owner));
    }
  }
  if (owners.size > 1 && !owners.has(original)) throw Error('Multiple workspace identities: open the original data directory before migrating');
  const id = owners.has(original) ? original : [...owners][0] ?? createHash('sha256').update(randomUUID()).digest('hex');
  db.prepare('INSERT INTO coink_local_identity VALUES(1,?)').run(id);
  return id;
}

export function prepareRecovery(db: SyncDatabase) {
  db.exec(`CREATE TABLE IF NOT EXISTS coink_order_context(
    id TEXT PRIMARY KEY, route TEXT NOT NULL, params TEXT NOT NULL, payer TEXT NOT NULL,
    authorization TEXT NOT NULL, expires INTEGER NOT NULL, resultUrl TEXT, result TEXT);
    CREATE TABLE IF NOT EXISTS coink_delivery_wait(id TEXT PRIMARY KEY, checked INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS coink_resolution(id TEXT PRIMARY KEY, outcome TEXT NOT NULL, reference TEXT NOT NULL, resolved INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS coink_payment_checks(id TEXT PRIMARY KEY, issue TEXT, reason TEXT, checked INTEGER, retry INTEGER, attempts INTEGER DEFAULT 0);
    CREATE INDEX IF NOT EXISTS coink_order_recent ON coink_orders(owner,created);
    CREATE INDEX IF NOT EXISTS coink_order_open ON coink_orders(owner,created DESC,id DESC)
      WHERE state IN ('pending','paid_no_data') OR state IS NULL;
    CREATE INDEX IF NOT EXISTS coink_order_lookup ON coink_orders(owner,fingerprint,state);`);
}
export type Context = {id:string; route:string; params:string; payer:string; authorization:string; expires:number; resultUrl?:string; result?:string; amount:string; tx?:string; state:string; nonce:string};
export const blocked = (db:SyncDatabase, owner:string, fingerprint:string, now:number) =>
  db.prepare(`SELECT id FROM coink_orders WHERE owner=? AND fingerprint=? AND
   (state IN ('pending','paid_no_data') OR (state='confirmed' AND created>?)) LIMIT 1`).get(owner,fingerprint,now-600000);
// A gateway rejection and a settlement are independent. Keep the hold even
// after an unused authorization expires; never change the original order.
export function providerHold(db:SyncDatabase, owner:string, route:string, now:number) {
  const windowMs=60*60*1000;
  const row=db.prepare(`SELECT o.id,o.created,o.state,p.issue FROM coink_orders o
    JOIN coink_order_context c ON c.id=o.id LEFT JOIN coink_payment_checks p ON p.id=o.id
    WHERE o.owner=? AND o.created>? AND c.route=?
      AND (o.state='confirmed' OR p.issue IN ('provider_http_401','provider_http_403'))
    ORDER BY o.created DESC, o.id DESC LIMIT 1`).get(owner,now-windowMs,route);
  if(!row||row.state==='confirmed')return;
  return {code:'provider_access_denied',orderId:String(row.id),issue:String(row.issue),
    holdUntil:Number(row.created)+windowMs,
    error:'供应商拒绝访问，该接口暂停新付款。请查看原订单，等待供应商恢复。 / Provider denied access. New payments paused. Check the original order.'};
}
export function reserveOrder(db:SyncDatabase, owner:string, fingerprint:string, now:number, order:Omit<Context,'state'>) {
  return databaseTransaction(db,()=>{
    if(blocked(db,owner,fingerprint,now))return false;
    const inserted=db.prepare(`INSERT OR IGNORE INTO coink_orders(id,owner,fingerprint,state,amount,created,tx,nonce)
        VALUES(?,?,?,'pending',?,?,NULL,?)`).run(order.id,owner,fingerprint,order.amount,now,order.nonce);
    if(!inserted.changes)return false;
    db.prepare('INSERT INTO coink_order_context(id,route,params,payer,authorization,expires) VALUES(?,?,?,?,?,?)')
      .run(order.id,order.route,order.params,order.payer,order.authorization,order.expires);
    return true;
  });
}
// Only poll an explicit result location on the original supplier. No signatures, redirects or re-purchase.
export function resultLocation(route:string, params:string, location:string|null) {
  if (!location) return;
  const {url}=quoteTarget(route,JSON.parse(params));
  if (!URL.canParse(location,url)) return;
  const dest=new URL(location,url);
  if(dest.hash || [...dest.searchParams.keys()].some(key=>/signature|api[_-]?key|authorization|password/i.test(key))) return;
  if(dest.origin!==new URL(url).origin || dest.username || dest.password || dest.href===url || dest.href.length>2048) return;
  return dest.href;
}
export function processing(json:unknown){
  return !!json&&typeof json==='object'&&'status' in json&&/^(?:pending|processing|queued)$/i.test(String(json.status));
}
export function usable(json:any) {
  if(!json||typeof json!=='object'||json.success===false||json.ok===false||json.error||json.data===null)return false;
  if(processing(json)||/^(?:failed|error)$/i.test(json.status??''))return false;
  const metadata=new Set(['status','ok','code','success','message','requestId','id','timestamp']);
  return Array.isArray(json)||Object.keys(json).some(k=>!metadata.has(k)&&json[k]!=null);
}
// Preserve the original helper for existing offline and embedded callers.
export async function reconcile(order:Context, tx?:Parameters<typeof checkBase>[1]) {
  const result=await checkBase(order,tx);
  return result.state==='pending'?undefined:result.state;
}

// A buyer acknowledgement is not a payment/refund receipt. Never release an uncertain payment.
export function acknowledgeDelivery(db:SyncDatabase, owner:string, id:string, outcome:'received'|'refund_reported', reference:string) {
  return databaseTransaction(db,()=>{
    const changed=db.prepare("UPDATE coink_orders SET state=? WHERE id=? AND owner=? AND state='paid_no_data' AND tx IS NOT NULL").run(outcome,id,owner);
    if(!changed.changes)return false;
    db.prepare('INSERT INTO coink_resolution(id,outcome,reference,resolved) VALUES(?,?,?,?)').run(id,outcome,reference,Date.now());
    return true;
  });
}
