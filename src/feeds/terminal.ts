import {currentTrade,type TerminalFrame} from '../../shared/terminal-feed';
import type {Market} from '../api';
import {chartSnapshotValues} from '../../shared/chart-snapshot';
import {MARKET_INTERVALS,floorCandleTime} from '../../shared/market-intervals';
import {candleQuality,feedTarget,identity,venues} from './mapper';
import {liveMarketIssue,readLiveMarket} from '../market-polling';

export function terminalTarget(frame:TerminalFrame) {
  const type=frame.kind;
  if(type!=='spot' && type!=='perpetual' || !/^[A-Z0-9]{2,15}$/.test(frame.base) || frame.quote!=='USDT') return;
  const source=venues.find(v=>frame.venue===(type==='spot'?v+'spot':v));
  if(!source || !MARKET_INTERVALS.some(v=>v===frame.interval))return;
  try {
    const target=feedTarget(frame.base+frame.quote,frame.interval,source,type);
    if(frame.symbol!==target.exchangeSymbol || frame.id!==`${frame.venue}:${frame.symbol}`)return;
    return target;
  } catch {return;}
}

export function readTerminalMarket(frame:TerminalFrame, now=Date.now()):Market|undefined {
  const target=terminalTarget(frame);
  if(!target || !frame.connected || frame.replay || frame.instrument!==frame.id || frame.seriesInterval!==target.interval
    || !Number.isSafeInteger(frame.observed) || !currentTrade(frame.observed,frame.received,now)
    || !Array.isArray(frame.rows) || frame.rows.length<2 || frame.rows.length>500
    || frame.rows.some(r=>!Array.isArray(r)||r.length!==6||!r.every(Number.isFinite))) return;
  const updatedAt=Math.floor(frame.observed/1000);
  const candles=frame.rows.map(([start,open,high,low,close,volume])=>({time:start/1000,open,high,low,close,volume}));
  if(candles.at(-1)?.time!==floorCandleTime(updatedAt,target.interval))return;
  const values=chartSnapshotValues(candles); if(!values)return;
  const {symbol,interval,source}=target;
  try {
    const market=readLiveMarket({...values,symbol,interval,source,candles,updatedAt,isDemo:false,market:identity(target),quality:candleQuality(candles,interval,updatedAt)},symbol,interval);
    if(!liveMarketIssue(market,now))return market;
  } catch {return;}
}
