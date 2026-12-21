import { createHash } from 'node:crypto';
import { usdc } from '../../shared/data-market.ts';
import { quoteTarget } from '../../shared/providers17.ts';
import type { Context } from './recovery.ts';

type Hex = `0x${string}`;
export type Outcome = { state:'expired' } | { state:'paid_no_data'; tx:Hex } |
  { state:'pending'; reason:'finalizing'|'rpc_unavailable'|'unmatched'|'legacy'|'conflict' };
const networks = ['https://mainnet.base.org','https://base.drpc.org','https://base.gateway.tenderly.co'];
const word = /^0x[0-9a-f]{64}$/i;
const digest = (v:string) => createHash('sha256').update(v.toLowerCase()).digest('hex');
const hex = (n:bigint) => '0x'+n.toString(16);

// Only public read calls. Avoid transport-specific fetch options in Workers.
function rpcAt(url:string, budget:AbortSignal) {
  let serial=0;
  return async (method:string, params:unknown[]) => {
    const id=++serial;
    const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},
      redirect:'manual',signal:AbortSignal.any([budget,AbortSignal.timeout(4000)]),
      body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
    if(!response.ok) throw Error('rpc');
    const msg=await response.json() as {id:number;error?:unknown;result?:any};
    if(msg.id!==id||msg.error||msg.result==null)throw Error('rpc');
    return msg.result;
  };
}
type Rpc=ReturnType<typeof rpcAt>;
async function blockAt(rpc:Rpc, tag:string) {
  const b=await rpc('eth_getBlockByNumber',[tag,false]);
  if(!/^0x[0-9a-f]+$/i.test(b.number)||!/^0x[0-9a-f]+$/i.test(b.timestamp)||
    (tag!=='finalized'&&BigInt(b.number)!==BigInt(tag)))throw Error('block');
  return {height:BigInt(b.number),time:Number(b.timestamp),hash:b.hash};
}
// A missing log never proves non-payment. Limit the scan to the original authorization window.
async function locate(rpc:Rpc, end:Awaited<ReturnType<typeof blockAt>>, expires:number, topics:unknown[]) {
  let hi=end.height, lo=0n;
  if(end.time>expires+60){
    while(hi-lo>1024n){
      const mid=(lo+hi)/2n;
      if((await blockAt(rpc,hex(mid))).time>=expires)hi=mid;else lo=mid;
    }
  }
  const events=await rpc('eth_getLogs',[{address:usdc,topics,fromBlock:hex(hi>4900n?hi-4900n:0n),toBlock:hex(hi)}]);
  return events.find((e:any)=>!e.removed&&word.test(e.transactionHash))?.transactionHash as Hex|undefined;
}
export async function checkBase(order:Context, supplied?:Hex):Promise<Outcome> {
  const payer=order.payer?.toLowerCase() as Hex, nonce=order.authorization?.toLowerCase() as Hex;
  const current=!!(payer&&nonce&&order.expires);
  if(!current&&!supplied)return {state:'pending',reason:'legacy'};
  if(current&&order.nonce&&digest(nonce)!==order.nonce)return {state:'pending',reason:'conflict'};
  const {parseAbi,encodeFunctionData,encodeEventTopics,decodeEventLog}=await import('viem');
  const abi=parseAbi(['function authorizationState(address authorizer, bytes32 nonce) view returns (bool)',
    'event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)',
    'event Transfer(address indexed from, address indexed to, uint256 value)']);
  const budget=AbortSignal.timeout(11000);
  const readings=await Promise.allSettled(networks.map(async url=>{
    const rpc=rpcAt(url,budget);
    if(await rpc('eth_chainId',[])!=='0x2105')throw Error('network');
    const block=await blockAt(rpc,'finalized');
    if(!supplied&&block.time<=order.expires)return {status:'early'} as const;
    if(!supplied){
      const data=encodeFunctionData({abi,functionName:'authorizationState',args:[payer,nonce]});
      const result=await rpc('eth_call',[{to:usdc,data},hex(block.height)]);
      if(!word.test(result)||BigInt(result)>1n)throw Error('invalid authorization status');
      if(BigInt(result)===0n)return {status:'unused'} as const;
    }
    return {status:'check',rpc,block} as const;
  }));
  const results=readings.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);
  const unused=results.filter(r=>r.status==='unused').length;
  const spent=results.filter(r=>r.status==='check');
  if(unused&&spent.length)return {state:'pending',reason:'conflict'};
  if(unused>=2)return {state:'expired'};
  if(!spent.length)return {state:'pending',reason:results.some(r=>r.status==='early')?'finalizing':'rpc_unavailable'};
  // A consumed nonce can also reflect cancellation. Require the exact USDC event pair in one canonical receipt.
  let reason:'rpc_unavailable'|'unmatched'|'finalizing'='rpc_unavailable';
  for(const {rpc,block} of spent){
    try{
      const tx=supplied??await locate(rpc,block,order.expires,encodeEventTopics({abi,eventName:'AuthorizationUsed',args:{authorizer:payer,nonce}}));
      if(!tx){reason='unmatched';continue}
      const receipt=await rpc('eth_getTransactionReceipt',[tx]);
      if(BigInt(receipt.blockNumber)>block.height){reason='finalizing';continue}
      if(receipt.status!=='0x1'||receipt.transactionHash.toLowerCase()!==tx.toLowerCase()||!word.test(receipt.blockHash)||
        (await blockAt(rpc,receipt.blockNumber)).hash!==receipt.blockHash)continue;
      const recipient=order.route?quoteTarget(order.route,JSON.parse(order.params)).payee:undefined;
      let from:string|undefined;
      for(const log of receipt.logs){
        if(log.removed||log.address.toLowerCase()!==usdc)continue;
        try{
          const ev=decodeEventLog({abi,data:log.data,topics:log.topics,strict:true});
          if(ev.eventName==='Transfer'&&from&&from===ev.args.from.toLowerCase()&&
            (!recipient||ev.args.to.toLowerCase()===recipient)&&ev.args.value===BigInt(order.amount))return {state:'paid_no_data',tx};
          from=ev.eventName==='AuthorizationUsed'&&digest(ev.args.nonce)===order.nonce&&
            (!payer||ev.args.authorizer.toLowerCase()===payer)?ev.args.authorizer.toLowerCase():undefined;
        }catch{from=undefined}
      }
      reason='unmatched';
    }catch{/* try another finalized node */}
  }
  return {state:'pending',reason};
}
