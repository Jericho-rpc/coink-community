import type { Story, WireFeed } from './wire.ts';

// Deterministic reading aid: which reports deserve attention, and why. No model, no scores.
// Reports are never merged or dropped here; a match only links two reports to each other.
export type DeskFeed = Exclude<WireFeed, 'important'>;
export type DeskStory = Story & { feed: DeskFeed };
export type Action = 'list' | 'delist' | 'halt' | 'resume' | 'security' | 'regulation' | 'macro' | 'move';
export type Reason = 'watch' | 'major' | 'important' | 'exchange' | 'security' | 'sources';
export type Asset = { code: string; inferred: boolean };
export type DeskItem = { story: DeskStory; assets: Asset[]; action?: Action; venue?: string; reasons: Reason[]; related: DeskStory[] };

const VENUES: [string, RegExp][] = [
  ['Binance', /币安|\bbinance\b/i], ['Coinbase', /\bcoinbase\b/i], ['Upbit', /\bupbit\b/i], ['Bithumb', /\bbithumb\b/i],
  ['OKX', /欧易|\bokx\b/i], ['Bybit', /\bbybit\b/i], ['Kraken', /\bkraken\b/i], ['Bitget', /\bbitget\b/i],
  ['Gate', /\bgate(?:\.io)?\b/i], ['KuCoin', /\bkucoin\b/i], ['MEXC', /\bmexc\b/i], ['HTX', /火币|\bhtx\b/i],
];
// Notices from these venues routinely move spot liquidity; smaller venues list many contracts a day.
const PRIMARY = new Set(['Binance', 'Coinbase', 'Upbit', 'Bithumb', 'OKX', 'Bybit']);
const NOT_ASSETS = new Set(('USD USDT USDC KRW EUR JPY HKD CNY UTC KST AM PM ETF ETP IPO AI API VIP CEO CFO COO CTO SEC CFTC FED FOMC CPI PPI PCE GDP ECB BOJ ' +
  'TVL OI NFT DEX CEX DAO RWA KYC AML OTC APR APY P2P US UK EU UAE FBI DOJ IRS TV PC APP IOS ATM CEN X A B C Q1 Q2 Q3 Q4 ' +
  'OKX MEXC HTX CFD ECN IP RT NEW SPOT PERP MARGIN LAUNCHPOOL LIST LISTS LISTED WILL AND FOR THE').split(' '));
