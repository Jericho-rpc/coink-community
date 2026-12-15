import type { Analysis } from '../shared/types.ts';
import { availableAnalysisTrade } from '../shared/analysis-plan.ts';
import { formatPrice } from '../shared/price-format.ts';

type Dimension = 'price' | 'amount' | 'quantity' | 'percent' | 'ratio' | 'bps';
type Quantity = { label: string; names: string; values: number[]; dimension: Dimension; plan?: boolean };
const number = '[+−-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?:e[+-]?\\d+)?';
const relation = '(?:的)?\\s*(?:(?:价格|价位|数值|数额)\\s*)?(?:(?:应为|设为|设置为|等于|位于|为|是|在|is|at|equals?)\\s*|[:：=|]\\s*)?(?:(?:约为|大约|约|≈|about|around)\\s*)?';
const scaleValues: Record<string, number> = { 万: 1e4, 亿: 1e8, k: 1e3, m: 1e6, b: 1e9 };
const values = (...input: (number | undefined)[]) => input.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));

function matchesQuotedPrecision(actual: number, token: string, scale: string) {
  const coefficient = token.replaceAll(',', '').replace('−', '-');
  const multiplier = scaleValues[scale.toLowerCase()] ?? 1, quoted = Number(coefficient) * multiplier;
  const [mantissa, exponent = '0'] = coefficient.toLowerCase().split('e');
  const quantum = 10 ** (Number(exponent) - (mantissa.split('.')[1]?.length ?? 0)) * multiplier;
  if (!Number.isFinite(quoted) || !Number.isFinite(quantum) || quantum <= 0) return false;
  if (actual > 0 && quoted <= 0 || actual < 0 && quoted >= 0) return false;
  // Accept exact values, the product's display precision, or rounding at the
  // precision actually stated. Do not invent a percentage error allowance.
  return [actual, Number(formatPrice(actual).replaceAll(',', '')), Math.round(actual / quantum) * quantum]
    .some(value => Number.isFinite(value) && Math.abs(value - quoted) <= Number.EPSILON * Math.max(Math.abs(value), Math.abs(quoted)) * 8);
}

