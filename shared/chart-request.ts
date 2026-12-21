import type { Interval } from './types.ts';
import type { AiDrawing, ChartStructure, ElliottFlatVariant, ElliottTriangleVariant, ElliottDiagonalRole, ElliottDiagonalVariant, HarmonicFamily } from './chart.ts';
import { harmonicNames } from './harmonic.ts';
import { broadeningKinds, consumeBroadeningNames } from './broadening.ts';
import { priceActionRequest, matchesPriceActionRequest } from './price-action-request.ts';
import { splitMarketSymbol } from './market-symbol.ts';

// An explicit new drawing action ends the preceding exclusion. Leave noun
// conjunctions intact: "don't draw flats and triangles" excludes both.
const requestClauses = (message: string) => message
  .replace(/\b(?:and|but|then)\s+(?=(?:(?:only|just|please)\s+)*(?:draw|plot|mark|annotate)\b)/gi, ',')
  .replace(/(?:但是?|而是?|然后|同时)(?=(?:只|仅)?(?:画|绘制|标注|标出))/g, '，')
  .replace(/\.(?=\s|$)/g, '，')
  .split(/[，,。；;！？!?\n]/);
const harmonicNegative = /(?:不要|不用|不画|不需要|无需|不必|别(?=画|绘制|标注|标出|绘图)|不混入|不使用|不绘制|不标注|不编造|不预测|不推断|不检测|不识别|不分析|不判断|禁止|避免|排除|\bdo\s+not\b|\bdon['’]t\b|\bwithout\b|\bexclude\b)/i;
const positiveRequests = (message: string) => requestClauses(message).map(clause => {
  const match = clause.match(harmonicNegative);
  return match ? clause.slice(0, match.index) : clause;
}).join('，');
function normalizeElliottWaveLists(message: string) {
  const token = String.raw`(?:[wxyz](?:[12₁₂])?|[1-5一二三四五abcde])`;
  const join = String.raw`(?:[、，,/和与及]|\band\b)`;
  const chinese = new RegExp(String.raw`(?<![a-z\d])(?:第?\s*${token}\s*${join}\s*)+第?\s*${token}\s*浪`, 'gi');
  const english = new RegExp(String.raw`\b(?:sub[ -]?)?waves?\s+${token}(?:\s*${join}\s*${token})+\b`, 'gi');
  return message.replace(chinese, value => value.slice(0, value.lastIndexOf('浪')).split(new RegExp(String.raw`\s*${join}\s*`, 'i')).map(name => name.trim() + '浪').join('和'))
    .replace(english, value => 'internal ' + value.replace(/^(?:sub[ -]?)?waves?\s+/i, '').split(new RegExp(String.raw`\s*${join}\s*`, 'i')).map(name => 'wave ' + name.trim()).join(' and '));
}
const multipleZigzagMentions = /双重锯齿(?:浪|调整)?|三重锯齿(?:浪|调整)?|多重锯齿(?:浪|调整)?|\b(?:double|triple|multiple)[ -]+zig[ -]?zags?(?:[ -]+corrections?)?\b|\bw\s*[-–]\s*x(?:[1₁])?\s*[-–]\s*y(?:\s*[-–]\s*x(?:[2₂])?\s*[-–]\s*z)?\b/gi;
const recursiveMultipleZigzagRequest = new RegExp(String.raw`(?:完整|严格|递归)(?:的)?(?:递归)?(?:上行|下行)?(?:${multipleZigzagMentions.source})|(?:${multipleZigzagMentions.source})(?:的)?(?:(?:完整|严格)(?:递归|细分)|递归)|\b(?:complete|full|strict|recursive)(?:[ -]+recursive)?[ -]+(?:(?:upward|downward)[ -]+)?(?:${multipleZigzagMentions.source})`, 'i');
function multipleZigzagRequestMatches(message: string, count: 2 | 3, direction?: 'up' | 'down') {
  const mentions = [...message.matchAll(multipleZigzagMentions)];
  return !mentions.length || mentions.some(match => {
    const name = match[0], requestedCount = /三重|\btriple\b|z\s*$/i.test(name) ? 3 : /双重|\bdouble\b|y\s*$/i.test(name) ? 2 : undefined;
    if (requestedCount && count !== requestedCount) return false;
    const prefix = message.slice(0, match.index);
    const up = /(?:上行|向上|上涨)\s*(?:的)?\s*$|\b(?:upward|ascending)[ -]+$/i.test(prefix);
    const down = /(?:下行|向下|下跌)\s*(?:的)?\s*$|\b(?:downward|descending)[ -]+$/i.test(prefix);
    return up === down || direction === (up ? 'up' : 'down');
  });
}
const multipleZigzagWaveMentions = /\b([wxyz](?:[12₁₂])?)\s*(?:浪|组成|部分|\bwave\b)|(?:第\s*)?([wxyz](?:[12₁₂])?)\s*浪|\bwave\s+([wxyz](?:[12₁₂])?)\b/gi;
function multipleZigzagWaves(message: string) {
  return [...message.matchAll(multipleZigzagWaveMentions)]
    .map(m => (m[1] ?? m[2] ?? m[3]).toUpperCase().replace('₁', '1').replace('₂', '2'));
}
// Keep count/direction, component and its internal ABC in the same request.
// Taking their unions would invent W.C and Y.A for "W's A and Y's C".
function multipleZigzagScopes(message: string): string[] {
  const mentions = [...message.matchAll(multipleZigzagMentions)];
  const trimJoin = (value: string) => value.replace(/(?:以及|同时|一并|然后|和|与|及|、|\b(?:and|but|then)\b)\s*(?:(?:只|仅)?(?:画|绘制|标注|标出))?\s*$/i, '').trim();
  const parents = mentions.length > 1 ? mentions.map((mention, i) => {
    const prefix = message.slice(0, mention.index).match(/(?:(?:上行|向上|上涨|下行|向下|下跌)\s*(?:的)?\s*|\b(?:upward|ascending|downward|descending)[ -]+)$/i)?.[0] ?? '';
    return prefix + trimJoin(message.slice(mention.index, mentions[i + 1]?.index));
  }) : [message];
  return parents.flatMap(parent => {
    const components = [...parent.matchAll(multipleZigzagWaveMentions)];
    if (components.length < 2) return [parent];
    const prefix = parent.slice(0, components[0].index);
    return components.map((component, i) => prefix + trimJoin(parent.slice(component.index, components[i + 1]?.index)));
  });
}
function multipleZigzagWaveMatches(message: string, wave: string) {
  const names = multipleZigzagWaves(message);
  return !names.length || names.some(name => name === wave || name === 'X' && wave.startsWith('X'));
}
const truncatedFifthMentions = /(?:第?[五5]浪(?:的)?截短|截短(?:的)?(?:第?[五5]浪|推动浪)?|失败(?:的)?第?[五5]浪|\b(?:truncated|failed)[ -]+(?:(?:fifth|5th)(?:[ -]+wave)?|impulses?)(?:[ -]+impulses?)?\b|\btruncation\b)/gi;
const ordinaryImpulseMentions = /(?:(?:普通|常规|标准|非截短)(?:的)?(?:推动浪|1\s*[-–至到]\s*5(?:浪)?)|\b(?:ordinary|regular|standard|non[ -]truncated)[ -]+impulses?\b)/gi;
const impulseMentions = new RegExp(`${ordinaryImpulseMentions.source}|推动浪|1\\s*[-–至到]\\s*5(?:浪)?|\\bimpulses?\\b`, 'gi');
function impulseRequestMatches(message: string, truncated: boolean) {
  const ordinary = [...message.matchAll(ordinaryImpulseMentions)].length > 0;
  const rest = message.replace(ordinaryImpulseMentions, '');
  const shortened = [...rest.matchAll(truncatedFifthMentions)].length > 0;
  return !ordinary && !shortened || (truncated ? shortened : ordinary);
}
const elliottWaveNames = (message: string) => [...normalizeElliottWaveLists(message).replace(ordinaryImpulseMentions, '').replace(truncatedFifthMentions, '').matchAll(/(?<![a-z\d])第?\s*([1-5一二三四五abcde])\s*浪|\bwave\s+([1-5abcde])\b|\b([1-5abcde])\s+wave\b/gi)]
  .map(match => { const value = match[1] ?? match[2] ?? match[3]; return ({ 一: '1', 二: '2', 三: '3', 四: '4', 五: '5' }[value] ?? value.toUpperCase()); });
const requestsMultipleZigzag = (message: string) => [...message.matchAll(multipleZigzagMentions)].length > 0;
const flatMentions = /(?:(?:普通|规则|常规|标准|扩散|扩张|扩大|不规则|奔走|顺势)(?:型)?平台(?:调整|浪|型|形态)?|平台(?:调整|浪|型|形态)?|\b(?:(?:regular|expanded|irregular|running)[ -]+)?flats?(?:[ -]+corrections?)?\b)/gi;
function flatVariants(message: string): ElliottFlatVariant[] {
  const variants: ElliottFlatVariant[] = [];
  if (/(?:普通|规则|常规|标准)(?:型)?平台|\bregular[ -]+flats?\b/i.test(message.replace(/不规则(?:型)?平台/g, ''))) variants.push('regular');
  if (/(?:扩散|扩张|扩大|不规则)(?:型)?平台|\b(?:expanded|irregular)[ -]+flats?\b/i.test(message)) variants.push('expanded');
  if (/(?:奔走|顺势)(?:型)?平台|\brunning[ -]+flats?\b/i.test(message)) variants.push('running');
  return variants;
}
function zigzagDirectionMatches(message: string, direction?: 'up' | 'down') {
  const directions: ('up' | 'down')[] = [];
  if (/(?:上行|向上|上涨)(?:的)?锯齿|锯齿(?:浪|调整)?(?:的)?(?:上行|向上)|\b(?:upward|ascending)[ -]+zig[ -]?zags?/i.test(message)) directions.push('up');
  if (/(?:下行|向下|下跌)(?:的)?锯齿|锯齿(?:浪|调整)?(?:的)?(?:下行|向下)|\b(?:downward|descending)[ -]+zig[ -]?zags?/i.test(message)) directions.push('down');
  return !directions.length || direction !== undefined && directions.includes(direction);
}
const triangleMentions = /(?<!倾斜)(?:(?:收敛|收缩|对称|扩散|扩张|扩大|障碍|屏障|水平|上升|下降|奔走|顺势)(?:型)?三角(?!旗)(?:形)?(?:调整|浪|形态)?|三角(?!旗)(?:形)?(?:调整|浪|形态)?|\b(?:(?:contracting|expanding|barrier|running|ascending|descending|symmetrical)[ -]+)?triangles?(?:[ -]+corrections?)?\b|a\s*[-–]\s*b\s*[-–]\s*c\s*[-–]\s*d\s*[-–]\s*e)/gi;
function triangleRequestMatches(message: string, variant?: ElliottTriangleVariant, running?: boolean, barrierSide?: 'upper' | 'lower') {
  const variants: ElliottTriangleVariant[] = [];
  if (/(?:收敛|收缩|对称)(?:型)?三角|\b(?:contracting|symmetrical)[ -]+triangles?/i.test(message)) variants.push('contracting');
  if (/(?:扩散|扩张|扩大)(?:型)?三角|\bexpanding[ -]+triangles?/i.test(message)) variants.push('expanding');
  if (/(?:障碍|屏障|水平|上升|下降)(?:型)?三角|\b(?:barrier|ascending|descending)[ -]+triangles?/i.test(message)) variants.push('barrier');
  if (variants.length && (!variant || !variants.includes(variant))) return false;
  if (/(?:奔走|顺势)(?:型)?(?:收敛|障碍|屏障)?三角|\brunning(?:[ -]+(?:contracting|barrier))?[ -]+triangles?/i.test(message) && running !== true) return false;
  if (/上升(?:型)?三角|\bascending[ -]+triangles?/i.test(message) && !/下降(?:型)?三角|\bdescending[ -]+triangles?/i.test(message) && barrierSide !== 'upper') return false;
  if (/下降(?:型)?三角|\bdescending[ -]+triangles?/i.test(message) && !/上升(?:型)?三角|\bascending[ -]+triangles?/i.test(message) && barrierSide !== 'lower') return false;
  return true;
}
const diagonalMentions = /(?:(?:(?:收敛|收缩|扩张|扩散)(?:型)?(?:引导|前导|领先|终结|终端)?|(?:引导|前导|领先|终结|终端)(?:型)?(?:收敛|收缩|扩张|扩散)?)(?:型)?(?:对角线|倾斜三角(?:形)?)|对角线|倾斜三角(?:形)?|\b(?:(?:(?:contracting|expanding)[ -]+)?(?:leading|ending)[ -]+(?:(?:contracting|expanding)[ -]+)?|(?:contracting|expanding)[ -]+)?diagonals?\b)/gi;
const elliottNamedMentions = new RegExp([
  multipleZigzagMentions.source, ordinaryImpulseMentions.source, truncatedFifthMentions.source, diagonalMentions.source, flatMentions.source, triangleMentions.source, impulseMentions.source,
  String.raw`锯齿(?:浪|调整)?|\bzig[ -]?zags?(?:[ -]+corrections?)?\b|接续\s*abc`,
].join('|'), 'gi');
const elliottDirectionPrefix = /(?:(?:上行|向上|上涨|下行|向下|下跌)\s*(?:的)?\s*|\b(?:upward|ascending|downward|descending)[ -]+)$/i;
/** Each named parent owns the selectors until the next named parent. This also
 * separates ordinary patterns from a multiple zigzag's component hierarchy. */
function elliottRequestScopes(message: string): string[] {
  const mentions = [...message.matchAll(elliottNamedMentions)];
  if (mentions.length < 2) return [message];
  const common = message.slice(0, mentions[0].index).replace(elliottDirectionPrefix, '');
  return mentions.map((mention, i) => {
    const direction = message.slice(0, mention.index).match(elliottDirectionPrefix)?.[0] ?? '';
    const nextDirection = i + 1 < mentions.length ? message.slice(0, mentions[i + 1].index).match(elliottDirectionPrefix)?.[0] ?? '' : '';
    const end = i + 1 < mentions.length ? mentions[i + 1].index! - nextDirection.length : message.length;
    const body = message.slice(mention.index, end).replace(/[\s，,、；;]*(?:以及|同时|一并|然后|并且|还有|和|与|及|\b(?:and|but|then)\b)\s*(?:(?:只|仅)?(?:画|绘制|标注|标出)|(?:only\s+)?(?:draw|plot|mark|annotate))?\s*$/i, '').trim();
    return common + direction + body;
  });
}
function elliottDirectionMatches(message: string, direction?: 'up' | 'down') {
  const names = [...message.matchAll(elliottNamedMentions)];
  const requested: ('up' | 'down')[] = [];
  for (const name of names) {
    const prefix = message.slice(0, name.index).match(elliottDirectionPrefix)?.[0] ?? '';
    const suffix = message.slice(name.index! + name[0].length).match(/^\s*(?:的)?\s*(?:上行|向上|上涨|下行|向下|下跌)|^[ -]+(?:upward|ascending|downward|descending)\b/i)?.[0] ?? '';
    for (const value of [prefix, suffix]) {
      if (/上行|向上|上涨|upward|ascending/i.test(value)) requested.push('up');
      if (/下行|向下|下跌|downward|descending/i.test(value)) requested.push('down');
    }
  }
  return !requested.length || direction !== undefined && requested.includes(direction);
}
function requestsElliottOuterAndInternal(message: string) {
  if (/(?:外层|整体|\bouter\b|\bwhole\b)\s*(?:候选|图形|形态)?\s*(?:同时|一并|以及|和|与|及|\band\b)\s*(?:(?:画|绘制|标注|标出)|draw|plot)?\s*(?:其|它的|对应的)?\s*(?:内部|子浪|细分|组成|internal|sub[ -]?waves?|subdivisions?|components?)|(?:同时|一并|以及|和|与|及|\band\b)\s*(?:(?:画|绘制|标注|标出)|draw|plot)?\s*(?:外层|整体|outer|whole)/i.test(message)) return true;
  return [...message.matchAll(elliottNamedMentions)].some(name => /^\s*(?:同时|一并|以及|和|与|及|\band\b)\s*(?:(?:画|绘制|标注|标出)|draw|plot)?\s*(?:其|它的|对应的)?\s*(?:内部|子浪|细分|组成|internal|sub[ -]?waves?|subdivisions?|components?)/i.test(message.slice(name.index! + name[0].length)));
}
const recursiveDiagonalRequest = new RegExp(String.raw`(?:完整|严格|递归)(?:的)?(?:递归)?(?:${diagonalMentions.source})|(?:${diagonalMentions.source})(?:的)?(?:(?:完整|严格)(?:递归|细分)|递归)|\b(?:complete|full|strict|recursive)(?:[ -]+recursive)?[ -]+(?:${diagonalMentions.source})`, 'i');
function diagonalRequestMatches(message: string, role?: ElliottDiagonalRole, variant?: ElliottDiagonalVariant, direction?: 'up' | 'down') {
  const requests = [...message.matchAll(diagonalMentions)];
  if (!requests.length) return true;
  // Preserve each named role/shape pair. Unioning all roles and variants
  // would wrongly add contracting endings to "contracting leading and expanding ending".
  return requests.some(match => {
    const name = match[0];
    const requestedRole = /引导|前导|领先|\bleading\b/i.test(name) ? 'leading'
      : /终结|终端|\bending\b/i.test(name) ? 'ending' : undefined;
    const requestedVariant = /收敛|收缩|\bcontracting\b/i.test(name) ? 'contracting'
      : /扩张|扩散|\bexpanding\b/i.test(name) ? 'expanding' : undefined;
    if (requestedRole && role !== requestedRole || requestedVariant && variant !== requestedVariant) return false;
    const prefix = message.slice(0, match.index);
    const up = /(?:上行|向上|上涨)\s*(?:的)?\s*$|\b(?:upward|ascending)[ -]+$/i.test(prefix);
    const down = /(?:下行|向下|下跌)\s*(?:的)?\s*$|\b(?:downward|descending)[ -]+$/i.test(prefix);
    return up === down || direction === (up ? 'up' : 'down');
  });
}
function elliottParents(message: string) {
  const parents: import('./chart.ts').ElliottGeometry['kind'][] = [];
  const rest = message.replace(multipleZigzagMentions, () => { parents.push('multiple-zigzag'); return ''; })
    .replace(ordinaryImpulseMentions, () => { parents.push('impulse-outer'); return ''; })
    .replace(truncatedFifthMentions, () => { parents.push('impulse-outer'); return ''; })
    .replace(diagonalMentions, () => { parents.push('diagonal-outer'); return ''; })
    .replace(flatMentions, () => { parents.push('flat-outer'); return ''; })
    .replace(triangleMentions, () => { parents.push('triangle-outer'); return ''; })
    .replace(/双重锯齿|三重锯齿|\b(?:double|triple)[ -]+zig[ -]?zags?\b/ig, '')
    .replace(/锯齿(?:浪|调整)?|\bzig[ -]?zags?(?:[ -]+corrections?)?\b/ig, () => { parents.push('zigzag-outer'); return ''; });
  if (!parents.includes('diagonal-outer') && /3\s*[-–]\s*3\s*[-–]\s*3\s*[-–]\s*3\s*[-–]\s*3/.test(rest)) parents.push('triangle-outer');
  if (/3\s*[-–]\s*3\s*[-–]\s*5/.test(rest)) parents.push('flat-outer');
  if (/接续\s*abc/i.test(rest)) parents.push('abc-outer');
  else if (/\babc\b/i.test(rest)) parents.push('abc-outer', 'zigzag-outer', 'flat-outer');
  if (/调整浪|correction/i.test(rest)) parents.push('abc-outer', 'zigzag-outer', 'flat-outer', 'triangle-outer');
  if (!parents.includes('diagonal-outer')) {
    if (/5\s*[-–]\s*3\s*[-–]\s*5\s*[-–]\s*3\s*[-–]\s*5/.test(rest)) parents.push('impulse-outer');
    else if (/5\s*[-–]\s*3\s*[-–]\s*5/.test(rest)) parents.push('zigzag-outer', 'abc-outer');
  }
  if (/推动浪|1\s*[-–至到]\s*5|impulse/i.test(rest)) parents.push('impulse-outer');
  return parents;
}
const chanMovementMention = /(?:递归)?走势(?:类型)?候选/g;
export function unsupportedChanRequests(message: string) {
  const text = positiveRequests(message).replace(/\bai:[\w:-]+/gi, '').replace(chanMovementMention, ''), names: string[] = [];
  for (const [name, expression] of [
    ['走势背驰/盘整背驰', /背驰|\bdivergence\b/i],
    ['一二三类买卖点', /买卖点|买点|卖点|[一二三123](?:买|卖)|\b(?:[bs][123]|[123][bs])\b|\b(?:first|second|third)\s+(?:class\s+)?(?:buy|sell)(?:ing)?\s+point\b/i],
    ['完整走势类型分解', /走势类型|同级别分解|走势分解|(?:完整|严格)(?:上涨|下跌|盘整|趋势)(?:走势)?/i],
    ['严格递归级别中枢', /跨周期[^，,。；;\n]{0,12}中枢|严格(?:的)?(?:跨周期)?(?:级别|递归)中枢|递归走势中枢/i],
    ['中枢扩张/扩展', /中枢(?:的)?(?:扩张|扩展|升级)|(?:扩张|扩展|升级)(?:后的|的)?中枢/i],
  ] as const) if (expression.test(text)) names.push(name);
  return names;
}
function chanFractalSides(message: string): ('high' | 'low')[] {
  const sides = new Set<'high' | 'low'>();
  const both = () => { sides.add('high'); sides.add('low'); return ''; };
  const rest = message
    .replace(/(?:顶[和与及、/]?底|底[和与及、/]?顶)(?:部)?(?:的)?分型|\b(?:top\s*(?:and|\/)\s*bottom|bottom\s*(?:and|\/)\s*top)\s+fractals?\b/gi, both)
    .replace(/顶(?:部)?(?:的)?分型|\b(?:top|high)[ -]+fractals?\b/gi, () => { sides.add('high'); return ''; })
    .replace(/底(?:部)?(?:的)?分型|\b(?:bottom|low)[ -]+fractals?\b/gi, () => { sides.add('low'); return ''; });
  if (/分型|\bfractals?\b/i.test(rest)) both();
  return [...sides];
}
export function matchesChanRequest(item: (Pick<AiDrawing, 'category'> | Pick<ChartStructure, 'kind'>) & Partial<Pick<AiDrawing, 'label' | 'fractalKind' | 'chanSegment' | 'chanCenter' | 'chanMovement' | 'chanExcursion'>>, message: string) {
  const kind = 'kind' in item ? item.kind : item.category;
  if (!kind?.startsWith('chan-')) return true;
  if (kind === 'chan-movement') {
    const levels = requestedChanMovementLevels(message);
    if (levels.length && (!item.chanMovement || !levels.includes(item.chanMovement.level))) return false;
  }
  const excursionDirections = (text: string) => {
    const directions: ('up' | 'down')[] = [];
    if (/向上(?:离开|越界)|上越\s*ZG|\bupward\s+(?:exit|departure)/i.test(text)) directions.push('up');
    if (/向下(?:离开|越界)|下越\s*ZD|\bdownward\s+(?:exit|departure)/i.test(text)) directions.push('down');
    return directions;
  };
  if (kind === 'chan-excursion') {
    const directions = excursionDirections(positiveRequests(message));
    if (directions.length && (!item.chanExcursion || !directions.includes(item.chanExcursion.attempt.direction))) return false;
  }
  // A named structure inside an unsupported request (e.g. 笔的背驰) is
  // context for that feature, not an independent request to draw the structure.
  const supportedClauses = positiveRequests(message).split(/[，,。；;\n、和与及]|\band\b/i)
    .filter(clause => !unsupportedChanRequests(clause).length);
  const supported = supportedClauses.flatMap(clause => requestedStructureKinds(clause, '缠论').filter(k => k.startsWith('chan-')));
  if (unsupportedChanRequests(message).length && !supported.includes(kind)) return false;
  // Direction comes from computed geometry, including after a user renames a
  // marker. A top-only request must never fall back to an available bottom.
  const side = item.fractalKind ?? (/顶/.test(item.label ?? '') ? 'high' : /底/.test(item.label ?? '') ? 'low' : undefined);
  if (kind === 'chan-fractal') {
    const requestedSides = chanFractalSides(unsupportedChanRequests(message).length ? supportedClauses.join('，') : positiveRequests(message));
    if (requestedSides.length === 1 && (!side || !requestedSides.includes(side))) return false;
  }
  const negative = harmonicNegative;
  return !requestClauses(normalizeChanLevelLists(message)).some(clause => {
    const match = clause.match(negative);
    if (!match) return false;
    const excluded = clause.slice(match.index! + match[0].length);
    if (!requestedStructureKinds(excluded, '缠论').includes(kind)) return false;
    // A level-qualified exclusion owns only that level of its named type.
    // Category-only matching would turn "不要第2层线段" into "不要所有线段".
    if (kind === 'chan-segment') {
      const levels = requestedChanSegmentLevels(excluded);
      if (levels.length) {
        const level = item.chanSegment?.level ?? (item.label ? chanSegmentLevel({ label: item.label }) : undefined);
        return level === undefined || levels.includes(level);
      }
    }
    if (kind === 'chan-center' || kind === 'chan-excursion') {
      const levels = requestedChanCenterLevels(excluded);
      if (levels.length) {
        const level = item.chanExcursion?.center.unitLevel ?? item.chanCenter?.unitLevel
          ?? (item.label ? requestedChanCenterLevels(item.label)[0] : undefined);
        if (level === undefined) return true;
        if (!levels.includes(level)) return false;
      }
    }
    if (kind === 'chan-movement') {
      const levels = requestedChanMovementLevels(excluded);
      if (levels.length) {
        if (!item.chanMovement) return true;
        if (!levels.includes(item.chanMovement.level)) return false;
      }
    }
    if (kind === 'chan-excursion') {
      const directions = excursionDirections(excluded);
      return !directions.length || !item.chanExcursion || directions.includes(item.chanExcursion.attempt.direction);
    }
    if (kind !== 'chan-fractal') return true;
    const excludedSides = chanFractalSides(excluded);
    return !side || excludedSides.includes(side);
  });
}
export function unsupportedDrawingRequests(message: string, method: string): string[] {
  if (method === '裸K分析') return priceActionRequest(message).unsupported;
  if (method === '缠论') return unsupportedChanRequests(message);
  if (method === '波浪理论' || method === '波浪') return unsupportedElliottRequests(message);
  if (method === '图表形态学') return unsupportedChartPatternRequests(message);
  if (method === '威科夫') return unsupportedWyckoffRequests(message);
  if (method === 'ICT-SMC') {
    const text=positiveRequests(message),unsupported:string[]=[];
    if(/breaker|mitigation\s*block|缓解块|破坏块|均衡高低点|equal\s*(?:high|low)|\b(?:eqh|eql|ote)\b|最优入场/i.test(text))unsupported.push('其他ICT专属结构');
    return unsupported;
  }
  if (method === '谐波形态' || method === '谐波') return [
    ...requestedHarmonicFamilies(message).filter(family => !(family in harmonicNames)),
    ...requestedAlternateAbcdMultiples(positiveRequests(message)).filter(value => value !== 1.27 && value !== 1.618).map(value => `扩展AB=CD倍数${value}`),
  ];
  if (method === '江恩理论' && /时间转折|转折预测|\b(?:predict|forecast)\b[^，,。；;\n]*\bturn/i.test(positiveRequests(message))) return ['未来时间转折预测'];
  return [];
}
function sessionLabels(text:string) {
  const labels:string[]=[];
  if(/纽约(?:盘|开盘|时段|\s*Kill)|new york/i.test(text))labels.push('纽约 Kill Zone');
  if(/伦敦(?:盘|开盘|时段|\s*Kill)|london/i.test(text))labels.push('伦敦 Kill Zone');
  if(/亚洲(?:盘|时段|\s*Kill)|asian/i.test(text))labels.push('亚洲 Kill Zone');
  if(!labels.length && /kill\s*zone|交易时段|session/i.test(text))labels.push('Kill Zone');
  if(/(?:前日|昨[日天])(?:的)?(?:高|低高)|\bpdh\b|previous day high/i.test(text))labels.push('前日高');
  if(/(?:前日|昨[日天])(?:的)?(?:低|高低)|\bpdl\b|previous day low/i.test(text))labels.push('前日低');
  return labels;
}
function requestedSweepSides(message: string): ('up' | 'down')[] {
  const sides: ('up' | 'down')[] = [];
  if (/上扫|扫高|扫上沿|upper[ -]+sweep/i.test(message)) sides.push('up');
  if (/下扫|扫低|扫下沿|lower[ -]+sweep/i.test(message)) sides.push('down');
  return sides;
}
export function matchesSupportedDrawingRequest(item: (Pick<AiDrawing, 'category'> | Pick<ChartStructure, 'kind'>) & { label?: string; priceAction?: AiDrawing['priceAction']; smc?: AiDrawing['smc'] }, message: string, method: string) {
  if (method === '裸K分析') return matchesPriceActionRequest(item, message);
  const itemKind = 'kind' in item ? item.kind : item.category;
  if(method==='ICT-SMC'&&itemKind==='method-pattern') {
    const positive=positiveRequests(message),labels=sessionLabels(positive);
    if(labels.length ? !labels.some(label=>item.label?.includes(label)) : requestedStructureKinds(message,method).length||unsupportedDrawingRequests(message,method).length)return false;
    if(item.label?.startsWith('前日') && /扫取|扫回|sweep/i.test(positive) && !item.label.includes('扫取'))return false;
    return !requestClauses(message).some(clause=>{
      const match=clause.match(harmonicNegative);
      return match&&sessionLabels(clause.slice(match.index!+match[0].length)).some(label=>item.label?.includes(label));
    });
  }
  if (method === 'ICT-SMC' && itemKind === 'liquidity-sweep') {
    const sides = requestedSweepSides(positiveRequests(message));
    if (sides.length === 1 && (!item.smc || !sides.includes(item.smc.side))) return false;
  }
  const dowConnection = itemKind === 'swing' && ['道氏理论', '道氏'].includes(method);
  if (dowConnection) {
    const side = item.label?.match(/^道氏确认([高低])点连接/)?.[1];
    const sides = (text: string) => /高低点|高低拐点/i.test(text) ? ['高', '低'] : [(/高点|highs?\b/i.test(text) ? '高' : ''), (/低点|lows?\b/i.test(text) ? '低' : '')].filter(Boolean);
    const positiveSides = sides(positiveRequests(message));
    if (side && positiveSides.length && !positiveSides.includes(side)) return false;
    if (requestClauses(message).some(clause => {
      const negative = clause.match(harmonicNegative);
      if (!negative) return false;
      const text = clause.slice(negative.index! + negative[0].length), excludedSides = sides(text);
      return excludedSides.length ? !side || excludedSides.includes(side) : /连接|连线|摆动|波段|swing|connect/i.test(text);
    })) return false;
  }
  if (itemKind && !dowConnection && ['江恩理论', 'ICT-SMC', '道氏理论', '道氏', '裸K分析', 'SMT背离'].includes(method)) {
    const negative = harmonicNegative;
    if (requestClauses(message).some(clause => {
      const match = clause.match(negative);
      if (!match) return false;
      const excluded = clause.slice(match.index! + match[0].length);
      if (!requestedStructureKinds(excluded, method).includes(itemKind)) return false;
      if (method === 'ICT-SMC' && itemKind === 'liquidity-sweep') {
        const sides = requestedSweepSides(excluded);
        if (sides.length && item.smc) return sides.includes(item.smc.side);
      }
      return true;
    })) return false;
  }
  if (!unsupportedDrawingRequests(message, method).length) return true;
  const kind = 'kind' in item ? item.kind : item.category;
  const supported = positiveRequests(message).replace(/\bpoint[ -]and[ -]figure\b/gi, '点数图').split(/[，,。；;\n、和与及]|\band\b/i)
    .filter(clause => !unsupportedDrawingRequests(clause, method).length)
    .flatMap(clause => requestedStructureKinds(clause, method));
  return kind !== undefined && supported.includes(kind);
}
export function unsupportedElliottRequests(message: string) {
  const text = positiveRequests(message), names: string[] = [];
  for (const [name, expression] of [
    ['完整锯齿递归', /(?:完整|严格|递归)(?:的)?(?:递归)?(?:(?:双重|三重|多重))?锯齿|锯齿(?:浪|调整)?(?:的)?(?:(?:完整|严格)(?:递归|细分)|递归)|\b(?:complete|full|strict|recursive)(?:[ -]+recursive)?[ -]+(?:(?:double|triple|multiple)[ -]+)?zig[ -]?zags?\b/i],
    ['截短对角线', /截短(?:的)?(?:引导|终结|收敛|扩张|扩散)?(?:型)?(?:对角线|倾斜三角)|(?:对角线|倾斜三角)(?:的)?截短|\btruncated[ -]+(?:(?:leading|ending|contracting|expanding)[ -]+)?diagonals?\b/i],
    ['其他截短类型', /截短(?:的)?(?:ABC|锯齿|平台|三角|第?[一二三四1-4]浪)|\btruncated[ -]+(?:abc|zigzag|flat|triangle|(?:first|second|third|fourth)[ -]+wave)\b/i],
    ['完整截短递归', /(?:完整|严格|递归)(?:的)?(?:推动浪)?(?:截短|失败五浪)|(?:截短(?:第?[五5]浪|推动浪)?|失败五浪)(?:的)?(?:(?:完整|严格)(?:递归|细分)|递归)|\b(?:full|complete|strict|recursive)[ -]+(?:truncated|truncation|failed[ -]+fifth)\b/i],
    ['扩张引导对角线', /(?:扩张|扩散)(?:型)?(?:引导|前导|领先)(?:型)?(?:对角线|倾斜三角)|(?:引导|前导|领先)(?:型)?(?:扩张|扩散)(?:型)?(?:对角线|倾斜三角)|\b(?:expanding[ -]+leading|leading[ -]+expanding)[ -]+diagonals?\b/i],
    ['三段引导对角线', /(?:引导|前导|领先)(?:型)?(?:对角线|倾斜三角)[^，,。；;\n]{0,16}3\s*[-–]\s*3\s*[-–]\s*3|3\s*[-–]\s*3\s*[-–]\s*3[^，,。；;\n]{0,16}(?:引导|前导|领先)(?:型)?(?:对角线|倾斜三角)/i],
    ['完整对角线递归', recursiveDiagonalRequest],
    ['混合与复合调整', /组合调整|双重三|三重三|\b(?:combination|(?:double|triple)[ -]+three)\b/i],
    ['扩展浪', /扩展浪|延长浪|\bextension\b/i],
    ['完整多重锯齿递归', recursiveMultipleZigzagRequest],
    ['复杂连接浪', /(?:平台|三角|复合|复杂)[^，,。；;\n]{0,8}(?:X[12₁₂]?(?:浪)?|连接浪)|(?:X[12₁₂]?(?:浪)?|连接浪)[^，,。；;\n]{0,8}(?:平台|三角|复合|复杂)|\b(?:flat|triangle|complex|compound)[ -]+x\b|\bx[12]?(?:[ -]+wave)?[ -]+(?:(?:as|is|using)[ -]+(?:a[ -]+)?)?(?:flat|triangle|complex|compound)\b/i],
  ] as const) if (expression.test(text)) names.push(name);
  if (/截短|失败五浪|\btruncat\w*\b/i.test(text.replace(ordinaryImpulseMentions, '').replace(truncatedFifthMentions, '')) && !names.some(name => name.includes('截短'))) names.push('未支持的截短类型');
  return names;
}
export const requestsElliottSubdivisions = (message: string) => /子浪|内部|细分|组成|\bcomponents?\b|\bsub[ -]?waves?\b|\bsubdivisions?\b|\binternal\b|(?:5\s*[-–]\s*3|3\s*[-–]\s*3)\s*[-–]\s*5|3\s*[-–]\s*3\s*[-–]\s*3\s*[-–]\s*3\s*[-–]\s*3/i.test(positiveRequests(message))
  || requestsMultipleZigzag(positiveRequests(message)) && /组成|\bcomponents?\b|[wxyz](?:[12₁₂])?\s*(?:浪|\bwave\b)|\bwave\s+[wxyz]/i.test(normalizeElliottWaveLists(positiveRequests(message)))
  || [...positiveRequests(message).matchAll(elliottNamedMentions)].length > 0 && elliottWaveNames(positiveRequests(message).replace(elliottNamedMentions, '')).length > 0;
const elliottKinds = ['elliott-impulse', 'elliott-correction', 'elliott-zigzag', 'elliott-flat', 'elliott-triangle', 'elliott-diagonal', 'elliott-multiple-zigzag', 'elliott-zigzag-part', 'elliott-subdivision', 'swing'];
export function matchesElliottRequest(item: Pick<AiDrawing, 'category' | 'elliott' | 'elliottSubdivision'> | Pick<ChartStructure, 'kind' | 'elliott' | 'elliottSubdivision'>, message: string): boolean {
  message = normalizeElliottWaveLists(message);
  const kind = 'kind' in item ? item.kind : item.category;
  if (!kind || !elliottKinds.includes(kind)) return true;
  const hasUnsupported = unsupportedElliottRequests(message).length > 0;
  const supportedClauses = positiveRequests(message).split(/[，,。；;\n、和与及]|\band\b/i)
    .filter(clause => !unsupportedElliottRequests(clause).length);
  const text = hasUnsupported ? supportedClauses.join('，') : positiveRequests(message);
  const part = item.elliott?.multipleZigzagPart ?? item.elliottSubdivision?.multipleZigzagPart;
  if ((part || item.elliott?.multipleZigzag) && requestClauses(positiveRequests(message)).some(clause => !requestsMultipleZigzag(clause) && unsupportedElliottRequests(clause).includes('复杂连接浪'))) return false;
  const parentScopes = elliottRequestScopes(text);
  if (parentScopes.length > 1) {
    const exclusions = requestClauses(message).flatMap(clause => {
      const negative = clause.match(harmonicNegative);
      return negative ? [clause.slice(negative.index)] : [];
    });
    return parentScopes.some(scope => matchesElliottRequest(item, [scope, ...exclusions].join('，')));
  }
  const direction = part?.parentDirection ?? item.elliottSubdivision?.parentDirection ?? item.elliott?.direction;
  if (!elliottDirectionMatches(text, direction)) return false;
  const impulse = kind === 'elliott-impulse' || item.elliottSubdivision?.parentKind === 'impulse-outer';
  const truncated = Boolean(item.elliott?.truncatedFifth || item.elliottSubdivision?.truncatedFifth);
  if (impulse && !impulseRequestMatches(text, truncated)) return false;
  if (kind !== 'elliott-subdivision') {
    const parents = elliottParents(text);
    const parent = part || item.elliott?.multipleZigzag ? 'multiple-zigzag' : item.elliott?.kind ?? ({
      'elliott-impulse': 'impulse-outer', 'elliott-correction': 'abc-outer', 'elliott-zigzag': 'zigzag-outer',
      'elliott-flat': 'flat-outer', 'elliott-triangle': 'triangle-outer', 'elliott-diagonal': 'diagonal-outer',
    } as Record<string, string>)[kind];
    if (parents.length && (!parent || !parents.includes(parent as typeof parents[number]))) return false;
  }
  if (part || item.elliott?.multipleZigzag) {
    const scopes = multipleZigzagScopes(text);
    if (scopes.length > 1) {
      const exclusions = requestClauses(message).flatMap(clause => {
        const negative = clause.match(harmonicNegative);
        return negative ? [clause.slice(negative.index)] : [];
      });
      return scopes.some(scope => matchesElliottRequest(item, [scope, ...exclusions].join('，')));
    }
  }
  if (!part && !item.elliott?.multipleZigzag && requestsMultipleZigzag(text)) {
    const ordinaryKinds = text.split(/[，,。；;\n、和与及]|\band\b/i).filter(clause => !requestsMultipleZigzag(clause))
      .flatMap(clause => requestedStructureKinds(clause, '波浪理论'));
    if (!ordinaryKinds.includes(kind)) return false;
  }
  if (part || item.elliott?.multipleZigzag) {
    const multiple = item.elliott?.multipleZigzag, idRequest = /ai:[a-f0-9]{24}/i.test(message);
    if (requestClauses(positiveRequests(message)).some(clause => !requestsMultipleZigzag(clause) && unsupportedElliottRequests(clause).includes('复杂连接浪'))) return false;
    if (!requestsMultipleZigzag(text) && !idRequest && (part || requestedStructureKinds(text, '波浪理论').some(k => k !== 'elliott-multiple-zigzag'))) return false;
    if (!multipleZigzagRequestMatches(text, multiple?.count ?? part!.count, part?.parentDirection ?? item.elliott?.direction)) return false;
    if (part && !multipleZigzagWaveMatches(text, part.wave)) return false;
    if (kind === 'elliott-zigzag-part' && (!requestsElliottSubdivisions(text) && !idRequest || elliottWaveNames(text).length > 0)) return false;
    if (part && kind === 'elliott-subdivision' && !elliottWaveNames(text).length && !idRequest) return false;
  }
  if (kind !== 'elliott-subdivision' && kind !== 'elliott-zigzag-part' && requestsElliottSubdivisions(text) && !requestsElliottOuterAndInternal(text)) return false;
  if (kind === 'elliott-subdivision' && !requestsElliottSubdivisions(text) && !/ai:[a-f0-9]{24}/i.test(message)) return false;
  const includedVariants = flatVariants(text);
  if (kind === 'elliott-flat' && includedVariants.length && (!item.elliott?.flat || !includedVariants.includes(item.elliott.flat.variant))) return false;
  if (kind === 'elliott-zigzag' && !zigzagDirectionMatches(text, item.elliott?.direction)) return false;
  if (kind === 'elliott-triangle' && !triangleRequestMatches(text, item.elliott?.triangle?.variant, item.elliott?.triangle?.running, item.elliott?.triangle?.barrierSide)) return false;
  if (kind === 'elliott-diagonal' && !diagonalRequestMatches(text, item.elliott?.diagonal?.role, item.elliott?.diagonal?.variant, item.elliott?.direction)) return false;
  if (kind === 'elliott-subdivision' && item.elliottSubdivision && requestsElliottSubdivisions(text)) {
    const g = item.elliottSubdivision;
    const parents = elliottParents(text);
    if (parents.length && !parents.includes(g.multipleZigzagPart ? 'multiple-zigzag' : g.parentKind)) return false;
    if (g.parentKind === 'flat-outer' && includedVariants.length && (!g.flatVariant || !includedVariants.includes(g.flatVariant))) return false;
    if (g.parentKind === 'triangle-outer' && !triangleRequestMatches(text, g.triangleVariant, g.triangleRunning, g.triangleBarrierSide)) return false;
    if (g.parentKind === 'zigzag-outer' && !zigzagDirectionMatches(text, g.parentDirection)) return false;
    if (g.parentKind === 'diagonal-outer' && !diagonalRequestMatches(text, g.diagonalRole, g.diagonalVariant, g.parentDirection)) return false;
    const waves = elliottWaveNames(text);
    if (waves.length && !waves.includes(g.wave)) return false;
  }
  const supported = supportedClauses
    .flatMap(clause => requestedStructureKinds(clause, '波浪理论').filter(k => elliottKinds.includes(k)));
  if (hasUnsupported && !supported.includes(kind)) return false;
  const negative = harmonicNegative;
  return !requestClauses(message).some(clause => {
    const match = clause.match(negative);
    if (!match) return false;
    return elliottRequestScopes(clause.slice(match.index! + match[0].length)).some(target => {
      if (!elliottDirectionMatches(target, direction)) return false;
      if (impulse && !impulseRequestMatches(target, truncated)) return false;
      if (requestsMultipleZigzag(target) && (part || item.elliott?.multipleZigzag)) {
        return multipleZigzagScopes(target).some(scope => {
          if (!multipleZigzagRequestMatches(scope, item.elliott?.multipleZigzag?.count ?? part!.count, part?.parentDirection ?? item.elliott?.direction)) return false;
          if (!part) return !requestsElliottSubdivisions(scope);
          const waves = elliottWaveNames(scope);
          return multipleZigzagWaveMatches(scope, part.wave)
            && (!waves.length || kind === 'elliott-subdivision' && waves.includes(item.elliottSubdivision!.wave));
        });
      }
      if (part && (multipleZigzagWaves(target).length || elliottWaveNames(target).length)) {
        return multipleZigzagScopes(target).some(scope => {
          const waves = elliottWaveNames(scope);
          return multipleZigzagWaveMatches(scope, part.wave)
            && (!waves.length || kind === 'elliott-subdivision' && waves.includes(item.elliottSubdivision!.wave));
        });
      }
      if (kind === 'elliott-subdivision' && item.elliottSubdivision) {
        if (!requestsElliottSubdivisions(target)) {
          const g = item.elliottSubdivision;
          if (elliottParents(target).includes(g.parentKind)) {
            if (g.parentKind === 'triangle-outer') return triangleRequestMatches(target, g.triangleVariant, g.triangleRunning, g.triangleBarrierSide);
            if (g.parentKind === 'zigzag-outer') return zigzagDirectionMatches(target, g.parentDirection);
            if (g.parentKind === 'diagonal-outer') return diagonalRequestMatches(target, g.diagonalRole, g.diagonalVariant, g.parentDirection);
            const excludedVariants = flatVariants(target);
            return g.parentKind !== 'flat-outer' || !excludedVariants.length || !g.flatVariant || excludedVariants.includes(g.flatVariant);
          }
        } else {
          const targeted = matchesElliottRequest(item, '画' + target);
          if (targeted) return true;
          return false;
        }
      }
      if (kind === 'elliott-flat' && requestedStructureKinds(target, '波浪理论').includes(kind)) {
        const excludedVariants = flatVariants(target);
        return !excludedVariants.length || !item.elliott?.flat || excludedVariants.includes(item.elliott.flat.variant);
      }
      if (kind === 'elliott-triangle' && requestedStructureKinds(target, '波浪理论').includes(kind)) return triangleRequestMatches(target, item.elliott?.triangle?.variant, item.elliott?.triangle?.running, item.elliott?.triangle?.barrierSide);
      if (kind === 'elliott-zigzag' && requestedStructureKinds(target, '波浪理论').includes(kind)) return zigzagDirectionMatches(target, item.elliott?.direction);
      if (kind === 'elliott-diagonal' && requestedStructureKinds(target, '波浪理论').includes(kind)) return diagonalRequestMatches(target, item.elliott?.diagonal?.role, item.elliott?.diagonal?.variant, item.elliott?.direction);
      return requestedStructureKinds(target, '波浪理论').includes(kind);
    });
  });
}
export function unsupportedChartPatternRequests(message: string) {
  const text = positiveRequests(message), names: string[] = [];
  for (const [name, expression] of [
    ['点数图形态', /点数图|\bp\s*&\s*f\b|\bpoint[ -]and[ -]figure\b/i],
  ] as const) if (expression.test(text)) names.push(name);
  return names;
}
const chartPatternKinds = ['double-top', 'double-bottom', 'triple-top', 'triple-bottom', 'head-shoulders-top', 'head-shoulders-bottom', 'triangle-ascending', 'triangle-descending', 'triangle-symmetrical', 'wedge-rising', 'wedge-falling', 'flag-bullish', 'flag-bearish', 'pennant-bullish', 'pennant-bearish', 'rectangle-range', 'cup-handle', 'inverted-cup-handle', 'rounding-bottom', 'rounding-top', ...Object.values(broadeningKinds), 'diamond-top', 'diamond-bottom', 'diamond-range'];
export function matchesChartPatternRequest(item: Pick<AiDrawing, 'category'> | Pick<ChartStructure, 'kind'>, message: string) {
  const kind = 'kind' in item ? item.kind : item.category;
  if (!kind || !chartPatternKinds.includes(kind)) return true;
  const requested = requestedStructureKinds(message, '图表形态学').filter(k => chartPatternKinds.includes(k));
  if (requested.length && !requested.includes(kind)) return false;
  const negative = harmonicNegative;
  return !requestClauses(message).some(clause => {
    const match = clause.match(negative);
    return match && requestedStructureKinds(clause.slice(match.index! + match[0].length), '图表形态学').includes(kind);
  });
}
export function unsupportedWyckoffRequests(message: string) {
  const text = positiveRequests(message), names: string[] = [];
  for (const [name, pattern] of [
    ['PS / PSY', /\bpsy?\b|初步(?:支撑|支持|供应|供给)/],
    ['SC / BC', /\b(?:sc|bc)\b|(?:卖出|买入|抛售|购买)高潮/], ['AR', /\bar\b|自动(?:反弹|回落|回升|反应)/],
    ['ST', /\bst\b|二次测试|次级测试/], ['A–E阶段', /[a-e]\s*[-–至到]\s*[a-e]\s*阶段|(?:吸筹|派发)阶段|phase\s+[a-e]\b/],
    ['P&F目标', /p\s*&\s*f|点数图|点数目标/],
  ] as const) if (pattern.test(text.toLowerCase())) names.push(name);
  return names;
}
export function matchesWyckoffRequest(item: (Pick<AiDrawing, 'category'> | Pick<ChartStructure, 'kind'>) & {label?:string}, message: string) {
  const kind = 'kind' in item ? item.kind : item.category;
  if (!kind?.startsWith('wyckoff-')) return true;
  if(kind==='wyckoff-upthrust') {
    const positive=positiveRequests(message),utad=item.label?.startsWith('UTAD');
    if(/\butad\b/i.test(positive)&&!utad&&!/upthrust|\but\b|上扫收回|上冲回落/i.test(positive))return false;
    if(!utad)message=message.replace(/\butad\b/gi,'');
  }
  const negative = harmonicNegative;
  return !requestClauses(message).some(clause => negative.test(clause) && requestedStructureKinds(clause.replace(negative, ''), '威科夫').includes(kind));
}
type RequestedHarmonicFamily = HarmonicFamily;
const harmonicAliases: [RequestedHarmonicFamily, RegExp][] = [
  ['alternate-abcd', /\b(?:alternate|alternative|extended)[ -]+ab\s*=?\s*cd\b|(?:扩展|替代|变体|交替|(?<![\d.])1\.\d+(?:倍)?)\s*ab\s*=?\s*cd\b/ig],
  ['deep-crab', /\bdeep[ -]?crab\b|深(?:海)?蟹|深海螃蟹/ig],
  ['alternate-bat', /\b(?:alternate|alternative)[ -]?bat\b|替代蝙蝠|变体蝙蝠|交替蝙蝠/ig],
  ['butterfly', /\bbutterfly\b|蝴蝶/ig], ['gartley', /\bgartley\b|加特利|伽特利/ig],
  ['bat', /\bbat\b|蝙蝠/ig], ['crab', /\bcrab\b|螃蟹|蟹形/ig],
  ['shark', /\bshark\b|鲨鱼/ig], ['cypher', /\bcypher\b|赛弗|赛福/ig],
  // A bare 50 (e.g. a plan's 50% allocation) is not a named 5-0 pattern.
  ['abcd', /\bab\s*=?\s*cd\b/ig], ['5-0', /\b5[\s\-–—]+0\b|五零(?:形态)?/ig], ['three-drives', /\bthree[ -]drives?\b|三驱动/ig],
];
function harmonicMentions(message: string) {
  const result = new Set<RequestedHarmonicFamily>();
  // Equal-leg constraints of another pattern do not request an additional
  // standalone four-point drawing. Explicit names and edits remain names.
  message = message.replace(/(?:要求|校验|验证|满足|必须满足)\s*ab\s*=?\s*cd\s*(?:等长|成立|相等)/gi, '');
  // An owned constraint is part of the named pattern. Keep an explicit
  // “Gartley和AB=CD” request as two independently requested families.
  if (harmonicAliases.some(([family, pattern]) => family !== 'abcd' && family !== 'alternate-abcd' && new RegExp(pattern.source, 'i').test(message))) {
    message = message.replace(/的\s*ab\s*=?\s*cd\s*(?:等长|约束|条件|比例|校验)?|(?:反向|互逆|倒数|\breciprocal[ -]+)ab\s*=?\s*cd\s*(?:投射|测量|约束|关系|等长)?/gi, '');
  }
  // Consume compound names first, so Deep Crab never also requests Crab.
  for (const [family, pattern] of harmonicAliases) message = message.replace(pattern, () => { result.add(family); return ''; });
  return [...result];
}
export function requestedHarmonicFamilies(message: string) {
  return [...new Set(requestClauses(message).filter(clause => !harmonicNegative.test(clause)).flatMap(harmonicMentions))];
}
export function requestedAlternateAbcdMultiples(message: string) {
  return [...new Set(requestClauses(message).filter(clause => harmonicMentions(clause).includes('alternate-abcd')).flatMap(clause =>
    [...clause.matchAll(/(?<![\d.])1\.\d+(?![\d.])/g)].filter(match =>
      !/^\s*(?:倍)?\s*BC\b/i.test(clause.slice(match.index! + match[0].length))
      && !/BC\s*(?:投射|倍数)?\s*$/i.test(clause.slice(0, match.index!))).map(match => Number(match[0]))))];
}
export function harmonicFamily(item: Pick<AiDrawing, 'label' | 'harmonic'>) {
  if (item.harmonic) return item.harmonic.family;
  // Only this original generated name is safe to recover from old snapshots.
  return /^(?:看涨|看跌) Gartley 比例候选$/.test(item.label) ? 'gartley' : undefined;
}
export function matchesHarmonicRequest(item: Pick<AiDrawing, 'category' | 'label' | 'harmonic'> | Pick<ChartStructure, 'kind' | 'label' | 'harmonic'>, message: string) {
  if (('kind' in item ? item.kind : item.category) !== 'harmonic') return true;
  const included = requestedHarmonicFamilies(message);
  const negativeClauses = requestClauses(message).filter(clause => harmonicNegative.test(clause));
  const excluded = negativeClauses.flatMap(harmonicMentions);
  if (!included.length && !excluded.length) return true;
  const family = harmonicFamily(item);
  if (family === 'alternate-abcd') {
    const multiple = item.harmonic?.alternateAbcd?.projection.abMultiple;
    const wanted = requestedAlternateAbcdMultiples(positiveRequests(message));
    const rejected = negativeClauses.some(clause => harmonicMentions(clause).includes(family)
      && (!requestedAlternateAbcdMultiples(clause).length || multiple === undefined || requestedAlternateAbcdMultiples(clause).includes(multiple)));
    return (!included.length || included.includes(family)) && (!wanted.length || multiple !== undefined && wanted.includes(multiple)) && !rejected;
  }
  return family !== undefined && (!included.length || included.includes(family)) && !excluded.includes(family);
}
const levelPrefix = String.raw`(?<![\d.])(?:递归\s*(?:第\s*)?|第\s*)?(-?\d+(?:\.\d+)?|[零一二两三四五六七八九十百千]+)\s*层\s*(?:的\s*)?`;
const chanLevelToken = String.raw`-?\d+(?:\.\d+)?|[零一二两三四五六七八九十百千]+`;
const chanLevelList = new RegExp(String.raw`(?<![\d.])(?:(?:递归\s*)?(?:第\s*)?(?:${chanLevelToken})\s*(?:层\s*)?(?:[、，,/和与及]|\band\b)\s*)+(?:递归\s*)?(?:第\s*)?(?:${chanLevelToken})\s*层\s*(?:的\s*)?(线段(?:级)?中枢|线段|(?:递归)?走势(?:类型)?候选|中枢)`, 'gi');
/** Expand a shared noun before splitting clauses or collecting levels. Keep
 * each type separate: level-1 segments must not inherit level-2 centers. */
export function normalizeChanLevelLists(message: string) {
  return message.replace(chanLevelList, (list, noun: string) => {
    const head = list.slice(0, list.length - noun.length);
    return [...head.matchAll(new RegExp(chanLevelToken, 'g'))].map(match => `第${match[0]}层${noun}`).join('和');
  });
}
const centerPhrase = new RegExp(`(?:${levelPrefix})(?:线段(?:级)?)?中枢|线段(?:级)?中枢|笔(?:级)?中枢`, 'g');
const chanExcursionPhrase = new RegExp(`(?:(?:${centerPhrase.source})|中枢)(?:的)?(?:向[上下])?(?:离开|越界)(?:(?:与|和|及|[-—])?(?:首次)?回(?:试|踩|抽))?(?:路径|轨迹)?|(?:向[上下])?(?:离开|越界)(?:中枢)?(?:与|和|及|[-—])?(?:首次)?回(?:试|踩|抽)(?:路径|轨迹)?|中枢(?:的)?(?:首次)?回(?:试|踩|抽)(?:路径|轨迹)?`, 'g');
const segmentPhrase = new RegExp(`${levelPrefix}线段`, 'g');
const movementPhrase = new RegExp(`${levelPrefix}(?:递归)?走势(?:类型)?候选`, 'g');
const levelNumber = (value: string) => {
  if (/^-?\d+(?:\.\d+)?$/.test(value)) {
    const level = Number(value);
    return Number.isSafeInteger(level) && level >= 1 ? level : NaN;
  }
  const digits: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (value in digits) return digits[value];
  if (/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(value)) {
    const [tens, ones] = value.split('十');
    return (tens ? digits[tens] : 1) * 10 + (ones ? digits[ones] : 0);
  }
  return NaN;
};
export function requestedChanCenterLevels(message: string) {
  const levels = [...positiveRequests(normalizeChanLevelLists(message)).matchAll(centerPhrase)].map(match => {
    if (match[0].startsWith('笔')) return 0;
    return match[1] ? levelNumber(match[1]) : 1;
  });
  return [...new Set(levels)];
}
export function requestedChanSegmentLevels(message: string) {
  const units = positiveRequests(normalizeChanLevelLists(message)).replace(centerPhrase, '');
  return [...new Set([...units.matchAll(segmentPhrase)].map(match => levelNumber(match[1])))];
}
export function requestedChanMovementLevels(message: string) {
  return [...new Set([...positiveRequests(normalizeChanLevelLists(message)).matchAll(movementPhrase)].map(match => levelNumber(match[1])))];
}
export function chanSegmentLevel(item: Pick<AiDrawing, 'label' | 'chanSegment'>) {
  if (item.chanSegment) return item.chanSegment.level;
  // Older snapshots have no level metadata. Only recognize the original generated names.
  const legacy = /^缠论(?:递归(\d+)层)?线段(?:末段)?(?:$|\s*·)/.exec(item.label);
  return legacy ? legacy[1] ? levelNumber(legacy[1]) : 1 : undefined;
}
export function matchesChanSegmentRequest(item: Pick<AiDrawing, 'category' | 'label' | 'chanSegment'> | Pick<ChartStructure, 'kind' | 'label' | 'chanSegment'>, message: string) {
  if (('kind' in item ? item.kind : item.category) !== 'chan-segment') return true;
  const levels = requestedChanSegmentLevels(message);
  if (!levels.length) return true;
  const level = chanSegmentLevel(item);
  return level !== undefined && levels.includes(level);
}
export function matchesChanCenterRequest(item: Pick<AiDrawing, 'category' | 'label' | 'chanCenter' | 'chanExcursion'> | Pick<ChartStructure, 'kind' | 'label' | 'chanCenter' | 'chanExcursion'>, message: string, defaultLevel?: number) {
  if (!['chan-center', 'chan-excursion'].includes(('kind' in item ? item.kind : item.category) ?? '')) return true;
  const levels = requestedChanCenterLevels(message);
  if (!levels.length && defaultLevel === undefined) return true;
  const level = item.chanExcursion?.center.unitLevel ?? item.chanCenter?.unitLevel ?? requestedChanCenterLevels(item.label)[0];
  return level !== undefined && (levels.length ? levels.includes(level) : level === defaultLevel);
}

const chartIntervalExpressions: [Interval, RegExp][] = [
    ['1m', /(?:\b1\s*m\b|(?<![\d十])(?:1|一)\s*分钟(?:图|周期|级别)?)/g],
    ['5m', /(?:\b5\s*m\b|(?<![\d十])(?:5|五)\s*分钟(?:图|周期|级别)?)/ig],
    ['15m', /(?:\b15\s*m\b|(?<!\d)(?:15|十五)\s*分钟(?:图|周期|级别)?)/ig],
    ['1h', /(?:\b1\s*h\b|(?<![\d十])(?:1|一)\s*小时(?:图|周期|级别)?)/ig],
    ['4h', /(?:\b4\s*h\b|(?<![\d十])(?:4|四)\s*小时(?:图|周期|级别)?)/ig],
    ['1d', /(?:\b1\s*d\b|日线|日图|日级别|日周期)/ig],
    ['1w', /(?:\b1\s*w\b|周线|周图|周级别|周周期)/ig],
    ['1M', /(?:\b1\s*M\b|月线|月图|月级别|月周期)/g],
];
const chartSymbolExpression = /\b(BTC|ETH|SOL|BNB|XRP|DOGE|AVAX|LINK|SUI|TON)(?:\s*[/\-]?\s*USDT)?\b/ig;
type ChartScopeMention = { kind: 'symbol' | 'interval'; value: string; start: number; end: number };
const chartScopeMentions = (message: string): ChartScopeMention[] => [
  ...[...message.matchAll(chartSymbolExpression)].map(match => ({ kind: 'symbol' as const, value: match[1].toUpperCase() + 'USDT', start: match.index!, end: match.index! + match[0].length })),
  ...chartIntervalExpressions.flatMap(([value, pattern]) => [...message.matchAll(pattern)].map(match => ({ kind: 'interval' as const, value, start: match.index!, end: match.index! + match[0].length }))),
].sort((a, b) => a.start - b.start);

// Lexical scopes also serve alert validation, where every mentioned scope matters.
export function requestedChartScopes(message: string) {
  const intervals = new Set<Interval>();
  for (const [interval, pattern] of chartIntervalExpressions) if ([...message.matchAll(pattern)].length) intervals.add(interval);
  const symbols = new Set([...message.matchAll(chartSymbolExpression)].map(match => match[1].toUpperCase() + 'USDT'));
  return { symbols: [...symbols], intervals: [...intervals] };
}

/** Mentions in a negation, hypothetical or quoted instruction do not authorize
 * navigating away from the user's chart. A later switch replaces its old scope. */
export function resolveChartRequest(message: string, current: { symbol: string; interval: string }) {
  const separateCompactTarget = (value: string) => value.replace(/\b(BTC|ETH|SOL|BNB|XRP|DOGE|AVAX|LINK|SUI|TON)(USDT)?(?=(?:1m|5m|15m|1h|4h|1d|1w|1M)\b)/ig, '$1$2 ');
  let text = separateCompactTarget(message.normalize('NFKC').replace(/\b(?:ai|plan):[\w:-]+/gi, ' '));
  text = text.replace(/“([^”]*)”|「([^」]*)」|"([^"\n]*)"|`([^`\n]*)`/g, (_whole, ...groups: unknown[]) => {
    const value = groups.slice(0, 4).find(group => typeof group === 'string') as string;
    const found = chartScopeMentions(value);
    // Quoting just a symbol or timeframe is still a target, not an instruction.
    const remainder = found.reduceRight((rest, mention) => rest.slice(0, mention.start) + rest.slice(mention.end), value);
    return found.length && !remainder.trim() ? value : '';
  });
  // Drawing identifiers are opaque. A plan ID may contain entry/target or a
  // timeframe-looking token; none of those selects another market.
  text = separateCompactTarget(text.replace(/\b(?:ai|plan):[\w:-]+/gi, ' '));
  // Mask complete numeric slash lists before looking for BASE/QUOTE. In
  // scientific prices 9e-11/8e-11, a partial regex match (11/8e) is not a market.
  text = text.replace(/(?<![a-z\d.])[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:\s*\/\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)+(?![a-z\d.])/gi, ' ');
  const selected = { symbol: new Set<string>(), interval: new Set<string>() };
  const horizons: { kind: 'observation' | 'holding'; text: string }[] = [];
  const unresolvedSymbols = new Set<string>();
  for (const raw of text.split(/[，,。；;！？!?\n]|(?<!不)但(?:是)?|而是|然后|\bbut\b/i)) {
    const clause = raw.trim();
    const pairs: ChartScopeMention[] = [...clause.matchAll(/\b([A-Z0-9]{2,24})\s*\/\s*([A-Z0-9]{2,16})\b|\b([A-Z0-9]{2,24}(?:FDUSD|USDT|USDC|TUSD|BUSD|BTC|ETH|BNB|EUR|TRY))\b/gi)]
      .flatMap(match => { const value = match[3] ?? match[1] + '/' + match[2]; const pair = splitMarketSymbol(value);
        // Slash-separated numeric targets such as 止盈90/80 are prices.
        if (!match[3] && /^\d+$/.test(match[1]) && /^\d+$/.test(match[2])) return [];
        return pair ? [{ kind: 'symbol' as const, value: pair.base + pair.quote, start: match.index!, end: match.index! + match[0].length }] : []; });
    const lexical = chartScopeMentions(clause).filter(mention => !pairs.some(pair => mention.start < pair.end && mention.end > pair.start));
    const currentPair = splitMarketSymbol(current.symbol);
    const bare = [...clause.matchAll(/(?:分析|研究|切(?:换)?到|查看|看一下|\banaly[sz]e\s+|\bswitch\s+to\s+)([A-Z][A-Z0-9]{1,23})\b/gi)]
      .flatMap(match => { const value=match[1].toUpperCase(), start=match.index!+match[0].length-match[1].length;
        if(pairs.some(pair=>start>=pair.start&&start<pair.end)||lexical.some(item=>start>=item.start&&start<item.end)
          || /^(?:RSI|MACD|ATR|VWAP|EMA|SMA|KDJ|CCI|ADX|SMT|ICT|SMC|BBI|CVD)$/.test(value)
          || value==='DELTA'&&/订单流|主动成交|成交量差|累计量差|\border\s*flow\b|\bCVD\b/i.test(clause))return [];
        if(currentPair?.base===value)return [{kind:'symbol' as const,value:current.symbol,start,end:start+value.length}];
        if(!/不要|不用|无需|别|解释|什么是|\b(?:not|explain|what)\b/i.test(clause.slice(0,start)))unresolvedSymbols.add(value);
        return []; });
    const found = [...pairs, ...lexical, ...bare].sort((a, b) => a.start - b.start);
    if (!found.length) continue;
    const prefix = clause.slice(0, found[0].start), suffix = clause.slice(found.at(-1)!.end);
    // Describing an attached screenshot is not permission to navigate the live chart.
    // A separate explicit switch remains a normal chart request.
    if (/截图|图片|screenshot|image/i.test(clause) && !/切(?:换)?(?:到|为)|改用|换到|switch\s+to/i.test(prefix)) continue;
    if (/不要|不用|不必|无需|不需要|请勿|禁止|避免|(?<![级类性差识区特分别个])别(?=(?:再|继续|切换|换|改|分析|看|使用|用|在|到|\s|$))|不想|不打算|不是|不(?:切换|改用|分析|看)|\b(?:do\s+not|don['’]t|never|without|instead\s+of)\b/i.test(prefix)
      || /如果|假如|假设|\b(?:if|suppose|assuming)\b/i.test(prefix)
      || /解释|介绍|讲解|什么是|为什么|为何|原理|上次|之前|此前|\b(?:explain|what|why|previous|last\s+time)\b/i.test(prefix)
      || /^(?:的)?(?:含义|意思|是什么意思|是什么|都?不要(?:了)?|都?不用(?:了)?)[。.!！?？]?$/i.test(suffix.trim())) continue;
    let previousEnd = 0;
    for (let i = 0; i < found.length; i++) {
      const mention = found[i], before = clause.slice(previousEnd, mention.start);
      if (mention.kind === 'interval') {
        const prefix = clause.slice(0, mention.start), after = clause.slice(mention.end);
        const horizon = /(?:未来|今后|接下来|随后|往后|后续|持有|持仓|拿住|拿|持币|持单|\bnext\s*|\bhold(?:ing)?\s*(?:for\s*)?|\bover\s+(?:the\s+)?next\s*)\s*(?:约|大约|至少|最多)?\s*$/i.exec(prefix);
        if (horizon && !/^(?:图|K线|蜡烛|周期|级别|\s*(?:chart|candles?|timeframe)\b)/i.test(after)
          && !/(?:图|周期|级别)$/.test(clause.slice(mention.start, mention.end))) {
          horizons.push({ kind: /持|拿|hold/i.test(horizon[0]) ? 'holding' : 'observation', text: horizon[0] + clause.slice(mention.start, mention.end) });
          previousEnd = mention.end; continue;
        }
      }
      if (/(?:改(?:用|为|成)|换(?:用|为|成)|切(?:换)?(?:到|为|成)|\bswitch\s+(?:over\s+)?to)\s*$/i.test(before)) {
        // "BTC 1h, switch to ETH 4h" replaces both dimensions, while a
        // symbol-only switch leaves a separately requested timeframe intact.
        for (const kind of new Set(found.slice(i).map(item => item.kind))) selected[kind].clear();
      }
      selected[mention.kind].add(mention.value);
      previousEnd = mention.end;
    }
  }
  // A comparison does not authorize choosing one of several targets.
  const target = { symbol: selected.symbol.size === 1 ? [...selected.symbol][0] : current.symbol,
    interval: selected.interval.size === 1 ? [...selected.interval][0] : current.interval };
  if (target.symbol.replace('/', '') === current.symbol.replace('/', '')) target.symbol = current.symbol;
  return { target, symbols: [...selected.symbol], intervals: [...selected.interval], horizons,
    issue: unresolvedSymbols.size ? `尚不能唯一确定 ${[...unresolvedSymbols].join('、')} 的交易市场和计价币，请从市场选择器选择，或写出完整 BASE/QUOTE 交易对；未使用当前币种代替。`
      : horizons.length > 20 ? '本轮包含过多观察期限，请精简为本次需要的期限。'
      : selected.symbol.size > 1 ? '本轮识别到多个研究资产，尚不能在单图分析中完成同口径比较。请分别分析，或明确一个交易对；未选择当前图表代替比较。'
      : selected.interval.size > 1 ? '本轮指定了多个K线周期，请明确本次使用的一个图表周期；观察或持有期限请单独说明。' : undefined };
}

export function requestedChartTarget(message: string, current: { symbol: string; interval: string }) {
  return resolveChartRequest(message, current).target;
}

export function requestedStructureKinds(message: string, method = '') {
  if (method === '裸K分析') return priceActionRequest(message).requestedKinds;
  // Exclusions must not become positive category requests (e.g. “按缠论画笔，不要FVG和订单块”).
  message = normalizeElliottWaveLists(positiveRequests(normalizeChanLevelLists(message)));
  const elliottRequestText = message;
  const kinds: import('./chart.ts').StructureKind[] = [];
  if(method==='ICT-SMC'&&sessionLabels(message).length)kinds.push('method-pattern');
  // Consume the full diagonal name before ordinary triangle/profile parsing.
  message = message.replace(diagonalMentions, () => { kinds.push('elliott-diagonal'); return ''; });
  const multipleRequested = requestsMultipleZigzag(message);
  message = message.replace(multipleZigzagMentions, () => { kinds.push('elliott-multiple-zigzag'); return ''; });
  message = message.replace(/锯齿(?:浪|调整)?|\bzig[ -]?zags?(?:[ -]+corrections?)?\b/ig, () => { kinds.push('elliott-zigzag'); return ''; });
  if (method === '波浪理论' || method === '波浪' || /波浪|\belliott\b|三角(?:形)?(?:调整|浪)|a\s*[-–]\s*b\s*[-–]\s*c\s*[-–]\s*d\s*[-–]\s*e/i.test(message)) {
    message = message.replace(triangleMentions, () => { kinds.push('elliott-triangle'); return ''; });
  }
  if (method === '波浪理论' || method === '波浪' || /波浪|\belliott\b|平台(?:调整|浪)|(?:普通|规则|常规|标准|扩散|扩张|扩大|不规则|奔走|顺势)(?:型)?平台|\b(?:regular|expanded|irregular|running)[ -]+flats?\b/i.test(message)) {
    message = message.replace(flatMentions, () => { kinds.push('elliott-flat'); return ''; });
  }
  message = consumeBroadeningNames(message, kind => kinds.push(kind));
  message = message
    .replace(/(?:钻石|菱形)(?:顶[和与及、/]?底|底[和与及、/]?顶)/ig, () => { kinds.push('diamond-top', 'diamond-bottom'); return ''; })
    .replace(/(?:钻石|菱形)顶|\bdiamond[ -]+tops?\b/ig, () => { kinds.push('diamond-top'); return ''; })
    .replace(/(?:钻石|菱形)底|\bdiamond[ -]+bottoms?\b/ig, () => { kinds.push('diamond-bottom'); return ''; })
    .replace(/钻石(?:形态|形)?|菱形(?:形态)?|\bdiamonds?(?:[ -]+patterns?)?\b/ig, () => { kinds.push('diamond-top', 'diamond-bottom', 'diamond-range'); return ''; });
  const gann = method === '江恩理论' || /江恩|\bgann\b/i.test(message);
  if (gann && /扇形|比例线|角度线|\bfan\b/i.test(message)) kinds.push('gann-fan');
  if (gann && /江恩箱|\bgann[ -]?box\b/i.test(message)) kinds.push('gann-box');
  if (gann && /九方图|九宫格|square.?of.?nine|square.?of.?9/i.test(message)) kinds.push('gann-square-nine');
  if (gann && /时间计数|时间周期|周期计数|时间间隔|\btime[ -]?(?:cycles?|counts?|intervals?)\b/i.test(message)) kinds.push('gann-time-cycles');
  const smt = method === 'SMT背离' || /\bsmt\b/i.test(message);
  if (smt && /背离|\bsmt\b|divergence/i.test(message)) {
    if (/看涨|底背离|bullish/i.test(message)) kinds.push('smt-bullish');
    else if (/看跌|顶背离|bearish/i.test(message)) kinds.push('smt-bearish');
    else kinds.push('smt-bullish', 'smt-bearish', 'smt-followthrough');
  }
  if (smt && /跟随门槛|收盘跟随|结构跟随|follow.?through/i.test(message)) kinds.push('smt-followthrough');
  const wyckoff = method === '威科夫' || /威科夫|wyckoff/i.test(message);
  const breakoutRetest = /\blpsy?\b|最后(?:的)?(?:支撑|支持|供给|供应)点|last point of (?:support|supply)/i.test(message);
  const rangeRequest = message.replace(/最后(?:的)?(?:支撑|支持|供给|供应)点|last point of (?:support|supply)/ig, '');
  if (!wyckoff && !gann && /支撑|support/i.test(message)) kinds.push('support');
  if (!wyckoff && !gann && /阻力|压力|resistance/i.test(message)) kinds.push('resistance');
  if (wyckoff && /区间|上下沿|上沿|下沿|支撑|阻力|压力|range|support|resistance/i.test(rangeRequest)) kinds.push('wyckoff-range');
  if (/spring|下扫收回|跌破弹回|弹簧/i.test(message)) kinds.push('wyckoff-spring');
  if (/upthrust|\but(?:ad)?\b|上扫收回|上冲回落/i.test(message)) kinds.push('wyckoff-upthrust');
  if (wyckoff && /测试|\btest\b|retest/i.test(message) && !breakoutRetest && !/\bst\b|二次测试|次级测试/i.test(message)) kinds.push('wyckoff-test');
  if (wyckoff && /\bsos\b|强势信号|强势征兆|强势迹象|sign of strength/i.test(message)) kinds.push('wyckoff-sos');
  if (wyckoff && /\bsow\b|弱势信号|弱势征兆|弱势迹象|sign of weakness/i.test(message)) kinds.push('wyckoff-sow');
  if (wyckoff && /\blps\b|最后(?:的)?(?:支撑|支持)点|last point of support/i.test(message)) kinds.push('wyckoff-lps');
  if (wyckoff && /\blpsy\b|最后(?:的)?(?:供给|供应)点|last point of supply/i.test(message)) kinds.push('wyckoff-lpsy');
  if (wyckoff && /突破后(?:的)?(?:缩量)?回测|突破后(?:的)?(?:缩量)?回踩|breakout retest/i.test(message) && !breakoutRetest) kinds.push('wyckoff-lps', 'wyckoff-lpsy');
  if (!gann && /趋势线|通道|trend\s*line|trendline|channel/i.test(message)) kinds.push('trend');
  if (/\bfvg\b|公允价值缺口|不平衡缺口|fair\s*value\s*gap/i.test(message)) kinds.push('fvg');
  if (/订单块|\bob\b|order\s*block/i.test(message)) kinds.push('order-block');
  if (/\bbos\b/i.test(message)||/结构突破/i.test(message)&&!/初始|首次|initial/i.test(message)) kinds.push('bos');
  if (/初始(?:收盘)?突破|首次(?:收盘)?突破|initial[ -]+break/i.test(message)) kinds.push('structure-break');
  if (method === 'ICT-SMC' && /上扫|下扫|扫(?:流动性|回|高|低|上沿|下沿)|影线(?:越|穿)|liquidity[ -]+sweep|\bsweep\b/i.test(message)) kinds.push('liquidity-sweep');
  if (/choch|结构转变|结构反转/i.test(message)) kinds.push('choch');
  if (/摆动|波段连线|swing/i.test(message)) kinds.push('swing');
  if ((method === '道氏理论' || method === '道氏' || /道氏|\bdow\b/i.test(message)) && /高低点|高低拐点|高点|低点|\bhighs?\b|\blows?\b/i.test(message)) kinds.push('swing');
  if (/推动浪|五浪|5浪|1\s*[-–至到]\s*5|impulse/i.test(message) || [...message.matchAll(truncatedFifthMentions)].length) kinds.push('elliott-impulse');
  if (/接续\s*abc/i.test(message)) kinds.push('elliott-correction');
  else if (/\babc\b/i.test(message)) kinds.push('elliott-correction', 'elliott-zigzag', 'elliott-flat');
  if (/调整浪|correction/i.test(message)) kinds.push('elliott-correction', 'elliott-zigzag', 'elliott-flat', 'elliott-triangle');
  if ((method === '波浪理论' || method === '波浪' || /波浪|elliott|子浪|\bsub[ -]?waves?\b|\bsubdivisions?\b/i.test(message)) && requestsElliottSubdivisions(elliottRequestText)) {
    if (multipleRequested) for (const scope of multipleZigzagScopes(elliottRequestText)) {
      if (requestsElliottSubdivisions(scope)) kinds.push(!elliottWaveNames(scope).length ? 'elliott-zigzag-part' : 'elliott-subdivision');
    }
    else kinds.push('elliott-subdivision');
  }
  if (/分型|fractal/i.test(message)) kinds.push('chan-fractal');
  if (/(?:递归)?走势(?:类型)?候选/.test(message)) kinds.push('chan-movement');
  message = message.replace(chanExcursionPhrase, () => { kinds.push('chan-excursion'); return ''; });
  if (method === '缠论') message = message.replace(/(?:首次)?回试(?:路径|轨迹)?/g, () => { kinds.push('chan-excursion'); return ''; });
  message = message.replace(/(?:(?:最低|最小|底层)(?:观察)?(?:级别)?(?:的)?\s*)?(?:K线|蜡烛)(?:级|级别)?(?:的)?中枢|\b(?:(?:minimum|base)[ -]+)?candle[ -]+cent(?:er|re)s?\b/ig, () => { kinds.push('chan-candle-center'); return ''; });
  const unitRequest = message.replace(centerPhrase, '');
  if (/缠论笔(?!记|迹|触|中枢)|(?:画出|绘出|连出|标注|标出|绘制|画|连|成).{0,3}笔(?!记|迹|触|中枢)|(?:隐藏|显示|删除|移除|保留|所有|全部|这些).{0,5}笔(?!记|迹|触|中枢)|(?:^|[、，,和与])笔(?:$|[、，,和与及])/i.test(unitRequest)) kinds.push('chan-stroke');
  if (/线段|chan[ -]?segment/i.test(unitRequest) && requestedLineExtent(unitRequest, method) !== 'segment') kinds.push('chan-segment');
  if (/中枢|zhongshu/i.test(message)) kinds.push('chan-center');
  if (/谐波|xabcd|harmonic/i.test(message) || requestedHarmonicFamilies(message).length) kinds.push('harmonic');
  if (/矩形形态|矩形整理|矩形区间|\brectangle(?:s)?(?:[ -]+(?:pattern|range))?\b/i.test(message) || method === '图表形态学' && /矩形/.test(message)) kinds.push('rectangle-range');
  const cups = message
    .replace(/正(?:向)?[和与及、/]?倒(?:置|立)?杯(?:柄|把)|正反杯(?:柄|把)/ig, () => { kinds.push('cup-handle', 'inverted-cup-handle'); return ''; })
    .replace(/(?:倒(?:置|立)?|反向|反转)杯(?:柄|把)|\b(?:inverse|inverted|reverse)[ -]+cup(?:[ -]+(?:and|with)[ -]+handle)?\b/ig, () => { kinds.push('inverted-cup-handle'); return ''; });
  if (/杯柄|杯把|\bcup\b/i.test(cups)) kinds.push('cup-handle');
  // Consume explicit directions before a generic rounding request. Joint
  // Chinese names and a generic request select both; one side cannot replace
  // the other merely because only one candidate exists in this snapshot.
  const rounding = message
    .replace(/圆弧(?:顶[和与及、/]?底|底[和与及、/]?顶)|圆顶底|圆底顶/ig, () => { kinds.push('rounding-top', 'rounding-bottom'); return ''; })
    .replace(/圆弧顶|圆顶|碟形顶|\b(?:rounding|rounded|saucer)[ -]+top\b|\b(?:inverse|inverted)[ -]+saucer\b|\bdome[ -]+top\b/ig, () => { kinds.push('rounding-top'); return ''; })
    .replace(/圆弧底|圆底|碟形底|\b(?:rounding|rounded|saucer)[ -]+bottom\b/ig, () => { kinds.push('rounding-bottom'); return ''; });
  if (/圆弧|\bround(?:ing|ed)\b/i.test(rounding)) kinds.push('rounding-top', 'rounding-bottom');
  if (/双顶|double[ -]?top/i.test(message)) kinds.push('double-top');
  if (/双底|double[ -]?bottom/i.test(message)) kinds.push('double-bottom');
  if (/三重顶|三顶|三重底顶|\btriple[ -]?top\b/i.test(message)) kinds.push('triple-top');
  if (/三重底|三底|三重顶底|\btriple[ -]?bottom\b/i.test(message)) kinds.push('triple-bottom');
  // Consume inverse names first: “inverse head and shoulders” only means bottom.
  const shoulders = requestClauses(message).filter(clause => !harmonicNegative.test(clause)).join('、').replace(/头肩底|倒头肩|反向头肩|\b(?:inverse|inverted|reverse)[ -]+head[ -]*(?:and|&)[ -]*shoulders\b|\bhead[ -]*(?:and|&)[ -]*shoulders[ -]+bottom\b/ig, () => { kinds.push('head-shoulders-bottom'); return ''; });
  if (/头肩顶|\bhead[ -]*(?:and|&)[ -]*shoulders(?:[ -]+top)?\b/i.test(shoulders)) kinds.push('head-shoulders-top');
  if (/头肩(?![顶底])/.test(shoulders)) kinds.push('head-shoulders-top', 'head-shoulders-bottom');
  // Consume pennants before generic triangles, and directional names before
  // the generic family, so one request cannot silently add other families.
  const pennants = message.replace(/(?:看涨|多头|牛市|上涨|上升|牛)三角旗|\b(?:bullish|bull)[ -]+pennants?\b/ig, () => { kinds.push('pennant-bullish'); return ''; })
    .replace(/(?:看跌|空头|熊市|下跌|下降|熊)三角旗|\b(?:bearish|bear)[ -]+pennants?\b/ig, () => { kinds.push('pennant-bearish'); return ''; });
  const flags = pennants.replace(/三角旗|\bpennants?\b/ig, () => { kinds.push('pennant-bullish', 'pennant-bearish'); return ''; })
    .replace(/(?:看涨|多头|牛市|上涨|上升|牛)旗(?:形)?|\b(?:bullish|bull)[ -]+flags?\b/ig, () => { kinds.push('flag-bullish'); return ''; })
    .replace(/(?:看跌|空头|熊市|下跌|下降|熊)旗(?:形)?|\b(?:bearish|bear)[ -]+flags?\b/ig, () => { kinds.push('flag-bearish'); return ''; });
  const withoutFlags = flags.replace(/旗形|\bflags?\b/ig, () => { kinds.push('flag-bullish', 'flag-bearish'); return ''; });
  const triangles = withoutFlags.replace(/上升三角(?:形)?|上涨三角(?:形)?|\bascending[ -]+triangles?\b/ig, () => { kinds.push('triangle-ascending'); return ''; })
    .replace(/下降三角(?:形)?|下跌三角(?:形)?|\bdescending[ -]+triangles?\b/ig, () => { kinds.push('triangle-descending'); return ''; })
    .replace(/对称三角(?:形)?|收敛三角(?:形)?|\bsymmetr(?:ical|ic)[ -]+triangles?\b/ig, () => { kinds.push('triangle-symmetrical'); return ''; });
  if (/三角(?:形)?(?!旗)|\btriangles?\b/i.test(triangles)) kinds.push('triangle-ascending', 'triangle-descending', 'triangle-symmetrical');
  const wedges = message.replace(/(?:上升|上涨|升)楔形|\b(?:rising|ascending)[ -]+wedges?\b/ig, () => { kinds.push('wedge-rising'); return ''; })
    .replace(/(?:下降|下跌|降)楔形|\b(?:falling|descending)[ -]+wedges?\b/ig, () => { kinds.push('wedge-falling'); return ''; });
  if (/楔形|\bwedges?\b/i.test(wedges)) kinds.push('wedge-rising', 'wedge-falling');
  if (/市场结构|market\s*structure/i.test(message) && !kinds.length) kinds.push(...(method==='ICT-SMC'?['structure-break','bos','choch','liquidity-sweep'] as const:['bos','choch','trend'] as const));
  const unique = [...new Set(kinds)];
  const outerRequested = elliottRequestScopes(elliottRequestText).some(scope => !requestsElliottSubdivisions(scope) || requestsElliottOuterAndInternal(scope));
  return (unique.includes('elliott-subdivision') || unique.includes('elliott-zigzag-part')) && !outerRequested
    ? unique.filter(kind => kind === 'elliott-subdivision' || kind === 'elliott-zigzag-part' || !elliottKinds.includes(kind)) : unique;
}
import { requestedLineExtent } from './line-request';