const PAIR = /(?<![A-Za-z0-9])([A-Z0-9]{2,15})[-/_]?(?:USDT|USDC|KRW)(?![A-Za-z0-9])/g;
const PAREN = /[（(]([A-Z][A-Z0-9]{1,9})[)）]/g;
const TOKEN = /(?<![A-Za-z0-9.$@#_-])\$?([A-Z][A-Z0-9]{1,9})(?![A-Za-z0-9_-]|\.[A-Za-z])/g;
const headline = (s: Story) => [s.title, s.en, s.eventTitle].filter(Boolean).join('\n');

export const assetCode = (symbol: string) => symbol.trim().toUpperCase().replace(/[-/_]?(?:USDT|USDC|USD|KRW)$/, '') || symbol.trim().toUpperCase();
export const venueOf = (s: Story) => VENUES.find(([, re]) => re.test(headline(s)))?.[0] ?? VENUES.find(([, re]) => re.test(s.source))?.[0];

export function actionOf(s: Story): Action | undefined {
  // A rumoured or refuted notice is not a notice. A denial with its own object ("denies a hack, pauses AAA
  // withdrawals") removes only that clause; a bare one ("to delist AAA, exchange denies") refutes the rest.
  if (/辟谣|不实|传闻|谣言|据传|(?:否认|\bden(?:y|ies|ied))\s*(?:$|[，,；;。\n]|了?(?:此|该|这|上述|相关|有关)|(?:it|this|the (?:report|claim|news))\b)|\b(?:rumou?rs?|false claims?)\b/i.test(headline(s))) return;
  const t = headline(s).replace(/[^，,；;。\n]+/g, clause => /否认|\bden(?:y|ies|ied)\b/i.test(clause) ? '\n' : clause);
  // A theft at an exchange also halts withdrawals: the theft is the news. General IT security is not.
  if (/被盗|黑客|攻击|漏洞|钓鱼|盗取|\b(?:hack(?:ed|er|ers)?|exploit(?:ed)?|drained|stolen|phishing)\b/i.test(t) &&
      /加密货币|代币|被盗币|钱包|跨链|链上|协议|资金池|交易所|稳定币|DeFi|(?:被盗|盗取|损失)[^\n]{0,12}(?:美元|枚)|\b(?:crypto|token|wallet|bridge|protocol|blockchain)\b/i.test(t)) return 'security';
  // "Withdrawals resume, then support ends" is a delisting notice for a holder.
  if (/下架|退市|终止[^\n]{0,24}(?:交易|提币|提现|支持)|支持[^\n]{0,4}终止|\bdelist/i.test(t)) return 'delist';
  if (/(?:暂停|停止|中止)[^\n]{0,24}(?:充提|充值|充币|提币|提现|存取|交易)|(?:充提|充值|提现|提币)[^\n]{0,8}暂停|suspen[^\n]{0,40}(?:deposit|withdraw)|(?:deposit|withdraw)[^\n]{0,40}suspen/i.test(t)) return 'halt';
  if (/恢复[^\n]{0,24}(?:充提|充值|提币|提现|运行|交易)|(?:充提|提现|提币)[^\n]{0,8}恢复|resum[^\n]{0,40}(?:deposit|withdraw|trading)/i.test(t)) return 'resume';
  if (venueOf(s) && /上线|上架|上币|新增[^\n]{0,20}(?:交易|合约|市场)|\b(?:will list|lists?|listing|launch(?:es)?)\b/i.test(t) && !/活动|奖励|比赛|竞赛|功能|客户端|模式|解除|警示|被指|campaign|reward|roadmap|路线图/i.test(t)) return 'list';
  if (/美联储|非农|通胀|降息|加息|央行|国债收益率|\b(?:FOMC|CPI|PPI|PCE|payrolls|Fed|ECB|BOJ)\b/i.test(t)) return 'macro';
  if (/监管|起诉|法院|判刑|被判|制裁|立法|法案|\b(?:SEC|CFTC|lawsuit|sanction(?:s|ed)?|indict(?:ed|ment))\b/i.test(t)) return 'regulation';
  if (/Price Monitor|价格与OI异动/i.test(s.source) || /\d(?:\.\d+)?%[^\n]{0,12}(?:涨|跌)|(?:上涨|下跌|暴涨|暴跌|大涨|大跌)[^\n]{0,12}\d(?:\.\d+)?%/.test(t)) return 'move';
}

/** Supplier tags first. Codes read from a headline are marked, and only taken where a ticker is expected. */
export function assetsOf(s: Story, action = actionOf(s)): Asset[] {
  const found = new Map<string, Asset>();
  const add = (code: string, inferred: boolean) => {
    if (code && !NOT_ASSETS.has(code) && !/^\d+$/.test(code) && !found.has(code)) found.set(code, { code, inferred });
  };
  for (const symbol of s.symbols) add(assetCode(symbol), false);
  const title = s.title + '\n' + (s.en ?? '');
  for (const m of title.matchAll(PAIR)) add(m[1], true);
  // Outside an explicit pair, a share ticker can equal an unrelated coin's code, and a repost's brackets hold anything.
  if (social(s) || /股票|美股|港股|股价|股份|\b(?:shares?|stocks?|Nasdaq|NYSE)\b/i.test(title)) return [...found.values()].slice(0, 12);
  for (const m of title.matchAll(PAREN)) add(m[1], true);
  if (venueOf(s) && action && ['list', 'delist', 'halt', 'resume'].includes(action)) for (const m of title.matchAll(TOKEN)) if (!/(?:USDT|USDC|KRW)$/.test(m[1])) add(m[1], true);
  return [...found.values()].slice(0, 12);
}

/** Pausing deposits, withdrawals and trading are different notices, even minutes apart for the same asset. */
const subject = (s: Story) => [/充提|充值|充币|存取|deposit/i, /充提|提币|提现|存取|withdraw/i, /交易|现货|合约|市场|trading|spot|futures|perpetual/i].map(re => re.test(headline(s)) ? 1 : 0).join('');
const social = (s: Story) => /\[(?:reply|retweet|quote|回复|转发)\]|(?:^|\n)\s*RT @/i.test(s.source + '\n' + headline(s));
export const RELATED_MS = 10 * 60_000;

export function buildDesk(stories: DeskStory[], watchlist: readonly string[]): DeskItem[] {
  const watched = new Set(watchlist.map(assetCode));
  const items = stories.map(story => {
    const action = actionOf(story), venue = venueOf(story), assets = assetsOf(story, action), reasons: Reason[] = [];
    if (assets.some(a => watched.has(a.code)) && !social(story)) reasons.push('watch');
    if ((story.importance ?? 0) >= 3) reasons.push('major');
    else if (story.importance === 2) reasons.push('important');
    if (venue && PRIMARY.has(venue) && action && ['list', 'delist', 'halt', 'resume'].includes(action)) reasons.push('exchange');
    if (action === 'security' && !social(story)) reasons.push('security');
    if (story.sources >= 5) reasons.push('sources');
    return { story, assets, action, venue, reasons, related: [] } as DeskItem;
  }).sort((a, b) => b.story.time - a.story.time || a.story.key.localeCompare(b.story.key));
  link(items);
  return items;
}

/** Link the same exchange notice seen by both providers: same venue, action and asset, minutes apart,
 * and the only candidate on both sides. An ambiguous pair stays unlinked, and links never chain. */
function link(items: DeskItem[]) {
  const notices = items.filter(i => i.venue && i.assets.length && i.action && ['list', 'delist', 'halt', 'resume'].includes(i.action));
  const codes = (i: DeskItem) => i.assets.map(a => a.code).sort().join();
  const candidates = (i: DeskItem) => notices.filter(o => o.story.feed !== i.story.feed && o.venue === i.venue && o.action === i.action &&
    subject(o.story) === subject(i.story) && codes(o) === codes(i) && Math.abs(o.story.time - i.story.time) <= RELATED_MS);
  for (const item of notices) {
    const [only, ...rest] = candidates(item);
    if (!only || rest.length || candidates(only).length !== 1) continue;
    item.related.push(only.story);
  }
}

/** One row per linked pair: the earlier report leads, the later one stays reachable from it. */
export const leading = (items: DeskItem[]) => items.filter(i => !i.related.some(r => r.time < i.story.time || r.time === i.story.time && r.key < i.story.key));
/** Routine deposit and withdrawal notices from Korean venues. Delistings and trading halts are never part of it. */
export const isKoreanTransfer = (i: DeskItem) => (i.venue === 'Upbit' || i.venue === 'Bithumb') &&
  (i.action === 'halt' || i.action === 'resume') && /^(?:10|01|11)0$/.test(subject(i.story));
export const isKey = (i: DeskItem) => i.reasons.length > 0;
