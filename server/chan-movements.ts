import type { ChanMovementGeometry } from '../shared/chart.ts';
import type { ChanSegment } from './chan-segments.ts';
import { chanCenters } from './chan-centers.ts';
import { chanMovementParts } from './chan-movement-parts.ts';
import type { ChanStrengthMeasurer } from './chan-strength.ts';
import { chanExpansionClusters } from './chan-center-expansion.ts';

export type ChanMovementCandidate = { segment: ChanSegment; geometry: ChanMovementGeometry };

/** Organize feature-bounded structures by their actual internal centers.
 * Leaves are first-level segments, not asserted completed movement types.
 * Classification is therefore a necessary structural condition, never a
 * completed Chan movement, divergence, or entry signal. */
export function chanMovementCandidates(segmentLevels: ChanSegment[][], measureStrength?: ChanStrengthMeasurer): ChanMovementCandidate[][] {
  const result: ChanMovementCandidate[][] = [];
  for (let level = 1; level < segmentLevels.length; level++) {
    const inputs = segmentLevels[level - 1], lower = result[level - 2];
    const candidates = segmentLevels[level].map(segment => {
      if (!Number.isInteger(segment.start) || !Number.isInteger(segment.end)
        || segment.start < 0 || segment.end < segment.start + 2 || segment.end >= inputs.length)
        throw new Error('递归走势候选缺少连续的原始输入，不能补造子结构');
      const members = inputs.slice(segment.start, segment.end + 1);
      if (members[0].from.time !== segment.from.time || members[0].from.price !== segment.from.price
        || members.at(-1)!.to.time !== segment.to.time || members.at(-1)!.to.price !== segment.to.price)
        throw new Error('递归走势候选边界与原始输入不一致');
      if (![segment.confirmedAt, segment.from.price, segment.to.price].every(Number.isFinite)
        || segment.direction !== Math.sign(segment.to.price - segment.from.price)
        || members.length % 2 !== 1
        || Math.sign(members[0].to.price - members[0].from.price) !== segment.direction
        || Math.sign(members.at(-1)!.to.price - members.at(-1)!.from.price) !== segment.direction
        || members.some(member => member.confirmedAt > segment.confirmedAt)
        || !segment.tentative && members.some(member => member.tentative))
        throw new Error('递归走势候选的方向或确认依赖与输入不一致');
      const children: ChanMovementGeometry['children'] = members.map((member, index) => {
        const child = lower?.[segment.start + index];
        if (level > 1 && (!child || child.segment !== member)) throw new Error('递归走势候选子层索引不一致');
        return { from: { ...member.from }, to: { ...member.to }, observedAt: member.confirmedAt,
          ...(member.range ? { range: structuredClone(member.range) } : {}),
          tentative: member.tentative, segmentLevel: level,
          source: child ? 'movement-candidate' : 'segment',
          ...(child ? { classification: child.geometry.classification } : {}) };
      });
      // Recompute within this exact boundary. Global centers may start outside
      // the candidate, and later extensions must not fill its interior.
      const centers = chanCenters(members, level, undefined, -segment.direction as 1 | -1);
      const direction = segment.direction === 1 ? 'up' : 'down';
      const childrenClassified = children.every(child => child.source === 'segment' || child.classification !== 'unresolved');
      const expected = direction === 'up' ? 'above-separated' : 'below-separated';
      const centersAligned = centers.length < 2 ? null : centers.slice(1).every(center => center.detail.previous?.relation === expected);
      const expansionClusters = chanExpansionClusters(centers);
      let classification: ChanMovementGeometry['classification'] = 'unresolved';
      if (childrenClassified && centers.length === 1) classification = 'consolidation';
      else if (childrenClassified && centersAligned) classification = direction === 'up' ? 'uptrend' : 'downtrend';
      const unresolved = ['输入基底为线段，尚未验证各层完整次级别走势类型及走势终结；特征序列边界确认不等于走势类型完成。'];
      if (!centers.length) unresolved.push('边界内没有连续三个已确认输入的正宽中枢，不能补作盘整或趋势。');
      if (!childrenClassified) unresolved.push('至少一个子层候选尚不能分类，不能把它当作已完成次级别走势。');
      if (centersAligned === false) unresolved.push('内部多个中枢未全部同向且波动范围分离；需继续核验扩张、重组或反向结构，不强行归为趋势。');
      if (expansionClusters.length) unresolved.push(`内部存在${expansionClusters.length}组相邻中枢的扩张数值关系，按每一连接首次成立的观测记录分组；不能继续标为同层单向趋势，也不能用波动交集冒充高级别中枢核心。`);
      if (segment.tentative) unresolved.push('外层特征序列边界仍待确认，端点和内部分类均可能变化。');
      const observedAt = Math.max(segment.confirmedAt, ...children.map(child => child.observedAt), ...centers.map(center => center.confirmedAt));
      const geometry: ChanMovementGeometry = { rule: 'recursive-center-candidate-v1', level,
        classification, direction, centerDirection: direction === 'up' ? 'down' : 'up', completion: 'unverified',
        observedAt,
        boundary: { segmentLevel: level + 1, confirmation: segment.confirmation, observedAt: segment.confirmedAt }, children,
        centers: centers.map(center => ({ from: center.from, to: center.to, low: center.low, high: center.high,
          zLow: center.detail.zWaves.low, zHigh: center.detail.zWaves.high,
          inputStart: center.start, inputEnd: center.end, formedAt: center.formedAt, observedAt: center.confirmedAt,
          ...(center.detail.previous ? { relation: center.detail.previous.relation } : {}) })),
        decomposition: chanMovementParts(members, centers, observedAt, measureStrength),
        expansionClusters,
        checks: { fixedInputs: children.filter(child => !child.tentative).length,
          boundaryFixed: !segment.tentative, childrenClassified, centersAligned }, unresolved };
      return { segment, geometry };
    });
    result.push(candidates);
  }
  return result;
}
