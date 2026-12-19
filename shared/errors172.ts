export const reasons = {
  NET_OFFLINE: ['浏览器报告已离线，请检查网络连接', 'Browser offline. Check your connection'],
  NET_TIMEOUT: ['连接超时，请检查网络或稍后重试', 'Connection timed out. Check network or retry'],
  NET_FETCH: [
    '浏览器未收到响应，请检查网络、代理或拦截设置',
    'No response. Check network, proxy or blocking rules',
  ],
  AUTH_EXPIRED: ['登录已过期，请重新登录', 'Session expired. Sign in again'],
  AUTH_DENIED: ['访问受限，请核对账户权限', 'Access denied. Check permissions'],
  AUTH_REGION: ['当前地区不支持此服务', 'Service unavailable in this region'],
  AUTH_INVALID: ['账户服务返回格式异常', 'Invalid account response'],
  SYS_RATE: ['请求过于频繁，请稍后再试', 'Rate limited. Retry later'],
  SYS_SERVER: ['服务端暂时不可用', 'Service unavailable'],
  SYS_UNKNOWN: ['原因未确认，请自检后提交报告', 'Unknown issue. Run checks and report'],
  AI_LOST: ['正在重新接入原研究，不会重新提交', 'Reconnecting to original research without resubmitting'],
  AI_STOP: ['原研究已停止，续答可能产生费用', 'Research stopped. Continuing may incur charges'],
  AI_MODEL: ['模型服务异常，请检查设置和用量', 'Check model settings and usage'],
  MARKET_STALE: ['行情更新延迟，请检查交易所连接', 'Market data delayed. Check exchange connection'],
  DATA_KEY: ['请更新数据源密钥', 'Update provider key'],
  DATA_PLAN: ['请核对套餐权限', 'Check provider plan'],
  DATA_UPSTREAM: ['数据源暂时不可用', 'Provider unavailable'],
  WALLET_FUNDS: ['USDC 余额不足，请核对报价', 'Insufficient USDC. Check the quote'],
  WALLET_CHAIN: ['请切换至 Base', 'Switch to Base'],
  WALLET_REJECT: ['已取消钱包操作', 'Wallet action cancelled'],
  WALLET_PENDING: ['请核对订单，暂勿重复付款', 'Check order before retrying payment'],
} as const;
export type Issue = keyof typeof reasons;
export function classify(cause: unknown, online: boolean): Issue {
  const e = cause as { name?: string; status?: number; code?: string; data?:{code?:string} };
  const s = e?.status;
  if (s === 401) return 'AUTH_EXPIRED';
  if (s === 451 || (e?.code??e?.data?.code) === 'region_unsupported') return 'AUTH_REGION';
  if (s === 403) return 'AUTH_DENIED';
  if (s === 429) return 'SYS_RATE';
  if (s && s >= 500) return 'SYS_SERVER';
  if (!online) return 'NET_OFFLINE';
  if (e?.name === 'TimeoutError' || e?.name === 'ApiTimeoutError') return 'NET_TIMEOUT';
  if (e?.name === 'TypeError') return 'NET_FETCH';
  if (e?.name === 'SyntaxError') return 'AUTH_INVALID';
  return 'SYS_UNKNOWN';
}
