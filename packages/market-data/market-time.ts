import type { Candle, Interval } from '../../shared/types.ts';
import { intervalDurationHint, isCandleTimeAligned, nextCandleTime } from '../../shared/market-intervals.ts';

/** Estimates only: use nextCandleTime for calendar boundaries. */
export const intervalSeconds = intervalDurationHint;
export const displayLocales = ['zh-CN', 'en-US', 'en-GB', 'ja-JP', 'ko-KR'] as const;
export type DisplayLocale = typeof displayLocales[number];
const localeZones: Record<DisplayLocale, string> = { 'zh-CN': 'Asia/Shanghai', 'en-US': 'America/New_York', 'en-GB': 'Europe/London', 'ja-JP': 'Asia/Tokyo', 'ko-KR': 'Asia/Seoul' };
export function validTimeZone(value: string) { try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; } }
export function effectiveTimeZone(locale: string | undefined, zone: string | undefined): string {
  if (zone === 'auto') return localeZones[locale as DisplayLocale] ?? 'UTC';
  return zone && validTimeZone(zone) ? zone : 'UTC';
}
let displayLocale: DisplayLocale = 'zh-CN';
let displayZone = 'UTC';
export let marketTimeZoneLabel = 'UTC';
/** Called only by the browser shell; the server's default is always UTC. */
export function configureTimeDisplay(preferences: { displayLocale?: string; timeZone?: string }) {
  displayLocale = displayLocales.includes(preferences.displayLocale as DisplayLocale) ? preferences.displayLocale as DisplayLocale : 'zh-CN';
  displayZone = effectiveTimeZone(preferences.displayLocale, preferences.timeZone);
  marketTimeZoneLabel = displayZone;
}
export function currentTimeDisplay() { return { locale: displayLocale, timeZone: displayZone }; }
/** Display only: candle timestamps, stored snapshots and evidence anchors stay in UTC seconds. */
export function formatMarketTime(seconds: number, style: 'candle' | 'snapshot' | 'clock' = 'candle'): string {
  if (!Number.isFinite(seconds) || !Number.isFinite(new Date(seconds * 1000).getTime())) return '—';
  const fields: Intl.DateTimeFormatOptions = style === 'snapshot'
    ? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }
    : style === 'clock' ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
    : { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' };
  return new Intl.DateTimeFormat(displayLocale, { timeZone: displayZone, hourCycle: 'h23', ...fields }).format(new Date(seconds * 1000));
}

/** Evidence tables use the chart timezone and name it explicitly. */
export function formatMarketEvidenceTime(seconds: number): string {
  const value = formatMarketTime(seconds, 'snapshot');
  return value === '—' ? value : `${value} ${marketTimeZoneLabel}`;
}

/** Validation for a new live analysis request, never for viewing archived charts. */
export function liveSnapshotIssue(snapshot: { capturedAt: number; interval: Interval; candles: Pick<Candle, 'time'>[] }, now = Date.now() / 1000): string | undefined {
  return snapshotIssue(snapshot,now,false);
}
/** Research can retain a historical gap; streaming/alerts keep the strict gate. */
export function analysisSnapshotIssue(snapshot: { capturedAt: number; interval: Interval; candles: Pick<Candle, 'time'>[] }, now = Date.now() / 1000): string | undefined {
  return snapshotIssue(snapshot,now,true);
}
function snapshotIssue(snapshot: { capturedAt: number; interval: Interval; candles: Pick<Candle, 'time'>[] }, now:number, allowGaps:boolean): string | undefined {
  if (!Number.isFinite(snapshot.capturedAt) || snapshot.capturedAt > now + 60) return '行情快照时间异常，请刷新行情后重新发送';
  if (now - snapshot.capturedAt > 90) return '行情快照已过期，请刷新行情后重新发送';
  const last = snapshot.candles.at(-1);
  if (!intervalSeconds[snapshot.interval] || !last) return '行情快照缺少有效K线';
  if (snapshot.candles.some(c => !isCandleTimeAligned(c.time, snapshot.interval))) return 'K线开盘时间未对齐所选周期，请刷新行情';
  if (snapshot.candles.some((c, i) => i > 0 && (c.time <= snapshot.candles[i-1].time || !allowGaps && c.time !== nextCandleTime(snapshot.candles[i - 1].time, snapshot.interval)))) return 'K线时间不连续或重复，请刷新行情后重新发送';
  if (snapshot.candles.some(c => c.time > Math.min(snapshot.capturedAt, now))) return '行情快照包含未来K线或采集时点之后的K线，请刷新行情';
  if (nextCandleTime(nextCandleTime(last.time, snapshot.interval), snapshot.interval) <= snapshot.capturedAt) return '最新K线已过期，不能作为当前行情分析，请刷新行情';
}
