export type TradeAssumptions = { direction?: 'long' | 'short'; entry?: number; stopLoss?: number; takeProfits?: { price: number; allocation: number }[]; allocationSource?: 'user' | 'default'; };
export type TradeRequest = TradeAssumptions & { requested: boolean; issue?: string };
const clean = (text: string) => text.normalize('NFKC').replace(/“[^”]*”|「[^」]*」|"[^"\n]*"|`[^`\n]*`/g, '')
  .split(/[，。；;!?！？\n]|,(?!\d{3}(?:\D|$))/).filter(clause => !/(?:不要|不做|不想|不用|无需|不必|禁止|\bdo\s+not\b|\bdon['’]t\b)/i.test(clause)).join('，');
export function strategyRequest(message: string): boolean {
  const text = clean(message);
  return /交易计划|入场计划|做单卡|开仓方案|新入场方案|(?:做多|做空)(?:方向)?(?:的)?(?:假设|条件)?(?:计划|方案|测算)|\b(?:trade|trading|entry)\s+plan\b/i.test(text)
    || /(?:假设|假如|如果|若|测算|计算|评估)[^。；;!?\n]{0,35}(?:做多|做空|多单|空单)|\b(?:suppose|assume|hypothetical|what\s+if)\b[^.;!?\n]{0,45}\b(?:long|short)\b/i.test(text);
}
const token = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:e[+-]?\d+)?|^[+-]?\.\d+(?:e[+-]?\d+)?/i;
function readValue(text: string): { value?: number; consumed?: number; issue?: string } {
  const leading = text.match(/^\s*(?:(?:价格|价位|价|放|设|设置)?\s*(?:在|为|到|于|是|设为)?\s*[:：=@]?\s*)?\$?\s*/i)?.[0] ?? '';
  const tail = text.slice(leading.length), match = tail.match(token);
  if (!match) return { issue: '请为假设计划提供明确的数字价位；“这里/那里”不能定位价格。' };
  const after = tail.slice(match[0].length), value = Number(match[0].replaceAll(',', ''));
  if (/^\s*(?:[%％]|万|亿|千|[a-z_\d.]|,\d|[-~～至到]\s*\d)/i.test(after.replace(/^\s*(?:USDT\b|USD\b|美元|美金)/i, '')))
    return { issue: '计划价位请填写单个完整数字，支持小数、科学记数法或正确千分位；暂不接受区间、百分比或缩写单位。' };
  if (!Number.isFinite(value) || value <= 0 || value >= 1e12) return { issue: '假设价位须大于0且小于1,000,000,000,000。' };
  return { value, consumed: leading.length + match[0].length };
}

/** Finite, explicit plan grammar; ambiguous constraints are clarified before
 * any provider/model request, never silently replaced by computed defaults. */
export function readTradeRequest(message: string, force = false): TradeRequest {
  const text = clean(message), requested = force || strategyRequest(message);
  if (!requested) return { requested: false };
  const result: TradeRequest = { requested: true };
  const long = /做多|多单|\blong\b/i.test(text), short = /做空|空单|\bshort\b/i.test(text);
  if (long && short) return { ...result, issue: '本次计划同时提到做多和做空，请选择一个假设方向后再测算。' };
  if (long || short) result.direction = long ? 'long' : 'short';
  if (/(?:手续费|滑点|往返成本|交易费用)\s*[:：=为]?\s*\d|止损(?:距离|比例|幅度|百分比)?\s*[:：=为]?\s*\d+(?:\.\d+)?\s*%/i.test(text))
    return {...result,issue:'聊天测算暂不支持覆盖手续费、滑点或百分比止损。请先保存明确的成本规则，或在手动计划中填写费用和绝对止损价；本次未替换这些条件。'};
  if (/(?:杠杆|\bleverage\b|\d\s*[x×倍]|(?:数量|仓位|预算|余额|风险比例|单笔风险|风险上限)\s*[:：=为]?\s*\d)/i.test(text))
    return { ...result, issue: '本次测算使用已保存的参考预算与风险规则，不支持在聊天中覆盖数量、预算、杠杆或风险比例。请先在设置或手动计划中明确调整，再重新测算。' };
  for (const [field, names] of [['entry', '(?:参考)?入场(?:价格|价)?|开仓价|\\bentry(?: price)?\\b'], ['stopLoss', '(?:参考)?止损(?:价格|价)?|\\bstop[ -]?loss(?: price)?\\b']] as const) {
    const matches = [...text.matchAll(new RegExp(names, 'gi'))].filter(m => !/(?:距离|比例|幅度|风险|金额|概念|原理)/.test(text.slice(m.index! + m[0].length, m.index! + m[0].length + 3)));
    const values: number[] = [];
    for (const match of matches) {
      const tail = text.slice(match.index! + match[0].length);
      if (!/^\s*(?:(?:价格|价位|价|放|设|设置)?\s*(?:在|为|到|于|是|设为)?\s*[:：=@]?\s*)?\$?\s*(?:[+\-.\d]|这里|那里)/i.test(tail)) continue;
      const parsed = readValue(tail); if (parsed.issue) return { ...result, issue: parsed.issue }; values.push(parsed.value!);
    }
    if (new Set(values).size > 1) return { ...result, issue: '同一个计划参数出现多个不同价位，请保留一个明确的入场价和止损价。' };
    if (values.length) result[field] = values[0];
  }
  if (result.entry === undefined) {
    const implicit = text.match(/(?:假设|假如|如果|若)(?:我)?\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(?:做多|做空)/i);
    if (implicit) { const parsed = readValue(implicit[1]); if (parsed.issue) return { ...result, issue: parsed.issue }; result.entry = parsed.value; }
  }
  if (result.entry === undefined && (/(?:中线|中点|中间价|上沿|下沿|区域边界|区间边界|\bmidpoint\b|\bmidline\b|\bzone\s+(?:center|edge)\b)\s*(?:作为|作为参考|处|附近|来|的)?\s*(?:入场|开仓|\bentry\b|\benter\b)/i.test(text)
    || /(?:入场(?:价|价格)?|开仓(?:价)?|\bentry(?:\s+price)?\b|\benter\b)\s*(?:放|设|设置)?\s*(?:在|为|到|于|是|设为|\bat\b|\bon\b|\bfrom\b|\bis\b)[^。；;!?\n]{0,30}(?:中线|中点|中间价|上沿|下沿|区域|区间|\bmidpoint\b|\bmidline\b|\bzone\b)/i.test(text)))
    return { ...result, issue: '区域中线、边界或“该区域”不能直接定位本次计划的数字入场价。请指定一个明确的假设入场价；本次未用快照参考价替换该要求。中线只是边界的算术均值，不代表精确入场或成交确认。' };
  const targets: { price: number; allocation?: number; ordinal?: number }[] = [];
  const labels = /(?:止盈(?:目标|价格|价)?|目标|\bTP)\s*(?:([123一二三])(?=价格|价位|价|[为在是:：=\s]|$))?(?:价格|价位|价)?/gi;
  for (const match of text.matchAll(labels)) {
    const tail = text.slice(match.index! + match[0].length);
    if (/^\s*(?:分配|比例|净|盈亏|收益|概率)/.test(tail)) continue;
    if (!/^\s*(?:(?:价格|价位|价|放|设|设置)?\s*(?:在|为|到|于|是|设为)?\s*[:：=@]?\s*)?\$?\s*(?:[+\-.\d]|这里|那里)/i.test(tail)) continue;
    const parsed = readValue(tail); if (parsed.issue) return { ...result, issue: parsed.issue };
    const ordinal = match[1] ? Number(match[1].replace('一','1').replace('二','2').replace('三','3')) : undefined;
    const after = tail.slice(parsed.consumed), allocation = after.match(/^\s*(?:(?:USDT|USD|美元)\s*)?(?:[（(]\s*)?(?:分配|比例|allocation)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*%/i);
    targets.push({ price: parsed.value!, ...(ordinal ? {ordinal}:{}), ...(allocation ? {allocation:Number(allocation[1])/100}:{}) });
    if (!ordinal) {
      let remainder = after;
      for (;;) {
        const next = remainder.match(/^\s*[、/]\s*/); if (!next) break;
        const more = readValue(remainder.slice(next[0].length)); if (more.issue) return { ...result, issue: more.issue };
        targets.push({price:more.value!}); remainder = remainder.slice(next[0].length + more.consumed!);
      }
    }
  }
  if (targets.length) {
    if (targets.length > 3 || targets.some((tp,i) => tp.ordinal !== undefined && tp.ordinal !== i+1)) return { ...result, issue: '止盈目标请从目标1开始按顺序列出，最多三档，不重复编号。' };
    const allocations = text.match(/(?:分配|比例)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*%\s*[/、]\s*(\d+(?:\.\d+)?)\s*%(?:\s*[/、]\s*(\d+(?:\.\d+)?)\s*%)?/);
    if (allocations) {
      const values = allocations.slice(1).filter(v => v !== undefined).map(Number);
      if (values.length !== targets.length) return { ...result, issue:'止盈分配比例的个数应与目标个数相同。' };
      targets.forEach((tp,i)=>{tp.allocation=values[i]/100;});
    }
    const assigned = targets.filter(tp => tp.allocation !== undefined).length;
    if (assigned && assigned !== targets.length) return { ...result, issue: '请给每档止盈明确分配比例，合计100%；也可以全部留空使用显示的默认分配。' };
    result.allocationSource = assigned ? 'user' : 'default';
    result.takeProfits = targets.map((tp,i)=>({price:tp.price,allocation:tp.allocation ?? (targets.length===3?[.3,.4,.3][i]:1/targets.length)}));
    if (result.takeProfits.some(tp=>!Number.isFinite(tp.allocation)||tp.allocation<=0||tp.allocation>1)
      || Math.abs(result.takeProfits.reduce((n,tp)=>n+tp.allocation,0)-1)>=1e-6) return { ...result, issue: '各档止盈分配须大于0，且合计100%。' };
  }
  else if (/(?:分配|比例)\s*[:：=]?\s*\d+(?:\.\d+)?\s*%/.test(text)) return {...result,issue:'请将每个分配比例与一个明确的目标价对应，不能单独替换默认分配。'};
  return result;
}
