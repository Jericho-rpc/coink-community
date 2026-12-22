import { api, ApiError } from '../../src/api';
import { check402, price402, type Quote402 } from '../../shared/data-market';
import { quoteTarget } from '../../shared/providers17';
import { useText } from '../ui/language';
import { PaymentDialog } from './PaymentDialog';
import { QuotedPayment } from './QuotedPayment';

type Params = Record<string,string>;
export function verify(id: string, params: Params, q: Quote402) {
  const {url, payee} = quoteTarget(id, params), r = q.requirements;
  if (!q.id || !check402(r) || q.url !== url || r.scheme !== 'exact' || r.payTo.toLowerCase() !== payee ||
      !Number.isFinite(q.expires) || q.expires <= Date.now() || q.expires > Date.now() + r.maxTimeoutSeconds * 1000 + 5000)
    throw Error('报价已变更或过期，请重新获取 / Refresh quote');
}

export function MarketPayment({id,params,address,balance,showWallet,blocked,pay,quoted,confirmedAmount,onNewPurchase}: {
  id:string; params:Params; address?:string; balance?:string; showWallet:()=>void;
  confirmedAmount?:string;
  onNewPurchase?:()=>void;
  quoted:(quote:Quote402)=>void;
  blocked:(message:string,orderId?:string)=>void; pay:(quote:Quote402)=>Promise<boolean>;
}) {
  const t = useText();
  try { quoteTarget(id,params); }
  catch {
    return <PaymentDialog disabled trigger={t('请先填写参数','Enter parameters')}>{null}</PaymentDialog>;
  }
  return <PaymentDialog key={JSON.stringify([id,params,address])} trigger={confirmedAmount ? t('查看回执','View receipt') : undefined}>
    {close => <QuotedPayment heading={t('确认付款','Confirm payment')} wallet={address} balance={balance}
    connect={address ? undefined : () => { close(); showWallet(); }}
    confirmed={confirmedAmount ? t('付款成功','Payment successful') : undefined}
    confirmedAmount={confirmedAmount} onNewPurchase={onNewPurchase}
    load={async signal => {
      const offer = await api<Quote402>('/data-market/quote', {method:'POST',signal,body:JSON.stringify({path:id,params})});
      verify(id,params,offer);
      if (!signal.aborted) quoted(offer);
      return {id:offer.id,amount:price402(offer.requirements.amount),expires:offer.expires,payee:offer.requirements.payTo,enabled:offer.enabled === true,offer};
    }}
    onFailure={error => {
      if (error instanceof ApiError && ['existing_order','provider_access_denied'].includes(error.data?.code))
        blocked(error.message, typeof error.data?.orderId === 'string' ? error.data.orderId : undefined);
    }}
    pay={({offer}) => pay(offer)} />}
  </PaymentDialog>;
}
