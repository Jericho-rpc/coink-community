import catalog from '../../../shared/finance17.json';
import { useEffect, useState } from 'react';
import { getScopedItem, setScopedItem } from '../../../src/storage';
import { useText } from '../../../src/language';
import { steps, type MarketStudy } from '../../../shared/market-study';
import '../../../src/components/QuoteInvitation.css';

type Offer = NonNullable<MarketStudy['offer']>;
export function QuerySpan({ params }: { params: Record<string, string> }) {
  const t = useText();
  const count = Number(params.size),
    unit = steps[params.interval as keyof typeof steps];
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(unit) || !unit) return null;
  const minutes = (count * unit) / 60000;
  const span =
    minutes >= 1440
      ? (minutes / 1440).toFixed(2).replace(/\.00$/, '') + t(' 天', ' days')
      : minutes + t(' 分钟', ' min');
  return (
    <small>
      {t('查询参数', 'Query')}: {params.interval} × {count} · {t('约', 'about ')}
      {span}
      {t('，实际覆盖以返回数据为准。', '. Actual coverage may vary.')}
    </small>
  );
}
export function QuoteInvitation({ offer, id }: { offer: Offer; id: string }) {
  const t = useText(),
    key = 'coink:declined-quotes';
  function declines(): Record<string, number> {
    try {
      return JSON.parse(getScopedItem(key) || '{}') || {};
    } catch {
      return {};
    }
  }
  const [hidden, hide] = useState(() => offer.expires <= Date.now() || declines()[id] === offer.expires);
  useEffect(() => {
    if (hidden) return;
    const timer = setTimeout(() => hide(true), Math.max(0, offer.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [hidden, offer.expires]);
  if (hidden || !offer.path.startsWith('v17-')) return null;
  const item=catalog.find(r=>r.id===offer.path), plan=item?.method==='api';
  function decline() {
    hide(true);
    try {
      const active = Object.entries(declines())
        .filter(([, exp]) => exp > Date.now())
        .slice(-49);
      setScopedItem(key, JSON.stringify({ ...Object.fromEntries(active), [id]: offer.expires }));
    } catch {
      /* still dismissed in this view */
    }
  }
  return (
    <section className="quote-invitation">
      <strong>{plan?t('套餐数据申请 · 尚未查询','API plan · not queried'):t('付费数据申请 · 未付款', 'Data request · unpaid')}</strong>
      <p>{offer.purpose}</p>
      <small>
        {item?.source} · {item?.title} · {plan?'API Key':'Base USDC'}
      </small>
      <small>{Object.entries(offer.params).map(([k,v])=>k+'='+v).join(' · ')}</small>
      <QuerySpan params={offer.params} />
      <small>
        {t('申请有效至', 'Expires')} · {new Date(offer.expires).toLocaleString()}
      </small>
      <small>
        {plan?t('确认参数后手动查询，会使用一次套餐。只在许可范围内交给 AI。','Review before using your plan. Share only licensed data.'):t(
          '可在报价页调整参数。钱包签名前不会扣款。',
          'Review parameters before signing. No charge to view a quote.',
        )}
      </small>
      <div>
        <button type="button" onClick={decline}>
          {plan?t('拒绝','Decline'):t('本次不购买', 'Decline')}
        </button>
        <button
          type="button"
          onClick={() => {
            if (offer.expires > Date.now())
              window.dispatchEvent(new CustomEvent('coink:offer', { detail: offer }));
            else hide(true);
          }}
        >
          {plan?t('核对参数与授权','Review access'):t('查看报价并授权', 'Review quote & authorize')}
        </button>
      </div>
    </section>
  );
}
