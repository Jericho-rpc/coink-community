import {useState} from 'react';
import {useSessionStore} from '@/lib/session/SessionContext';
import {useTerminalTranslation} from '@/lib/i18n';
import {VENUE_LABEL,formatCompact,formatClock} from '@/lib/format';
import AlertsMenu from './AlertsMenu';
import RecordingsMenu from './RecordingsMenu';
import ExportMenu from './ExportMenu';
import VolatilityPanel from './VolatilityPanel';
import VolumeZScorePanel from './VolumeZScorePanel';
import ReplayBar from './ReplayBar';
import FootprintChart from './FootprintChart';
import TimeAndSales from './TimeAndSales';
import {Segmented} from './ui/Primitives';
import {coinkMarket,forexAvailable} from '@/lib/coink';
import {METALS,venuesWithData} from '@/lib/config/instruments';
import {FOREX_SYMBOLS} from '@/lib/config/venues';
import type {Timeframe,Venue} from '@/lib/types/market';
import {useSessionStoreApi} from '@/lib/session/SessionContext';
import OpenInterestPanel from './OpenInterestPanel';
import LiquidationsPanel from './LiquidationsPanel';
import CVDPanel from './CVDPanel';

function OtherMarkets(){
  const t=useTerminalTranslation(),api=useSessionStoreApi();
  const symbol=useSessionStore(s=>s.symbol),market=useSessionStore(s=>s.marketType),venue=useSessionStore(s=>s.venue);
  const timeframe=useSessionStore(s=>s.timeframe),locked=useSessionStore(s=>!!(s.recording||s.replay));
  const zh=document.documentElement.lang.startsWith('zh');
  return <div className="extra-markets">
    <select aria-label={zh?'品种':'Instrument'} value={symbol} disabled={locked} onChange={e=>{
      const next=e.target.value, state=api.getState();
      state.setMarketType(next.includes('/')?'forex':'perpetual');state.setSymbol(next);
    }}>
      {METALS.map(m=><option key={m.base} value={m.base+'USDT'}>{zh?(m.base==='XAU'?'黄金':'白银'):m.name} · {m.base}USDT</option>)}
      {forexAvailable?FOREX_SYMBOLS.map(f=><option key={f}>{f}</option>):<option disabled>{zh?'外汇 · 未配置':'FX · Not configured'}</option>}
    </select>
    {market==='forex'?<span>{zh?'外汇报价':'FX quotes'}</span>:<select aria-label={zh?'交易所':'Venue'} value={venue} disabled={locked} onChange={e=>api.getState().setVenue(e.target.value as Venue)}>
      {venuesWithData(symbol,market).map(v=><option key={v} value={v}>{t(VENUE_LABEL[v])}</option>)}
    </select>}
    <select aria-label={zh?'周期':'Timeframe'} value={timeframe} disabled={locked} onChange={e=>api.getState().setTimeframe(e.target.value as Timeframe)}>
      {['1m','5m','15m','30m','1h','4h'].map(tf=><option key={tf}>{tf}</option>)}
    </select>
  </div>;
}

export default function CoinkStudies(){
  const t=useTerminalTranslation();
  const extra=!coinkMarket()?.feedKey;
  const [tab,setTab]=useState(extra?'foot':'ice');
  const market=useSessionStore(s=>s.marketType),fx=market==='forex';
  const price=useSessionStore(s=>s.ticker?.price),status=useSessionStore(s=>s.connections[s.venue]?.status);
  const events=useSessionStore(s=>s.microEvents), symbol=useSessionStore(s=>s.symbol), venue=useSessionStore(s=>s.venue);
  const timeframe=useSessionStore(s=>s.timeframe), replay=useSessionStore(s=>!!s.replay);
  const zh=document.documentElement.lang.startsWith('zh');
  const items=events.filter(x=>x.kind==='iceberg').slice(-50).reverse();
  const options=[
    ...(!fx?[{value:'ice',label:zh?'疑似冰山单':'Possible icebergs'}]:[]),
    {value:'vol',label:zh?'秒级波动':'Volatility'},
    ...(!fx?[{value:'z',label:zh?'秒级量能':'Volume Z'},{value:'tape',label:zh?'逐笔筛选':'Tape filters'}]:[]),
    ...(market==='perpetual'?[{value:'oi',label:zh?'增减仓':'OI regime'},{value:'liq',label:zh?'连环强平':'Cascades'}]:[]),
    ...(!fx&&(replay||extra)?[{value:'foot',label:t('Footprint')},{value:'cvd',label:'CVD'}]:[])
  ];
  const visible=options.some(o=>o.value===tab)?tab:options[0].value;
  return <div className="coink-studies">
    {extra&&!replay&&<OtherMarkets/>}
    <header><b>{symbol} · {t(VENUE_LABEL[venue])} · {timeframe} {extra&&<strong>{status==='live'||replay?price??'—':'—'}</strong>}</b>{!fx&&<><AlertsMenu/><RecordingsMenu/><ExportMenu/></>}</header>
    <ReplayBar/>
    <div className="coink-tool-tabs"><Segmented value={visible} onChange={setTab} options={options}/></div>
    <section>{visible==='vol'?<VolatilityPanel/>:visible==='z'?<VolumeZScorePanel/>:visible==='foot'?<FootprintChart/>:visible==='tape'?<TimeAndSales/>:
      visible==='oi'?<OpenInterestPanel/>:visible==='liq'?<LiquidationsPanel/>:visible==='cvd'?<CVDPanel/>:
      <div className="coink-ice"><div><span>{zh?'确认时间':'Time'}</span><span>{zh?'挂单侧':'Side'}</span><span>{zh?'价格':'Price'}</span><span>{zh?'成交量':'Volume'}</span><span>{zh?'倍数':'Ratio'}</span></div>
        {items.map(x=><div key={x.id}><span>{formatClock(x.time)}</span><span className={x.side==='bid'?'tone-buy':'tone-sell'}>{x.side==='bid'?t('BID'):t('ASK')}</span><span>{x.price}</span><span>{formatCompact(x.volume,3)}</span><span>{x.ratio.toFixed(1)}×</span></div>)}
        {!items.length&&<p>{zh?'暂无疑似冰山单':'No possible icebergs detected'}</p>}
      </div>}
    </section>
  </div>;
}
