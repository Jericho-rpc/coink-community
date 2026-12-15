import { useContext } from 'react';
import { X } from 'lucide-react';
import { coin,quoteCoin } from '../api';
import { MarketContext } from './useLiveMarket';
import { ContractStats } from './MarketDesk';
import { venueName } from '../feeds/mapper';
import { formatMarketEvidenceTime } from '../../shared/market-time';
import './DerivativesPanel.css';

export default function DerivativesPanel({symbol,onClose}:{symbol:string;onClose:()=>void}) {
  const {pulse, choice}=useContext(MarketContext);
  return <section className="derivatives-panel" aria-label="USDT 永续合约观测">
    <header><div><strong>{choice.source==='auto'?'':venueName[choice.source]} {symbol} 永续</strong>
      <span>下次结算 {pulse?.nextFunding?formatMarketEvidenceTime(pulse.nextFunding/1000):'—'}</span></div>
      <button aria-label="关闭合约观测" onClick={onClose}><X size={15}/></button></header>
    {quoteCoin(symbol)==='USDT'?<ContractStats base={coin(symbol)} pulse={pulse}/>:<p>仅支持 USDT 永续</p>}
  </section>;
}
