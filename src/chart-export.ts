import { formatMarketTime, marketTimeZoneLabel } from '../shared/market-time';

/** Only public chart context belongs here; never pass a session or account. */
export type ChartExportContext = {
  symbol: string;
  interval: string;
  source?: string;
  isDemo?: boolean;
  capturedAt?: number;
  view: 'snapshot' | 'current' | 'stale';
  marketType?: string;
  exchangeSymbol?: string;
  paneIndex?: number;
};
type ExportLayout = { width: number; height: number; plotWidth: number; mainHeight: number };
type FrozenChartExport = {
  canvas: HTMLCanvasElement;
  overlays: string[];
  layout: ExportLayout;
  lines: string[];
  background: string;
  foreground: string;
};
const FONT = '"Segoe UI", "Microsoft YaHei", sans-serif';
const SVG_STYLE = [
  'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
  'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'paint-order', 'opacity',
  'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline',
  'display', 'visibility', 'vector-effect',
];

function frozenSvg(svg: SVGSVGElement, layout: ExportLayout): string | undefined {
  const style = getComputedStyle(svg);
  if (!svg.children.length || style.display === 'none' || style.visibility === 'hidden') return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  // Standalone SVG images cannot inherit the page's CSS or custom properties.
  const originals = [svg, ...svg.querySelectorAll('*')];
  const copies = [clone, ...clone.querySelectorAll('*')];
  originals.forEach((element, index) => {
    const computed = getComputedStyle(element);
    for (const property of SVG_STYLE) (copies[index] as SVGElement).style.setProperty(property, computed.getPropertyValue(property));
  });
  // Keep label text and geometry, but omit controls and invisible hit targets.
  clone.querySelectorAll('.mc-ai-density, .mc-ai-inspect-hit').forEach(element => element.remove());
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(layout.plotWidth));
  clone.setAttribute('height', String(layout.mainHeight));
  return new XMLSerializer().serializeToString(clone);
}

const recordedTime = (value: number | undefined) => value && Number.isFinite(value)
  ? `${formatMarketTime(value < 1e12 ? value : value / 1000, 'snapshot')} ${marketTimeZoneLabel}` : '未知';

/** Runs entirely before the first await: canvas, both SVGs, labels and metadata
 * are captured together even if prices/playback/pane selection change later. */
export function freezeChartExport(input: {
  canvas: HTMLCanvasElement;
  overlays: (SVGSVGElement | null)[];
  layout: ExportLayout;
  context?: ChartExportContext;
  details: string[];
  theme: 'light' | 'dark';
}): FrozenChartExport {
  const { context: info, layout } = input;
  if (!(layout.width > 0 && layout.height > 0 && input.canvas.width > 0 && input.canvas.height > 0)) throw new Error('Chart layout unavailable');
  const state = info?.view === 'snapshot' ? '已保存分析快照' : info?.view === 'stale' ? '上次行情快照（已过期）' : '当前行情采集快照';
  const dataKind = info?.isDemo === true ? '演示数据' : info?.isDemo === false ? '交易所行情' : '数据类型未知';
  return {
    canvas: input.canvas, layout: { ...layout },
    overlays: input.overlays.flatMap(svg => { const frozen = svg && frozenSvg(svg, layout); return frozen ? [frozen] : []; }),
    lines: [
      `Coink · ${info?.symbol || '币种未知'} · ${info?.interval || '周期未知'}${info?.paneIndex !== undefined ? ` · 图表 ${info.paneIndex + 1}（单窗）` : ''}`,
      `${dataKind} · ${state} · 来源 ${info?.source?.toUpperCase() || '未知'}${info?.marketType ? ` · ${info.marketType}` : ''}${info?.exchangeSymbol ? ` · ${info.exchangeSymbol}` : ''}`,
      `行情采集时间：${recordedTime(info?.capturedAt)}`,
      ...input.details.filter(Boolean),
      `图片导出时间：${recordedTime(Date.now() / 1000)} · 仅供研究`,
    ],
    background: input.theme === 'dark' ? '#131922' : '#ffffff',
    foreground: input.theme === 'dark' ? '#d5deeb' : '#334155',
  };
}

function wrapLine(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const character of text) {
    if (line && (character === '\n' || context.measureText(line + character).width > width)) { lines.push(line); line = ''; }
    if (character !== '\n') line += character;
  }
  if (line) lines.push(line);
  return lines;
}

export async function chartExportPng(snapshot: FrozenChartExport): Promise<Blob> {
  await document.fonts.ready;
  const { canvas, layout } = snapshot;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  for (const source of snapshot.overlays) {
    const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      context.drawImage(image, 0, 0, layout.plotWidth * canvas.width / layout.width, layout.mainHeight * canvas.height / layout.height);
    } finally { URL.revokeObjectURL(url); }
  }
  const output = document.createElement('canvas');
  // Preserve the original viewport and both pixel ratios; context goes outside
  // the plot so axes and annotations are neither rescaled nor covered.
  const ratio = canvas.width / layout.width;
  const width = Math.max(320, layout.width);
  output.width = Math.ceil(width * ratio);
  const measure = output.getContext('2d');
  if (!measure) throw new Error('Canvas unavailable');
  measure.font = `12px ${FONT}`;
  const rows = snapshot.lines.flatMap(line => wrapLine(measure, line, width - 32));
  const headerHeight = 24 + rows.length * 19;
  output.height = Math.ceil(headerHeight * ratio) + canvas.height;
  const result = output.getContext('2d')!;
  result.fillStyle = snapshot.background;
  result.fillRect(0, 0, output.width, output.height);
  result.save();
  result.scale(ratio, ratio);
  result.fillStyle = snapshot.foreground;
  result.font = `12px ${FONT}`;
  rows.forEach((line, index) => result.fillText(line, 16, 20 + index * 19));
  result.restore();
  result.drawImage(canvas, 0, Math.ceil(headerHeight * ratio));
  return new Promise((resolve, reject) => output.toBlob(value => value ? resolve(value) : reject(new Error('PNG encoding failed')), 'image/png'));
}
