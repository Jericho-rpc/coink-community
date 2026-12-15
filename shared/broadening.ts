import type { BroadeningVariant, StructureKind } from './chart';

export const broadeningKinds: Record<BroadeningVariant, StructureKind> = {
  symmetrical: 'broadening-range', 'right-ascending': 'broadening-right-ascending',
  'right-descending': 'broadening-right-descending', 'wedge-ascending': 'broadening-wedge-ascending',
  'wedge-descending': 'broadening-wedge-descending',
};
export const broadeningNames: Record<BroadeningVariant, string> = {
  symmetrical: '经典双侧扩散', 'right-ascending': '直角上升扩散', 'right-descending': '直角下降扩散',
  'wedge-ascending': '上升扩散楔形', 'wedge-descending': '下降扩散楔形',
};
export const broadeningShapes: Record<BroadeningVariant, string> = {
  symmetrical: '上边向上、下边向下', 'right-ascending': '下沿水平、上沿向上',
  'right-descending': '上沿水平、下沿向下', 'wedge-ascending': '两边向上，上沿更陡',
  'wedge-descending': '两边向下，下沿更陡',
};

/** Consume expanding names before the ordinary triangle/wedge parser sees them. */
export function consumeBroadeningNames(message: string, add: (kind: StructureKind) => void) {
  const consume = (pattern: RegExp, variants: BroadeningVariant[]) => {
    message = message.replace(pattern, () => { variants.forEach(v => add(broadeningKinds[v])); return ''; });
  };
  const noun = String.raw`(?:扩散|喇叭)(?:楔形|形态|三角形|三角|形)?`;
  consume(/(?:上升[和与及、/]下降|下降[和与及、/]上升)(?:扩散|喇叭)楔形/ig, ['wedge-ascending', 'wedge-descending']);
  for (const [cn, en, right, wedge] of [
    ['上升|上涨|升', 'ascending|rising', 'right-ascending', 'wedge-ascending'],
    ['下降|下跌|降', 'descending|falling', 'right-descending', 'wedge-descending'],
  ] as const) {
    consume(new RegExp(String.raw`(?:直角|单边水平)(?:的)?(?:${cn})(?:的)?${noun}|(?:${cn})(?:的)?(?:直角|单边水平)(?:的)?${noun}|(?:直角|单边水平)(?:扩散|喇叭)(?:${cn})(?:楔形|形态|形)?|(?:扩散|喇叭)直角(?:${cn})(?:楔形|形态|形)?|\bright[ -]angled[ , -]+(?:and[ -]+)?(?:${en})[ -]+(?:broadening|expanding)(?:[ -]+(?:formation|wedge|pattern)s?)?\b|\b(?:${en})[ -]+right[ -]angled[ -]+(?:broadening|expanding)(?:[ -]+(?:formation|wedge|pattern)s?)?\b|\b(?:broadening|expanding)[ -]+right[ -]angled[ , -]+(?:and[ -]+)?(?:${en})(?:[ -]+(?:formation|wedge|pattern)s?)?\b|\bright[ -]angled[ -]+(?:broadening|expanding)[ , -]+(?:and[ -]+)?(?:${en})(?:[ -]+(?:formation|wedge|pattern)s?)?\b`, 'ig'), [right]);
    consume(new RegExp(String.raw`(?:${cn})(?:的)?(?:扩散|喇叭)楔形|(?:扩散|喇叭)(?:${cn})楔形|\b(?:${en})[ -]+(?:broadening|expanding)[ -]+wedges?\b|\b(?:broadening|expanding)[ -]+(?:${en})[ -]+wedges?\b`, 'ig'), [wedge]);
    // Without “直角” or “楔形”, a direction covers both named expanding forms.
    consume(new RegExp(String.raw`(?:${cn})(?:的)?${noun}|(?:扩散|喇叭)(?:${cn})(?:形态|形)?|\b(?:${en})[ -]+(?:broadening|expanding)(?:[ -]+(?:formation|pattern)s?)?\b|\b(?:broadening|expanding)[ -]+(?:${en})(?:[ -]+(?:formation|pattern)s?)?\b`, 'ig'), [right, wedge]);
  }
  consume(new RegExp(String.raw`(?:直角|单边水平)(?:的)?${noun}|\bright[ -]angled[ -]+(?:broadening|expanding)(?:[ -]+(?:formation|wedge|pattern)s?)?\b`, 'ig'), ['right-ascending', 'right-descending']);
  consume(/(?:同向)(?:的)?(?:扩散|喇叭)(?:楔形|形态|形)?|(?:扩散|喇叭)楔形|\b(?:broadening|expanding)[ -]+wedges?\b/ig, ['wedge-ascending', 'wedge-descending']);
  consume(/(?:经典|双侧|对称)(?:的)?(?:扩散|喇叭)(?:三角形|三角|形态|型|形|顶|底)?|\b(?:classic|symmetrical)[ -]+(?:broadening|megaphone)(?:[ -]+(?:formation|pattern)s?)?\b/ig, ['symmetrical']);
  consume(/扩散(?:三角形|三角|形态|型|形|顶|底)?|喇叭(?:形态|形|口)?|\b(?:broadening|megaphone)(?:[ -]+(?:formation|pattern|top|bottom)s?)?\b/ig, ['symmetrical', 'right-ascending', 'right-descending', 'wedge-ascending', 'wedge-descending']);
  return message;
}
