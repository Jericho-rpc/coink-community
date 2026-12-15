import { researchPreferencesSchema as preferencesSchema, type PreferenceInterpretation, type ResearchPreferencePatch, type ResearchPreferences as Preferences } from './preferences.ts';

/** Interpret only complete, explicit fields. Never turn a partial match or a
 * corrected number into an accepted user preference. */
export function interpretPreferences(source: string): PreferenceInterpretation {
  let draft: Preferences = preferencesSchema.parse({});
  const unresolved: string[] = [], accepted: string[] = [];
  const lines: PreferenceInterpretation['lines'] = [];
  const supplied = new Set<keyof ResearchPreferencePatch>();
  const textFields: Array<[keyof Pick<Preferences, 'riskLimits' | 'entryRules' | 'exitRules' | 'avoidConditions' | 'notes'>, RegExp]> = [
    ['riskLimits', /^(?:risk|风险(?:规则|限制)?|单笔风险)\s*[:：]\s*(.+)$/i],
    ['entryRules', /^(?:entry|入场规则|入场条件)\s*[:：]\s*(.+)$/i],
    ['exitRules', /^(?:exit|出场规则|出场条件|离场规则|离场条件)\s*[:：]\s*(.+)$/i],
    ['avoidConditions', /^(?:avoid|禁做|避免条件|不交易条件)\s*[:：]\s*(.+)$/i],
    ['notes', /^(?:notes?|备注|其他说明)\s*[:：]\s*(.+)$/i],
  ];
  const intervals = new Set(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M']);
  let positionLimit: number | undefined;
  for (const [index, original] of source.split(/\r?\n/).entries()) {
    if (!original.trim()) continue;
    const line = original.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
    let candidate: Preferences | undefined;
    let candidateField: keyof ResearchPreferencePatch | undefined;
    const setup = line.match(/^(?:setup|策略|偏好策略|常用形态)\s*[:：]\s*(.+)$/i);
    if (setup) { candidate = { ...draft, preferredSetups: [...draft.preferredSetups, setup[1]] }; candidateField = 'preferredSetups'; }
    else {
      const field = textFields.map(([key, pattern]) => ({ key, match: line.match(pattern) })).find(item => item.match);
      if (field) { candidate = { ...draft, [field.key]: [draft[field.key], field.match![1]].filter(Boolean).join('\n') }; candidateField = field.key; }
      else {
        const timeframe = line.match(/^(?:周期|常用周期|偏好周期|intervals?|timeframes?)\s*[:：]\s*(.+)$/i);
        if (timeframe) {
          const values = timeframe[1].split(/[\s,，、/]+/).filter(Boolean).map(value => value === '1M' ? value : value.toLowerCase());
          if (values.length && values.every(value => intervals.has(value))) { candidate = { ...draft, preferredIntervals: [...new Set([...draft.preferredIntervals, ...values])] as Preferences['preferredIntervals'] }; candidateField = 'preferredIntervals'; }
        } else {
          const positions = line.match(/^(?:(?:最多|不超过|至多)\s*(\d+)\s*(?:个|笔)?(?:持仓|仓位)|(?:最多(?:同时)?持仓数|持仓上限|max(?:imum)?\s+(?:open\s+)?positions?)\s*[:：]\s*(\d+))\s*[。.]?$/i);
          if (positions) {
            const value = Number(positions[1] ?? positions[2]);
            if (Number.isSafeInteger(value) && value >= 1 && value <= 100 && (positionLimit === undefined || positionLimit === value)) {
              positionLimit = value;
              candidate = { ...draft, maxOpenPositions: value };
              candidateField = 'maxOpenPositions';
            }
          }
        }
      }
    }
    const checked = candidate && preferencesSchema.safeParse(candidate);
    if (checked?.success && candidateField) {
      draft = checked.data; supplied.add(candidateField); accepted.push(original);
      lines.push({line:index+1,original,field:candidateField,interpretation:candidateField==='preferredIntervals'||candidateField==='maxOpenPositions'?'validated-value':'field-text'});
    } else { unresolved.push(original); lines.push({line:index+1,original,field:null,interpretation:'unresolved'}); }
  }
  const patch = Object.fromEntries([...supplied].map(key => [key, draft[key]])) as ResearchPreferencePatch;
  return { source, draft, patch, accepted, unresolved, lines, requiresReview: true };
}

