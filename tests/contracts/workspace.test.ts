import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store, PersistenceError, serializeStoredObject } from '../../server/store.ts';
import { withResourceLease } from '../../server/resource-lease.ts';
import { withWorkspace } from '../../server/workspace-context.ts';
import { withPlatformStorage } from '../../server/platform-storage.ts';
import { createLocalRuntime } from '../../server/deep-runtime.ts';
import type { AutomationJob } from '../../shared/runtime.ts';
import { WORKSPACE_LIMIT_BYTES as LIMIT } from '../../shared/storage-budget.ts';

function fixture(t: test.TestContext) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'coink-workspace-'));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  return join(dir, 'workspace.json');
}
function fill(s: Store, bytes: number) {
  const message = { id:'m', role:'user' as const, createdAt:1, content:'' };
  s.data.sessions = [{ id:'a', title:'history', symbol:'BTCUSDT', method:'auto', interval:'1h', createdAt:1, updatedAt:1, messages:[message] }];
  message.content = 'x'.repeat(bytes - Buffer.byteLength(serializeStoredObject(s.data,2)));
}
function reminder(id:string, length:number): AutomationJob {
  return { id, name:id, action:'reminder', prompt:'x'.repeat(length), symbol:'BTCUSDT', interval:'1h',
    schedule:{type:'interval',value:'PT30M',timezone:'UTC'}, enabled:true, revision:1,
    nextRunAt:Math.floor(Date.now()/1000)-2, lastRunAt:null, createdAt:1, updatedAt:1 };
}
for (const bytes of [LIMIT-1, LIMIT, LIMIT+1, 18*1024**2, 24*1024**2]) {
  test(`startup leaves ${bytes} byte history intact for export and cleanup`, async t => {
    const path=fixture(t), source=new Store(path);
    fill(source,bytes);
    fs.writeFileSync(path,serializeStoredObject(source.data,2));
    const s=new Store(path), runtime=createLocalRuntime(s);
    const before=fs.statSync(path);
    const stop=runtime.startExternal();
    t.after(stop);
    await runtime.tick();
    assert.equal(fs.statSync(path).ino,before.ino);
    assert.equal(fs.statSync(path).size,bytes);
    assert.equal(runtime.status().recoveryPending,bytes>LIMIT);
    assert.equal(s.data.sessions[0].messages[0].content.length,source.data.sessions[0].messages[0].content.length);
    s.data.sessions=[];
    s.save();
    await runtime.tick();
    assert.equal(runtime.status().recoveryPending,false);
    assert.deepEqual(new Store(path).data.sessions,[]);
  });
}
for (const bytes of [3072,8000,24000]) for (const reverse of [false,true]) {
  test(`one atomic notification per reminder; free=${bytes}, reversed=${reverse}`, async t => {
    const path=fixture(t), s=new Store(path);
    const jobs=[reminder('long',4000),reminder('short',10)];
    s.data.automations=reverse ? jobs.reverse() : jobs;
    fill(s,LIMIT-bytes);
    s.save();
    const runtime=createLocalRuntime(s);
    t.after(runtime.startExternal());
    await runtime.tick();
    await runtime.tick();
    const result=new Store(path).data;
    assert.deepEqual(result.notifications.map(n=>n.jobId).sort(),bytes===24000?['long','short']:['short']);
    assert.equal(result.automationRuns.length,result.notifications.length);
    assert.ok(result.automationRuns.every(run=>run.status==='succeeded'));
    const retries=runtime.status().storageRetries;
    assert.deepEqual(retries.map(r=>r.id),bytes===24000?[]:['long']);
    assert.ok(retries.every(r=>r.at>Date.now()/1000));
  });
}
function failRename<T>(action:()=>T) {
  return withPlatformStorage({files:{...fs, renameSync(){throw new Error('temporary I/O failure');}},openDatabase(){throw new Error();}},action);
}
test('I/O recovery waits for old references, reopens matching disk state only', t => {
  const path=fixture(t), s=new Store(path);
  s.save();
  const old=s.data;
  withResourceLease(()=>{
    old.automations=[reminder('pending',10)];
    assert.throws(()=>failRename(()=>s.save()), PersistenceError);
    assert.throws(()=>withResourceLease(()=>s.data),PersistenceError);
  });
  old.automations.push(reminder('stale',10));
  assert.deepEqual(s.data.automations,[]);
  s.data.automations.push(reminder('saved',10));
  s.save();
  assert.throws(()=>failRename(()=>s.save()),PersistenceError);
  fs.writeFileSync(path,'{}');
  assert.throws(()=>s.save(),PersistenceError);
  assert.equal(fs.readFileSync(path,'utf8'),'{}');
});
test('settings reads and updates avoid rewriting 8.66 MB of history', t=>{
  const path=fixture(t), initial=new Store(path);
  fill(initial,8664642);
  initial.save();
  const s=new Store(path), before=fs.statSync(path), elapsed:number[]=[];
  for(let revision=1;revision<=12;revision++) {
    const begin=performance.now();
    withResourceLease(()=>s.publicSettings());
    elapsed.push(performance.now()-begin);
    withResourceLease(()=>s.saveSettings({...s.settingsSnapshot(),theme:'light',revision}));
  }
  t.diagnostic(`median read ${elapsed.sort((a,b)=>a-b)[6].toFixed(3)} ms`);
  assert.equal(fs.statSync(path).ino,before.ino);
  assert.ok(fs.statSync(path+'.preferences.json').size<1024);
  assert.throws(()=>failRename(()=>s.saveSettings({...s.settingsSnapshot(),revision:13})),PersistenceError);
  assert.equal(s.publicSettings().revision,12);
  const reloaded=new Store(path);
  assert.equal(reloaded.publicSettings().revision,12);
  reloaded.save();
  assert.equal(fs.existsSync(path+'.preferences.json'),false);
  assert.equal(new Store(path).publicSettings().revision,12);
});
test('commit hook only receives durable tenant changes', t=>{
  const path=fixture(t), id='ab7bb041-51cb-46db-9fab-d0fbdd4e8eea', commits:string[]=[];
  const s=new Store(path,{onCommit:(tenant,data)=>commits.push(`${tenant}:${data.settings.revision??0}`)});
  withWorkspace(id,()=>{
    s.save();
    s.saveSettings({...s.settingsSnapshot(),revision:1});
    assert.throws(()=>failRename(()=>s.save()),PersistenceError);
  });
  assert.deepEqual(commits,[id+':0',id+':1']);
  assert.equal(withWorkspace(id,()=>s.settingsSnapshot().revision),1);
});
