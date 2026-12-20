import { binanceExtension, binanceRdns, walletIssue, type WalletIssue } from '../../src/ui/terminal/browserWallet';
import { useLayoutEffect, useState, useSyncExternalStore, useRef, useEffect } from 'react';
import {
  RainbowKitProvider,
  connectorsForWallets,
  darkTheme,
  lightTheme,
  useConnectModal,
  useChainModal,
  useAccountModal,
  type WalletList,
} from '@rainbow-me/rainbowkit';
import {
  injectedWallet,
  binanceWallet,
  metaMaskWallet,
  okxWallet,
  rabbyWallet,
  coinbaseWallet,
  bitgetWallet,
  trustWallet,
  tokenPocketWallet,
} from '@rainbow-me/rainbowkit/wallets';
import {
  createConfig,
  custom,
  useAccount,
  useConfig,
  createConnector,
  injected,
  useReadContract,
  WagmiProvider,
} from 'wagmi';
import { getAccount } from 'wagmi/actions';
import { base } from 'wagmi/chains';
import { erc20Abi, formatUnits } from 'viem';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../src/language';
import { createStore } from 'mipd';
import { accountSessionVersion, onStorageScopeChange, storageScopeVersion } from '../../src/storage';
import { usdc } from '../../shared/data-market';
import type { Provider, WalletSession } from '../../src/feeds/wallet';
import '@rainbow-me/rainbowkit/styles.css';

// EIP-6963 wallets are discovered by wagmi. RainbowKit's injected connector
// also covers older extension wallets. No WalletConnect relay is configured.
function createWalletClients() {
  const discovery = createStore();
  const providers = discovery.getProviders().filter((p) => p.info.icon.startsWith('data:image'));
  discovery.destroy();
  let issue: WalletIssue = '';
  const watchers = new Set<() => void>();
  const notice = {
    read: () => issue,
    subscribe: (cb: () => void) => {
      watchers.add(cb);
      return () => {
        watchers.delete(cb);
      };
    },
  };
  const detail = providers.find((p) => p.info.rdns === binanceRdns);
  const binance = detail
    ? binanceExtension(detail, (code) => {
        issue = code;
        for (const cb of watchers) cb();
      })
    : undefined;
  // Installed extensions connect through wagmi discovery. RainbowKit hides the matching
  // download entry by rdns. Discard preset SDKs and all QR/mobile transports.
  const extensions: WalletList[number]['wallets'] = brands.map(([preset, url]) => (options) => {
    const { id, name, rdns, iconUrl, iconBackground, extension } = preset(options);
    const known = providers.find(({ info }) => info.rdns === rdns || info.name === name);
    return {
      id,
      name,
      rdns: known?.info.rdns ?? rdns,
      iconUrl,
      iconBackground,
      extension,
      installed: false,
      downloadUrls: { browserExtension: url },
      createConnector: (details) =>
        createConnector((config) => ({
          ...injected({ target: { id, name, provider: () => undefined } })(config),
          ...details,
        })),
    };
  });
  const groups: WalletList = [{ groupName: 'More', wallets: extensions }];
  if (!providers.length && Reflect.get(window, 'ethereum'))
    groups.unshift({ groupName: 'Installed', wallets: [injectedWallet] });
  // Presets require a nonempty projectId even for metadata. Their WalletConnect
  // factory is never registered or called.
  const connectors = connectorsForWallets(groups, { appName: 'CoinK', projectId: 'extension-metadata-only' });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const config = createConfig({
    chains: [base],
    connectors: binance ? [binance.connector, ...connectors] : connectors,
    storage: null,
    multiInjectedProviderDiscovery: true,
    transports: {
      [base.id]: custom(
        {
          async request(req: { method: string; params?: unknown[] }): Promise<unknown> {
            const current = getAccount(config);
            if (!current.connector || current.chainId !== base.id) throw Error('Base unavailable');
            const provider = (await current.connector.getProvider()) as Provider;
            return provider.request(req);
          },
        },
        { retryCount: 0 },
      ),
    },
  });
  return { config, queryClient, notice, binance };
}
// A pending extension response from a previous Coink account must not
// populate the new account's wallet or balance cache.
let clients: ReturnType<typeof createWalletClients> | undefined;
onStorageScopeChange(() => {
  clients?.binance?.cancel();
  clients?.queryClient.clear();
  clients?.config._internal.mipd?.destroy();
  clients = undefined;
});

