import { useContext, useState } from 'react';
import { barScale } from '../../third-party/liquidity-mapper-fast/src/app/bar-scale';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import { formatPrice } from '../../shared/price-format';
import { coin, quoteCoin, type Market } from '../api';
import { MarketContext } from './useLiveMarket';
import { venueName, venues, type MarketChoice } from '../feeds/mapper';
import type { Pulse } from '../feeds/types';
import { useText } from '../language';
import './MarketDesk.css';

const compact = new Intl.NumberFormat('en-US', {notation:'compact', maximumSignificantDigits:5});
const amount = new Intl.NumberFormat('en-US', {maximumSignificantDigits:7});
const measure = (n?:number|null) => n == null || !Number.isFinite(n) ? '—' : amount.format(n);

export function MarketSelector({symbol, choice, resolved, onSelect}: {
  symbol:string; choice:MarketChoice; resolved:MarketChoice; onSelect:(choice:MarketChoice)=>void;
}) {
  const t = useText();
  const derivatives = quoteCoin(symbol) === 'USDT';
  return <div className="venue-selector">
    <select aria-label={t('行情交易所','Exchange')} value={choice.source} onChange={e=>onSelect({...choice,source:e.target.value as MarketChoice['source']})}>
      <option value="auto">{t('自动','Auto')}{resolved.source==='auto'?'':` · ${venueName[resolved.source]}`}</option>
      {venues.map(venue=><option value={venue} key={venue}>{venueName[venue]}</option>)}
    </select>
    <div role="group" aria-label={t('市场类型','Market type')}>{(['spot','perpetual'] as const).map(type=><button key={type} aria-pressed={choice.type===type}
      disabled={!derivatives && type==='perpetual'} title={!derivatives&&type==='perpetual'?t('仅 USDT 永续','USDT perpetuals only'):undefined}
      onClick={()=>onSelect({...choice,type})}>{type==='spot'?t('现货','Spot'):t('永续','Perp')}</button>)}</div>
  </div>;
}

export function ContractStats({pulse,base}:{pulse?:Pulse;base:string}) {
  const t = useText();
  return <div className="desk-stats">
    <div><span>{t('永续 OI','Perp OI')} · {base}</span><b title={formatPrice(pulse?.oi)}>{pulse?.oi==null?'—':compact.format(pulse.oi)}</b></div>
    <div><span>{t('资金费率','Funding rate')}{pulse?.fundingHours?` / ${pulse.fundingHours}h`:''}</span><b>{pulse?.funding==null?'—':`${(pulse.funding*100).toFixed(4)}%`}</b></div>
  </div>;
}

export default function MarketDesk({symbol,market,stale,onAnalysis}:{symbol:string;market:Market|null;stale:boolean;onAnalysis:()=>void}) {
  const t = useText();
  const {pulse:sample,choice}=useContext(MarketContext);
  const pulse=stale?undefined:sample;
  const [depth,setDepth]=useState(8);
  const base=coin(symbol),quote=quoteCoin(symbol),book=pulse?.book;
  const trades=pulse?.trades.slice(-24).reverse()??[];
  const last=trades[0],taker=pulse?.taker;
  const newest=last&&market&&last.time>=market.updatedAt*1000&&Date.now()-last.time<15_000?last:undefined;
  const buyShare=taker?100*taker.buy/(taker.buy+taker.sell):null;
  const cap=book?barScale([...book.bids.slice(0,depth),...book.asks.slice(0,depth)].map(([,size])=>size)):0;
  const levels=(side:'bids'|'asks')=>{
    let total=0;
    const rows=book?.[side].slice(0,depth).map(([price,size])=>({price,size,total:total+=size}))??[];
    if(side==='asks')rows.reverse();
    return rows.map(row=><div className={`desk-row ${side}`} key={row.price}>
      <i className={row.size>cap?'cut':''} style={{width:`${Math.min(100,100*row.size/cap)}%`}}/>
      <span>{formatPrice(row.price)}</span><span title={formatPrice(row.size)}>{measure(row.size)}</span><span>{measure(row.total)}</span>
    </div>);
  };
  return <aside className="market-desk" aria-label={t('市场深度与成交','Market depth and trades')}>
    <header><strong>{t('盘口','Order book')}</strong><span>{market?.market?venueName[market.market.exchange]:'—'}</span>
      <select aria-label={t('盘口档数','Order book levels')} value={depth} onChange={e=>setDepth(Number(e.target.value))}>{[5,8,12,20].map(n=><option key={n} value={n}>{t(`${n} 档`,`${n} levels`)}</option>)}</select>
      <button onClick={onAnalysis}>{t('分析','Analysis')}</button></header>
    <div className="desk-row headings"><span>{t('价格','Price')} · {quote}</span><span>{t('数量','Size')} · {base}</span><span>{t('累计','Total')} · {base}</span></div>
    <div className="desk-book">
      {book?levels('asks'):<div className="desk-missing">{t('暂无深度','No order book data')}</div>}
      <div className="desk-mid"><strong className={newest?.side}>{formatPrice(stale?undefined:newest?.price??market?.ticker.price)}</strong>
        <span>{t('价差','Spread')} {book?measure(book.asks[0][0]-book.bids[0][0]):'—'}</span></div>
      {book&&levels('bids')}
    </div>
    <div className="desk-flow">
      <div><b className="buy">{t('买','Buy')} {buyShare==null?'—':`${buyShare.toFixed(1)}%`}</b><span>{t('主动成交额','Taker volume')}{taker?` · ${taker.seconds}s`:''}</span><b className="sell">{buyShare==null?'—':`${(100-buyShare).toFixed(1)}%`} {t('卖','Sell')}</b></div>
      <div className="desk-track" title={taker?t(`买 ${measure(taker.buy)} / 卖 ${measure(taker.sell)} ${quote}`,`Buy ${measure(taker.buy)} / Sell ${measure(taker.sell)} ${quote}`):undefined}>{buyShare!=null&&<><i style={{width:`${buyShare}%`}}/><i/></>}</div>
    </div>
    {quote==='USDT'&&<ContractStats pulse={pulse} base={base}/>}
    <header><strong>{t('最新成交','Recent trades')}</strong><span>{choice.source==='auto'?'':choice.source==='bybit'?t('逐笔','Individual trades'):t('聚合成交','Aggregated trades')}</span></header>
    <div className="desk-row headings"><span>{t('价格','Price')} · {quote}</span><span>{t('数量','Size')} · {base}</span><span title={marketTimeZoneLabel}>{t('时间','Time')}</span></div>
    <div className="desk-tape">{trades.length?trades.map(row=><div className="desk-row" key={row.id}>
      <span className={row.side}>{formatPrice(row.price)}</span><span title={formatPrice(row.size)}>{measure(row.size)}</span><span>{formatMarketTime(row.time/1000,'clock')}</span>
    </div>):<div className="desk-missing">{t('暂无成交','No recent trades')}</div>}</div>
  </aside>;
}
