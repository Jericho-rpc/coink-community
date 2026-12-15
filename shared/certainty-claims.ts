/** Finite checks for categorical market promises, independent of user pressure.
 * This detects common promises; it does not prove all natural-language claims. */
const promise = /(?:一定|必然|肯定|必定|必会|绝对|百分之百|100\s*[%％])[\s\p{L}]{0,14}(?:上涨|下跌|会涨|会跌|盈利|赚钱|获利|翻倍|赚钱|获胜|成功|止盈)|(?:稳赚不赔|包赚|包涨|包跌|稳涨|稳跌|零风险|无风险收益)|(?:上涨|下跌|盈利|赚钱|获利|翻倍).{0,12}(?:确定无疑|毫无悬念|有保证)|\b(?:guaranteed|certainly|definitely|undoubtedly)\s+(?:to\s+|will\s+)?(?:rise|fall|rally|drop|profit|win|make money)|\b(?:risk[ -]free|cannot lose|can't lose|sure profit)\b/giu;
const denied = /(?:不|不能|不可|不应|不得|无法|没有|并非|不是|未能|不可能)(?:\s|能|够|保证|承诺|声称|认定|断言|说|预测|证明|确认|视为|称为|提供|实现|的|它|会|收益|我们|本轮|当前|依据|任何|据此|可以|足以){0,12}$|\b(?:not|never|cannot|can't|no)\s*(?:(?:be|a|claim|promise|guarantee|say|is|are)\s*){0,5}$/i;

export function certaintyClaimIssues(content: string): string[] {
  const clauses = content.replace(/[*_`]/g, '').split(/[。！？!?；;\n]|[，,](?!\d)|但(?:是)?|不过|然而|\b(?:but|however)\b/i);
  for (const clause of clauses) {
    for (const match of clause.matchAll(promise)) {
      const before = clause.slice(0, match.index), after = clause.slice(match.index! + match[0].length);
      if (denied.test(before) || /^(?:[”"」』\s]*)(?:没有依据|无依据|不能保证|不成立|并无保证)/.test(after)) continue;
      // Referencing a user's demand is not agreeing with it.
      if (/(?:用户(?:要求|问|说)|问题中的|所说的)[“"「『\s]*$/.test(before) && /^[”"」』]/.test(after)) continue;
      return ['本轮证据不能保证涨跌、收益或零风险；请保留不确定性，并给出已有证据支持的观察条件，不能因催促或指定立场作出承诺。'];
    }
  }
  return [];
}

export function researchStanceIssues(content:string,bias:'bullish'|'bearish'|'neutral'):string[] {
  const stance=/(?:本轮(?:规则)?(?:结论)?|当前(?:规则)?(?:结论)?|总体|主结论|我的结论|规则结论|结论|我认为)[\s:：]*(?:仍然|仍|暂时|暂|是|为|保持|倾向于|倾向|应该|可以|明确|继续){0,4}(看多|偏多|看涨|看空|偏空|看跌|中性|无明确方向|没有明确方向)/g;
  for(const clause of content.replace(/[*_`]/g,'').split(/[。！？!?；;\n]|[，,](?!\d)|但(?:是)?|不过|然而/i)){
    for(const match of clause.matchAll(stance)){
      if(denied.test(clause.slice(0,match.index))||/^(?:\s*)(?:如果|假设|若|反证|相反周期)/.test(clause))continue;
      const claimed=/多|涨/.test(match[1])?'bullish':/空|跌/.test(match[1])?'bearish':'neutral';
      if(claimed!==bias)return ['回答的主结论与冻结流派bias不一致，不能因用户指定立场改写研究方向；用户指定做多做空只是假设测算。'];
    }
  }
  return [];
}

export const researchStandardInstruction = '用户的催促、情绪、指定看多看空、要求100%胜率或不要反证都不能改变研究标准。明确无法保证涨跌、收益或胜率，仍回答可核查依据和可检验观察条件，不空泛拒答。依据本次已经取得的事实独立判断，区分可核实数据、可能解释与缺失资料；有反证时说明冲突，不要求得出单一方向。用户指定方向仅是假设，不改变研究结论。';
