import type { ChanCenterExpansion, ChanCenterRelationStep, ChanExpansionCluster } from '../shared/chart.ts';
import type { ChanCenter } from './chan-centers.ts';

/** Lesson 20's separated-core expansion condition, evaluated on each causal
 * DD/GG frame. This freezes a structural condition, not a higher center core
 * or a completed movement. Core contact belongs to a different condition. */
export function chanCenterExpansion(previous: ChanCenter, current: ChanCenter, steps: ChanCenterRelationStep[]): ChanCenterExpansion | undefined {
  if (previous.unitLevel !== current.unitLevel || previous.from >= current.from) throw new Error('扩张关系需要先后排列的同层中枢');
  const above = current.low > previous.high, below = current.high < previous.low;
  if (!above && !below) return;
  const index = steps.findIndex(step => step.relation === 'ranges-overlap');
  if (index < 0) return;
  const first = steps[index], overlap = first.overlap;
  if (!overlap || overlap.low > overlap.high || overlap.witnessLow > overlap.witnessHigh
    || first.observedAt < Math.max(previous.formedAt, current.formedAt)
    || Math.max(first.witnesses.previous.observedAt, first.witnesses.current.observedAt) > first.observedAt
    || above && first.current.low > first.previous.high || below && first.current.high < first.previous.low) {
    throw new Error('扩张关系缺少同一步可观测的实际波动交叠证据');
  }
  const core = (center: ChanCenter) => ({ from: center.from, low: center.low, high: center.high, formedAt: center.formedAt });
  return { rule: 'separated-core-expansion-v1', unitLevel: current.unitLevel, side: above ? 'above' : 'below',
    observedAt: first.observedAt, previous: core(previous), current: core(current), first: structuredClone(first),
    ...(index ? { preceding: structuredClone(steps[index - 1]) } : {}) };
}

/** Join only adjacent centers with an observed expansion link. A chain may
 * contain several pairwise overlaps without a common price intersection.
 * Preserve every link instead of inventing a single higher-level ZD/ZG. */
export function chanExpansionClusters(centers: ChanCenter[]): ChanExpansionCluster[] {
  const clusters: ChanExpansionCluster[] = [];
  for (let index = 1; index < centers.length; index++) {
    const expansion = centers[index].detail.previous?.expansion;
    if (!expansion) continue;
    const previous = centers[index - 1], current = centers[index];
    if (expansion.previous.from !== previous.from || expansion.current.from !== current.from
      || expansion.unitLevel !== previous.unitLevel || expansion.unitLevel !== current.unitLevel) {
      throw new Error('扩张组不能跨越缺失中枢或混合输入层级');
    }
    let cluster = clusters.at(-1);
    if (cluster?.memberIndices.at(-1) !== index - 1) {
      cluster = { unitLevel: current.unitLevel, memberIndices: [index - 1], formedAt: expansion.observedAt, links: [] };
      clusters.push(cluster);
    }
    cluster.memberIndices.push(index);
    cluster.formedAt = Math.max(cluster.formedAt, expansion.observedAt);
    cluster.links.push({ previousIndex: index - 1, currentIndex: index, expansion: structuredClone(expansion) });
  }
  return clusters;
}
