// node --import tsx scripts/price-watch-contract.mjs · offline, synthetic inputs only
import assert from 'node:assert/strict';
import {alertPrice, loadAlerts, recentKey, watchKey} from '../src/components/price-watch-store.ts';
import {setStorageScope, scopedStorageKey} from '../src/storage.ts';

const now = Date.UTC(2025, 0, 2);
const frame = {venue:'Example', kind:'spot', id:'AAAUSD', quote:'USD', instrument:'AAAUSD',
  interval:'1h', seriesInterval:'1h', connected:true, replay:false, observed:now-120, received:now-100, rows:[[0,0,0,0,123]]};
assert.equal(alertPrice(frame,true,now-500,now),123);
assert.equal(alertPrice(frame,true,now-50,now),undefined, 'wait for a new trade after focus');
assert.equal(alertPrice(frame,false,0,now),undefined, 'another workspace tab is active');
for (const inactive of [{replay:true},{connected:false},{instrument:'OTHER'},{seriesInterval:'1m'},{observed:now-13000}]) {
  assert.equal(alertPrice({...frame,...inactive},true,0,now),undefined);
}

const spot=watchKey(frame), perp=watchKey({...frame,kind:'perpetual'});
const stored = new Map();
const put=(key,value)=>stored.set(scopedStorageKey(key), JSON.stringify(value));
globalThis.window={localStorage:{get length(){return stored.size;},key:i=>[...stored.keys()][i],getItem:key=>stored.get(key)??null}};
put(spot,{price:125,up:true});
put(perp,{price:115,up:false});
put(recentKey,[{key:spot,observed:now-10000,trade:121,price:120,up:true}]);
assert.equal(loadAlerts().watches.size,2);
assert.equal(loadAlerts().recent[0].trade,121);
setStorageScope('other');
assert.equal(loadAlerts().watches.size,0);
assert.equal(loadAlerts().recent.length,0);
put(perp,{price:130,up:true});
assert.equal(loadAlerts().watches.get(perp).price,130);
delete globalThis.window;
