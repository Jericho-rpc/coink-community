type Upstream = 'agentSpot' | 'agentDerivatives' | 'agentOrderFlow';
type Observation = { status: 'available' | 'partial' | 'unavailable'; observedAt: number };

// Passive observations for this process only. No symbols, owner, request, payload
// or credential are retained. Health and discovery never contact a provider.
const recent: Partial<Record<Upstream, Observation>> = {};
export function observeMarket(channel: Upstream, status: Observation['status']) {
  recent[channel] = { status, observedAt: Date.now() };
}

export function marketCapabilities(enabled: boolean, localHistory: boolean, orderFlow = enabled) {
  function agent(id: Upstream, sources: string[], available = enabled) {
    const last = available ? recent[id] : undefined;
    const age = last ? Date.now() - last.observedAt : Infinity;
    return {
      status: available ? 'enabled' : 'disabled', mode: 'on-demand', sources,
      observation: !available ? 'not-applicable' : !last ? 'not-probed' : age > 90_000 || age < 0 ? 'stale' : last.status,
      observedAt: last ? new Date(last.observedAt).toISOString() : null,
    };
  }
  return {
    browserChart: { status: 'enabled', mode: 'browser-direct', observation: 'not-probed' },
    legacyMarket: { status: 'disabled', path: '/api/market', code: 'server_market_disabled', replacement: '/api/v1/market' },
    agentSpot: { ...agent('agentSpot', ['binance']), path: '/api/v1/market' },
    agentDerivatives: { ...agent('agentDerivatives', ['binance', 'okx']), path: '/api/v1/derivatives' },
    agentOrderFlow: { ...agent('agentOrderFlow', ['binance'], enabled && orderFlow), method: '订单流',
      paths: ['/api/v1/evidence', '/api/v1/analysis'], sample: 'spot-aggregate-trades', maxRecords: 1000,
      maxAgeMs: 30000, cvdBaseline: 'sample-start', missingDataCode: 'order_flow_unavailable' },
    historyRecorder: { status: localHistory ? 'optional' : 'disabled', mode: 'local-process',
      ...(localHistory ? { path: '/api/market-archive/health', observation: 'not-probed' } : {}) },
    hostedHistory: { status: 'optional', mode: 'provider-opt-in', observation: 'not-probed' },
  };
}
