import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { projectMarketData } from '../coverage.ts';
import { prepareRecovery, acknowledgeDelivery, blocked, processing, usable } from '../recovery.ts';
import { history,historyQuery } from '../history.ts';

test('a limited sample is described without forwarding unrecognized fields',()=>{
  const sample=projectMarketData({total:210,data:Array.from({length:210},(_,i)=>({time:1700000000+i,open_interest:i,extra:'note'}))});
  assert.equal(sample.coverage.truncated,true);
  assert.equal(sample.coverage.omitted,true);
  assert.equal(sample.coverage.rows,200);
  assert.equal(sample.coverage.fromMs,1700000000000);
  assert.deepEqual(JSON.parse(sample.data)[0],{time:1700000000,openInterest:0});
  assert.equal(projectMarketData({data:[]}).data,'');
});

test('only the owner may acknowledge settled manual delivery; a pending order stays blocked',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE coink_orders(id TEXT PRIMARY KEY, owner TEXT, fingerprint TEXT, state TEXT, amount TEXT, created INTEGER,tx TEXT);CREATE TABLE coink_query_params(owner TEXT,route TEXT,at INTEGER,params TEXT);CREATE TABLE coink_query_log(owner TEXT,route TEXT,at INTEGER,status TEXT)');
    prepareRecovery(db);
    const add=db.prepare("INSERT INTO coink_orders VALUES(?, 'user', ?, 'pending', '5', ?, NULL)");
    for(let i=1;i<=101;i++)add.run(String(i),String(i),i);
    const page=history(db,'user',historyQuery.parse({page:2}));
    assert.equal(page.orders[0].id,'1');
    assert.equal(page.unresolved,101);
    assert.equal(acknowledgeDelivery(db,'user','1','received','case1'),false);
    db.exec("UPDATE coink_orders SET state='paid_no_data',tx='example' WHERE id='1'");
    assert.equal(acknowledgeDelivery(db,'other','1','received','case1'),false);
    assert.ok(blocked(db,'user','1',Date.now()));
    assert.equal(acknowledgeDelivery(db,'user','1','received','case1'),true);
    assert.equal(acknowledgeDelivery(db,'user','1','received','case1'),false);
    assert.equal(blocked(db,'user','1',Date.now()),undefined);
  }finally{db.close()}
});

test('queued delivery is distinct from a successful empty series',()=>{
  assert.equal(processing({status:'processing'}),true);
  assert.equal(usable({status:'queued',data:[]}),false);
  assert.equal(usable({success:true,data:[]}),true);
  assert.equal(usable({success:false,data:[]}),false);
});
