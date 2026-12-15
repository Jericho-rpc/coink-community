import { elliottDiagonalNames, elliottFlatNames, elliottTriangleNames, type ElliottSubdivisionGeometry } from './chart.ts';

export function elliottSubdivisionParentName(g: ElliottSubdivisionGeometry) {
  const direction = g.multipleZigzagPart?.parentDirection ?? g.parentDirection;
  const prefix = direction === 'up' ? '上行' : direction === 'down' ? '下行' : '';
  const name = g.multipleZigzagPart ? `${g.multipleZigzagPart.count === 2 ? '双重' : '三重'}锯齿`
    : g.parentKind === 'diagonal-outer' ? (g.diagonalVariant === 'expanding' ? '扩张' : g.diagonalVariant === 'contracting' ? '收敛' : '') + (g.diagonalRole ? elliottDiagonalNames[g.diagonalRole] : '对角线')
    : g.parentKind === 'triangle-outer' ? (g.triangleRunning ? '奔走' : '') + (g.triangleVariant ? elliottTriangleNames[g.triangleVariant] : '三角调整')
    : g.parentKind === 'flat-outer' ? g.flatVariant ? elliottFlatNames[g.flatVariant] : '平台'
    : g.parentKind === 'zigzag-outer' ? '锯齿调整'
    : g.parentKind === 'impulse-outer' ? g.truncatedFifth ? '截短第五浪推动' : '1–5' : g.parentKind === 'abc-outer' ? '接续ABC' : '波浪候选';
  return prefix + name;
}

export function elliottSubdivisionLabel(g: ElliottSubdivisionGeometry) {
  const wave = (g.multipleZigzagPart ? g.multipleZigzagPart.wave + '.' : '') + g.wave;
  return `${elliottSubdivisionParentName(g)} · ${wave}浪内部${g.expected}段候选`;
}
