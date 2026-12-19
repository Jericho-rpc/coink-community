import { useLayoutEffect, useSyncExternalStore, useRef, useEffect } from 'react';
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
  useAccount,
  useConfig,
  createConnector,
  injected,
  useReadContract,
  WagmiProvider,
} from 'wagmi';
import { getAccount } from 'wagmi/actions';
import { base } from 'wagmi/chains';
import { custom, erc20Abi, formatUnits } from 'viem';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLanguage } from '../language';
import { createStore } from 'mipd';
import { accountSessionVersion, onStorageScopeChange, storageScopeVersion } from '../storage';
import { usdc } from '../../shared/data-market';
import type { Provider, WalletSession } from '../feeds/wallet';
import '@rainbow-me/rainbowkit/styles.css';

// EIP-6963 wallets are discovered by wagmi. RainbowKit's injected connector
// also covers older extension wallets. No WalletConnect relay is configured.
function createWalletClients() {
  const discovery = createStore();
  const providers = discovery.getProviders().filter((p) => p.info.icon.startsWith('data:image'));
  discovery.destroy();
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
  const connectors = connectorsForWallets(groups, { appName: 'Coink', projectId: 'extension-metadata-only' });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const config = createConfig({
    chains: [base],
    connectors,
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
  return { config, queryClient };
}
// A pending extension response from a previous Coink account must not
// populate the new account's wallet or balance cache.
let clients: ReturnType<typeof createWalletClients> | undefined;
onStorageScopeChange(() => {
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
};
function Connection({ request, onChange, onBalance }: Props) {
  const config = useConfig();
  const { address, chainId, connector, isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { openChainModal } = useChainModal();
  const { openAccountModal } = useAccountModal();
  const handled = useRef(0);
  useEffect(() => {
    if (!request || handled.current === request) return;
    const open = isConnected ? (chainId === base.id ? openAccountModal : openChainModal) : openConnectModal;
    if (!open) return;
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
  return null;
}
export default function WalletConnection(props: Props) {
  const language = useLanguage();
  const scope = useSyncExternalStore(onStorageScopeChange, storageScopeVersion);
  const { config, queryClient } = (clients ??= createWalletClients());
  return (
    <WagmiProvider key={scope} config={config} reconnectOnMount={false}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider
          locale={language === 'zh' ? 'zh-CN' : 'en-US'}
          initialChain={base}
          modalSize="compact"
          appInfo={{ appName: 'Coink' }}
          theme={props.mode === 'light' ? lightTheme() : darkTheme()}
        >
          <Connection {...props} />
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
