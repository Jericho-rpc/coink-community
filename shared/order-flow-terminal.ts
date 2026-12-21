export const ORDER_FLOW_TERMINAL_PATH = '/order-flow-terminal.html';
export const ORDER_FLOW_TERMINAL_MESSAGE = 'coink:order-flow-terminal:v1';
export const ORDER_FLOW_ASSETS_PATH = '/order-flow-assets';

const publicSockets = [
  'wss://stream.binance.com:9443', 'wss://stream.binance.com', 'wss://fstream.binance.com', 'wss://data-stream.binance.vision',
  'wss://stream.bybit.com', 'wss://ws.okx.com:8443', 'wss://ws.okx.com', 'wss://ws.bitget.com',
  'wss://advanced-trade-ws.coinbase.com', 'wss://api.gateio.ws', 'wss://fx-ws.gateio.ws',
  'wss://x-push-spot.kucoin.com', 'wss://x-push-futures.kucoin.com',
  'wss://ws.kraken.com', 'wss://futures.kraken.com', 'wss://api.huobi.pro', 'wss://api-aws.huobi.pro',
  'wss://api.hbdm.com', 'wss://api.hyperliquid.xyz', 'wss://www.deribit.com', 'wss://ws.finnhub.io',
].join(' ');

const chartRest = 'https://api.binance.com https://data-api.binance.vision https://fapi.binance.com https://www.okx.com https://api.bybit.com';
const chartSockets = 'wss://data-stream.binance.vision wss://stream.binance.com:9443 wss://stream.binance.com wss://fstream.binance.com wss://ws-fapi.binance.com wss://stream.bybit.com wss://ws.okx.com:8443 wss://ws.okx.com';

// Explicit WalletConnect v2 transport/verification origins for the outer app
// only. No third-party script origin and no relay in chart frame policies.
const walletVerify = 'https://verify.walletconnect.org https://verify.walletconnect.com';
const walletRelay = `wss://relay.walletconnect.org wss://relay.walletconnect.com https://rpc.walletconnect.org https://mainnet.base.org ${walletVerify}`;

export function appPageContentSecurityPolicy(terminal: boolean, challenge=false, localFrame=''): string {
  const origin=challenge?' https://challenges.cloudflare.com':'';
  const extra=origin+`; frame-src 'self' ${walletVerify}${origin}${localFrame?' '+localFrame:''}`;
  return terminal
    ? `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${publicSockets} ${chartRest} https://api.kucoin.com https://api-futures.kucoin.com https://api.hbdm.com https://api.gateio.ws https://www.deribit.com https://api.bitget.com; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`
    : `default-src 'self'; script-src 'self'${extra}; worker-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' ${chartRest} ${chartSockets} ${walletRelay}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;
}

export type OrderFlowTerminalContext = {
  sharedVenue?: import('../third-party/order-flow-screener/lib/types/market').Venue;
  feedKey?:string;
  restoreSelection?: boolean;
  symbol: string;
  interval: string;
  workspace?: string;
  source?: 'binance' | 'okx' | 'bybit';
  type?: 'spot' | 'perpetual';
};
