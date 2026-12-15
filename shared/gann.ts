import { z } from 'zod';

/** Parse a UTC civil minute without browser timezone conversion or date rollover. */
export function parseGannUtcMinute(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/.test(value)) return NaN;
  const canonical = value.replace(' ', 'T'), timestamp = Date.parse(canonical + ':00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 16) === canonical ? timestamp / 1000 : NaN;
}
export const formatGannUtcMinute = (value: number | undefined) => value && Number.isFinite(value) && value < 8.64e12 ? new Date(value * 1000).toISOString().slice(0, 16).replace('T', ' ') : '';

export const gannTools = ['fan', 'box', 'square-nine', 'time-cycles'] as const;
export type GannTool = typeof gannTools[number];
export const gannToolNames: Record<GannTool, string> = { fan: '比例扇形', box: '江恩箱', 'square-nine': '九方图价位', 'time-cycles': '时间计数' };
const coordinate = z.object({ time: z.number({ error: '请填写有效的UTC时间，格式为 YYYY-MM-DD HH:mm' }).int().positive(), price: z.number({ error: '请填写有效的参考价格' }).finite().positive('参考价格须大于0').max(1e10) }).strict();
const uniqueNumbers = (values: number[]) => new Set(values).size === values.length;
const configSchema = z.object({
  tools: z.array(z.enum(gannTools)).min(1, '至少选择一种江恩工具').max(4).refine(values => new Set(values).size === values.length, '绘图工具不能重复').default(['fan']),
  anchor: z.enum(['auto', 'low', 'high']),
  unitMode: z.enum(['swing', 'manual']),
  priceUnit: z.number().finite().positive().max(1e10).nullable(),
  box: z.object({
    anchorMode: z.enum(['swing', 'manual']).default('swing'),
    first: coordinate.nullable().default(null),
    second: coordinate.nullable().default(null),
    partitions: z.union([z.literal(2), z.literal(4), z.literal(8)]).default(8),
    diagonals: z.boolean().default(false),
  }).strict().default({ anchorMode: 'swing', first: null, second: null, partitions: 8, diagonals: false }),
  squareNine: z.object({
    anchorMode: z.enum(['swing', 'manual']).default('swing'),
    reference: coordinate.nullable().default(null),
    priceUnit: z.number().finite().min(1e-12, '九方图价格单位至少为 0.000000000001 USDT').max(1e10).default(1),
    angles: z.array(z.number().finite().positive().max(3600)).min(1).max(16).refine(uniqueNumbers, '九方图角度不能重复').default([45, 90, 180, 360]),
    direction: z.enum(['both', 'above', 'below']).default('both'),
  }).strict().default({ anchorMode: 'swing', reference: null, priceUnit: 1, angles: [45, 90, 180, 360], direction: 'both' }),
  timeCycles: z.object({
    anchorMode: z.enum(['swing', 'manual']).default('swing'),
    anchorTime: z.number().int().positive().nullable().default(null),
    unit: z.enum(['bars', 'hours', 'days', 'weeks']).default('bars'),
    periods: z.array(z.number().int().min(1).max(10000)).min(1).max(12).refine(uniqueNumbers, '时间周期不能重复').default([30, 45, 90, 144, 180, 360]),
    repeats: z.number().int().min(1).max(8).default(1),
    direction: z.enum(['forward', 'backward', 'both']).default('forward'),
  }).strict().default({ anchorMode: 'swing', anchorTime: null, unit: 'bars', periods: [30, 45, 90, 144, 180, 360], repeats: 1, direction: 'forward' }),
}).strict().superRefine((value, context) => {
  if (value.tools.includes('fan') && value.unitMode === 'manual' && value.priceUnit === null) context.addIssue({ code: 'custom', path: ['priceUnit'], message: '请填写大于0的江恩扇形价格单位（USDT / 根）' });
  if (value.tools.includes('box') && value.box.anchorMode === 'manual') {
    const { first, second } = value.box;
    if (!first || !second || second.time <= first.time || second.price === first.price) context.addIssue({ code: 'custom', path: ['box'], message: '江恩箱需填写两个价格不同、时间递增的坐标（UTC）' });
  }
  if (value.tools.includes('square-nine') && value.squareNine.anchorMode === 'manual' && !value.squareNine.reference) context.addIssue({ code: 'custom', path: ['squareNine', 'reference'], message: '请填写九方图的参考时间和价格' });
  if (value.tools.includes('time-cycles') && value.timeCycles.anchorMode === 'manual' && !value.timeCycles.anchorTime) context.addIssue({ code: 'custom', path: ['timeCycles', 'anchorTime'], message: '请填写时间计数的起点时间（UTC）' });
});
// Saved v1 settings and earlier API clients used one fan/box selector.
export const gannConfigSchema = z.preprocess(input => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const value = input as Record<string, unknown>;
  if ('tool' in value && !('tools' in value)) {
    const { tool, ...rest } = value;
    const legacy: Record<string, GannTool[]> = { fan: ['fan'], box: ['box'], both: ['fan', 'box'] };
    return { ...rest, tools: typeof tool === 'string' && legacy[tool] ? legacy[tool] : [tool] };
  }
  return value;
}, configSchema);
export type GannConfig = z.infer<typeof gannConfigSchema>;
export const defaultGannConfig: GannConfig = gannConfigSchema.parse({ tools: ['fan'], anchor: 'auto', unitMode: 'swing', priceUnit: null });

/** Explicit tool requests override the saved default, while exclusions never select a tool. */
export function resolveGannRequest(config: GannConfig = defaultGannConfig, message: string) {
  const text = message.replace(/(?:不要|不用|不画|不需要|无需|不使用|不绘制|禁止|避免|排除|\bdo\s+not\b|\bdon['’]t\b|\bwithout\b|\bexclude\b)[^，,。；;\n]*/gi, '');
  const tools: GannTool[] = [];
  if (/扇形|比例线|角度线|\bfan\b/i.test(text)) tools.push('fan');
  if (/江恩箱|\bgann[ -]?box\b/i.test(text)) tools.push('box');
  if (/九方图|九宫格|square.?of.?nine|square.?of.?9/i.test(text)) tools.push('square-nine');
  if (/时间计数|时间周期|周期计数|时间间隔|\btime[ -]?(?:cycles?|counts?|intervals?)\b/i.test(text)) tools.push('time-cycles');
  return { ...config, ...(tools.length ? { tools } : {}) };
}

// Labels are price:time, as on TradingView: 2×1 means two price units per bar.
export const gannRatios = [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]] as const;
