// v1: https://sosovalue-1.gitbook.io/sosovalue-api-doc/query-modes
// No request is made by these helpers. Dates and Unix milliseconds are not interchangeable.
export const sosoKeys = 'https://sosovalue.com/zh/developer/console/keys';
type Params = Record<string, string>;
export function sosoDefaults(path: string): Params {
  if (path.endsWith('/klines')) return { interval: '1d' };
  if (path.startsWith('/news') || path.endsWith('/pairs') || path.endsWith('/supply'))
    return { page: '1', page_size: '20' };
  if (path.startsWith('/podcasts/')) return { podcastId: 'SoSoDaily' };
  return {};
}
export function validateSoso(path: string, p: Params, now = Date.now()) {
  const bad = () => {
    throw new Error('Invalid SoSoValue parameter');
  };
  for (const key of ['page', 'page_size', 'limit', 'start_time', 'end_time']) {
    if (p[key] && (!/^[0-9]+$/.test(p[key]) || !Number.isSafeInteger(Number(p[key])) || Number(p[key]) < 1))
      bad();
  }
  if (+p.page_size > 100 || (path === '/news/pick' && +p.page_size < 20)) bad();
  const max =
    path.endsWith('/klines') || path.startsWith('/analyses/')
      ? 500
      : path.startsWith('/macro/rates/')
        ? 1000
        : path === '/etfs/summary-history'
          ? 300
          : 100;
  if (
    +p.limit > max ||
    (p.interval && p.interval !== '1d') ||
    (p.order && !['asc', 'desc'].includes(p.order))
  )
    bad();
  for (const k of ['currency_id', 'project_id']) if (p[k] && !/^[0-9]+$/.test(p[k])) bad();
  if (
    path === '/news' &&
    p.language &&
    !['en', 'zh', 'tc', 'ja', 'vi', 'es', 'pt', 'ru', 'tr', 'fr'].includes(p.language)
  )
    bad();
  if (p.category) {
    const categories = path === '/news/pick' ? p.category.split(',') : [p.category];
    if (categories.some((c) => !['1', '2', '3', '4', '7', '13'].includes(c))) bad();
  }
  if (p.podcastId && p.podcastId !== 'SoSoDaily') bad();
  if (p.country_code) {
    const code = p.country_code.toUpperCase(),
      symbol = p.symbol?.toUpperCase();
    const choices =
      code === 'US' ? 'BTC ETH SOL LTC HBAR XRP DOGE LINK AVAX DOT' : code === 'HK' ? 'BTC ETH SOL' : '';
    if (!symbol || !choices.split(' ').includes(symbol)) bad();
  }
  for (const k of ['start_date', 'end_date'])
    if (p[k]) {
      const date = Date.parse(p[k]);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(p[k]) ||
        !Number.isFinite(date) ||
        new Date(date).toISOString().slice(0, 10) !== p[k]
      )
        bad();
    }
  if (p.start_date > p.end_date || +p.start_time > +p.end_time) bad();
  const recent = (months: number) => {
    const date = new Date(now);
    const day = date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth() - months, 1);
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
    date.setUTCDate(Math.min(day, last.getUTCDate()));
    return date;
  };
  if (path.endsWith('/klines') && [+p.start_time, +p.end_time].some((t) => t < recent(3).getTime())) bad();
  if (
    path.startsWith('/etfs/') &&
    [p.start_date, p.end_date].some((t) => t && t < recent(1).toISOString().slice(0, 10))
  )
    bad();
  if (
    path.startsWith('/news') &&
    [+p.start_time, +p.end_time].some((t) => Number.isFinite(t) && t < now - 7 * 86400000)
  )
    bad();
}
export function nextSoso(path: string, p: Params, json: any): Params | undefined {
  const data = json?.data;
  if (json?.code !== 0 || !data) return;
  const { page, page_size: size, total } = data;
  if (
    (path.startsWith('/news') || path.endsWith('/pairs') || path.endsWith('/supply')) &&
    [page, size, total].every(Number.isSafeInteger) &&
    page >= 1 &&
    size > 0 &&
    page * size < total &&
    Array.isArray(data.list) &&
    data.list.length
  )
    return { page: String(page + 1), page_size: String(size) };
  if (!path.endsWith('/klines') || !Array.isArray(data) || data.length !== Number(p.limit || 100)) return;
  if (!p.start_time && !p.end_time) return; // Without a range the provider already returns the latest bars.
  const last = data.at(-1)?.timestamp;
  if (
    Number.isSafeInteger(last) &&
    last > 0 &&
    last >= Number(p.start_time || 0) &&
    last < Number(p.end_time || Date.now())
  )
    return { start_time: String(last + 1) };
}
export class SosoError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly wait = 0,
  ) {
    super(message);
  }
}
// Per credential fingerprint, scoped to this process. Server headers remain authoritative across clients.
const windows = new Map<string, { calls: number[]; until: number }>();
export function reserveSoso(id: string, now = Date.now()) {
  for (const [key, s] of windows)
    if (s.until <= now && (!s.calls.length || s.calls.at(-1)! <= now - 60000)) windows.delete(key);
  const state = windows.get(id) ?? { calls: [], until: 0 };
  state.calls = state.calls.filter((v) => v > now - 60000);
  if (state.calls.length >= 20) state.until = Math.max(state.until, state.calls[0] + 60000);
  if (state.until > now) throw limited(state.until - now);
  state.calls.push(now);
  windows.set(id, state);
}
function limited(ms: number) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  return new SosoError(
    429,
    '请求受限，' + seconds + ' 秒后重试 / Rate limited; retry in ' + seconds + 's',
    seconds,
  );
}
export function checkSoso(id: string, r: Response, body: any, now = Date.now()) {
  const reset = Number(r.headers.get('X-RateLimit-Reset'));
  const code = Number(body?.code);
  const rate = r.status === 429 || code === 42901 || code === 402901;
  if (rate || r.headers.get('X-RateLimit-Remaining') === '0') {
    const retry = Number(body?.details?.retry_after ?? r.headers.get('Retry-After'));
    const until = Math.max(
      Number.isSafeInteger(reset) ? reset : 0,
      Number.isFinite(retry) && retry > 0 ? now + retry * 1000 : 0,
    );
    const state = windows.get(id) ?? { until: 0, calls: [] };
    state.until = Math.max(state.until, until > now ? until : now + 60000);
    windows.set(id, state);
    if (rate) throw limited(state.until - now);
  }
  if (r.ok && body?.code === 0 && Object.hasOwn(body, 'data')) return;
  if (code === 500301 || r.status === 503)
    throw new SosoError(502, '供应商服务暂不可用，稍后重试 / Service temporarily unavailable');
  if (code === 500001 || r.status === 500)
    throw new SosoError(502, '供应商内部错误 / Provider internal error');
  if (code === 400102) throw new SosoError(401, '密钥过期，请重新申请 / Key expired');
  if (code === 400101 || r.status === 401)
    throw new SosoError(401, '密钥无效或已停用 / Invalid or disabled key');
  if (code === 400301 || r.status === 403)
    throw new SosoError(403, '当前密钥无权使用该接口 / Check plan access');
  if (code === 400402) throw new SosoError(404, '接口不存在 / Endpoint not found');
  if (code === 400401 || r.status === 404) throw new SosoError(404, '没有对应资源 / Resource not found');
  if ([40001, 400001, 400002, 400003].includes(code) || r.status === 400)
    throw new SosoError(400, '请核对查询参数 / Invalid parameters');
  throw new SosoError(502, '供应商响应异常 / Upstream service unavailable');
}

