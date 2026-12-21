// Run with node --import tsx scripts/news-contract.mjs. No browser or network.
import assert from 'node:assert/strict';
import {loadLibrary, reconcileBookmarks, savedKey} from '../packages/news/library.ts';
import {temporaryStoryKey} from '../packages/news/wire.ts';
import {WireService} from '../packages/news/service.ts';

const now = Date.UTC(2025, 0, 2);
const title = 'BTC 突破，等待确认！' + 'x'.repeat(40);
const old = `push-${now / 1000}-${title.slice(0,40)}`;
const live = {key:old, time:now, title, source:'Example', url:'', symbols:['BTC']};
const temporary = temporaryStoryKey(live);
assert.notEqual(temporary, temporaryStoryKey({...live,title:title+' 2'}));
const storage = new Map([
  ['news17', JSON.stringify({[old]:3})],
  [savedKey, JSON.stringify({[old]:{feed:'equation',story:live}})],
]);
globalThis.window = {localStorage:{getItem:key=>storage.get(key) ?? null}};
const saved = loadLibrary();
delete globalThis.window;
assert.equal(saved.saved[temporary].story.title, title);
const official = {...live, key:'eq-5', time:now+700, title:'Translated', en:title};
assert.equal(reconcileBookmarks(saved, [official, {...official,key:'eq-6'}]), saved);
assert.equal(reconcileBookmarks(saved, [{...official,time:now+60000}]), saved);
const migrated = reconcileBookmarks(saved, [official]);
assert.deepEqual(migrated.marks, {'eq-5':3});
assert.deepEqual(Object.keys(migrated.saved), ['eq-5']);

const calls = [];
const service = new WireService('', async input => {
  const url = new URL(input);
  calls.push(url);
  if (url.hostname === 'api.eqn.news') {
    const before = url.searchParams.get('before');
    const no = before ? 4 : 5;
    return Response.json({items:[{no,en:title,time:new Date(now-no).toISOString()}],next_cursor:before ? null : '123-5'});
  }
  const data = Array.from({length:100}, (_,i) => ({id:i+1,title,time:new Date(now-i*1000).toISOString(),importance:i===99?3:2}));
  return Response.json({data});
}, () => now);
const first = await service.search('equation','BTC');
const older = await service.search('equation','BTC','time',first.next);
assert.equal(calls[1].searchParams.get('before'),'123-5');
assert.equal(older.data[0].key,'eq-4');
assert.equal(older.next,undefined);
const important = await service.search('important','BTC','importance');
assert.equal(important.capped,true);
assert.equal(important.data.length,100);
assert.equal(important.data[0].id,'100');
const latest = await service.search('important','BTC','time');
assert.equal(latest.data[0].id,'1');
assert.equal((await service.list('important','BTC')).data.length,24);
