import type { SyncDatabase } from '../../server/platform-storage.ts';
import { databaseTransaction } from '../../server/platform-storage.ts';
import { randomUUID, createHash } from 'node:crypto';
import { usdc } from '../../shared/data-market.ts';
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
    CREATE INDEX IF NOT EXISTS coink_order_lookup ON coink_orders(owner,fingerprint,state);`);
}
export type Context = {id:string; route:string; params:string; payer:string; authorization:string; expires:number; resultUrl?:string; result?:string; amount:string; tx?:string; state:string; nonce:string};
export const blocked = (db:SyncDatabase, owner:string, fingerprint:string, now:number) =>
  db.prepare(`SELECT id FROM coink_orders WHERE owner=? AND fingerprint=? AND
   (state IN ('pending','paid_no_data') OR (state='confirmed' AND created>?)) LIMIT 1`).get(owner,fingerprint,now-600000);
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
// A timeout alone is never a negative receipt. Check the finalized USDC authorization on Base.
export async function reconcile(order:Context, tx?:`0x${string}`) {
  const {createPublicClient,http,parseAbi,parseEventLogs}=await import('viem');
  const client=createPublicClient({transport:http('https://mainnet.base.org',{timeout:8000,retryCount:0})});
  const abi=parseAbi(['function authorizationState(address authorizer, bytes32 nonce) view returns (bool)',
    'event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)',
    'event Transfer(address indexed from, address indexed to, uint256 value)']);
  if(await client.getChainId()!==8453)throw Error('Wrong network');
  const block=await client.getBlock({blockTag:'finalized'});
  if(tx){
    const receipt=await client.getTransactionReceipt({hash:tx});
    if(receipt.status!=='success'||receipt.blockNumber>block.number)return;
    const logs=parseEventLogs({abi,logs:receipt.logs.filter(l=>l.address.toLowerCase()===usdc)});
    const auth=logs.find(l=>l.eventName==='AuthorizationUsed'&&createHash('sha256').update(l.args.nonce.toLowerCase()).digest('hex')===order.nonce);
    if(!auth||auth.eventName!=='AuthorizationUsed'||(order.payer && auth.args.authorizer.toLowerCase()!==order.payer.toLowerCase()))return;
    const recipient=order.route?quoteTarget(order.route,JSON.parse(order.params)).payee:undefined;
    if(!logs.some(l=>l.eventName==='Transfer'&&l.args.from===auth.args.authorizer&&(!recipient||recipient===l.args.to.toLowerCase())&&l.args.value===BigInt(order.amount)))return;
    return 'paid_no_data';
  }
  if(!order.authorization || !order.payer || !order.expires || block.timestamp<=BigInt(order.expires))return;
  const spent=await client.readContract({address:usdc,abi,functionName:'authorizationState',args:[order.payer as `0x${string}`,order.authorization as `0x${string}`],blockNumber:block.number});
  if(spent===false)return 'expired';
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
