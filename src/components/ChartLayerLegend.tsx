import type { ChartState } from '../../shared/chart';
import { drawingSemantics } from '../../shared/drawing-semantics';
import { formatPrice } from '../../shared/price-format';
import { manualDrawingLabel, type ManualDrawing } from './ManualDrawingControls';
import { useText } from '../language';
import './ChartLayerLegend.css';

const legendLabels: Readonly<Record<string, string>> = {
  'AI图层': 'AI layer', '计划价位': 'Plan level', '裸K规则形态': 'Price action pattern', '裸K依据未知': 'Unknown price action basis',
  '数学参考': 'Mathematical reference', '规则结构': 'Rule-based structure', '类别未记录': 'Category not recorded',
  '参考入场': 'Reference entry', '测算止损': 'Estimated stop', '假设测算': 'Hypothetical estimate', '未确认入场': 'Entry unconfirmed',
  '几何候选': 'Geometric candidate', '后续收盘跟随': 'Close follow-through', '已失效': 'Invalidated',
  '原形态依据未知': 'Original pattern basis unknown', '非市场确认': 'Market confirmation unavailable',
  '候选 / 待确认': 'Candidate / Awaiting confirmation', '规则已确认（记录当时）': 'Rule confirmed when recorded', '未记录确认状态': 'Confirmation status not recorded',
  '本快照': 'This snapshot', '沿用旧分析': 'From an earlier analysis', '原快照未知': 'Original snapshot unknown', '来源未记录': 'Source not recorded',
  '对象已隐藏': 'Drawing hidden', '显示已开启': 'Display enabled', 'AI标注全局关闭': 'All AI annotations hidden',
};

function englishLayerDescription(description: string) {
  return description.split(/ · |；/).map(part => {
    const target = part.match(/^测算目标(\d+)$/)?.[1];
    return target ? `Estimated target ${target}` : legendLabels[part] ?? part;
  }).join(' · ');
}

export default function ChartLayerLegend({ state, manual, aiEnabled, manualEnabled, open, onOpen, onInspect, onManual }: {
  state?: ChartState; manual: ManualDrawing[]; aiEnabled: boolean; manualEnabled: boolean; open: boolean;
  onOpen: (open: boolean) => void; onInspect: (id: string) => void; onManual: (id: string) => void;
}) {
  const t = useText();
  const objects = state?.objects ?? [];
  if (!objects.length && !manual.length) return null;
  return <details className="mc-layer-legend" open={open} onToggle={event => onOpen(event.currentTarget.open)}>
    <summary>{t('图层说明 · 手绘', 'Layers · Manual')} {manual.length} · AI {objects.length}{!aiEnabled && objects.length > 0 ? t(' · AI标注全局关闭', ' · AI annotations hidden') : ''}{!manualEnabled && manual.length > 0 ? t(' · 手绘全局关闭', ' · Manual drawings hidden') : ''}</summary>
    <div className="mc-layer-body">
      <p>{t('M 对应手绘，A 对应 AI 图层。编号对应当前图中的标签和下列对象；可选中查看。颜色和虚实线是样式，不能据此判断确认或失效。', 'M marks manual drawings and A marks AI annotations. The numbers match the chart labels. Select an item for details. Colors and line styles do not indicate confirmation or invalidation.')}</p>
      <ul aria-label={t('图表逐对象说明', 'Chart layer details')}>
        {manual.map((drawing, i) => <li key={drawing.id} data-layer-object={drawing.id}>
          <button type="button" onClick={() => onManual(drawing.id)} aria-label={`${t('查看手绘', 'View manual drawing')} M${i + 1} ${manualDrawingLabel(drawing, t)}${manualEnabled ? '' : t('，手绘全局关闭', ', manual drawings hidden')}`}>
            <strong>M{i + 1} · {manualDrawingLabel(drawing, t)}</strong>
            <span>{t('用户手绘 · 手绘参考 · 无市场确认判定', 'Manual drawing · Reference only · Market confirmation unavailable')} · {manualEnabled ? t('显示已开启', 'Display enabled') : t('手绘全局关闭', 'Manual drawings hidden')}</span>
            <small>{formatPrice(drawing.first.price)}{drawing.type !== 'horizontal' ? ' → ' + formatPrice(drawing.second.price) : ''}</small>
          </button>
        </li>)}
        {state && objects.map((drawing, i) => {
          const semantics = drawingSemantics(state, drawing, aiEnabled);
          const description = t(semantics.description, englishLayerDescription(semantics.description));
          return <li key={drawing.id} data-layer-object={drawing.id} data-layer-source={semantics.sourceStatus}>
            <button type="button" onClick={() => onInspect(drawing.id)} aria-label={`${t('查看', 'View')} A${i + 1} ${drawing.label || drawing.type}: ${description}`}>
              <strong>A{i + 1} · {drawing.label || drawing.type}</strong>
              <span>{description}</span>
              <small>{drawing.points.map(p => formatPrice(p.price)).join(' → ')}</small>
            </button>
          </li>;
        })}
      </ul>
      <p>{t('显示已开启仅表示对象和图层开关已开启；视口、动画和标签避让仍会影响实际绘制。沿用不等于失效；规则确认仅描述记录当时，裸K收盘跟随不确认反转或入场。', 'When display is enabled, the viewport, animation and label placement can still affect visibility. Earlier annotations can remain valid. Rule confirmation applies at the time of recording. Follow-through does not confirm a reversal or entry.')}</p>
    </div>
  </details>;
}
