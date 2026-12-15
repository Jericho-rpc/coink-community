import { TickMarkType, type Time } from 'lightweight-charts';
import { formatMarketTime, currentTimeDisplay } from '../shared/market-time';

function displayDate(time: Time) {
  // BusinessDay values represent a calendar date, not an instant to offset.
  const date = typeof time === 'number' ? zonedDate(time)
    : typeof time === 'string' ? new Date(`${time}T00:00:00Z`)
    : new Date(Date.UTC(time.year, time.month - 1, time.day));
  return Number.isFinite(date.getTime()) ? date : undefined;
}
function zonedDate(time: number) {
  const fields = new Intl.DateTimeFormat('en-GB', { timeZone: currentTimeDisplay().timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(time * 1000));
  const get = (name: string) => Number(fields.find(part => part.type === name)?.value);
  return new Date(Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')));
}
const pad = (n: number) => String(n).padStart(2, '0');
export function chartTickTime(time: Time, type: TickMarkType): string {
  const date = displayDate(time);
  if (!date) return '—';
  if (type === TickMarkType.Year) return String(date.getUTCFullYear());
  if (type === TickMarkType.Month) return new Intl.DateTimeFormat(currentTimeDisplay().locale, { month: 'short', timeZone: 'UTC' }).format(date);
  if (type === TickMarkType.DayOfMonth || typeof time !== 'number') return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
  const clock = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  return type === TickMarkType.TimeWithSeconds ? `${clock}:${pad(date.getUTCSeconds())}` : clock;
}
export function chartCrosshairTime(time: Time): string {
  if (typeof time === 'number') return formatMarketTime(time);
  const date = displayDate(time);
  return date ? `${date.getUTCFullYear()}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}` : '—';
}
