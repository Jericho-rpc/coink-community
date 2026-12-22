import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {config,keys} from '../../../server/providers17.ts';

test('personal source keys survive encrypted storage, rotation and removal without crossing accounts',()=>{
  const db=new DatabaseSync(':memory:');
  const previous=process.env.COINK_DATA_ENCRYPTION_KEY;
  const master=randomBytes(48).toString('base64url');
  const demo=randomBytes(48).toString('base64url');
  try {
    process.env.COINK_DATA_ENCRYPTION_KEY=master;
    for(const provider of ['CoinAnk','CryptoQuant','SiftingIO']){
      keys(db,'local',provider,demo);
      assert.equal(keys(db,'local',provider),demo);
      assert.equal(keys(db,'other',provider),undefined);
      assert(!JSON.stringify(db.prepare('SELECT sealed FROM coink_source_keys').all()).includes(demo));
      process.env.COINK_DATA_ENCRYPTION_KEY=randomBytes(48).toString('hex');
      assert.equal(config(db,'local').find(row=>row.source===provider)?.writable,false);
      process.env.COINK_DATA_ENCRYPTION_KEY=master;
      keys(db,'local',provider,demo+'-new');
      assert.equal(keys(db,'local',provider),demo+'-new');
      keys(db,'local',provider,'');
      assert.equal(keys(db,'local',provider),undefined);
    }
  } finally {
    if(previous===undefined)delete process.env.COINK_DATA_ENCRYPTION_KEY;
    else process.env.COINK_DATA_ENCRYPTION_KEY=previous;
    db.close();
  }
});
