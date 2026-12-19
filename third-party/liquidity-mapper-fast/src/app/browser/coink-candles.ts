import { aggregateCandles, type CandleRow } from '../../shared/series.ts';
import {webGet,type Fetcher} from '../../shared/history.ts';

// These eight SDK markets are not part of the mapper's native history catalogue.
// Only the selected exchange's own symbols and base-asset volume are acceptable.
const periods=[1,5,15,30,60,240,1440];
const named=['1m','5m','15m','30m','1h','4h','1d'];
const fields=(raw:unknown,key:string):unknown=>raw&&typeof raw==='object'?Reflect.get(raw,key):undefined;
const list=(a:unknown):unknown[]=>Array.isArray(a)?a:[];
const sizes=new Map<string,number>();
async function contractUnit(venue:string,pair:string,get:Fetcher){
  const key=venue+':'+pair,known=sizes.get(key);
  if(known)return known;
  const size=venue==='gateio'?
    Number(fields(await get(`https://api.gateio.ws/api/v4/futures/usdt/contracts/${pair}`),'quanto_multiplier')):
    Number(fields(fields(await get(`https://api-futures.kucoin.com/api/v1/contracts/${pair}`).catch(()=>null),'data'),'multiplier')??(pair==='XBTUSDTM'?.001:undefined));
  if(!(Number.isFinite(size)&&size>0))throw Error('No contract unit');
  sizes.set(key,size);return size;
}

export async function sdkCandles(id:string,tf:number,from:number,to:number,get:Fetcher=webGet):Promise<ReturnType<typeof aggregateCandles>>{
  const [venue,pair]=id.split(':'),idx=periods.indexOf(tf/60000);
  if(idx<0&&[180000,7200000,21600000,28800000,43200000,259200000].includes(tf)){
    const native=tf===180000?60000:tf===259200000?86400000:3600000;
    const source=(await sdkCandles(id,native,from,to,get)).map(([start,open,high,low,close,volume])=>({start,open,high,low,close,volume}));
    const times=new Set(source.map(r=>r.start));
    return aggregateCandles(source,tf).filter(r=>{
      for(let at=r[0];at<r[0]+tf&&at<=Date.now();at+=native)if(!times.has(at))return false;
      return true;
    });
  }
  if(!venue||!pair||!/^[a-zA-Z0-9_/-]+$/.test(pair)||idx<0)return [];
  const spot=venue.endsWith('spot'),symbol=encodeURIComponent(pair),rows:CandleRow[]=[];
  let step=tf;
  const push=(time:unknown,o:unknown,h:unknown,l:unknown,c:unknown,v:unknown,unit=1)=>{
    const start=Number(time),open=Number(o),high=Number(h),low=Number(l),close=Number(c),volume=Number(v)*unit;
    if(!Number.isFinite(start+open+high+low+close+volume)||v==null||volume<0||low<=0||
      low>Math.min(open,close)||high<Math.max(open,close)||start%step||start>=to||start<from-tf||start>Date.now()+3000)return;
    rows.push({start,open,high,low,close,volume});
  };
  switch(venue){
    case 'gateio':case 'gateiospot':{
      // Gate spot and derivatives support overlapping but different intervals.
      if((spot&&idx===5)||(!spot&&idx===3))step=spot?3600000:900000;
      const interval=named[periods.indexOf(step/60000)];
      const path=spot?`spot/candlesticks?currency_pair=${symbol}`:`futures/usdt/candlesticks?contract=${symbol}`;
      const [data,unit]=await Promise.all([get(`https://api.gateio.ws/api/v4/${path}&interval=${interval}&limit=500`),spot?1:contractUnit(venue,symbol,get)]);
      for(const r of list(data)){
        if(spot&&Array.isArray(r))push(Number(r[0])*1000,r[5],r[3],r[4],r[2],r[6]);
        if(!spot)push(Number(fields(r,'t'))*1000,fields(r,'o'),fields(r,'h'),fields(r,'l'),fields(r,'c'),fields(r,'v'),unit);
      }
      break;
    }
    case 'kucoinspot':case 'kucoin':{
      const type=['1min','5min','15min','30min','1hour','4hour','1day'][idx];
      const uri=spot?`https://api.kucoin.com/api/v1/market/candles?symbol=${symbol}&type=${type}&startAt=${Math.floor(from/1000)}`:
        `https://api-futures.kucoin.com/api/v1/kline/query?symbol=${symbol}&granularity=${periods[idx]}&from=${from}&to=${Math.min(to,Date.now())}`;
      const [data,unit]=await Promise.all([get(uri).catch(()=>null),spot?1:contractUnit(venue,symbol,get)]);
      for(const r of list(fields(data,'data')))if(Array.isArray(r)){
        if(spot)push(Number(r[0])*1000,r[1],r[3],r[4],r[2],r[5]);
        else push(r[0],r[1],r[2],r[3],r[4],r[5],unit);
      }
      if(!rows.length){
        const tradeType=spot?'SPOT':'FUTURES';
        const reply=fields(await get(`https://api.kucoin.com/api/ua/v2/market/kline?tradeType=${tradeType}&symbol=${symbol}&klineType=TRADE&interval=${type}`),'data');
        if(fields(reply,'symbol')===pair&&fields(reply,'tradeType')===tradeType)
          for(const r of list(fields(reply,'list')))if(Array.isArray(r))push(Number(r[0])*1000,r[1],r[2],r[3],r[4],r[5],unit);
      }
      break;
    }
    case 'krakenspot':{
      const data=await get(`https://api.kraken.com/0/public/OHLC?pair=${pair.replace('/','')}&interval=${periods[idx]}`);
      const result=fields(data,'result');
      if(result&&typeof result==='object')for(const r of list(Object.values(result).find(Array.isArray)))if(Array.isArray(r))push(Number(r[0])*1000,r[1],r[2],r[3],r[4],r[6]);
      break;
    }
    case 'kraken':{
      const data=await get(`https://futures.kraken.com/api/charts/v1/trade/${symbol}/${named[idx]}`);
      for(const r of list(fields(data,'candles')))push(fields(r,'time'),fields(r,'open'),fields(r,'high'),fields(r,'low'),fields(r,'close'),fields(r,'volume'));
      break;
    }
    case 'htx':case 'htxspot':{
      // HTX day candles start at midnight UTC+8: use the 4h feed for UTC days.
      if(idx===6)step=14400000;
      const period=['1min','5min','15min','30min','60min','4hour','4hour'][idx];
      const path=spot?`api.huobi.pro/market/history/kline?symbol=${symbol}`:`api.hbdm.com/linear-swap-ex/market/history/kline?contract_code=${symbol}`;
      const data=await get(`https://${path}&period=${period}&size=500`);
      for(const r of list(fields(data,'data')))push(Number(fields(r,'id'))*1000,fields(r,'open'),fields(r,'high'),fields(r,'low'),fields(r,'close'),fields(r,'amount'));
      break;
    }
  }
  const current=Math.floor(Date.now()/tf)*tf;
  return aggregateCandles(rows,tf).filter(r=>r[0]===current||r[6]===tf/step).slice(-500);
}
