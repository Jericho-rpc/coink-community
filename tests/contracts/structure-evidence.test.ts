import assert from 'node:assert/strict';
import test from 'node:test';
import type { MarketData } from '../../shared/types.ts';
import { computeIndicators } from '../../shared/indicators.ts';
import { summarizeChartTrades } from '../../shared/order-flow-sample.ts';
import { sessionEvidence,additionalCandles,responseEvidence } from '../../server/structure-evidence.ts';
import { analyzeMarket } from '../../server/engine.ts';
import { schoolDrawingPlan } from '../../server/chart-schools.ts';
import { wyckoffPatterns } from '../../server/wyckoff.ts';

function fixture(date='2025-03-10T15:00:00Z'):MarketData {
  const updatedAt=Date.parse(date)/1000;
  const candles=Array.from({length:72},(_,i)=>({time:updatedAt-(72-i)*3600,open:100,high:102,low:98,close:101,volume:10}));
  return {symbol:'BTCUSDT',source:'binance',interval:'1h',isDemo:false,updatedAt,candles,indicators:computeIndicators(candles),
    ticker:{price:101,volume:720,high:102,low:98,change:1}};
}
const selected=(m:MarketData,method:string,text:string)=>schoolDrawingPlan(m,analyzeMarket(m,method,null),text,[]).drawing.recommendedIds;

test('New York local days span 23 or 25 hours; incomplete previous days have no levels',()=>{
  for(const [date,hours] of [['2025-03-10T15:00:00Z',23],['2025-11-03T16:00:00Z',25]] as const){
    const m=fixture(date);
    m.candles.at(-1)!.high=103;
    const study=sessionEvidence(m);
    assert.ok(study.evidence.some(e=>e.includes(`共 ${hours} 小时`)));
    assert.equal(study.structures.filter(s=>s.label.includes('扫取')).length,1);
    assert.equal(selected(m,'ICT-SMC','只画前日高低').length,2);
    assert.equal(selected(m,'ICT-SMC','只画伦敦时段').length,1);
    m.candles.splice(-20,1);
    assert.ok(!sessionEvidence(m).structures.some(s=>s.label.includes('前日')));
  }
});
test('inside bars, false breaks and three-bar stars are independent of later unclosed data',()=>{
  const m=fixture();
  Object.assign(m.candles.at(-7)!,{low:99,high:101});
  Object.assign(m.candles.at(-5)!,{high:106});
  Object.assign(m.candles.at(-3)!,{open:105,high:106,low:94,close:95});
  Object.assign(m.candles.at(-2)!,{open:95,high:97,low:93,close:96});
  Object.assign(m.candles.at(-1)!,{open:96,high:104,low:95,close:103});
  const structures=additionalCandles(m);
  for(const name of ['晨星','假突破','内包线']){
    assert.ok(structures.some(s=>s.label.includes(name)));
    assert.deepEqual(selected(m,'裸K分析',`只画${name}`),structures.filter(s=>s.label.includes(name)).map(s=>s.id));
  }
  assert.deepEqual(selected(m,'裸K分析','只画黄昏星'),[]);
  m.updatedAt--;
  assert.ok(!additionalCandles(m).some(s=>s.label.includes('晨星')));
});
test('stacked buying without price advance requires an intact, complete footprint',()=>{
  const m=fixture(),end=m.updatedAt*1000;
  const trades=[103,103,101,102,102,101,100].map((price,i)=>({id:String(i+1),price,timeMs:end-10000+i*1000,
    side:i<1||i>3?'sell' as const:'buy' as const,quantity:i<1||i>3?1:12}));
  m.orderFlow=summarizeChartTrades(trades,m.symbol,'BTC','binance',end,end,{barSeconds:10,priceStep:1});
  assert.match(responseEvidence(m).join(''),/吸收候选/);
  trades.splice(2,1);
  m.orderFlow=summarizeChartTrades(trades,m.symbol,'BTC','binance',end,end,{barSeconds:10,priceStep:1});
  assert.deepEqual(responseEvidence(m),[]);
});
test('UTAD needs a late upper sweep, volume and weak retest with confirmed close below midpoint',()=>{
  const m=fixture();
  for(const [i,b] of m.candles.entries()){
    const close=[100,102,104,102,100,98,96,98][i%8];
    Object.assign(b,{open:close,close,high:close+1,low:close-1});
  }
  Object.assign(m.candles.at(-4)!,{open:103,high:106,low:101,close:104,volume:30});
  Object.assign(m.candles.at(-3)!,{open:101,high:102,low:100,close:101});
  Object.assign(m.candles.at(-2)!,{open:103,high:104.5,low:102,close:103,volume:5});
  Object.assign(m.candles.at(-1)!,{open:102,high:103,low:98,close:99});
  assert.ok(wyckoffPatterns(m).structures.some(s=>s.label.includes('UTAD')));
  assert.equal(selected(m,'威科夫','只画 UTAD').length,1);
  m.candles.at(-4)!.volume=10;
  assert.deepEqual(selected(m,'威科夫','只画 UTAD'),[]);
});
