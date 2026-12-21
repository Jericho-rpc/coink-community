import { binanceExtension, binanceRdns, walletIssue, type WalletIssue } from './browserWallet';
import { useLayoutEffect, useState, useSyncExternalStore, useRef, useEffect } from 'react';
import {
  RainbowKitProvider,
  connectorsForWallets,
  getWalletConnectConnector,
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
import { mobileDevice, walletTransport } from './mobileWallet';
import { MobileWalletChooser } from './MobileWalletChooser';

type Preset = WalletList[number]['wallets'][number];
// Keep one pairing transport for the native RainbowKit phone picker, with the
// selected brand's app link. Avoid wallets that offer only desktop extensions.
const relayWallets: Preset[] = [
  options => ({
    ...metaMaskWallet(options),
    mobile: { getUri: uri => `metamask://wc?uri=${encodeURIComponent(uri)}` },
    createConnector: getWalletConnectConnector(options),
  }),
  binanceWallet, okxWallet, bitgetWallet, trustWallet, tokenPocketWallet,
];

// Some in-app browsers expose only their own namespace, without window.ethereum.
function mobileBridges(): Preset[] {
  const bridges: [Preset, unknown][] = [
    [okxWallet, Reflect.get(window, 'okxwallet')],
    [bitgetWallet, Reflect.get(window, 'bitkeep')?.ethereum],
    [binanceWallet, Reflect.get(window, 'binancew3w')?.ethereum],
  ];
  return bridges.flatMap(([preset, bridge]): Preset[] => {
    if (!bridge || typeof bridge !== 'object' || typeof Reflect.get(bridge, 'request') !== 'function' ||
        typeof Reflect.get(bridge, 'on') !== 'function') return [];
    return [options => {
      const { id, name, iconUrl, iconBackground } = preset(options);
      return {
        id, name, iconUrl, iconBackground, installed: true,
        createConnector: details => createConnector(config => ({
          ...injected({ target: { id, name, provider: bridge as NonNullable<typeof window.ethereum> } })(config),
          ...details,
        })),
      };
    }];
  });
}

function createWalletClients() {
  const discovery = createStore();
  const providers = discovery.getProviders().filter((p) => p.info.icon.startsWith('data:image'));
  discovery.destroy();
  const legacy = typeof Reflect.get(window, 'ethereum')?.request === 'function';
  const mobile = mobileDevice(navigator);
  const bridges = mobile && !providers.length && !legacy ? mobileBridges() : [];
  const transport = walletTransport(mobile, !!providers.length || legacy || !!bridges.length,
    import.meta.env.VITE_WALLETCONNECT_PROJECT_ID);
  if (transport.kind === 'dapp') return undefined;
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
  // Keep the desktop download list extension-only; an absent project ID must
  // never be passed to a live relay connector.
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
  const groups: WalletList = [];
  if (transport.kind === 'relay') groups.push({ groupName: 'Popular', wallets: relayWallets });
  else if (transport.kind === 'injected' && providers.length) {
    // MobileOptions only renders RainbowKit connectors. Register the actual
    // provider, not an installed:false desktop download placeholder.
    groups.push({ groupName: 'Installed', wallets: providers.map(({ info, provider }) => () => ({
      id: info.rdns, name: info.name, iconUrl: info.icon, iconBackground: '#fff', installed: true,
      createConnector: details => createConnector(config => ({
        ...(info.rdns === binanceRdns && binance ? binance.connector : injected({
          target: { id: info.rdns, name: info.name, provider: provider as NonNullable<typeof window.ethereum> },
        }))(config),
        ...details,
      })),
    })) });
  } else if (bridges.length) {
    groups.push({ groupName: 'Installed', wallets: bridges });
  } else {
    if (!providers.length && legacy) groups.push({ groupName: 'Installed', wallets: [injectedWallet] });
    if (transport.kind === 'desktop') groups.push({ groupName: 'More', wallets: extensions });
  }
  const relay = transport.kind === 'relay';
  const connectors = connectorsForWallets(groups, {
    appName: 'CoinK', appUrl: location.origin, appIcon: location.origin + '/coink-512.png',
    projectId: relay ? transport.projectId : 'extension-metadata-only',
    walletConnectParameters: relay ? {
      // Each workspace gets a new namespace. No private account IDs in relay metadata.
      customStoragePrefix: `coink-${crypto.randomUUID()}`,
      telemetryEnabled: false,
    } : undefined,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const config = createConfig({
    chains: [base],
    connectors: binance && transport.kind === 'desktop' ? [binance.connector, ...connectors] : connectors,
    storage: null,
    multiInjectedProviderDiscovery: transport.kind === 'desktop',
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
  return { config, queryClient, notice, binance, relay };
}
// A pending extension response from a previous Coink account must not
// populate the new account's wallet or balance cache.
type WalletClients = NonNullable<ReturnType<typeof createWalletClients>>;
let clients: WalletClients | undefined;
onStorageScopeChange(() => {
  if (clients?.relay) void getAccount(clients.config).connector?.disconnect().catch(() => {});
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
}: Props & Pick<WalletClients, 'notice' | 'binance'>) {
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
      '请打开 Binance Wallet，解锁后检查连接请求。',
      'Open Binance Wallet, unlock it and check the request.',
    ],
    WALLET_PENDING_CONNECTION: [
      '钱包已有待处理请求，请先在钱包中确认或取消，再重试。',
      'Resolve the pending request in your wallet before retrying.',
    ],
    WALLET_REJECT: ['已取消钱包连接。', 'Connection cancelled. You can retry.'],
    WALLET_TIMEOUT: [
      '钱包未回应。请先检查待处理请求，再重试。',
      'No reply. Check pending requests in your wallet before retrying.',
    ],
    WALLET_NETWORK_READ: [
      '未获得网络信息。请解锁钱包，检查本站访问权限后重试。',
      'No network response. Unlock the wallet and check site access.',
    ],
    WALLET_EXTENSION: [
      '钱包连接失败，请解锁钱包并检查网络和本站权限。',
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
  const [dismissed, setDismissed] = useState(0);
  const current = (clients ??= createWalletClients());
  if (!current) return props.request === dismissed ? null : (
    <MobileWalletChooser key={props.request} zh={language === 'zh'} dismiss={() => setDismissed(props.request)} />
  );
  const { config, queryClient, notice, binance } = current;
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