const captions: Record<string, [string, string]> = {
  currency_id: ['币种 ID（见币种目录）', 'Currency ID (currency list)'],
  project_id: ['项目 ID（见融资项目列表）', 'Project ID (project list)'],
  event: ['事件名（按事件目录原文填写）', 'Event name as listed'],
  country_code: ['上市地区（US / HK）', 'Country (US / HK)'],
  chart_name: ['图表名称（见图表目录）', 'Chart name (chart list)'],
  interval: ['日线（1d）', 'Daily (1d)'],
  page: ['页码（从 1 开始）', 'Page (from 1)'],
  order: ['排序方向（asc / desc）', 'Order (asc / desc)'],
  keyword: ['搜索词', 'Search term'],
  language: ['语言（默认英文）', 'Language (default English)'],
  category: ['分类（1、2、3、4、7、13）', 'Category (1, 2, 3, 4, 7, 13)'],
};
export function sosoHint(key: string, path: string, zh: boolean) {
  if (key === 'page_size')
    return (zh ? '每页条数 ' : 'Rows per page ') + (path === '/news/pick' ? '20–100' : '≤100');
  if (key === 'start_time' || key === 'end_time')
    return (
      (key === 'start_time' ? (zh ? '开始' : 'Start') : zh ? '结束' : 'End') +
      (path.startsWith('/news')
        ? zh
          ? '（UTC 毫秒，近 7 天）'
          : ' (UTC ms, last 7 days)'
        : zh
          ? '（UTC 毫秒，近 3 个月）'
          : ' (UTC ms, last 3 months)')
    );
  if (key.endsWith('_date') && path.startsWith('/etfs/'))
    return (
      (key === 'start_date' ? (zh ? '开始日期' : 'Start date') : zh ? '结束日期' : 'End date') +
      (zh ? '（近 1 个月）' : ' (last month)')
    );
  return captions[key]?.[zh ? 0 : 1];
}
