import type { ChanMovementGeometry, ChanMovementPart } from './chart.ts';

export function chanMovementPartName(part: ChanMovementPart) {
  if (part.role === 'center') return `中枢${(part.centerIndex ?? 0) + 1}`;
  return { entry: '进入段', connector: '中枢间连接段', exit: '离开段', unclassified: '待分类区间' }[part.role];
}

/** Mark only actual component boundaries on the existing input path. */
export function chanMovementPointLabels(movement: ChanMovementGeometry) {
  const parts = movement.decomposition?.parts;
  if (!parts?.length) return undefined;
  const labels = Array<string>(movement.children.length + 1).fill('');
  for (const part of parts) {
    const name = part.role === 'entry' ? '进入' : part.role === 'exit' ? '离开'
      : part.role === 'connector' ? '连接' : chanMovementPartName(part);
    labels[part.inputStart] = `${name}起`;
    if (part.inputEnd === movement.children.length - 1) labels[part.inputEnd + 1] = `${name}止`;
  }
  return labels;
}
