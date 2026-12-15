import type { ChartStructure } from './chart';

/** Scanners emit adjacent complete patterns: two shape/edge objects, or a
 * flag's three pole/upper/lower objects. Keep them whole within the UI budget. */
export function patternGroups(structures: ChartStructure[]) {
  const groups: ChartStructure[][] = [];
  for (let i = 0; i < structures.length;) {
    const family = structures[i].envelopePattern ? 'envelopePattern' : structures[i].flag ? 'flag' : structures[i].roundingTop ? 'roundingTop' : structures[i].roundingBottom ? 'roundingBottom' : structures[i].invertedCupHandle ? 'invertedCupHandle' : structures[i].cupHandle ? 'cupHandle' : structures[i].rectanglePattern ? 'rectanglePattern' : undefined;
    if (family) {
      const patternId = structures[i][family]!.patternId;
      const group: ChartStructure[] = [];
      while (structures[i]?.[family]?.patternId === patternId) group.push(structures[i++]);
      groups.push(group);
    } else { groups.push(structures.slice(i, i + 2)); i += 2; }
  }
  return groups;
}

export function recentPatternStructures(structures: ChartStructure[], limit: number) {
  const selected: ChartStructure[][] = [];
  let remaining = limit;
  for (const group of patternGroups(structures).reverse()) {
    if (group.length > remaining) continue;
    selected.unshift(group); remaining -= group.length;
  }
  return selected.flat();
}
