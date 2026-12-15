export const METHODS = ['缠论', '订单流', 'ICT-SMC', 'SMT背离', '波浪理论', '威科夫', '谐波形态', '图表形态学', '裸K分析', '道氏理论', '江恩理论'] as const;
export type AnalysisMethod = typeof METHODS[number];

export function normalizeMethod(method: string): string {
  return ({ '道氏理论': '道氏', '波浪理论': '波浪', '谐波形态': '谐波', 'SMT': 'SMT背离' } as Record<string, string>)[method] ?? method;
}

const aliases: [AnalysisMethod, RegExp][] = [
  ['缠论', /缠论|纏論|\bchanlun\b|\bchan\s+theory\b/gi],
  ['订单流', /订单流|\border\s*flow\b/gi],
  ['ICT-SMC', /\b(?:ict(?:\s*[-/]?\s*smc)?|smc)\b/gi],
  ['SMT背离', /\bsmt\b(?:背离)?/gi],
  ['波浪理论', /波浪(?:理论)?|\belliott(?:\s+wave)?(?:\s+theory)?\b/gi],
  ['威科夫', /威科夫|\bwyckoff\b/gi],
  ['谐波形态', /谐波(?:形态)?|\bharmonic(?:\s+patterns?)?\b/gi],
  ['图表形态学', /图表形态(?:学)?|\bchart\s+patterns?\b/gi],
  ['裸K分析', /裸\s*k(?:线)?(?:分析)?|\bprice\s+action\b/gi],
  ['道氏理论', /道氏(?:理论)?|\bdow(?:\s+theory)?\b/gi],
  ['江恩理论', /江恩(?:理论)?|\bgann(?:\s+theory)?\b/gi],
];

/** Used only to recognize a saved drawing's noun phrase. The original message
 * still selects the requested method and is never rewritten for execution. */
export function withoutAnalysisMethodNames(text: string): string {
  return aliases.reduce((value, [, pattern]) => value.replace(pattern, ''), text);
}

type Mention = { method: AnalysisMethod; start: number; end: number };
const mentions = (text: string): Mention[] => aliases.flatMap(([method, pattern]) =>
  [...text.matchAll(pattern)].map(match => ({ method, start: match.index!, end: match.index! + match[0].length })))
  .sort((a, b) => a.start - b.start);
const directive = /(?:按照|依照|根据|按|使用|采用|改用|换用|改成|换成|切换(?:到|成|为)?|选择|用|以|\bswitch\s+to|\baccording\s+to|\buse|\busing|\bapply|\bwith)\s*$/i;
const negative = /(?:不要|不用|不必|无需|不需要|请勿|禁止|避免|别|不打算|不想|不能|不|\b(?:do\s+not|don['’]t|never|without|instead\s+of))\s*(?:(?:再|继续|同时|一并|只|直接|也|还|让你|请你|尝试|ever)\s*)*$/i;
const inquiry = /解释|介绍|讲解|什么是|区别|相比|对比|比较|为什么|原理|\b(?:explain|compare|why|what|how)\b/i;

/** Only an affirmative instruction selects a school. Mentioning a school in
 * an explanation, quote, edit target or comparison does not change the chart. */
export function requestedAnalysisMethod(message: string, current: string) {
  // Keep quoted method names, but do not execute a quoted sentence as a command.
  const text = message.replace(/“([^”]*)”|「([^」]*)」|"([^"\n]*)"|`([^`\n]*)`/g, (_whole, ...groups: unknown[]) => {
    const value = groups.slice(0, 4).find(group => typeof group === 'string') as string;
    const found = mentions(value);
    return found.length === 1 && !value.slice(0, found[0].start).trim() && !value.slice(found[0].end).trim() ? value : '';
  });
  const selected = new Set<AnalysisMethod>();
  for (const raw of text.split(/[，,。；;\n]|但是|而是|\bbut\b/i)) {
    const clause = raw.trim();
    const found = mentions(clause);
    let previous: Mention | undefined, coordinated = false;
    for (const mention of found) {
      const before = clause.slice(0, mention.start), after = clause.slice(mention.end);
      const command = before.match(directive);
      const sincePrevious = clause.slice(previous?.end ?? 0, command?.index ?? mention.start);
      const negated = negative.test(sincePrevious);
      const hypothetical = /如果|假如|假设|\bif\b/i.test(before);
      const informational = inquiry.test(before);
      const alone = !before.trim() && !after.trim();
      const leading = /^(?:请|帮我|麻烦)?\s*$/.test(before) && /^(?:的)?(?:规则|方法|流派|视角)?\s*(?:分析|画线|绘制|标注|看一下)/.test(after);
      const joined: boolean = Boolean(coordinated && previous && /^\s*(?:和|与|及|、|以及|或|或者|还是|and|or|&)\s*$/i.test(clause.slice(previous.end, mention.start)));
      const explicit: boolean = !negated && !hypothetical && !informational && Boolean(command || alone || leading || joined);
      if (explicit) {
        if (command && /^(?:改|换|切换|switch)/i.test(command[0])) selected.clear();
        selected.add(mention.method);
      }
      coordinated = explicit;
      previous = mention;
    }
  }
  if (selected.size > 1) return { method: current, explicit: false, issue: '本轮图表分析只能使用一种流派，请明确选择；方法比较可以单独提问。' };
  return { method: [...selected][0] ?? current, explicit: selected.size === 1 };
}
