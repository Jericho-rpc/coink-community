export const MAP_ROOT = '/liquidity';
export const MAP_ENTRY = `${MAP_ROOT}/index.html`;
export const MAP_TUNNEL = 'http://127.0.0.1:18762';

// The real app runs sockets and WASM in workers. Workers also receive this policy.
const feeds = [
  'https://api.binance.com', 'https://data-api.binance.vision', 'https://data.binance.vision',
  'https://fapi.binance.com', 'https://dapi.binance.com', 'https://api.bybit.com', 'https://www.okx.com',
  'https://api.bitget.com', 'https://www.deribit.com', 'https://api.hyperliquid.xyz', 'https://api.exchange.coinbase.com',
  'https://api.gateio.ws', 'https://contract.mexc.com', 'https://api.mexc.com',
  'wss://stream.binance.com:9443', 'wss://stream.binance.com', 'wss://data-stream.binance.vision',
  'wss://fstream.binance.com', 'wss://ws-fapi.binance.com', 'wss://stream.bybit.com', 'wss://ws.okx.com:8443',
  'wss://ws.okx.com', 'wss://ws.bitget.com', 'wss://www.deribit.com', 'wss://api.hyperliquid.xyz',
  'wss://ws-feed.exchange.coinbase.com', 'wss://contract.mexc.com',
  'wss://api.gateio.ws', 'wss://fx-ws.gateio.ws', 'https://api.kucoin.com', 'https://api-futures.kucoin.com',
  'wss://x-push-spot.kucoin.com', 'wss://x-push-futures.kucoin.com',
  'https://api.kraken.com', 'https://futures.kraken.com', 'https://api.huobi.pro',
  'wss://ws.kraken.com', 'wss://futures.kraken.com', 'wss://api.huobi.pro', 'wss://api-aws.huobi.pro',
  'wss://api.hbdm.com', 'https://api.hbdm.com',
  'https://levels.liquiditymapper.com', 'https://history.liquiditymapper.com', 'https://plus.liquiditymapper.com',
  'https://api.telegram.org', 'https://ntfy.sh', 'https://discord.com/api/webhooks/',
];
export const mapPolicy = `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self' blob: ${feeds.join(' ')}; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`;
