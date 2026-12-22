import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useText } from '../ui/language';
import './QuotedPayment.css';

export function PaymentDialog({children, trigger, disabled}: {children: ReactNode | ((close: () => void) => ReactNode); trigger?: string; disabled?: boolean}) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [requested, setRequested] = useState(false);
  const title = t('确认付款', 'Confirm payment');
  const close = () => dialog.current?.close();

  return <>
    <button type="button" className="payment-dialog-trigger" aria-haspopup="dialog" disabled={disabled} onClick={() => {
      dialog.current?.showModal();
      setRequested(true);
    }}>{trigger ?? title}</button>
    {createPortal(<dialog ref={dialog} className="payment-dialog" aria-label={title} onClick={event => {
      if (event.target === event.currentTarget) close();
    }}>
      <div className="payment-dialog-card">
        <button type="button" className="payment-dialog-close" aria-label={t('关闭','Close')} onClick={close}>
          <X size={17} aria-hidden="true"/>
        </button>
        {requested && (typeof children === 'function' ? children(close) : children)}
      </div>
    </dialog>, document.body)}
  </>;
}
