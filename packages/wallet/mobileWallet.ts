/** Match RainbowKit's phone/iPad picker, including iPadOS desktop user agents. */
export function mobileDevice(device: Pick<Navigator, 'platform' | 'userAgent' | 'maxTouchPoints'>) {
  return /Android|iPhone|iPad|iPod/i.test(device.userAgent) ||
    (device.platform === 'MacIntel' && device.maxTouchPoints > 1);
}

export function walletTransport(mobile: boolean, injected: boolean, configured?: string) {
  if (!mobile) return { kind: 'desktop' } as const;
  if (injected) return { kind: 'injected' } as const;
  const projectId = configured?.trim();
  if (projectId && /^[a-f0-9]{32}$/i.test(projectId) && !/^0+$/.test(projectId)) {
    return { kind: 'relay', projectId } as const;
  }
  return { kind: 'dapp' } as const;
}

// Wallet browsers are separate origins of storage. Only hand off the public
// workspace route, never a callback URL, private query, signature or session.
export function mobileDestination(page: URL) {
  if (page.protocol !== 'https:' || page.username || page.password ||
    /^(?:localhost|127\.[\d.]+|\[::1\])$/i.test(page.hostname)) return null;
  const path = ['/data', '/ai', '/news', '/chart'].includes(page.pathname) ? page.pathname : '/data';
  return page.origin + path;
}

export function dappLinks(page: URL) {
  const destination = mobileDestination(page);
  if (!destination) return [];
  const url = encodeURIComponent(destination);
  // Binance's universal link opens the mini-app browser (Base = 8453).
  const binance = 'bnc://app.binance.com/mp/app?appId=yFK5FCqYprrXDiVFbhyRx7' +
    `&startPagePath=${btoa('/pages/browser/index')}&startPageQuery=${btoa(`url=${destination}&defaultChainId=8453`)}`;
  return [
    { name: 'MetaMask', href: `https://link.metamask.io/dapp/${destination.slice('https://'.length)}` },
    { name: 'Binance Wallet', href: `https://app.binance.com/en/download?_dp=${encodeURIComponent(btoa(binance))}` },
    { name: 'OKX Wallet', href: `https://web3.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${url}`)}` },
    { name: 'Trust Wallet', href: `https://link.trustwallet.com/open_url?coin_id=60&url=${url}` },
    { name: 'Bitget Wallet', href: `https://bkcode.vip?action=dapp&url=${url}` },
    { name: 'Coinbase Wallet', href: `https://go.cb-w.com/dapp?cb_url=${url}` },
  ];
}
