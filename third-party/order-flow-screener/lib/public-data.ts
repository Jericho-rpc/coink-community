export async function publicMarketJson<T>(url: string | URL, options: { method?: 'POST'; signal?: AbortSignal } = {}): Promise<T> {
  const timeout = AbortSignal.timeout(8_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(url, { method: options.method ?? 'GET', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error('浏览器无法连接交易所公开接口');
  }
  if (!response.ok) throw new Error(`交易所公开接口暂不可用（HTTP ${response.status}）`);
  return response.json() as Promise<T>;
}
