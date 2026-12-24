import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {history,historyQuery} from '../history.ts';
import {prepareRecovery} from '../recovery.ts';

test('order pages match the original priority sort across filters, ties and state changes', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE coink_orders(id TEXT PRIMARY KEY,owner TEXT,fingerprint TEXT,state TEXT,amount TEXT,created INTEGER,tx TEXT);
    CREATE TABLE coink_query_log(owner TEXT,route TEXT,at INTEGER,status TEXT);
    CREATE TABLE coink_query_params(owner TEXT,route TEXT,at INTEGER,params TEXT);
    INSERT INTO coink_query_log VALUES('a','market',20,'ok');`);
  const add = db.prepare("INSERT INTO coink_orders VALUES(?,?,'f',?,'5',?,NULL)");
  const ids = Array.from({length:340}, () => randomUUID());
  ids.forEach((id,i) => add.run(id,i%13 ? 'a' : 'b',['pending','confirmed','paid_no_data','failed','confirmed'][i%5],Math.floor(i/4)));
  prepareRecovery(db);
  db.prepare("INSERT INTO coink_payment_checks(id,issue,checked) VALUES(?,'deferred',42)").run(ids[5]);
  const check = (filters: Record<string,unknown>) => {
    const query = historyQuery.parse(filters);
    const {from,to,state,orderId,page} = query;
    const rows = db.prepare(`SELECT id FROM coink_orders WHERE owner='a' AND created>=? AND created<?
      AND (? IS NULL OR id=?) AND (? IS NULL OR state=?)
      ORDER BY state IN ('pending','paid_no_data') DESC,created DESC,id DESC`)
      .all(from,to,orderId??null,orderId??null,state??null,state??null);
    const result = history(db,'a',query);
    assert.deepEqual(result.orders.map(x=>x.id),rows.slice((page-1)*100,page*100).map(x=>x.id));
    assert.equal(result.more,rows.length>page*100);
    assert.equal(result.unresolved,db.prepare("SELECT count(*) n FROM coink_orders WHERE owner='a' AND state IN ('pending','paid_no_data')").get()?.n);
    return result;
  };
  for (const page of [1,2,3,4,5]) {
    check({page});
    check({page,from:12,to:68});
    for (const state of ['pending','paid_no_data','confirmed','failed']) check({page,state});
  }
  assert.equal(check({orderId:ids[5]}).orders[0].lastCheck,42);
  check({orderId:ids[5],state:'confirmed'});
  check({orderId:ids[0]});
  db.exec("BEGIN; UPDATE coink_orders SET state='confirmed' WHERE state='pending'");
  assert.equal(check({}).queries.length,1);
  db.exec('ROLLBACK');
  db.prepare('UPDATE coink_orders SET state=NULL WHERE id=?').run(ids[5]);
  assert.equal(check({page:4}).orders.at(-1)?.id,ids[5]);
});
