import type { PriceActionFamily } from './price-action.ts';
import { priceActionFamilies } from './price-action.ts';
import type { StructureKind } from './chart.ts';

const negative = /不要|不用|不画|不绘制|不标注|别画|禁止|避免|排除|无需|\bdo\s+not\b|\bdon['’]t\b|\bwithout\b|\bexclude\b/i;
const quoted = /“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"|'[^'\n]*'|`[^`]*`|《[^》]*》/g;
const directions = (text: string) => ({ bull: /看涨|多头|涨向|向上|\bbull(?:ish)?\b/i.test(text), bear: /看跌|空头|跌向|向下|\bbear(?:ish)?\b/i.test(text) });
function families(text: string): PriceActionFamily[] {
  // Carry a shared trailing type noun back to both coordinated directions.
  text = text.replace(/(看涨|看跌|多头|空头)\s*(?:和|与|及|、|\/)\s*(看涨|看跌|多头|空头)\s*((?:实体)?吞没|(?:Pin\s*Bar|Pin))/gi, '$1$3和$2$3')
    .replace(/\b(bullish|bearish|bull|bear)\s+(?:and|or)\s+(bullish|bearish|bull|bear)\s+(engulf(?:ing)?|pin(?:[ -]?bars?)?)\b/gi, '$1 $3 and $2 $3');
  const result = new Set<PriceActionFamily>();
  for (const part of text.split(/[、和与及]|\band\b/i)) {
    const d = directions(part);
    if (/吞没|\bengulf(?:ing)?\b/i.test(part)) {
      if (d.bull || !d.bear) result.add('bullish-engulfing');
      if (d.bear || !d.bull) result.add('bearish-engulfing');
    }
    const lower = /长下影|下影(?:线)?\s*(?:pin|针)|\blower[ -]+wick/i.test(part), upper = /长上影|上影(?:线)?\s*(?:pin|针)|\bupper[ -]+wick/i.test(part);
    if (lower || upper || /\bpin(?:[ -]?bar)?s?\b|针(?:形|状)?K线/i.test(part)) {
      if (lower || !upper && (d.bull || !d.bear)) result.add('bullish-pin-bar');
      if (upper || !lower && (d.bear || !d.bull)) result.add('bearish-pin-bar');
    }
  }
  return [...result];
}
function additions(text:string) {
  return ([['晨星', /晨星|启明星|早晨之星|\bmorning[ -]+star\b/i], ['黄昏星', /黄昏(?:之)?星|\bevening[ -]+star\b/i],
    ['内包线', /内包(?:线|K线)?|\binside[ -]+bars?\b/i], ['假突破',/假突破|假跌破|false[ -]+breakout/i]] as const)
    .filter(([,pattern])=>pattern.test(text)).map(([name])=>name);
}
function unsupported(text: string) {
  return ([['外包线', /外包(?:线|K线)|\boutside[ -]+bars?\b/i],
    ['三兵/三鸦', /三(?:白)?兵|三只?乌鸦|\bthree[ -]+(?:white[ -]+)?soldiers\b|\bthree[ -]+(?:black[ -]+)?crows\b/i],
    ['十字星', /十字星|\bdoji\b/i], ['锤子线/上吊线', /锤子线|上吊线|\bhammer\b|\bhanging[ -]+man\b/i],
    ['刺透/乌云盖顶', /刺透|乌云盖顶|\bpiercing\b|\bdark[ -]+cloud\b/i]] as const)
    .filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}
const refs = (text: string): StructureKind[] => [
  ...(/支撑|\bsupport\b/i.test(text) ? ['support' as const] : []),
  ...(/阻力|\bresistance\b/i.test(text) ? ['resistance' as const] : []),
  ...(/趋势线|\btrend[ -]?lines?\b/i.test(text) ? ['trend' as const] : []),
];
/** Shared by recommendations, model allowed IDs and the server-side selector. */
export function priceActionRequest(message: string) {
  const clauses = message.replace(quoted, '').replace(/\b(?:and|but|then)\s+(?=(?:only\s+)?(?:draw|plot|mark)\b)/gi, ',')
    .replace(/(?:但是?|而是?|然后|同时)(?=(?:只|仅)?(?:画|绘制|标注))/g, '，').split(/[，,。；;!?！？\n]/);
  const positive: string[] = [], excluded: string[] = [];
  for (const clause of clauses) {
    if (/^(?:\s*(?:请问|解释|什么是|比较|对比|假设|如果|\bexplain\b|\bcompare\b|\bwhat\s+is\b|\bif\b))/i.test(clause)) continue;
    const match = clause.match(negative);
    if (match) { positive.push(clause.slice(0, match.index)); excluded.push(clause.slice(match.index! + match[0].length)); }
    else positive.push(clause);
  }
  const text = positive.join('，'), excludedText = excluded.join('，'), wanted = families(text);
  const omitted = new Set(excluded.flatMap(part => {
    const named = families(part), d = directions(part);
    return named.length ? named : d.bull || d.bear ? priceActionFamilies.filter(f => d.bull && f.startsWith('bullish') || d.bear && f.startsWith('bearish')) : [];
  }));
  const d = directions(text), directionOnly = !wanted.length && (d.bull || d.bear);
  const patternSpecific = Boolean(wanted.length || directionOnly || /(?:K线|裸K|蜡烛|candlestick)[ -]?(?:形态|patterns?)/i.test(text));
  const hasUnsupported = unsupported(text), referenceKinds = refs(text).filter(kind => !refs(excludedText).includes(kind));
  const requestedFamilies = (wanted.length ? wanted : priceActionFamilies.filter(f => !directionOnly || d.bull && f.startsWith('bullish') || d.bear && f.startsWith('bearish'))).filter(f => !omitted.has(f));
  const extra=additions(text),omitExtra=additions(excludedText);
  const explicit = patternSpecific || extra.length>0 || hasUnsupported.length > 0 || referenceKinds.length > 0;
  return { families: requestedFamilies, unsupported: hasUnsupported, referenceKinds, patternSpecific, explicit,extra,omitExtra,
    allowPatterns: patternSpecific || !explicit,
    requestedKinds: [...(patternSpecific ? ['price-action' as const] : []), ...(extra.length?['method-pattern' as const]:[]), ...referenceKinds] as StructureKind[],
    omitted: [...omitted], excludedReferenceKinds: refs(excludedText) };
}
export function matchesPriceActionRequest(item: { kind?: StructureKind; category?: StructureKind; label?:string; priceAction?: { family: PriceActionFamily } }, message: string) {
  const r = priceActionRequest(message), kind = item.kind ?? item.category;
  if(kind==='method-pattern')return (!r.explicit||r.extra.some(label=>item.label?.includes(label)))&&!r.omitExtra.some(label=>item.label?.includes(label));
  if (kind === 'price-action') return r.allowPatterns && Boolean(item.priceAction && r.families.includes(item.priceAction.family));
  if (!kind || !['support', 'resistance', 'trend'].includes(kind) || r.excludedReferenceKinds.includes(kind)) return false;
  return !r.explicit || r.referenceKinds.includes(kind);
}
