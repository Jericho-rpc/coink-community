import type { ChartState } from '../../shared/chart';
import { drawingSourceNotices } from '../../shared/drawing-provenance';

export default function AiDrawingRules({ state }: { state: ChartState }) {
  const notices = [...new Set([...state.notices, ...drawingSourceNotices(state)])];
  if (!state.drawingMethod?.description && !notices.length) return null;
  return <details className="ai-evidence-details">
    <summary>绘图规则与提示</summary>
    {state.drawingMethod?.description && <p>{state.drawingMethod.description}</p>}
    {notices.map((notice, index) => <p key={index}>{notice}</p>)}
  </details>;
}
