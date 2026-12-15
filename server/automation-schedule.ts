import { CronExpressionParser } from 'cron-parser';
import { z } from 'zod';
import type { AutomationPlanPreview, AutomationSchedule } from '../shared/runtime.ts';
import { automationMissedPolicy, automationMissedNotice, type AutomationMissedPolicy } from '../shared/automation-policy.ts';
import { RuntimeError } from './runtime-error.ts';

const invalid = (message: string): never => { throw new RuntimeError(400, 'invalid_automation_schedule', message); };
const validTime = (value: number) => Number.isSafeInteger(value) && value >= 0 && Number.isFinite(new Date(value * 1000).getTime());
const shape = z.object({ type: z.enum(['manual', 'once', 'interval', 'daily', 'weekly', 'cron']), timezone: z.string().trim().min(1).max(100), value: z.string().trim().max(120) });
const duration = (value: string) => {
  const match = value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  return match ? Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 : 0;
};
const expression = (schedule: AutomationSchedule) => {
  if (schedule.type === 'cron') {
    const fields = schedule.value.split(/\s+/);
    if (fields.length !== 5 || fields.some(field => !/^(?:\*|\d+(?:-\d+)?)(?:\/[1-9]\d*)?(?:,(?:\*|\d+(?:-\d+)?)(?:\/[1-9]\d*)?)*$/.test(field)))
      invalid('Cron 必须为五段分钟级表达式，仅支持数字、*、列表、范围和正整数步长。');
    return fields.join(' ');
  }
  const [hour, minute] = (schedule.type === 'weekly' ? schedule.value.slice(2) : schedule.value).split(':').map(Number);
  return `${minute} ${hour} * * ${schedule.type === 'weekly' ? schedule.value[0] : '*'}`;
};

// Skip the second occurrence of an ambiguous local minute, including after a restart.
function repeatedTimeEnd(at: number, timezone: string): number | null {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'longOffset' });
  const offset = (time: number) => {
    const name = formatter.formatToParts(time).find(part => part.type === 'timeZoneName')!.value;
    const match = name.match(/^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/);
    return match ? (match[1] === '+' ? 1 : -1) * (Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] || 0)) * 1000 : 0;
  };
  const current = offset(at), previous = offset(at - 172800000), difference = previous - current;
  if (difference <= 0 || offset(at - difference) !== previous) return null;
  // Find the transition, then advance to the first unambiguous minute after it.
  let low = Math.floor((at - difference) / 1000), high = Math.floor(at / 1000);
  while (high - low > 1) { const middle = Math.floor((low + high) / 2); if (offset(middle * 1000) === current) high = middle; else low = middle; }
  return high * 1000 + difference;
}

function parseSchedule(value: unknown, reference: number, requireFuture: boolean): AutomationSchedule {
  const parsed = shape.safeParse(value);
  if (!parsed.success) return invalid('任务计划格式无效，请检查计划类型、时区和执行时间。');
  const schedule = parsed.data;
  try { new Intl.DateTimeFormat('en-US', { timeZone: schedule.timezone }); } catch { invalid('计划时区无效，请使用 IANA 时区名称。'); }
  if (schedule.type === 'manual' && schedule.value !== '') invalid('手动任务的执行时间必须为空。');
  if (schedule.type === 'once') {
    if (!z.iso.datetime({ offset: true }).safeParse(schedule.value).success || !Number.isFinite(Date.parse(schedule.value)))
      invalid('一次性任务必须使用有效的 ISO 时间，并带 Z 或时区偏移。');
    if (requireFuture && Date.parse(schedule.value) <= reference * 1000) invalid('一次性任务时间必须在未来。');
    schedule.value = new Date(schedule.value).toISOString();
  }
  if (schedule.type === 'interval') {
    const seconds = duration(schedule.value);
    if (!Number.isSafeInteger(seconds) || seconds < 300 || seconds > 31536000) invalid('间隔必须是 PT 格式，范围为5分钟至1年。');
  }
  if (schedule.type === 'daily' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.value)) invalid('每日时间格式应为 HH:mm。');
  if (schedule.type === 'weekly' && !/^[0-6] ([01]\d|2[0-3]):[0-5]\d$/.test(schedule.value)) invalid('每周时间格式应为星期序号（0–6）加 HH:mm。');
  if (['cron', 'daily', 'weekly'].includes(schedule.type)) {
    try { CronExpressionParser.parse(expression(schedule), { currentDate: reference * 1000, tz: schedule.timezone }).next(); }
    catch (error) { if (error instanceof RuntimeError) throw error; invalid('Cron 范围或日期组合无效，无法计算下次执行时间。'); }
  }
  return schedule;
}

