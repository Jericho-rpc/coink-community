import type { Settings } from '../shared/types.ts';
import { displayLocales, effectiveTimeZone } from '../shared/market-time.ts';

export type AnalysisTimeSettings = Pick<Settings, 'displayLocale' | 'timeZone'>;

/** Request-local display metadata. Evidence and saved chart coordinates stay UTC. */
export function analysisTimeDisplay(settings: AnalysisTimeSettings = {}, capturedAt?: number) {
  const locale = displayLocales.includes(settings.displayLocale!) ? settings.displayLocale! : 'zh-CN';
  const zone = effectiveTimeZone(settings.displayLocale, settings.timeZone);
  const instant = capturedAt === undefined ? undefined : new Date(capturedAt * 1000);
  const available = instant !== undefined && Number.isFinite(instant.getTime());
  return {
    zone, locale, source: 'current-request-settings' as const, timestampUnit: 'UTC seconds' as const,
    capturedAtStatus: available ? 'available' as const : 'unknown' as const,
    ...(available ? {
      capturedAt: new Intl.DateTimeFormat(locale, { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset' }).format(instant),
      capturedAtUtc: instant.toISOString(), capturedAtEpochSeconds: capturedAt,
    } : {}),
  };
}

export function analysisTimeInstruction(display: ReturnType<typeof analysisTimeDisplay>) {
  const captured = display.capturedAtStatus === 'available'
    ? '本轮 timeDisplay 的采集时点示例与冻结快照属于同一绝对时点。'
    : '本轮没有单独的采集时点示例，以各条原资料明确标注的时点为准，不补造当前时间。';
  return `本轮新回答按当前请求已确认的显示设置使用 IANA 时区 ${display.zone}（语言地区 ${display.locale}）。该设置仅用于本轮显示，不能据此推断历史回答当时的显示偏好。图表 time、observedAt、confirmedAt、capturedAt 等锚点为 UTC 秒；按各个绝对时点的 IANA 时区规则转换，夏令时随时点变化。标有 Ms 的字段是毫秒，带 Z 或偏移的 ISO 字符串按自身时区解析；资料未标时间单位或偏移则明确未知，不猜测。区分 K 线开盘、收盘、结构确认和资料采集时点。${captured}解释原图时沿用原图 UTC 锚点，只转换显示，不把原图当成新行情，不改写旧正文或坐标。`;
}
