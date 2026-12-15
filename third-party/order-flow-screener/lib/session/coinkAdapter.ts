import {BaseExchangeAdapter} from '../adapters/base';
import type {Venue, MarketType} from '../types/market';
import {TERMINAL_CHANNEL, type TerminalEvents} from '../../../../shared/terminal-feed';

// The professional chart already owns the public connections. Feed the existing
// recorder, alert rules, iceberg detector and CSV exporters from that same session.
export class SharedAdapter extends BaseExchangeAdapter {
  constructor(readonly venue:Venue, symbol:string, private kind:MarketType, private key:string){super(symbol)}
  protected buildWsUrl():never {throw new Error('Shared feed');}
  protected handleMessage(){}
  protected sendPing(){}
  override connect(){
    this.setStatus('connecting');
    window.addEventListener('message',this.receive);
    this.pingInterval=setInterval(()=>{if(this.status==='live'&&Date.now()-this.lastHeartbeat>12000)this.setStatus('stale')},2000);
  }
  override disconnect(){window.removeEventListener('message',this.receive);super.disconnect()}
  private receive=(event:MessageEvent)=>{
    if(event.origin!==location.origin||event.source!==parent||event.data?.channel!==TERMINAL_CHANNEL||event.data.action!=='events')return;
    const batch:TerminalEvents=event.data.batch;
    if(batch?.key!==this.key)return;
    const {venue,symbol}=this,now=Date.now();
    this.lastHeartbeat=now;
    if(this.status!=='live')this.setStatus('live');
    for(const t of batch.trades??[])this.emitTrade({id:t.id,venue,symbol,timestamp:t.time,localTimestamp:now,price:t.price,quantity:t.size,quoteVolume:t.size*t.price,side:t.side,marketType:this.kind});
    if(batch.book)this.emitOrderBook({venue,symbol,timestamp:batch.book.time,localTimestamp:now,bids:batch.book.bids,asks:batch.book.asks});
    if(batch.oi)this.emitDerivatives({timestamp:batch.oi.time,openInterest:batch.oi.base});
    const liq=batch.liquidation;
    if(liq)this.emitLiquidation({id:`${venue}-${liq.time}-${liq.side}-${liq.price}-${liq.size}`,timestamp:liq.time,symbol,price:liq.price,quantity:liq.size,side:liq.side});
  };
}