const brands: [WalletList[number]['wallets'][number], string][] = [
  [binanceWallet, 'https://www.binance.com/en/web3wallet'],
  [metaMaskWallet, 'https://metamask.io/download/'],
  [okxWallet, 'https://web3.okx.com/download'],
  [rabbyWallet, 'https://rabby.io/'],
  [coinbaseWallet, 'https://www.coinbase.com/wallet/downloads'],
  [bitgetWallet, 'https://web3.bitget.com/en/wallet-download'],
  [trustWallet, 'https://trustwallet.com/browser-extension'],
  [tokenPocketWallet, 'https://www.tokenpocket.pro/en/download/app'],
];
type Props = {
  request: number;
  mode: 'dark' | 'light';
  onChange: (session?: WalletSession) => void;
  onBalance: (value: string) => void;
  onStatus?: (value: string) => void;
};
function Connection({
  request,
  onChange,
  onBalance,
  onStatus,
  notice,
  binance,
}: Props & Pick<ReturnType<typeof createWalletClients>, 'notice' | 'binance'>) {
  const config = useConfig();
  const { address, chainId, connector, isConnected, isConnecting, isReconnecting } = useAccount();
  // RainbowKit owns the connect mutation. A separate useConnect() cannot see its errors.
  const cache = useQueryClient().getMutationCache();
  const [feedback, show] = useState<WalletIssue>('');
  const latest = useRef(0);
  useEffect(() => cache.subscribe(event => {
    if(event.type !== 'updated' || event.mutation.options.mutationKey?.[0] !== 'connect') return;
    const {mutationId, state} = event.mutation;
    if(state.status==='pending') { latest.current=mutationId; show(''); }
    if(latest.current!==mutationId) return;
    if(state.status==='error') {
      const issue=notice.read();
      show(issue && issue!=='WALLET_WAIT' ? issue : walletIssue(state.error));
    } else if(state.status==='success') { show(''); }
  }),[cache,notice]);
  const zh = useLanguage() === 'zh';
  const { openConnectModal, connectModalOpen } = useConnectModal();
  const issue = useSyncExternalStore(notice.subscribe, notice.read);
  useEffect(() => {
    if (connectModalOpen) return () => binance?.cancel();
  }, [connectModalOpen, binance]);
  const { openChainModal } = useChainModal();
  const { openAccountModal } = useAccountModal();
  const handled = useRef(0);
  useEffect(() => {
    if (!request || handled.current === request) return;
    const open = isConnected ? (chainId === base.id ? openAccountModal : openChainModal) : openConnectModal;
    if (!open) return;
    show('');
    handled.current = request;
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    open();
  }, [request, isConnected, chainId, openConnectModal, openAccountModal, openChainModal]);
  const ready = isConnected && chainId === base.id && !!address;
  const balance = useReadContract({
    address: usdc,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: base.id,
    query: { enabled: ready, staleTime: 15000, refetchInterval: 60000 },
  });

  useEffect(() => {
    if (isConnecting || isReconnecting) onStatus?.(zh ? '连接中…' : 'Connecting…');
    else if (isConnected && !ready)
      onStatus?.(zh ? '切换至 Base' : 'Switch to Base');
    else if (ready && balance.isError) onStatus?.(zh ? '余额暂不可用' : 'Balance unavailable');
    else onStatus?.('');
  }, [onStatus, isConnecting, isReconnecting, isConnected, ready, balance.isError, zh]);
  useLayoutEffect(() => {
    if (!ready || !connector || !address) {
      onChange(undefined);
      return;
    }
    const rev = accountSessionVersion();
    onChange({
      address,
      async provider() {
        const wallet = await connector.getProvider();
        const current = getAccount(config);
        if (
          !wallet ||
          current.address !== address ||
          current.connector?.uid !== connector.uid ||
          current.chainId !== base.id ||
          accountSessionVersion() !== rev
        )
          throw Error('钱包连接已变化 / Wallet changed');
        return wallet as Provider;
      },
    });
    return () => onChange(undefined);
  }, [ready, address, connector, onChange]);

  useLayoutEffect(() => {
    onBalance(ready && balance.data != null ? formatUnits(balance.data, 6) + ' USDC' : '');
    return () => onBalance('');
  }, [ready, balance.data, onBalance]);
  const visibleIssue=issue || feedback;
  useEffect(()=>{
    if (!feedback || connectModalOpen) return;
    const timer=setTimeout(()=>show(''),4500);
    return ()=>clearTimeout(timer);
  },[feedback,connectModalOpen]);
  if (!visibleIssue || isConnected) return null;
  const hints = {
    WALLET_WAIT: [
      '请从 Chrome 扩展菜单打开 Binance Wallet，解锁后检查连接请求。',
      'Open Binance Wallet in Chrome extensions, unlock it and check the request.',
    ],
    WALLET_PENDING_CONNECTION: [
      '钱包已有待处理请求，请先在扩展中确认或取消，再重试。',
      'Resolve the pending request in the extension before retrying.',
    ],
    WALLET_REJECT: ['已取消钱包连接。', 'Connection cancelled. You can retry.'],
    WALLET_TIMEOUT: [
      '扩展未回应。请先检查扩展中的待处理请求，再重试。',
      'No reply. Check pending requests in the extension before retrying.',
    ],
    WALLET_NETWORK_READ: [
      '扩展未返回网络。请解锁钱包，检查扩展对本站的访问权限后重试。',
      'No network response. Unlock the wallet and check extension site access.',
    ],
    WALLET_EXTENSION: [
      '钱包扩展连接失败，请解锁钱包并检查本站权限。',
      'Connection failed. Unlock the wallet and check site access.',
    ],
  };
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        bottom: 16,
        left: '50%',
        transform: 'translateX(-50%)',
        maxWidth: '92vw',
        width: 'max-content',
        borderRadius: 10,
        padding: '10px 15px',
        fontSize: 14,
        lineHeight: 1.5,
        color: 'var(--ink)',
        background: 'var(--tile)',
        boxShadow: '0 4px 24px #0003',
        pointerEvents: 'none',
        zIndex: 2147483647,
      }}
    >
      {hints[visibleIssue][zh ? 0 : 1]}
    </div>
  );
}
export default function WalletConnection(props: Props) {
  const language = useLanguage();
  const scope = useSyncExternalStore(onStorageScopeChange, storageScopeVersion);
  const { config, queryClient, notice, binance } = (clients ??= createWalletClients());
  return (
    <WagmiProvider key={scope} config={config} reconnectOnMount={false}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider
          key={props.request}
          locale={language === 'zh' ? 'zh-CN' : 'en-US'}
          initialChain={base}
          modalSize="compact"
          appInfo={{ appName: 'CoinK' }}
          theme={props.mode === 'light' ? lightTheme() : darkTheme()}
        >
          <Connection {...props} notice={notice} binance={binance} />
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
