import {useText} from '../language';
import type { NewsFeedState } from '../../shared/news';
import { date } from '../api';
import './NewsSourceStatus.css';

export default function NewsSourceStatus({ feeds, unconfirmed = false }: { feeds?: NewsFeedState[]; unconfirmed?: boolean }) {
  const t=useText();
  if (!feeds?.length) return null;
  return <div className="news-feed-status" aria-label={t('新闻源状态','Feed status')}>
    {feeds.map(feed => <div key={feed.source} className={feed.status === 'fresh' && !unconfirmed ? '' : 'news-feed-stale'}>
      <strong>{feed.source}</strong>
      <span>{unconfirmed ? t('本次未确认','Unconfirmed') : feed.status === 'fresh' ? t('可用','Available') : feed.status === 'stale' ? t('保留旧资讯','Cached') : t('暂不可用','Unavailable')}</span>
      <small>{feed.lastSuccessAt === null ? t('尚未获取成功','No successful fetch yet') : t('最近采集','Last fetched')+' '+date(feed.lastSuccessAt)}</small>
    </div>)}
  </div>;
}
