import { newsCapturedAt, newsPublicationStatus, newsReadingLabel, type NewsItem, type NewsResult } from '../../shared/news';
import { date } from '../api';
import {useText} from '../language';
import './NewsItemProvenance.css';

export default function NewsItemProvenance({ item, news }: { item: NewsItem; news: NewsResult }) {
  const capturedAt = newsCapturedAt(news, item), status = newsPublicationStatus(item, news.updatedAt);
  const t=useText(), read=item.reading;
  return <div className="news-provenance">
    <small>{item.publishedAt===null ? status==='invalid'?t('源日期无法解析','Invalid publication date'):t('发布时间未知','Publication time unknown') : `${status==='future'?t('源时间晚于采集，尚未核实','After capture time · unconfirmed'):t('源发布时间','Published')} ${date(item.publishedAt)}`}</small>
    <small>{t('实际采集','Captured')} {capturedAt===null?t('未知（历史回执缺失）','Unknown (no receipt)'):date(capturedAt)}</small>
    <small>{t(newsReadingLabel(item),!read?'Reading scope unknown · title and summary only':read.kind==='title-only'?'Title only · no summary or linked article':`${read.kind==='rss-content'?'RSS content':'RSS summary'} · ${read.retainedCharacters}/${read.availableCharacters} characters${read.truncated?' · truncated':''} · original feed only`)}</small>
    {item.publication?.raw && <details><summary>{t('查看源日期原值','Original date')}</summary><small>{item.publication.raw}</small></details>}
  </div>;
}
