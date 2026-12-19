import { webGet, type Fetcher } from '../shared/history.ts';

// Use the actual chart history request. A failed WebSocket or a CORS error
// alone does not establish a country restriction.
const failures = new Map<string,{at:number;reason:'restricted'|'limited'|'unavailable'}>();
export const chartHistoryGet: Fetcher = async (url, init) => {
  if (!url.startsWith('https://fapi.binance.com/fapi/v1/klines?')) return webGet(url, init);
  const id = 'binance:' + new URL(url).searchParams.get('symbol');
  const at = performance.now();
  try {
    const result = await webGet(url, init);
    if (at >= (failures.get(id)?.at ?? 0)) failures.delete(id);
    return result;
  } catch (e) {
    const {status, body} = e as {status?:number;body?:string};
    if (!init?.signal?.aborted && at >= (failures.get(id)?.at ?? 0)) {
      const reason = status === 451 || /restricted location/i.test(body ?? '') ? 'restricted'
        : status === 429 || status === 418 ? 'limited' : 'unavailable';
      failures.set(id, {at,reason});
    }
    throw e;
  }
};
export function historyHint(id:string, zh:boolean) {
  const item = failures.get(id);
  if (!item || performance.now()-item.at > 125000) return '';
  if (item.reason === 'limited') return zh ? '币安历史 K 线请求受限频，将自动重试' : 'Binance history rate limited · retrying automatically';
  if (item.reason === 'restricted') return zh ? '币安永续历史 K 线受地区限制 · 可在「市场」切换交易所' : 'Binance futures history restricted in this region · change venue in Market';
  return zh ? '币安永续历史接口不可达 · 请检查网络或地区可用性' : 'Binance futures history unavailable · check network or regional access';
}
