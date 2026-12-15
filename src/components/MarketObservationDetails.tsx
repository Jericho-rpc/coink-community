import type {MarketObservation} from '../../shared/market-observation';
import {marketObservationSourceLabel} from '../../shared/market-observation';
import {formatMarketEvidenceTime} from '../../shared/market-time';
import {formatMarketPrice} from '../../shared/price-format';
import {price,quoteCoin} from '../api';

export default function MarketObservationDetails({observation:o}:{observation:MarketObservation}) {
 const at=formatMarketEvidenceTime;
 const unit=o.market?.quote??quoteCoin(o.symbol);
 const kind=o.market?.type==='spot'?'现货':o.market?.type==='perpetual'?'永续':'市场类型未记录';
 const submitted=o.provenance?.verification==='user-provided';
 const source=submitted&&!o.isDemo?`${o.source.toUpperCase()} · 图表快照`:marketObservationSourceLabel(o);
 const quote=(value:unknown)=>formatMarketPrice(value,o.priceScale)+(value==null?'':` ${unit}`);
 return <details className="market-quality" aria-label="本次分析行情口径"><summary>{source} · {o.market?.unifiedSymbol??o.symbol} · {kind} · {o.interval} · {o.reference.closed?'末根已收盘':'末根尚未收盘'} · 连续收盘 {o.closed.bars} 根</summary>
 <dl><dt>采集时点</dt><dd>{at(o.capturedAt)}</dd><dt>市场</dt><dd>{kind} · {o.market?.id??'来源标识未记录'}</dd>
 <dt>{o.quote.basis==='exchange-ticker'?'交易所报价':'K线窗口参考价'}</dt><dd>{quote(o.quote.price)} · {o.quote.exchangeTime?at(o.quote.exchangeTime):'成交时刻未知'}</dd>
 <dt>末根K线参考价</dt><dd>{quote(o.reference.price)} · {o.reference.closed?'已收盘':'形成中，不能视作收盘确认'}</dd>
 <dt>结构与分析指标</dt><dd>最近连续 {o.closed.bars} 根已收盘K线；最近收盘 {quote(o.closed.price)}{o.closed.closedAt?' · '+at(o.closed.closedAt):' · 收盘时刻未知'}</dd>
 <dt>交易所价格步长</dt><dd>{o.priceScale?`${price(o.priceScale.tickSize)} ${unit}`:'历史记录未提供，不能由小数位推断'}；研究参考价保留原值，显示格式不改变计算。</dd>
 <dt>成交量依据</dt><dd>{o.volume.status==='missing'?`缺失 ${o.volume.missingBars} 根，未知不等于0`:`已知0量 ${o.volume.zeroBars}/${o.volume.bars} 根`}{o.volume.vwapAvailable?'；VWAP按连续收盘窗口计算':'；VWAP无定义或量依据不足'}</dd>
 <dt>核验</dt><dd>{o.provenance?.verification==='server-fetched'?'服务端公共行情':submitted?'提交的图表快照，服务端未独立核验':'历史记录未保留核验信息'}</dd></dl>
 {o.gaps.map(g=><p key={g.from}>采样缺口 {at(g.from)} — {at(g.to)}，缺少 {g.missingBars} 根；未补造K线，结构不跨缺口。</p>)}
 {o.quality&&<p>采集时数据{o.quality.status==='live'?'可用':o.quality.status==='partial'?'部分可用':o.quality.status==='stale'?'已陈旧':'不可用'}；这是该次快照的状态。</p>}
 {o.quality?.warnings.map((w,n)=><p key={n}>{w}</p>)}
 </details>;
}
