/** A finite guard for demonstrable personalized execution claims, not full semantic proof. */
export function teachingAnswerIssue(content: string): boolean {
  return content.split(/[，,。；;\n]|但是|而是|\bbut\b/i).some(clause => {
    if (/(?:没有|未(?:读取|提供|生成|计算|给出|建议)|不(?:提供|生成|计算|给出|建议)|\b(?:do\s+not|does\s+not|cannot|not\s+(?:providing|generating|recommending))\b)/i.test(clause)) return false;
    return /(?:建议你|你应(?:该)?|现在|当前|本次)[^。\n]{0,25}(?:买入|卖出|开多|开空|入场|止损设|止盈设)|(?:入场价|止损价|止盈价|目标价|建议仓位|你的仓位)\s*[:：=为是]?\s*\d|\b(?:buy|sell|enter|stop\s*loss|take\s*profit)\s+(?:now|at\s+\$?\d)/i.test(clause);
  });
}
