import test from 'node:test';
import assert from 'node:assert/strict';
import {ema,rsi} from '../../shared/indicators.ts';
import {timeframeCaptureWindow} from '../../shared/timeframe-alignment.ts';

test('short warmup is unknown and flat RSI is neutral',()=>{
  assert.deepEqual(ema([1,2,3,4],3),[null,null,2,3]);
  assert.deepEqual(rsi([7,7,7,7],3),[null,null,null,50]);
  assert.equal(rsi([9,8,7,6],3).at(-1),0);
});
test('a common observation cannot include future or missing prices',()=>{
  assert.equal(timeframeCaptureWindow([100,130,110,100],130).commonAt,100);
  for(const window of [[100,131,110,100],[100,132,110,100],[100,undefined,110,100]])
    assert.equal(timeframeCaptureWindow(window,131).commonAt,null);
});
