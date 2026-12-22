import { DistortionWave } from 'distortion-waves';
import { Check } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';

export function PaymentSuccessWave({source, title, total, description, onNewPurchase, newPurchaseLabel, children}: {
  source: RefObject<HTMLButtonElement | null>;
  title?: string;
  total?: string;
  description?: string;
  onNewPurchase?: () => void;
  newPurchaseLabel: string;
  children: ReactNode;
}) {
  return <DistortionWave
    className="payment-wave"
    type="vertical"
    palette="colorful"
    revealed={!!title}
    source={source}
    reducedMotion="system"
    revealedContent={<div className="payment-wave-receipt" aria-hidden={!title}>
      <div className="payment-wave-mark"><Check size={22} aria-hidden="true" /></div>
      <strong role={title ? 'status' : undefined}>{title}</strong>
      <span>{total}</span>
      {description && <span>{description}</span>}
      {title && onNewPurchase && <button type="button" onClick={onNewPurchase}>{newPurchaseLabel}</button>}
    </div>}
  >
    {children}
  </DistortionWave>;
}
