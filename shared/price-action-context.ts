import { atr } from './indicators.ts';
import { nextCandleTime } from './market-intervals.ts';
import type { Candle, Interval } from './types.ts';
import type { PriceActionFamily, PriceActionGeometry } from './price-action.ts';

// Synchronous public-data identity check, shared with the saved-record reader.
// This is not a credential hash or a signature of the supplied snapshot.
function digest(text: string) {
  const bytes = new TextEncoder().encode(text), length = Math.ceil((bytes.length + 9) / 64) * 64;
  const data = new Uint8Array(length); data.set(bytes); data[bytes.length] = 128;
  const view = new DataView(data.buffer), bits = bytes.length * 8;
  view.setUint32(length - 8, Math.floor(bits / 2 ** 32)); view.setUint32(length - 4, bits >>> 0);
  const h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const rotate = (x: number, n: number) => x >>> n | x << 32 - n;
  const w = new Uint32Array(64);
  for (let offset = 0; offset < length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) { const a=w[i-15],b=w[i-2]; w[i]=(w[i-16]+(rotate(a,7)^rotate(a,18)^a>>>3)+w[i-7]+(rotate(b,17)^rotate(b,19)^b>>>10))>>>0; }
    let [a,b,c,d,e,f,g,j]=h;
    for (let i=0;i<64;i++) { const t1=(j+(rotate(e,6)^rotate(e,11)^rotate(e,25))+(e&f^~e&g)+k[i]+w[i])>>>0,t2=((rotate(a,2)^rotate(a,13)^rotate(a,22))+(a&b^a&c^b&c))>>>0;j=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0; }
    for (const [i,v] of [a,b,c,d,e,f,g,j].entries()) h[i]=(h[i]+v)>>>0;
  }
  return h.map(n=>n.toString(16).padStart(8,'0')).join('');
}
type Reference = NonNullable<PriceActionGeometry['context']['reference']>;
/** Frozen v1 counterpart of generic 2-bar pivots, .4ATR clusters and .18ATR/3-close invalidation.
 * Only the public price reference is checked here; ranking scores are not model evidence. */
export function priceActionPrefixReferences(bars: Candle[], symbol: string, interval: Interval, bullish: boolean): Omit<Reference,'distance'|'distanceInMeanTR'|'near'>[] {
  if (bars.length < 12) return [];
  const last=bars.at(-1)!, volatility=Math.max(atr(bars).filter((n):n is number=>n!==null).at(-1)??last.close*.005,last.close*.0001);
  const kind=bullish?'support':'resistance', side:{index:number;price:number}[]=[];
  for(let i=2;i<bars.length-2;i++)if(bars.slice(i-2,i+3).every((c,j)=>j===2||(bullish?c.low>bars[i].low:c.high<bars[i].high)))side.push({index:i,price:bullish?bars[i].low:bars[i].high});
  const groups:(typeof side)[]=[];
  for(const p of side.slice(-40).sort((a,b)=>a.price-b.price)){const previous=groups.at(-1);if(previous&&p.price-previous[0].price<=volatility*.4)previous.push(p);else groups.push([p]);}
  return groups.sort((a,b)=>Math.abs(a[Math.floor(a.length/2)].price-last.close)-Math.abs(b[Math.floor(b.length/2)].price-last.close)).slice(0,8).flatMap(group=>{
    const p=group[Math.floor(group.length/2)];if(bullish?p.price>=last.close:p.price<=last.close)return[];
    const origin=group.reduce((a,b)=>a.index<b.index?a:b), confirmation=Math.max(...group.map(p=>p.index))+2;
    let consecutive=0;
    for(let i=confirmation+1;i<bars.length;i++){const crossed=bullish?bars[i].close<p.price-volatility*.18:bars[i].close>p.price+volatility*.18;consecutive=crossed?consecutive+1:0;if(consecutive>=3)return[];}
    return[{id:digest(`${symbol}:${interval}:${kind}:${bars[origin.index].time}`).slice(0,18),kind,price:p.price,anchor:{time:bars[p.index].time,price:p.price},observedAt:nextCandleTime(bars[confirmation].time,interval)}];
  });
}
export function priceActionContext(before: Candle[], formation: Candle[], family: PriceActionFamily, symbol: string, interval: Interval): PriceActionGeometry['context'] {
  const window=before.slice(-20), hasPreviousClose=before.length>=21;
  const meanTR=hasPreviousClose?window.reduce((sum,c,j)=>{const prev=before[before.length-20+j-1];return sum+Math.max(c.high-c.low,Math.abs(c.high-prev.close),Math.abs(c.low-prev.close));},0)/20:null;
  const net=window.length===20?window.at(-1)!.close-window[0].close:null, normalized=net!==null&&meanTR!==null&&meanTR>0?net/meanTR:null;
  const bullish=family.startsWith('bullish'),extreme=bullish?Math.min(...formation.map(c=>c.low)):Math.max(...formation.map(c=>c.high));
  const references=priceActionPrefixReferences(before,symbol,interval,bullish).sort((a,b)=>Math.abs(a.price-extreme)-Math.abs(b.price-extreme)||a.id.localeCompare(b.id)),reference=references[0],distance=reference?Math.abs(reference.price-extreme):null;
  return{cutoff:formation[0].time,windowBars:20,availableBars:window.length,from:window[0]?.time??null,to:window.at(-1)?.time??null,hasPreviousClose,
    state:!hasPreviousClose?'unknown':normalized===null?'sideways':normalized>1?'up':normalized< -1?'down':'sideways',
    netChange:net,meanTrueRange:meanTR,normalizedChange:normalized,referenceStatus:reference?'available':before.length<12?'insufficient':'none',
    reference:reference?{...reference,distance:distance!,distanceInMeanTR:meanTR&&meanTR>0?distance!/meanTR:null,near:meanTR&&meanTR>0?distance!<=meanTR*.5:null}:null};
}
export function priceActionLifecycle(bars: Candle[], geometry: Pick<PriceActionGeometry,'observedAt'|'interval'|'direction'|'thresholds'>): PriceActionGeometry['lifecycle'] {
  const life:PriceActionGeometry['lifecycle']={state:'candidate',checkedThrough:nextCandleTime(bars.at(-1)!.time,geometry.interval),followthrough:null,invalidation:null};
  const bullish=geometry.direction==='bullish';
  for(const current of bars.filter(c=>c.time>=geometry.observedAt)){
    const event={time:current.time,closedAt:nextCandleTime(current.time,geometry.interval),close:current.close};
    if(bullish?current.close<geometry.thresholds.invalidation:current.close>geometry.thresholds.invalidation){life.invalidation=event;life.state='invalidated';break;}
    if(!life.followthrough&&(bullish?current.close>geometry.thresholds.followthrough:current.close<geometry.thresholds.followthrough)){life.followthrough=event;life.state='followthrough';}
  }
  return life;
}
export function samePriceActionValue(a:unknown,b:unknown):boolean {
  if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
  if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>samePriceActionValue(v,b[i]));
  const x=a as Record<string,unknown>,y=b as Record<string,unknown>;return Object.keys(x).length===Object.keys(y).length&&Object.keys(x).every(key=>Object.hasOwn(y,key)&&samePriceActionValue(x[key],y[key]));
}
