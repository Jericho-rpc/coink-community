// Data sent by the chart to its same-origin host. No account, credentials or chat content.
import type {VenueStat} from '../third-party/order-flow-screener/lib/engine/venues';
export type VenueComparison={quote:string;kind:string;stats:(VenueStat & {coveredSeconds:number})[];missing?:{venue:VenueStat['venue'];offline:boolean}[]};
export const TERMINAL_CHANNEL = 'coink:terminal:v1';
export type TerminalTrade={id:string;time:number;side:'buy'|'sell';size:number;price:number};
// A machine a few seconds behind must not drop its fastest (and largest) trades.
// Age is capped on BOTH clocks. A future exchange time cannot prolong a quote.
export const MAX_CLOCK_LEAD=10_000;
export function currentTrade(at:number,received:number|undefined,now:number){
  return at>0&&at>now-12_000&&at<=now+(received?MAX_CLOCK_LEAD:3000)&&
    (received===undefined||received>now-12_000&&received<=now+100&&at-received<=MAX_CLOCK_LEAD);
}
export type TerminalEvents={key:string; trades?:TerminalTrade[];
  book?:{time:number;bids:{price:number;size:number}[];asks:{price:number;size:number}[]};
  liquidation?:{time:number;side:'long'|'short';price:number;size:number};oi?:{time:number;base:number}};
export type TerminalFrame = {
  id:string; venue:string; base:string; quote:string; symbol:string; kind:string;
  interval:string; instrument:string; seriesInterval:string; connected:boolean; replay:boolean;
  observed:number; received?:number; rtt?:number; rows:number[][]; from:number; to:number;
  heat:boolean; footprint:boolean; obi:boolean;
  trades?:TerminalTrade[];
  comparison?:VenueComparison[];
  zone?:'local'|'utc';
  toolbarHeight?:number;
};
export type TerminalLine = {
  kind:'trend'|'level'|'fvg'; side:'support'|'resistance';
  first:{time:number;price:number}; last:{time:number;price:number};
};
