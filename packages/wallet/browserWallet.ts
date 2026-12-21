import { createConnector, injected } from 'wagmi';
import type { EIP6963ProviderDetail } from 'mipd';
type InjectedProvider = NonNullable<Awaited<ReturnType<ReturnType<ReturnType<typeof injected>>['getProvider']>>>;

export type WalletIssue =
  | 'WALLET_WAIT'
  | 'WALLET_PENDING_CONNECTION'
  | 'WALLET_REJECT'
  | 'WALLET_TIMEOUT'
  | 'WALLET_NETWORK_READ'
  | 'WALLET_EXTENSION'
  | '';
export function walletIssue(err: unknown): WalletIssue {
  // Viem and injected wallets may each wrap the original EIP-1193 error.
  for(let depth=0; depth<5 && err && typeof err==='object'; depth++) {
    const e=err as {code?:number;name?:string;cause?:unknown;message?:string};
    // WalletConnect v2 may report USER_REJECTED directly instead of EIP-1193's 4001.
    if([4001,5000].includes(Number(e.code)) || e.name==='UserRejectedRequestError') return 'WALLET_REJECT';
    if(Number(e.code)===-32002 || e.name==='ResourceUnavailableRpcError') return 'WALLET_PENDING_CONNECTION';
    if(e.name==='TimeoutError' || /(?:proposal expired|request timed out)/i.test(e.message??'')) return 'WALLET_TIMEOUT';
    err=e.cause;
  }
  return 'WALLET_EXTENSION';
}

// Binance can announce a different EIP-6963 wrapper from its own EVM bridge.
// Match by RDNS, never by display name or whichever wallet owns window.ethereum.
// Keep the chosen instance for the whole session; no fallback after a prompt.
export const binanceRdns = 'com.binance.wallet';
function resolveBridge(detail: EIP6963ProviderDetail): InjectedProvider {
  if (typeof window !== 'undefined' && detail.info.rdns === binanceRdns) {
    const native = (window as Window & { binancew3w?: { ethereum?: InjectedProvider } }).binancew3w?.ethereum;
    if (typeof native?.request === 'function' && typeof native.on === 'function') return native;
  }
  return detail.provider as InjectedProvider;
}

// Only bound connection reads are timed. Never wrap, retry or cancel payment RPCs.
export function binanceExtension(
  detail: EIP6963ProviderDetail,
  notify: (code: WalletIssue) => void,
  limits = { chain: 8000, accounts: 45000, hint: 5000, transition: 250 },
) {
  let pending: AbortController | undefined;
  function cancel() {
    pending?.abort();
    pending = undefined;
    notify('');
  }
  async function attempt<T>(kind: 'chain' | 'accounts', read: () => Promise<T>): Promise<T> {
    if (pending) throw Object.assign(new Error('Request pending'), { code: -32002 });
    const controller = (pending = new AbortController());
    const start = Date.now();
    notify('');
    let timedOut = false;
    const end = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, limits[kind]);
    const hint = kind === 'accounts' ? setTimeout(() => notify('WALLET_WAIT'), limits.hint) : undefined;
    try {
      const aborted = new Promise<never>((_, reject) =>
        controller.signal.addEventListener('abort', () => reject(new Error('Wallet connection ended')), {
          once: true,
        }),
      );
      const result = await Promise.race([read(), aborted]);
      controller.signal.throwIfAborted();
      notify('');
      return result;
    } catch (e) {
      clearTimeout(hint);
      clearTimeout(end);
      // RainbowKit compact resets connectionError as the detail step opens (50 ms).
      // Deliver immediate rejections after that transition so its native Retry stays visible.
      const remaining = limits.transition - (Date.now() - start);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      if (pending === controller)
        notify(timedOut ? (kind === 'chain' ? 'WALLET_NETWORK_READ' : 'WALLET_TIMEOUT') : walletIssue(e));
      throw e;
    } finally {
      clearTimeout(end);
      clearTimeout(hint);
      if (pending === controller) pending = undefined;
    }
  }
  const { info } = detail;
  const connector = createConnector((config) => {
    const raw = resolveBridge(detail);
    const guarded: InjectedProvider = {
      on: raw.on.bind(raw),
      removeListener:
        raw.removeListener?.bind(raw) ??
        (raw as { off?: InjectedProvider['removeListener'] }).off?.bind(raw) ??
        (() => {}),
      request: ((args: { method: string; params?: unknown }) => {
        if (args.method === 'eth_chainId') return attempt('chain', () => raw.request({ method: 'eth_chainId' }));
        if (args.method === 'eth_requestAccounts')
          return attempt('accounts', async () => {
            const accounts = await raw.request({ method: 'eth_requestAccounts' });
            if (!Array.isArray(accounts) || !accounts.length) throw Error('No wallet account');
            return accounts;
          });
        return Reflect.apply(raw.request, raw, [args]);
      }) as InjectedProvider['request'],
    };
    const wallet = injected({ shimDisconnect: false, target: { ...info, id: info.rdns, provider: guarded } })(
      config,
    );
    let linked = false;
    const accountsChanged = wallet.onAccountsChanged.bind(wallet);
    const disconnected = wallet.onDisconnect.bind(wallet);
    // Ignore unsolicited or late events after a cancelled approval.
    wallet.onConnect = async () => {};
    wallet.onAccountsChanged = (accounts) => {
      if (linked) accountsChanged(accounts);
    };
    wallet.onDisconnect = async (error) => {
      linked = false;
      await disconnected(error);
    };
    return {
      ...wallet,
      rdns: info.rdns,
      setup: async () => {},
      async disconnect() {
        linked = false;
        await wallet.disconnect();
      },
      async connect(options) {
        // No network change during account approval. RainbowKit handles Base separately.
        const result = await wallet.connect({ ...options, chainId: undefined });
        linked = true;
        return result;
      },
    };
  });
  return { connector, cancel };
}
