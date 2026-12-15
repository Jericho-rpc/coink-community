// Browser -> selected venue -> browser, including HTTPS overhead. This is not
// a one-way WS latency estimate and does not depend on matching wall clocks.
const endpoints:Record<string,string>={
  binance:'https://fapi.binance.com/fapi/v1/time',binancespot:'https://api.binance.com/api/v3/time',
  bybit:'https://api.bybit.com/v5/market/time',okx:'https://www.okx.com/api/v5/public/time',
  bitget:'https://api.bitget.com/api/v2/public/time',coinbase:'https://api.exchange.coinbase.com/time',
  deribit:'https://www.deribit.com/api/v2/public/get_time',gateio:'https://api.gateio.ws/api/v4/spot/time',
  kucoin:'https://api-futures.kucoin.com/api/v1/timestamp',kucoinspot:'https://api.kucoin.com/api/v1/timestamp',
  kraken:'https://futures.kraken.com/derivatives/api/v3/instruments',krakenspot:'https://api.kraken.com/0/public/Time',
  htx:'https://api.hbdm.com/api/v1/timestamp',htxspot:'https://api.huobi.pro/v1/common/timestamp',
  hyperliquid:'https://api.hyperliquid.xyz/info',
};
type Sample={start:number;sent:number;ms?:number;offset?:number};
// Reuse the venue's own time response. A quote is not a clock sample: network
// congestion or an old trade must never masquerade as a local clock error.
function venueTime(venue:string,data:unknown){
  if(!data||typeof data!=='object')return;
  if(venue==='binance'||venue==='binancespot')return Number('serverTime' in data&&data.serverTime);
  if(venue==='bybit'||venue==='bybitspot')return Number('time' in data&&data.time);
  if((venue==='okx'||venue==='okxspot')&&'data' in data&&Array.isArray(data.data))return Number(data.data[0]?.ts);
}
export function exchangeRtt(){
  const recent=new Map<string,Sample>();
  return (venue?:string)=>{
    if(!venue)return;
    const url=endpoints[venue]??endpoints[venue.replace(/spot$/,'')];
    if(!url)return;
    const start=performance.now(),last=recent.get(url);
    const sent=Date.now();
    const continuous=last&&Math.abs(sent-last.sent-(start-last.start))<500;
    if(continuous&&start-last.start<30_000)return last;
    const item:Sample={start,sent,...(continuous&&start-last.start<35_000?{ms:last.ms,offset:last.offset}:{})};
    recent.set(url,item);
    void fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(4500),
      ...(venue==='hyperliquid'?{method:'POST',headers:{'Content-Type':'application/json'},body:'{"type":"allMids"}'}:{})})
      .then(async r=>{
        if(!r.ok)throw Error();
        const t=venueTime(venue,await r.json()),ms=Math.round(performance.now()-start);
        item.ms=ms;
        item.offset=t&&Number.isSafeInteger(t)&&ms<2000&&Math.abs(Date.now()-sent-ms)<100?Math.round(t-sent-ms/2):undefined;
      })
      .catch(()=>{item.ms=undefined;item.offset=undefined;});
    return item;
  };
}
