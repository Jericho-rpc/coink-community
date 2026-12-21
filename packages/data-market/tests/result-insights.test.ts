import assert from 'node:assert/strict';
import test from 'node:test';
import { formatParameters } from '../result-insights.ts';

const zh = (s: string) => s;
const en = (_: string,s: string) => s;

test('exact purchase parameters remain readable when localized labels collide',()=>{
  assert.equal(formatParameters({symbol:'A',Symbol:'B'},zh),'交易对 (symbol)：A · 交易对 (Symbol)：B');
  assert.equal(formatParameters({p:false,n:0,id:'0009'},en),'p: false · n: 0 · id: 0009');
  assert.equal(formatParameters('{"symbol":"AAA","interval":"1h"}',zh),'交易对：AAA · 周期：1h');
  assert.equal(formatParameters({custom:'001'},en),'custom: 001');
  assert.equal(formatParameters('legacy',zh),'legacy');
});
