import { ArrowUpRight, Database, X } from 'lucide-react';
import marks from '../../src/ui/terminal/provider-marks.json';
import type { DataOffer } from '../../shared/providers17';
import { useText } from '../../src/language';

const sources: Record<string, [string, string, string]> = {
  CoinAnk: [
    'https://api-cn.doc.coinank.com/api-394180351',
    '衍生品市场的持仓量、资金费率、订单流和清算数据。',
    'Open interest, funding, order flow and liquidations across derivatives markets.',
  ],
  Vergex: [
    'https://vergex.trade/',
    '跟踪牛熊方向、巨鲸异动、持仓成本与清算分布。',
    'Track market direction, whale activity, holding costs and liquidation levels.',
  ],
  NOFXOS: [
    'https://nofxos.ai/',
    '比较资金流向、持仓变化与市场排行。',
    'Compare capital flows, changes in open interest and market rankings.',
  ],
  'x402 Financial Data': [
    'https://www.x402financialdata.com/',
    '按次查询加密资产、美股、宏观经济和链上数据。',
    'Crypto, equity, macroeconomic and on-chain data priced per request.',
  ],
  SiftingIO: [
    'https://sifting.io/docs',
    '跨资产最新成交、历史行情与经济日历。可分别查看 API 和 x402 通道。',
    'Cross-asset trades, historical prices and economic events, with separate API and x402 listings.',
  ],
  SoSoValue: ['https://sosovalue.com/zh/developer/docs/reference', '加密资产、ETF、指数、企业储备、投融资和宏观数据。', 'Crypto assets, ETFs, indices, corporate reserves, funding and macro data.'],
  CryptoQuant: [
    'https://docs.cryptoquant.com/',
    '交易所储备、资产净流量、矿工行为和链上市场指标。',
    'Exchange reserves, net flows, miner activity and on-chain market indicators.',
  ],
};

const providerMarks: Readonly<Record<string, string>> = marks;
export const sourceURL = (name: string) => sources[name]?.[0];

export function SourceIcon({ source, size = 16 }: { source: string; size?: number }) {
  const logo = providerMarks[source];
  return logo ? (
    <img className="provider-mark" width={size} height={size} alt="" src={logo} />
  ) : (
    <Database size={size} strokeWidth={1.7} aria-hidden />
  );
}

const radarGroups: Record<string, [string, string]> = {
  'v17-0': ['牛熊雷达', 'Bull/Bear Radar'],
  'v17-1': ['牛熊雷达', 'Bull/Bear Radar'],
  'v17-2': ['牛熊雷达', 'Bull/Bear Radar'],
  'v17-3': ['巨鲸异动', 'Whale Intelligence'],
  'v17-4': ['巨鲸异动', 'Whale Intelligence'],
  'v17-5': ['成本与清算', 'Cost & Liquidation'],
  'v17-6': ['信号实验室', 'Signal Lab'],
  'v17-8': ['信号实验室', 'Signal Lab'],
  'v17-7': ['订单流', 'Order Flow'],
  'v17-9': ['持仓胜率', 'Holder Win Rate'],
  'v17-10': ['持仓胜率', 'Holder Win Rate'],
};

// Presentation only: each section retains all original endpoint records and IDs.
export function sourceSections(rows: DataOffer[], zh: boolean, categories: Record<string, string>) {
  const groups = new Map<string, DataOffer[]>();
  for (const row of rows) {
    const name =
      radarGroups[row.id]?.[zh ? 0 : 1] || (zh ? row.category : categories[row.category] || row.category);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(row);
  }
  return Array.from(groups, ([name, items]) => ({ name, items }));
}