function isOtherContext(before: string, after: string, plan: boolean) {
  // Check only affirmative references to this result. A denied number, a
  // historical comparison, a generic lesson or an existing ledger entry is
  // not an assertion of the current computed plan.
  if (/(?:不是|并非|不等于|不能(?:写成|写为|设为|当作)?|不应(?:写成|写为|设为)?|不可|错误(?:示例|写法)|not|isn't|rather than)\s*$/i.test(before)
    || /^\s*(?:不是|并非|不成立|(?:是|为)?不正确|是错误|为错误|不应采用|is incorrect|is wrong)/i.test(after)) return true;
  if (/(?:例如|举例|示例|for example)\s*[^，,：:|\n]{0,30}$/i.test(before)
    && !/(?:本轮|本次|当前|快照|本计划|this (?:run|plan|snapshot))/i.test(before)) return true;
  if (!plan && /(?:假如|假设|如果|若|suppos(?:e|ing)|if)\s*[^，,：:|\n]{0,30}$/i.test(before)
    && !/(?:本轮|本次|快照|本计划|this (?:run|plan|snapshot))/i.test(before)) return true;
  if (/(?:历史|上轮|此前|原先|旧图|过去|previous|historical)[^，,：:|\n]{0,24}$/i.test(before)) return true;
  return plan && /(?:持仓|台账|成本|平均|旧计划|原计划|原有|已有|订单流|成交样本|样本成交|订单簿|ledger|existing position|order flow|trade sample)[^。；;\n]{0,30}$/i.test(before);
}

/** Compare explicit named quantities with the same frozen values supplied to
 * the model. This complements chart geometry checks; it is not a proof of all
 * natural-language claims. Ranges and unnamed calculations remain separate. */
export function analysisQuantityIssues(content: string, analysis: Analysis, options: { focused?: boolean } = {}): string[] {
  const trade = !options.focused && (analysis.intent === 'strategy' || !analysis.intent) ? availableAnalysisTrade(analysis) : undefined;
  const account = !options.focused ? analysis.context?.account : undefined;
  const calculation = trade?.calculation, policy = trade ? analysis.policyEvaluation : undefined;
  const specs: Quantity[] = [
    { label: '快照价格', names: '当前价格|当前价|快照价格|快照价|最新价格|最新价|现价|\\b(?:current|snapshot|last) price\\b', values: values(analysis.price), dimension: 'price' },
    { label: '参考入场价', names: '参考入场(?:价格|价)?|计划入场(?:价格|价)?|入场价格|入场价|参考入场|\\bentry(?: price)?\\b', values: values(trade?.entry), dimension: 'price', plan: true },
    { label: '参考止损价', names: '参考止损(?:价格|价)?|计划止损(?:价格|价)?|止损价格|止损价|止损(?!风险|金额|比例|距离|幅度)|\\bstop[ -]?loss(?: price)?\\b', values: values(trade?.stopLoss), dimension: 'price', plan: true },
    { label: '参考止盈价', names: '参考止盈(?:价格|价)|止盈价格|止盈价|止盈目标价|\\btake[ -]?profit price\\b', values: values(trade?.takeProfit, ...(trade?.takeProfits.map(target => target.price) ?? [])), dimension: 'price', plan: true },
    { label: '计划数量', names: '计划仓位数量|参考仓位数量|测算数量|仓位数量|计划数量|参考数量|\\b(?:planned|position) (?:quantity|size)\\b', values: values(trade?.quantity), dimension: 'quantity', plan: true },
    { label: '计划名义金额', names: '计划名义金额|仓位名义金额|名义金额|\\bnotional(?: amount| value)?\\b', values: values(trade?.notional), dimension: 'amount', plan: true },
    { label: '计划止损风险金额', names: '预估止损风险|计划风险金额|止损风险金额|风险金额|\\brisk amount\\b', values: values(trade?.riskAmount), dimension: 'amount', plan: true },
    { label: '账户参考预算', names: '工作区参考预算|账户参考预算|账户预算|本地预算|参考预算|\\b(?:local|reference|account) budget\\b', values: values(account?.balanceUsdt), dimension: 'amount' },
    { label: '账户风险预算', names: '单次风险预算|账户风险预算|风险预算|风险上限|\\brisk budget\\b', values: values(account?.riskBudgetUsdt), dimension: 'amount' },
    { label: '单次风险比例', names: '单次风险比例|单次风险|风险比例|\\brisk percent(?:age)?\\b', values: values(account?.riskPercent), dimension: 'percent' },
    { label: '目标参考盈亏比', names: '(?<!加权)(?:目标\\s*[12]\\s*)?(?:净盈亏比|风险收益比|收益风险比)|\\b(?:net )?(?:risk[ /-]?reward|reward[ /-]?risk)(?: ratio)?\\b', values: values(trade?.riskReward), dimension: 'ratio', plan: true },
    { label: '全部目标加权净盈亏比', names: '(?:全部目标(?:的)?|全目标)?加权净(?:盈亏比|收益风险比)|\\bweighted net (?:risk[ /-]?reward|reward[ /-]?risk)(?: ratio)?\\b', values: values(calculation?.netRiskReward ?? undefined), dimension: 'ratio', plan: true },
    { label: '全部目标加权毛盈亏比', names: '(?:全部目标(?:的)?|全目标)?加权毛(?:盈亏比|收益风险比)', values: values(calculation?.grossRiskReward), dimension: 'ratio', plan: true },
    { label: '预估往返成本', names: '预估往返成本|往返成本金额|往返费用金额|预估费用|\\b(?:estimated )?(?:round[ -]?trip )?cost(?: amount)?\\b', values: values(calculation?.unitCost == null ? undefined : calculation.unitCost * trade!.quantity, policy ? policy.unitCostUsdt*trade!.quantity : undefined), dimension: 'amount', plan: true },
    { label: '成本基点', names: '往返手续费与预估滑点|往返费用与滑点|往返成本|成本基点|\\b(?:round[ -]?trip cost|cost bps)\\b', values: values(trade?.roundTripCostBps ?? undefined, policy?.policy.roundTripCostBps), dimension: 'bps', plan: true },
    { label: '保本触发价', names: '保本触发(?:价格|价)|参考触发价|\\bbreak[ -]?even trigger(?: price)?\\b', values: values(policy?.breakEven?.triggerPrice), dimension: 'price', plan: true },
    { label: '保本止损价', names: '(?:含成本)?保本止损(?:价格|价)|\\bbreak[ -]?even stop(?: price)?\\b', values: values(policy?.breakEven?.stopPrice), dimension: 'price', plan: true },
  ];
  for (let index = 0; index < 3; index++) {
    const digit = index + 1, chinese = ['一', '二', '三'][index], target = trade?.takeProfits[index];
    specs.push({ label: `目标${digit}价位`, names: `第${chinese}(?:档)?止盈(?:价格|价|目标)?|止盈(?:目标)?\\s*${digit}(?:价格|价)?|${trade ? '' : '计划'}目标\\s*${digit}(?:价格|价位)?|\\bTP\\s*${digit}\\b`, values: values(target?.price), dimension: 'price', plan: true });
    specs.push({ label: `目标${digit}分配比例`, names: `第${chinese}(?:档)?(?:止盈)?分配(?:比例)?|(?:目标|止盈|TP)\\s*${digit}\\s*(?:分配|比例|allocation)(?:比例)?`, values: values(target ? target.allocation * 100 : undefined), dimension: 'percent', plan: true });
    specs.push({ label: `目标${digit}净盈亏比`, names: `(?:目标|止盈|TP)\\s*${digit}\\s*净(?:盈亏比|R)`, values: values(calculation?.targets[index]?.netR ?? policy?.targetNetRiskRewards[index]), dimension: 'ratio', plan: true });
  }
  const issues = new Set<string>();
  const clauses = content.replace(/[*_`]/g, '').split(/[。！？!?；;\n]|[，,](?!\d)|但(?:是)?|\bbut\b/i);
  for (const spec of specs) {
    // Selected-chart explanations can quote user-drawn lines, and portfolio
    // reviews can quote existing entries. Neither exposes a newly computed
    // trade in the model context; do not compare those to a different plan.
    if (spec.plan && (options.focused || analysis.intent === 'position')) continue;
    const pattern = new RegExp(`(${spec.names})${relation}(?:[$]\\s*|(?:USDT|USD)\\s*)?(${number})\\s*(万|亿|[kmb](?![a-z]))?`, 'gi');
    for (const clause of clauses) for (const match of clause.matchAll(pattern)) {
      const before = clause.slice(0, match.index), after = clause.slice(match.index! + match[0].length);
      const percent = /^\s*[%％]/.test(after);
      if (spec.dimension === 'percent' ? !percent : percent) continue;
      if (spec.dimension === 'bps' && !/^\s*(?:bps\b|基点)/i.test(after)) continue;
      if (spec.label === '参考止损价' && /保本\s*$/.test(before)) continue;
      if (spec.label === '目标参考盈亏比' && /(?:加权|目标\s*[13]\s*)$/.test(before)) continue;
      if (isOtherContext(before, after, Boolean(spec.plan))) continue;
      if (spec.label === '快照价格') {
        const namedAsset = before.match(/([A-Z]{2,12}(?:\/USDT)?)\s*(?:的)?\s*$/)?.[1]?.replace('/USDT', '').replace(/USDT$/, '');
        if (/(?:参考资产|参考币|reference asset)[^，,：:|\n]{0,12}$/i.test(before)
          || namedAsset && !['USD', 'USDT'].includes(namedAsset) && namedAsset !== analysis.symbol.replace(/USDT$/, '')) continue;
      }
      // Without a proposed trade, naked size/notional/risk labels can refer to
      // supplied portfolio or order-flow data. Only a clearly named new plan
      // or an explicit strategy request gives those labels plan semantics.
      if (spec.plan && !trade && analysis.intent !== 'strategy' && spec.dimension !== 'price'
        && !/(?:计划|测算|参考|planned)/i.test(match[1])) continue;
      // "距快照价2 ATR" and "高于入场价100 USDT" name a
      // reference for a distance; their number is not that reference price.
      if (spec.dimension === 'price' && (/(?:距|距离|高于|低于|超过|相对|above|below|from)\s*$/i.test(before)
        || /^\s*(?:ATR\b|点|ticks?\b|pips?\b)/i.test(after))) continue;
      if (/^\s*(?:[-–—~～至到]|\.\.)\s*\d/.test(after)) continue;
      // Do not read an ordinal or a chart's R multiple as a literal price.
      if (spec.dimension === 'price' && /^\s*(?:[Rr倍根档级]|[:：]\s*\d)/.test(after)) continue;
      if (spec.values.some(value => matchesQuotedPrecision(value, match[2], match[3] ?? ''))) continue;
      issues.add(spec.values.length
        ? `回答中的${spec.label}与本轮冻结计算不一致；只能引用${[...new Set(spec.values)].map(formatPrice).join('、')}${spec.dimension === 'percent' ? '%' : ''}，可以按声明精度四舍五入，不能改变计算参数。`
        : `本轮没有可引用的${spec.label}计算结果，不得在正文中补造该数值；缺失时明确未知。`);
      if (issues.size >= 8) return [...issues];
    }
  }
  return [...issues];
}
