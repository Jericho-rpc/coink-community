import { useEffect, useRef, useState } from 'react';
import { useText } from '../ui/language';
import { SlideToConfirm } from '../ui/SlideToConfirm';
import { PaymentSuccessWave } from './PaymentSuccessWave';
import './QuotedPayment.css';

type Offer = { id: string; amount: string; expires: number; payee: string; enabled: boolean };
// The parent keys this component by endpoint, parameter set and connected wallet.
// Only a fresh verified quote enables a gesture; rerenders never start a purchase.
export function QuotedPayment<Q extends Offer>({load, pay, balance, wallet, confirmed, confirmedAmount, onNewPurchase, onFailure, connect, heading, description}: {
  load: (signal: AbortSignal) => Promise<Q>;
  pay: (quote: Q) => void | Promise<boolean | void>;
  balance?: string;
  wallet?: string;
  connect?: () => void;
  confirmed?: string;
  confirmedAmount?: string;
  heading?: string;
  description?: string;
  onNewPurchase?: () => void;
  onFailure?: (error: unknown) => void;
}) {
  const t = useText();
  const [quote, setQuote] = useState<Q>();
  const [error, setError] = useState('');
  const [retry, refresh] = useState(0);
  const [committed, commit] = useState(false);
  const locked = useRef(false);
  const source = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirmed) return;
    const controller = new AbortController();
    const {signal} = controller;
    let expiry: number | undefined;
    const timer = window.setTimeout(async () => {
      try {
        const q = await load(signal);
        if (signal.aborted) return;
        if (!q.id || !Number.isFinite(q.expires) || q.expires <= Date.now()) throw Error(t('报价已过期','Quote expired'));
        setQuote(q);
        expiry = window.setTimeout(() => {
          if (!locked.current) { setQuote(undefined); setError(t('报价已过期','Quote expired')); }
        }, q.expires - Date.now());
      } catch (cause) {
        if (!signal.aborted) {
          setError(cause instanceof Error ? cause.message : t('报价暂不可用','Quote unavailable'));
          onFailure?.(cause);
        }
      }
    }, 360);
    return () => { controller.abort(); clearTimeout(timer); clearTimeout(expiry); };
  }, [retry]);
  if (error && !confirmed) return <div className="quote-issue" role="alert">{error} <button type="button" onClick={() => {setError('');refresh(n=>n+1)}}>{t('重新报价','Refresh quote')}</button></div>;
  if (!quote && !confirmed) return <p role="status">{t('正在读取报价…','Checking price…')}</p>;
  const insufficient = !!balance && parseFloat(balance) < Number(quote?.amount);
  const total = quote?.amount ?? confirmedAmount;
  return <PaymentSuccessWave source={source} title={confirmed} total={total ? total + ' USDC' : undefined}
    description={description} onNewPurchase={onNewPurchase} newPurchaseLabel={t('再次查询','New purchase')}>
    {quote ? <section className="quote-pay" aria-label={t('付款确认','Payment confirmation')}>
    {heading && <header className="quote-heading">
      <h1>{heading}</h1>
      {description && <p>{description}</p>}
    </header>}
    <div className="quote-line"><span>{t('本次付款','Total')}</span><strong>{quote.amount} USDC</strong></div>
    <div className="quote-line"><span>Base</span><span>{t('有效至 ','Expires ')}{new Date(quote.expires).toLocaleTimeString()}</span></div>
    {wallet && <p>{t('付款钱包','Wallet')} · {wallet}</p>}
    <p>{t('收款方','Payee')} · {quote.payee}</p>
    {!quote.enabled ? <p>{t('当前报价不允许付款','Payment not available')}</p> : connect ? <button type="button" onClick={connect}>{t('连接钱包','Connect wallet')}</button> : insufficient && !committed ? <p role="alert">{t('USDC 余额不足','Insufficient USDC')}</p> :
      <SlideToConfirm buttonRef={source} key={quote.id} width={360} label={t('滑动付款','Slide to pay')} pending={t('等待确认','Awaiting confirmation')}
        onConfirm={() => {
          if (locked.current || !quote.enabled || insufficient) return;
          if (Date.now() >= quote.expires) { setQuote(undefined); setError(t('报价已过期','Quote expired')); return; }
          locked.current = true;
          commit(true);
          const retryPayment = () => {
            locked.current = false;
            setQuote(undefined);
            commit(false);
            setError(t('未收到成功回执，请先核对订单。','No success receipt. Check the order first.'));
          };
          void (async () => {
            try {
              if (await pay(quote) === false) retryPayment();
            } catch {
              retryPayment();
            }
          })();
        }}/>
    }
    <span role="status" className="quote-status">{committed ? t('请等待付款结果，请勿重复提交。','Awaiting payment result. Do not resubmit.') : ''}</span>
    </section> : null}
  </PaymentSuccessWave>;
}
