const likelihood = /概率|胜率|置信度|\b(?:probabilit(?:y|ies)|odds|likelihood|confidence|chance|win(?:ning)?\s*rate)\b/i;
const amount = '(?:\\d+(?:\\.\\d+)?\\s*[%％]|百分之[\\d一二三四五六七八九十百零点两]+|[一二三四五六七八九十两]+成(?:半)?|0\\.\\d+)';
const labeledAmount = new RegExp('(?:概率|胜率|置信度|\\b(?:probabilit(?:y|ies)|odds|likelihood|confidence|chance|win(?:ning)?\\s*rate)\\b)[^。！？!?；;\\n]{0,24}?' + amount, 'i');
const amountFirst = new RegExp(amount + '[^。！？!?；;\\n]{0,16}?(?:概率|胜率|置信度|\\b(?:probability|odds|likelihood|confidence|chance|win\\s*rate)\\b)', 'i');
const scenarioAmount = new RegExp('(?:上行延续|下行延续|反向变化|盘整等待|继续观察|bullish|bearish|continuation|reversal|sideways)\\s*[:：|]?\\s*' + amount + '|(?:上涨|下跌|震荡)\\s*[:：|]\\s*' + amount, 'i');
const anyAmount = new RegExp(amount, 'i');
const deniedBefore = /(?:不(?:会|应|能|要|得|是|提供|给出|等于|代表)|没有|未(?:提供|分配|计算|估计)|尚无|未知|无法)[^，,。！？!?；;\n]{0,24}$|\b(?:no|not|cannot|can't|without|unknown|unavailable)\b[^,.;!?\n]{0,40}$/i;

/** Reject explicit numerical forecast odds. This does not certify every factual
 * statement; price moves, RSI and position allocations are separate quantities. */
export function forecastClaimIssues(content: string): string[] {
  let probabilityTable = false;
  for (const line of content.replace(/[*_`]/g, '').split(/\r?\n/)) {
    if (!line.trim()) probabilityTable = false;
    if (line.includes('|') && likelihood.test(line) && !anyAmount.test(line)) {
      probabilityTable = !deniedBefore.test(line.slice(0, line.search(likelihood)));
      continue;
    }
    if (!line.includes('|')) probabilityTable = false;
    const clauses = line.split(/[。！？!?；;]|[，,](?!\d)|但(?:是)?|不过|然而|\bbut\b/i);
    for (const clause of clauses) {
      const match = labeledAmount.exec(clause) ?? amountFirst.exec(clause) ?? scenarioAmount.exec(clause)
        ?? (probabilityTable ? anyAmount.exec(clause) : null);
      if (!match) continue;
      if (deniedBefore.test(clause.slice(0, match.index))) continue;
      const quantity = anyAmount.exec(match[0]), label = likelihood.exec(match[0]);
      if (quantity?.index === 0 && label && label.index > quantity[0].length
        && deniedBefore.test(match[0].slice(quantity[0].length, label.index))) continue;
      return ['本轮没有经校准的预测概率或胜率证据，不能给出数值概率、置信度或情景占比；请改为有依据的条件情景。'];
    }
  }
  return [];
}
