import { useContext } from 'react';
import type { Market } from '../api';
import { formatMarketEvidenceTime, formatMarketTime } from '../../shared/market-time';
import type { LiveMarketStatus } from '../market-polling';
import { MarketContext } from './useLiveMarket';
import { venueName } from '../feeds/mapper';
import { useText } from '../language';
import './MarketDataStatus.css';

const englishNotice: Record<LiveMarketStatus['phase'], string> = {
  connecting: 'Connecting to the exchange. The current price has yet to be confirmed.',
  live: 'Receiving live market data.',
  refreshing: 'Checking for updated market data.',
  recovering: 'Reconnecting and checking for updated market data.',
  paused: 'Market data updates are paused. Updates resume when you return to the workspace.',
  offline: 'You are offline. Market data updates resume when the connection returns.',
  error: 'Market data could not be refreshed. The terminal will retry automatically.',
  stale: 'The latest market data could not be confirmed.',
};

export default function MarketDataStatus({market,liveStatus}:{market?:Market|null;liveStatus?:LiveMarketStatus}) {
  const t = useText();
  const {pulse}=useContext(MarketContext);
  const quality=market?.quality, venue=market?.market?.exchange;
  const time=(s?:number|null)=>s?formatMarketEvidenceTime(s):'—';
  const live=liveStatus&&!liveStatus.stale&&market;
  const status=!liveStatus?t('快照','Snapshot'):liveStatus.phase==='offline'?t('离线','Offline'):!market?liveStatus.phase==='error'?t('不可用','Unavailable'):t('连接中','Connecting'):liveStatus.stale?t('已暂停','Paused'):liveStatus.transport==='websocket'?'WS':'REST';
  const rtt=live?pulse?.rtt:undefined;
  return <details className="market-quality desk-quality">
    <summary><span className={live?'online':''}>{venue?venueName[venue]:''} · {status}</span>
      {liveStatus&&<span title={t('浏览器至交易所时间接口的 HTTP 往返耗时','HTTP round trip from the browser to the exchange clock')}>RTT {rtt??'—'} ms</span>}
      {market&&<span>{formatMarketTime(market.updatedAt,'clock')}</span>}
      {Boolean(quality?.gaps.length)&&<span>{t('缺口','Gaps')} {quality!.gaps.length}</span>}</summary>
    <dl>
      <dt>{t('市场','Market')}</dt><dd>{market?.market?.exchangeSymbol??'—'} {market?.market?.type==='perpetual'?t('永续','Perp'):market?.market?t('现货','Spot'):''}</dd>
      <dt>{liveStatus?t('浏览器更新','Browser update'):t('快照时间','Snapshot time')}</dt><dd>{time(market?.updatedAt)}</dd>
      <dt>{t('交易所时间','Exchange time')}</dt><dd>{time(quality?.exchangeTime)}</dd>
      <dt>{t('最近成交','Last trade')}</dt><dd>{time(quality?.lastTradeTime)}</dd>
      <dt>{t('盘口更新','Order book update')}</dt><dd>{time(quality?.orderbook.observedAt)}</dd>
      {liveStatus&&<><dt>{t('HTTP 往返','HTTP round trip')}</dt><dd>{rtt??'—'} ms</dd></>}
    </dl>
    {liveStatus?.stale&&<p>{marketStatusNotice(liveStatus, Boolean(market), t)}</p>}
    {quality?.gaps.map(gap=><p key={gap.from}>{time(gap.from)} · {t(`缺 ${gap.missingBars} 根`,`${gap.missingBars} missing bars`)}</p>)}
  </details>;
}

export function marketStatusNotice(status: LiveMarketStatus, hasSnapshot: boolean, t: ReturnType<typeof useText>) {
  return t(status.notice, `${englishNotice[status.phase]}${hasSnapshot ? ' Showing the last available snapshot.' : ''}`);
}