export function validateAutomationSchedule(value: unknown, reference = Math.floor(Date.now() / 1000)) {
  if (!validTime(reference)) invalid('计算任务计划的参考时间无效。');
  return parseSchedule(value, reference, true);
}

export function nextAutomationRun(input: AutomationSchedule, from: number, lastRun: number | null): number | null {
  if (!validTime(from) || lastRun !== null && !validTime(lastRun)) invalid('计算任务计划的参考时间无效。');
  const schedule = parseSchedule(input, from, false);
  if (schedule.type === 'manual') return null;
  if (schedule.type === 'once') { const at = Math.ceil(Date.parse(schedule.value) / 1000); return at > from ? at : null; }
  if (schedule.type === 'interval') {
    const at = Math.max(from, lastRun ?? from) + duration(schedule.value);
    if (!validTime(at)) invalid('间隔计划超出支持的日期范围。');
    return at;
  }
  let iterator = CronExpressionParser.parse(expression(schedule), { currentDate: from * 1000, tz: schedule.timezone });
  // A missing wall-clock time during a DST jump is skipped, never shifted to a different hour.
  // The parser advances calendar fields, so leap-day plans are not limited to the next year.
  for (let attempt = 0; attempt < 4; attempt++) {
    const at = iterator.next();
    if (!iterator.includesDate(at)) continue;
    const repeatedEnd = repeatedTimeEnd(at.getTime(), schedule.timezone);
    if (repeatedEnd !== null) { iterator = CronExpressionParser.parse(expression(schedule), { currentDate: repeatedEnd - 1, tz: schedule.timezone }); continue; }
    return Math.floor(at.getTime() / 1000);
  }
  return invalid('无法找到符合计划的下次执行时间。');
}

export function previewAutomationPlan(input: { schedule: unknown; enabled: boolean; missedPolicy?: AutomationMissedPolicy }, reference = Math.floor(Date.now() / 1000)): AutomationPlanPreview {
  const schedule = validateAutomationSchedule(input.schedule, reference), policy = automationMissedPolicy(input.missedPolicy);
  const format = (at: number) => new Intl.DateTimeFormat('zh-CN', { timeZone: schedule.timezone, dateStyle: 'full', timeStyle: 'long', hour12: false }).format(at * 1000);
  const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const descriptions = {
    manual: '仅点击“立即执行”时运行，没有自动执行时间。',
    once: schedule.type === 'once' ? `${format(Math.ceil(Date.parse(schedule.value) / 1000))} 执行一次（输入为带偏移的绝对时间，按秒向上对齐）。` : '',
    interval: `每次运行结束后间隔 ${duration(schedule.value) / 60} 分钟；首次从保存时计算。`,
    daily: `按 ${schedule.timezone} 每天 ${schedule.value} 执行。`,
    weekly: `按 ${schedule.timezone} 每${days[Number(schedule.value[0])]} ${schedule.value.slice(2)} 执行。`,
    cron: `按 ${schedule.timezone} 的五段计划 ${schedule.value} 执行；日期与星期同时指定时，满足任一项即执行。`,
  };
  const upcoming: number[] = [];
  if (input.enabled) {
    let from = reference;
    for (let i = 0; i < 3; i++) {
      const next = nextAutomationRun(schedule, from, null);
      if (next === null) break;
      upcoming.push(next); from = next;
      if (schedule.type === 'once') break;
    }
  }
  return { schedule, enabled: input.enabled, missedPolicy: policy, evaluatedAt: reference, description: descriptions[schedule.type],
    nextRunAt: upcoming[0] ?? null, upcoming,
    notice: `${input.enabled ? '' : '保存为暂停状态，不会自动执行。'}${schedule.type==='manual'?'手动任务不受夏令时或停机补跑影响。':`${automationMissedNotice(policy)}夏令时缺失时刻跳过，重复时刻仅执行第一次。`}失败或结果未知的执行不自动重试。时间预览会在保存时重新计算；实际启动可能受服务状态影响。` };
}
