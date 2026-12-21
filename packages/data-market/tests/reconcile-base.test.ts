import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { padHex, toHex, toEventSelector } from 'viem';
import { checkBase } from '../reconcile-base.ts';
import { dataMarket } from '../data-market.ts';
import { reserveOrder, blocked } from '../recovery.ts';
import { usdc } from '../../../shared/data-market.ts';
import { quoteTarget } from '../../../shared/providers17.ts';

const payer=padHex('0x12',{size:20}), authorization=padHex('0x34'), tx=padHex('0x56'), blockHash=padHex('0x78');
const order={id:randomUUID(),state:'pending',route:'v17-1159',params:'{}',amount:'10000',expires:100,payer,authorization,
  nonce:createHash('sha256').update(authorization).digest('hex')};
const to=quoteTarget(order.route,{}).payee as typeof payer;
type Mode='down'|'early'|'unused'|'paid'|'cancelled'|'mismatch'|'fork';
function replay(one:Mode,two:Mode,three:Mode){
  globalThis.fetch=async(url,init)=>{
    const mode=String(url).includes('mainnet')?one:String(url).includes('drpc')?two:three;
    if(mode==='down')return new Response(null,{status:429});
    const {method,id,params}=JSON.parse(String(init?.body));
    let result:unknown;
    switch(method){
      case 'eth_chainId':result='0x2105';break;
      case 'eth_getBlockByNumber':result={number:params[0]==='finalized'?'0x45':params[0],hash:blockHash,timestamp:mode==='early'?'0x64':'0x65'};break;
      case 'eth_call':assert.equal(params[1],'0x45');result=toHex(mode==='unused'?0:1,{size:32});break;
      case 'eth_getLogs':assert.deepEqual(params[0].topics.slice(1),[padHex(payer),authorization]);result=mode==='cancelled'?[]:[{transactionHash:tx}];break;
      case 'eth_getTransactionReceipt':result={status:'0x1',transactionHash:tx,blockNumber:'0x42',blockHash:mode==='fork'?tx:blockHash,logs:[
        {address:usdc,topics:[toEventSelector('AuthorizationUsed(address,bytes32)'),padHex(payer),authorization],data:'0x'},
        {address:usdc,topics:[toEventSelector('Transfer(address,address,uint256)'),padHex(payer),padHex(to)],data:toHex(mode==='mismatch'?1:10000,{size:32})}
      ]};break;
      default:throw Error('unexpected RPC');
    }
    return Response.json({jsonrpc:'2.0',id,result});
  };
}
const original=globalThis.fetch;
test('never unlock on time alone, partial RPC failure, conflicting evidence or unproven transfer',async t=>{
  t.after(()=>{globalThis.fetch=original});
  for(const mode of ['down','early','cancelled','fork','mismatch'] as const){
    replay(mode,mode,'down');assert.equal((await checkBase(order)).state,'pending',mode);
  }
  replay('down','unused','down');assert.equal((await checkBase(order)).state,'pending');
  replay('paid','unused','unused');assert.deepEqual(await checkBase(order),{state:'pending',reason:'conflict'});
  replay('down','paid','paid');assert.deepEqual(await checkBase(order),{state:'paid_no_data',tx});
  assert.deepEqual(await checkBase(order,tx),{state:'paid_no_data',tx});
});
test('scheduler retries persisted pending orders without signing and only unlocks expired unused authorizations',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'market-replay-'));
  const db=new DatabaseSync(join(dir,'news.sqlite'));
  t.after(()=>{globalThis.fetch=original;db.close();rmSync(dir,{recursive:true,force:true})});
  const app=express();
  const start=()=>dataMarket(app,join(dir,'workspace.json'),()=>true);
  await start().reconcileDue();
  assert(reserveOrder(db,'owner','query',Date.now(),order));
  replay('down','down','early');
  await start().reconcileDue();
  assert(blocked(db,'owner','query',Date.now()));
  assert.equal(db.prepare('SELECT reason FROM coink_payment_checks').get()?.reason,'finalizing');
  db.exec('UPDATE coink_payment_checks SET retry=0');
  replay('down','unused','unused');
  Object.assign(app.locals,{onMarketOutcome:()=>{throw new TypeError('private provider message')}});
  await start().reconcileDue();
  assert(blocked(db,'owner','query',Date.now()));
  assert.equal(db.prepare('SELECT reason FROM coink_payment_checks').get()?.reason,'check_linked_type');
  db.exec('UPDATE coink_payment_checks SET retry=0');
  Object.assign(app.locals,{onMarketOutcome:undefined});
  await start().reconcileDue();
  assert.equal(blocked(db,'owner','query',Date.now()),undefined);
  assert.equal(db.prepare('SELECT state FROM coink_orders').get()?.state,'expired');
});
