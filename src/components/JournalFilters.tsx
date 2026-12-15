import {useText} from '../language';
import { Search } from 'lucide-react';
import type { JournalFilterValues } from '../../shared/journal-selection';
import './JournalFilters.css';

export default function JournalFilters({ values, onChange, onClear, shown, total, filtered, error }: {
  values: JournalFilterValues; onChange: (changes: Partial<JournalFilterValues>) => void; onClear: () => void;
  shown: number; total: number; filtered: boolean; error: string;
}) {
  const t=useText();
  return <section className="journal-filters" aria-label={t('筛选复盘记录','Filter journal')}>
    <div className="journal-filter-controls">
      <label className="search-field"><Search size={14} /><input aria-label={t('搜索复盘记录','Search journal')} placeholder={t('搜索交易对、笔记或标签','Search markets, notes or tags')} value={values.query} onChange={event => onChange({ query: event.target.value })} /></label>
      <label>{t('方向','Side')}<select aria-label={t('复盘方向','Trade side')} value={values.direction} onChange={event => onChange({ direction: event.target.value as JournalFilterValues['direction'] })}><option value="all">{t('全部方向','All sides')}</option><option value="long">{t('做多','Long')}</option><option value="short">{t('做空','Short')}</option></select></label>
      <label>{t('记录状态','Status')}<select aria-label={t('复盘记录状态','Entry status')} value={values.status} onChange={event => onChange({ status: event.target.value as JournalFilterValues['status'] })}><option value="all">{t('全部记录','All entries')}</option><option value="active">{t('有效记录','Active')}</option><option value="reversed">{t('已撤销记录','Reversed')}</option></select></label>
      <label>{t('开始日期','From')}<input aria-label={t('复盘开始日期','Start date')} aria-invalid={Boolean(error)} type="date" value={values.from} onChange={event => onChange({ from: event.target.value })} /></label>
      <label>{t('结束日期','To')}<input aria-label={t('复盘结束日期','End date')} aria-invalid={Boolean(error)} type="date" value={values.to} onChange={event => onChange({ to: event.target.value })} /></label>
      <button className="button small" disabled={!filtered} onClick={onClear}>{t('清除筛选','Clear filters')}</button>
    </div>
    <p className="muted" role="status">{t(`显示 ${shown} / ${total} 条 · 按实际成交时间从新到旧排列 · 日期包含首尾两天，使用本机时区`,`Showing ${shown} / ${total} · Newest executions first · Inclusive dates, local time`)}</p>
    {error && <p className="negative" role="alert">{t(error,'Select a valid date range.')}</p>}
  </section>;
}
