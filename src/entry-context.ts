import { MARKET_INTERVALS } from '../shared/market-intervals';
const views = new Set(['workspace','liquidity','order-flow','history','account','plans','alerts','strategies','automations','inbox','memory','reports','journal','news','developer']);
const intervals: ReadonlySet<string> = new Set(MARKET_INTERVALS);
export function researchTarget(input: string, origin = window.location.origin) {
  try {
    const url = new URL(input, origin);
    if (url.origin !== origin || url.pathname !== '/' || url.username || url.password) return '/';
    const result = new URL('/', origin), requested = url.searchParams.get('view'), symbol = url.searchParams.get('symbol'), interval = url.searchParams.get('interval');
    // Keep saved links and sign-in return targets on the single live terminal.
    const view = requested==='brief' ? 'workspace' : requested;
    if (view && views.has(view)) result.searchParams.set('view',view);
    const feature=url.searchParams.get('open');
    if(view==='workspace'&&(feature==='research'||feature==='data-market'))result.searchParams.set('open',feature);
    if (symbol && /^[A-Z0-9]{2,30}$/.test(symbol)) result.searchParams.set('symbol',symbol);
    if (interval && (intervals.has(interval) || view==='workspace'&&interval==='30m')) result.searchParams.set('interval',interval);
    return result.pathname + result.search;
  } catch { return '/'; }
}
export function initialResearchTarget() {
  const url = new URL(researchTarget(window.location.href), window.location.origin);
  const explicitMarket = url.searchParams.has('symbol') || url.searchParams.has('interval') || ['order-flow','workspace'].includes(url.searchParams.get('view')??'');
  return {view:url.searchParams.get('view')||(explicitMarket?'workspace':'liquidity'),symbol:url.searchParams.get('symbol')||'BTCUSDT',interval:url.searchParams.get('interval')||'1h',explicitMarket};
}
