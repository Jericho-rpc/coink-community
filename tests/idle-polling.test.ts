import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {createStatePolling, STATE_POLL_MS} from '../src/state-polling.ts';
import {watchRecovery} from '../packages/ai-research/recovery-polling.ts';

const settle = () => new Promise<void>(resolve => setImmediate(resolve));
function clock(t: TestContext) {
  t.mock.timers.enable({apis:['Date','setTimeout'], now:1_800_000_000_000});
  return async (ms:number) => { t.mock.timers.tick(ms); await settle(); };
}

test('one visible idle hour only checks for incoming messages, activity refreshes stale data once', async t => {
  const advance = clock(t);
  const calls = {bootstrap:0, unread:0, automation:0};
  let visible = true;
  function monitor(name:keyof typeof calls) {
    return createStatePolling({intervalMs:STATE_POLL_MS[name], identity:()=>1, visible:()=>visible, online:()=>true,
      read:async()=>++calls[name], accept:()=>{}});
  }
  const polls = [monitor('bootstrap'), monitor('unread'), monitor('automation')];
  await Promise.all(polls.map(poll=>poll.start()));
  for (let n=0; n<120; n++) await advance(30000);
  assert.deepEqual(calls, {bootstrap:1,unread:7,automation:7});
  await advance(120000);
  for (const poll of polls) { poll.activity(); poll.activity(); }
  await settle();
  assert.deepEqual(calls, {bootstrap:2,unread:8,automation:8});
  visible = false;
  for (const poll of polls) poll.environmentChanged();
  await advance(3600000);
  assert.deepEqual(calls, {bootstrap:2,unread:8,automation:8});
  visible = true;
  for (const poll of polls) poll.environmentChanged();
  await settle();
  assert.deepEqual(calls, {bootstrap:3,unread:9,automation:9});
  for (const poll of polls) poll.stop();
});

test('an idle outage stops retrying, manual refresh and fresh writes still take precedence', async t => {
  const advance = clock(t);
  let calls = 0, accepted = 0;
  const poll = createStatePolling({intervalMs:60000, identity:()=>1, visible:()=>true, online:()=>true,
    read:async()=>{ if (++calls <= 5) throw Error('offline'); return calls; }, accept:value=>{accepted=value;}});
  await poll.start();
  for (let n=0; n<12; n++) await advance(300000);
  assert.equal(calls,5);
  await poll.refresh();
  assert.equal(accepted,6);
  poll.activity();
  await advance(60000);
  assert.equal(accepted,7);
  const pending = poll.refresh();
  poll.invalidate();
  await pending;
  assert.equal(accepted,7);
  poll.stop();
});

function browser(t: TestContext) {
  const page = Object.assign(new EventTarget(), {hidden:false});
  Object.assign(globalThis,{document:page,window:new EventTarget()});
  t.after(()=>{Reflect.deleteProperty(globalThis,'document');Reflect.deleteProperty(globalThis,'window');});
  return (hidden:boolean)=>{page.hidden=hidden;page.dispatchEvent(new Event('visibilitychange'));};
}

test('recovery backs off, waits for visibility, then detaches after a final receipt', async t => {
  const advance = clock(t), hide = browser(t);
  let calls = 0, complete = false;
  hide(true);
  const stop = watchRecovery(async()=>{calls++; return complete ? 'done' : 'running';});
  await advance(60000);
  assert.equal(calls,0);
  hide(false); await settle();
  for (let i=0; i<1200; i++) await advance(3000);
  // Ten checks through second 105, followed by 58 one-minute checks.
  assert.equal(calls,68);
  hide(true); await advance(3600000);
  assert.equal(calls,68);
  complete = true;
  hide(false); await settle();
  hide(true); hide(false); await advance(60000);
  assert.equal(calls,69);
  stop();
});

test('failed recovery lookups do not retry forever', async t => {
  const advance = clock(t);
  browser(t);
  let calls = 0;
  const stop = watchRecovery(async()=>{calls++; return 'unknown';});
  await settle();
  for (let i=0; i<60; i++) await advance(60000);
  assert.equal(calls,5);
  stop();
});
