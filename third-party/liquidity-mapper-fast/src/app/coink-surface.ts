/** CoinK serves the terminal and its public preview under the same mount. */
export function coinkSurface(): boolean {
  return typeof window !== 'undefined' && (window.name?.startsWith('coink-map:') || /^\/liquidity(?:\/|$)/.test(window.location?.pathname ?? ''));
}
