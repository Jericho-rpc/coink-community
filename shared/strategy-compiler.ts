import type { StrategyRule, StrategySpec } from './runtime.ts';
import { STRATEGY_RULE_COUNT, strategyReviewQuestions } from './strategy-material.ts';
import { strategyRuleSchema } from './strategy-rule-schema.ts';
import { strategyTextCoverage } from './strategy-coverage.ts';

/** A deliberately small grammar. Unrepresented exceptions remain blocking questions. */
export function compileStrategyText(text: string): StrategySpec {
  const rules: StrategyRule[] = [], exitRules: StrategyRule[] = [], questions: string[] = [];
  const long = /做多|多头|买入|\blong\b|\bbuy\b/i.test(text), short = /做空|空头|卖空|\bshort\b/i.test(text);
  if (long === short) questions.push('请明确单一方向：做多或做空。');
  const sentences = text.split(/[\n。；;,，]/).map(x => x.trim()).filter(Boolean);
  let destination = rules;
  for (const sentence of sentences) {
    const entry = /入场|开仓|进场|\bentry\b|\benter\b/i.test(sentence), exit = /平仓|离场|退出|\bexit\b/i.test(sentence);
    if (entry && exit) { questions.push(`同一分句包含入场和离场，请用逗号或分号拆开：${sentence.slice(0, 80)}`); continue; }
    if (entry) destination = rules;
    if (exit) destination = exitRules;
    if (/不高于|不低于|不少于|不多于|不超过|不小于|不大于|不(?:要|得|能|应)?(?:上穿|下穿|高于|低于|突破|跌破)|>=|<=|≥|≤|\bnot\b/i.test(sentence)) {
      questions.push(`当前规则使用严格大于/小于，不支持本分句的否定或含等号条件，请明确改写：${sentence.slice(0, 80)}`); continue;
    }
    if (destination === rules && /或者|或|\bor\b/i.test(sentence) || destination === exitRules && /并且|而且|且|\band\b/i.test(sentence)) questions.push(`本分句的组合方式不能用当前“入场全部满足、离场任一满足”表达：${sentence.slice(0, 80)}`);
    const before = destination.length;
    const movingAverages = [...sentence.matchAll(/(?:\b(EMA|SMA|MA)\s*\(?\s*(\d+)\s*\)?|(?<!\d)(\d+)\s*(?:日|根|周期)?均线)/gi)];
    const crossUp = /上穿|向上突破|cross(?:es)?\s+(?:above|over)/i.test(sentence), crossDown = /下穿|向下突破|跌破|cross(?:es)?\s+below/i.test(sentence);
    const above = /高于|大于|上方|站上|above|>/.test(sentence.toLowerCase()), below = /低于|小于|下方|below|</.test(sentence.toLowerCase());
    if (movingAverages.length) {
      const up = crossUp || above, down = crossDown || below;
      if (movingAverages.length > 2 || up === down) questions.push(`请在本分句明确单一均线比较方向，多个条件用逗号拆开：${sentence.slice(0, 80)}`);
      else if (movingAverages.length === 2) {
        const [left, right] = movingAverages;
        const comparison = sentence.slice(left.index! + left[0].length, right.index);
        if (!/上穿|下穿|向上突破|向下突破|跌破|高于|大于|低于|小于|上方|下方|站上|above|below|cross(?:es)?\s+(?:over|above|below)|[<>]/i.test(comparison) || /被/.test(comparison)) {
          questions.push(`双均线请写成“EMA20上穿EMA50”等明确的顺序，多个价格条件用逗号分开：${sentence.slice(0, 80)}`); continue;
        }
        // Preserve the written order: EMA50 crossing EMA20 is not silently
        // changed into the inverse event by sorting periods.
        destination.push({ type: crossUp ? 'ma_cross_above_ma' : crossDown ? 'ma_cross_below_ma' : above ? 'ma_above_ma' : 'ma_below_ma',
          leftPeriod: Number(left[2] ?? left[3]), leftAverage: /EMA/i.test(left[0]) ? 'ema' : 'sma', rightPeriod: Number(right[2] ?? right[3]), rightAverage: /EMA/i.test(right[0]) ? 'ema' : 'sma' });
      } else {
        const ma = movingAverages[0];
        destination.push({ type: crossUp ? 'cross_above_ma' : crossDown ? 'cross_below_ma' : above ? 'price_above_ma' : 'price_below_ma', period: Number(ma[2] ?? ma[3]), average: /EMA/i.test(ma[0]) ? 'ema' : 'sma' });
      }
    }
    const rsiMatches = [...sentence.matchAll(/RSI\s*(?:\(\s*(\d+)\s*\)|(\d+))?\s*(?:高于|大于|低于|小于|above|below|[<>])\s*(\d+(?:\.\d+)?)/gi)];
    for (const rsiMatch of rsiMatches) destination.push({ type: /低于|小于|below|</i.test(rsiMatch[0]) ? 'rsi_below' : 'rsi_above', period: Number(rsiMatch[1] ?? rsiMatch[2] ?? 14), value: Number(rsiMatch[3]) });
    const breakout = sentence.match(/(?:突破|break(?:s)?\s+above)\s*(?:过去|前|previous)?\s*(\d+)\s*(?:根|日|周期|bars?)?\s*(?:新高|最高|高点|high)/i), breakdown = sentence.match(/(?:跌破|break(?:s)?\s+below)\s*(?:过去|前|previous)?\s*(\d+)\s*(?:根|日|周期|bars?)?\s*(?:新低|最低|低点|low)/i);
    if (breakout) destination.push({ type: 'breakout_high', lookback: Number(breakout[1]) });
    if (breakdown) destination.push({ type: 'breakdown_low', lookback: Number(breakdown[1]) });
    const volume = sentence.match(/(?:成交量|volume).*?(\d+)\s*(?:根|日|周期|bars?).*?(\d+(?:\.\d+)?)\s*(?:倍|x)/i);
    if (volume) destination.push({ type: 'volume_expansion', period: Number(volume[1]), multiplier: Number(volume[2]), ...(/超过|大于|高于|above|>/i.test(sentence)&&!/达到/.test(sentence)?{comparison:'gt' as const}:{}) });
    if (/MACD|BOLL|布林|KDJ|ADX|ATR|VWAP|背驰|背离|缠论|形态|金叉|死叉/i.test(sentence) && !(movingAverages.length === 2 && (crossUp || crossDown))) questions.push(`本分句含未明确转换的指标或结构，请改为支持的具体条件：${sentence.slice(0, 80)}`);
    if (before === destination.length && !movingAverages.length
      && !/做多|做空|多头|空头|买入|卖空|\blong\b|\bshort\b|\bbuy\b|止损|止盈|stop\s*loss|take\s*profit|持仓|持有|max\s*hold|^(?:入场|开仓|进场|离场|平仓|退出|entry|exit)\s*[:：]?$/i.test(sentence)) questions.push(`未能把本分句转换为可执行条件，请审阅：${sentence.slice(0, 80)}`);
  }
  const stop = text.match(/(?:止损|stop\s*loss)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/i), target = text.match(/(?:止盈|take\s*profit)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/i), hold = text.match(/(?:最多持有|持仓|持有|max\s*hold)\s*(\d+)\s*(?:根|周期|bars?)/i);
  if (!rules.length) questions.push('未提取到可执行入场条件，请使用价格与均线、RSI、区间突破或成交量条件。');
  const stopValue = Number(stop?.[1]), targetValue = Number(target?.[1]), holdValue = Number(hold?.[1]);
  const validStop = Boolean(stop) && stopValue > 0 && stopValue <= 50, validTarget = Boolean(target) && targetValue > 0 && targetValue <= 200;
  const validHold = Boolean(hold) && Number.isInteger(holdValue) && holdValue >= 1 && holdValue <= 1000;
  if (!validStop) questions.push('请明确大于0且不超过50%的止损，当前草稿占位为2%。');
  if (!validTarget) questions.push('请明确大于0且不超过200%的止盈，当前草稿占位为4%。');
  if (hold && !validHold) questions.push('最长持仓需为1至1000根K线，当前草稿占位为48根，未自动截断用户条件。');
  for (const [label, pattern] of [
    ['止损', /(?:止损|stop\s*loss)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/gi],
    ['止盈', /(?:止盈|take\s*profit)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/gi],
    ['最长持仓', /(?:最多持有|持仓|持有|max\s*hold)\s*(\d+)\s*(?:根|周期|bars?)/gi],
  ] as const) if (new Set([...text.matchAll(pattern)].map(m=>Number(m[1]))).size>1) questions.push(`材料包含多个不同的${label}值；当前仅为第一个值的草稿，必须明确选择或改写，不能直接启用。`);
  if (/除非|但不|不交易|过滤|except|unless|avoid/i.test(text)) questions.push('材料包含例外或过滤条件，请在可执行规则中明确表达后再清除本问题。');
  const coverage=strategyTextCoverage(text);
  for(const clause of coverage.uncovered)questions.push(`第${clause.index}分句尚有未转换内容：${clause.remainder.slice(0,360)}；已匹配的其他片段不能代表本句已完整执行。`);
  const valid = (rule: StrategyRule) => strategyRuleSchema.safeParse(rule).success;
  if ([...rules, ...exitRules].some(x => !valid(x))) questions.push('材料中的指标参数超出支持范围，已排除无效条件。');
  const entry = [...new Map(rules.filter(valid).map(r => [JSON.stringify(r), r])).values()];
  const exit = [...new Map(exitRules.filter(valid).map(r => [JSON.stringify(r), r])).values()];
  const overflow = ([['入场', entry], ['离场', exit]] as const).filter(([, values]) => values.length > STRATEGY_RULE_COUNT)
    .map(([label, values]) => `材料含 ${values.length} 条${label}规则，单个策略最多支持 ${STRATEGY_RULE_COUNT} 条；草案仅展示前 ${STRATEGY_RULE_COUNT} 条，必须拆分策略或明确整理全部条件后才能启用。`);
  return { direction: short && !long ? 'short' : 'long', entryRules: entry.slice(0, STRATEGY_RULE_COUNT), exitRules: exit.slice(0, STRATEGY_RULE_COUNT), stopLossPercent: validStop ? stopValue : 2, takeProfitPercent: validTarget ? targetValue : 4, maxHoldBars: validHold ? holdValue : 48, description: `本地规则解析；入场全部满足、离场任一满足。未指定最长持仓时使用48根K线；交叉指本根严格越过、前根未越过，不以持续位于上方或下方重复触发。\n${text.slice(0, 6000)}`, questions: strategyReviewQuestions([...overflow, ...questions]), provenance: 'local-rules' };
}
