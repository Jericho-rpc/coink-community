import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Copy, X } from 'lucide-react';
import { dappLinks, mobileDestination } from './mobileWallet';
import './mobileWallet.css';

// Use genuine anchor taps: iOS can discard navigation if it happens after
// fetching an icon, importing a connector, or waiting for an async effect.
export function MobileWalletChooser({ zh, dismiss }: { zh: boolean; dismiss: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [copy, setCopy] = useState<'copied' | 'manual'>();
  const page = new URL(location.href);
  const destination = mobileDestination(page);
  const links = dappLinks(page);
  useLayoutEffect(() => {
    const picker = modal.current!;
    picker.showModal();
    return () => picker.close();
  }, []);
  async function copyAddress() {
    if (!destination) return;
    try {
      await navigator.clipboard.writeText(destination);
      setCopy('copied');
    } catch {
      setCopy('manual');
    }
  }
  return <dialog className="coink-wallet-launch" ref={modal} aria-labelledby="wallet-launch-title"
    onCancel={dismiss} onClick={e => { if (e.target === e.currentTarget) dismiss(); }}>
    <section>
      <header>
        <h2 id="wallet-launch-title">{zh ? '在钱包中打开 CoinK' : 'Open CoinK in your wallet'}</h2>
        <button type="button" onClick={dismiss} aria-label={zh ? '关闭' : 'Close'}><X size={19} /></button>
      </header>
      {destination ? <>
        <p>{zh ? '选择已安装的钱包。打开后，如需登录请先登录，再点「连接钱包」授权。连接只在钱包内生效。'
          : 'Choose an installed app. Sign in if needed, then tap Connect wallet. The connection stays in the wallet browser.'}</p>
        {links.map(({ href, name }) => <a href={href} key={name} rel="noreferrer noopener" referrerPolicy="no-referrer">
          {name}<ArrowUpRight size={17} aria-hidden />
        </a>)}
        <p>{zh ? '钱包没有打开？复制地址，在钱包的 DApp 浏览器中打开。' : 'Didn’t open? Paste the address into your wallet’s DApp browser.'}</p>
        <button type="button" className="coink-wallet-copy" onClick={copyAddress}>
          <Copy size={16} aria-hidden /><span role="status">{copy === 'copied' ? (zh ? '已复制' : 'Copied') : destination}</span>
        </button>
        {copy === 'manual' && <p role="status">{zh ? '请长按复制：' : 'Press and hold to copy: '}{destination}</p>}
      </> : <p>{zh ? '当前本地地址无法在其他应用里打开。请使用当前设备的钱包扩展，或在钱包内打开可访问的 HTTPS 站点。'
        : 'This local address cannot open in another app. Use a browser wallet here, or open a reachable HTTPS site inside your wallet.'}</p>}
    </section>
  </dialog>;
}