export function SourceIntro({
  source,
  count,
  sections,
  jump,
}: {
  source: string;
  count: number;
  sections: ReturnType<typeof sourceSections>;
  jump: (id: string) => void;
}) {
  const t = useText(),
    info = sources[source];
  if (!info) return null;
  return (
    <div className="sourceIntro171">
      <span className="mark171">
        <SourceIcon source={source} size={30} />
      </span>
      <div>
        <div className="sourceTitle171">
          <h2>{source}</h2>
          <a href={info[0]} target="_blank" rel="noreferrer">
            {t('访问官网', 'Website')} <ArrowUpRight size={14} />
          </a>
          <small>
            {count} {t('个端点', 'endpoints')}
          </small>
        </div>
        <p>{t(info[1], info[2])}</p>
        <div className="jumps171">
          {sections.map(({ name, items }) => (
            <button key={name} onClick={() => jump(items[0].id)}>
              {name} <span>{items.length}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const descriptions: Record<string, [string, string]> = {
  'v17-0': [
    'OI 前 30 个市场的方向、分数、五因子、价格与排名',
    'Direction, score, factors, price and rank for the top 30 markets by open interest',
  ],
  'v17-1': [
    '指定市场的方向、标记价格、最近反转和就绪水位',
    'Direction, mark price, latest reversal and readiness for one market',
  ],
  'v17-2': ['按时间查看方向变化、分数及当时价格', 'Direction changes, scores and prices over time'],
  'v17-3': ['按交易对筛选大额地址异动事件', 'Large address movements filtered by pair'],
  'v17-4': ['单次异动的完整内容及关联市场', 'Full event details and related markets'],
  'v17-5': [
    '多空持仓成本、清算分布与主要价格区间',
    'Long and short costs, liquidation distribution and key price zones',
  ],
  'v17-6': ['结构、关键价位与清算风险因子', 'Market structure, key levels and liquidation factors'],
  'v17-7': [
    '按主动买入净额排列的流入、流出市场',
    'Market inflows and outflows ranked by net aggressive buying',
  ],
  'v17-8': ['跨市场因子综合排名', 'Cross-market composite factor ranking'],
  'v17-9': ['持仓者历史胜率、开仓成本与样本覆盖', 'Historical win rates, entry costs and sample coverage'],
  'v17-10': ['按市场和方向筛选的持仓地址', 'Holder addresses by market and direction'],
  'v17-46': ['多币种聚合报价', 'Aggregated prices'],
  'v17-47': ['指定币种兑美元汇率', 'Exchange rate against USD'],
  'v17-81': ['每日价格、市值与成交量', 'Daily price, market cap and volume'],
  'v17-144': ['指定交易所的现货或永续价格', 'Spot or perpetual price by exchange'],
  'v17-578': ['开盘、最高、最低、收盘与成交量', 'Open, high, low, close and volume'],
  'v17-586': ['最新成交价、毫秒时间戳', 'Last trade and millisecond timestamp'],
  'v17-601': ['最新成交价、毫秒时间戳', 'Last trade and millisecond timestamp'],
};
export function responseText(row: DataOffer, zh: boolean, fallback: string) {
  return descriptions[row.id]?.[zh ? 0 : 1] || fallback;
}

export function EndpointInfo({
  row,
  title,
  amount,
  status,
  close,
}: {
  row: DataOffer;
  title: string;
  amount?: string;
  status: string;
  close: () => void;
}) {
  const t = useText();
  const price = amount == null ? row.price : Number(amount);
  const cost = (times: number) =>
    ((price ?? 0) * times).toLocaleString('en-US', { maximumFractionDigits: 8, minimumFractionDigits: 2 });
  const access = (enabled: boolean) => (enabled ? t('允许', 'Allowed') : t('未开放', 'Unavailable'));
  const scope = row.scope.replaceAll('&#39;', "'").replaceAll('&amp;', '&').replace(`${title}：`, '');
  return (
    <div className="detail171">
      <div className="detailHeader171">
        <strong>{row.source}</strong>
        <span>
          {row.method === 'pending'
            ? t('原生接口待核对', 'Native route unverified')
            : row.method === 'api'
              ? t('官方 API', 'Official API')
              : 'x402'}
        </span>
        <button aria-label={t('收起详情', 'Close details')} onClick={close}>
          <X size={16} />
        </button>
      </div>
      {row.path && <code>{row.path}</code>}
      {scope && scope !== title && <p>{scope}</p>}
      <div className="detailGrid171">
        <div>
          <h4>{t('使用权限', 'Permissions')}</h4>
          <dl>
            <dt>{t('AI 解读', 'AI analysis')}</dt>
            <dd>{access(row.ai)}</dd>
            <dt>{t('保存与导出', 'Save and export')}</dt>
            <dd>{access(row.save)}</dd>
            <dt>{t('端点编号', 'Endpoint ID')}</dt>
            <dd>{row.id}</dd>
          </dl>
        </div>
        <div>
          <h4>{amount ? t('本次报价', 'Live quote') : t('费用说明', 'Pricing')}</h4>
          {price != null && row.method === 'x402' ? (
            <>
              <strong>{amount ?? `≈ ${price}`}</strong> USDC / {t('次', 'call')}
              <div className="cost171">
                {[100, 1000, 10000].map((n) => (
                  <div key={n}>
                    <small>
                      {n.toLocaleString('en-US')} {t('次', 'calls')}
                    </small>
                    <b>{cost(n)}</b>
                  </div>
                ))}
              </div>
              <small>
                {t(
                  '按单次价格估算，实际费用以每次报价为准。',
                  'Estimates only. Each call is quoted separately.',
                )}
              </small>
            </>
          ) : row.method === 'api' ? (
            t(
              '按供应商套餐计量，额度和计费规则以已授权套餐为准。',
              'Usage and limits depend on your authorized provider plan.',
            )
          ) : (
            t('尚未确认原生接口的收费方式。', 'Provider pricing has not been verified.')
          )}
        </div>
      </div>
      {status && <div className="notice171">{status}</div>}
    </div>
  );
}
