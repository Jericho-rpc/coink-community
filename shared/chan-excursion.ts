import type { ChanExcursionGeometry } from './chart';

export function chanExcursionWitnesses(geometry: ChanExcursionGeometry) {
  const { attempt } = geometry;
  return [
    ...(attempt.retest ? [{ kind: 'retest' as const, point: attempt.retest.extreme,
      observedAt: attempt.retest.observedAt, label: attempt.retest.state === 'returned' ? '回试实际范围触及核心' : '当次回试实际范围在核心外' }] : []),
    ...(attempt.laterReturn ? [{ kind: 'later-return' as const, point: attempt.laterReturn.extreme,
      observedAt: attempt.laterReturn.observedAt, label: '后续首次触及单位的实际极值' }] : []),
  ];
}

export function chanExcursionCaption(geometry: ChanExcursionGeometry) {
  const { attempt } = geometry;
  return !attempt.retest ? '等待回试确认' : attempt.retest.state === 'returned' ? '回试触及核心'
    : attempt.laterReturn ? '回试在外 · 后续触及' : '当次回试在核心外';
}
