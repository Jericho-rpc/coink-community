import type { Analysis } from '../shared/types.ts';
import { availableAnalysisTrade } from '../shared/analysis-plan.ts';
import { prohibitsNewTradePlans } from '../shared/preferences.ts';

/** A finite contradiction guard, not a certification of arbitrary prose. */
export function analysisPlanNarrativeIssues(content: string, analysis: Analysis, focused = false): string[] {
  if ((focused || analysis.intent !== 'strategy') && !prohibitsNewTradePlans(analysis.context?.researchMemory)) return [];
  const trade=availableAnalysisTrade(analysis), issues=new Set<string>();
  for (const clause of content.replace(/[*_`]/g,'').split(/[。；;!?！？\n]|[，,](?!\d)|但是|但|\bbut\b/i)) {
    const affirmed=clause.replace(/(?:不(?:建议|应|能|代表|等于|是|得)|不要|禁止|未(?:确认|验证)|尚未|不能)[^，,。；;!?\n]*/gi,'')
      .replace(/\b(?:not|never|cannot|don't|do not|no)\b[^,.;!?\n]*/gi,'');
    const entryClaim=/(?:建议|可以|应当|应该|适合|务必)(?:立即|现在|直接|当前|按(?:此|该|当前)计划)?(?:开仓|入场|买入|卖出|做多|做空)|(?:立即|现在)(?:开仓|入场|做多|做空)|\b(?:recommend|should|can)\b[^.;!?]{0,20}\b(?:enter|open|buy|sell|short|long)\b/i.test(affirmed);
    if (entryClaim)
      issues.add('当前只有假设测算、未满足规则或无有效计划，不能在正文主动建议开仓或立即执行。保留原方法偏向和未确认条件。');
    if (trade?.directionSource==='user-request' && /(?:该|本|当前)?(?:流派|方法|系统)(?:已|已经)?(?:确认|确定|建议|推荐)(?:看空|看多|做空|做多)|\b(?:method|system)\b[^.;!?]{0,20}\b(?:confirms?|recommends?)\b[^.;!?]{0,15}\b(?:short|long|bullish|bearish)\b/i.test(affirmed))
      issues.add('用户指定方向是假设，不能改写为流派已确认或系统推荐；必须保留原bias。');
    if (analysis.bias==='bullish' && /(?:该|本|当前)(?:流派|方法|系统)(?:判断|偏向|倾向|结论)(?:为|是)?(?:看空|偏空)/.test(affirmed)
      || analysis.bias==='bearish' && /(?:该|本|当前)(?:流派|方法|系统)(?:判断|偏向|倾向|结论)(?:为|是)?(?:看多|偏多)/.test(affirmed))
      issues.add('正文中的原方法方向与冻结bias不一致。');
  }
  return [...issues];
}
