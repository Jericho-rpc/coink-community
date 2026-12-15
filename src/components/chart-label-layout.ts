export type XY = { x: number; y: number };
export type DrawingLabel = { x: number; y: number; width: number; text: string; anchor: XY; fullText?: string; objectId?: string };
export type LabelBox = { left: number; right: number; top: number; bottom: number };
export const LABEL_FONT_SIZE = 12;
export const labelHitBox = (label: Pick<DrawingLabel, 'x' | 'y' | 'width'>): LabelBox => ({ left: label.x, right: label.x + label.width, top: label.y - 20, bottom: label.y + 12 });
export const labelTextBox = (label: Pick<DrawingLabel, 'x' | 'y' | 'width'>): LabelBox => ({ left: label.x, right: label.x + label.width, top: label.y - 14, bottom: label.y + 6 });
export const boxesOverlap = (a: LabelBox, b: LabelBox, gap = 0) => a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
export const approximateLabelWidth = (text: string) => [...text].reduce((sum, c) => sum + (c.codePointAt(0)! > 255 ? 12 : 7.4), 0);
export type CollapsedLabel = { id: string; objectId: string; text: string };

/** A single pane budget includes the actual inspect hit boxes, not only ink. */
export class ChartLabelBudget {
  readonly labels = new Map<string, DrawingLabel>();
  readonly collapsed = new Map<string, CollapsedLabel>();
  readonly markers: LabelBox[] = [];
  private area = 0;
  constructor(readonly width: number, readonly height: number, readonly measure = approximateLabelWidth, reserved: DrawingLabel[] = []) {
    for (const [i, label] of reserved.entries()) this.labels.set('reserved:' + i, label);
  }
  textWidth(text: string) { const measured = this.measure(text); return Math.max(32, Math.ceil((Number.isFinite(measured) && measured >= 0 ? measured : approximateLabelWidth(text)) + 10)); }
  collapse(id: string, objectId: string, text: string) { this.collapsed.set(id, { id, objectId, text }); }
  place(id: string, objectId: string, fullText: string, anchor: XY, positions: (width: number) => XY[], options: { compact?: boolean; suffix?: string } = {}) {
    let text = fullText, w = this.textWidth(text);
    const captionLimit = options.compact ? Math.min(this.width - 8, Math.max(80, Math.min(240, this.width * .55))) : this.width - 8;
    if (options.compact && w > captionLimit) {
      const suffix = options.suffix ?? '';
      const prefix = suffix && fullText.endsWith(suffix) ? fullText.slice(0, -suffix.length) : fullText;
      const chars = [...prefix];
      while (chars.length && this.textWidth(chars.join('') + '…' + suffix) > captionLimit) chars.pop();
      text = chars.join('') + '…' + suffix; w = this.textWidth(text);
    }
    const position = positions(w).find(p => {
      const hit = labelHitBox({ ...p, width: w }), ink = labelTextBox({ ...p, width: w });
      return hit.left >= 4 && hit.right <= this.width - 4 && hit.top >= 30 && hit.bottom <= this.height - 40
        && ![...this.labels.values()].some(other => boxesOverlap(hit, labelHitBox(other), 3))
        && !this.markers.some(marker => boxesOverlap(ink, marker, 2));
    });
    // Reserve the bottom 36px for one touch/keyboard detail entry. Bound text
    // coverage instead of shrinking the font or spreading captions over candles.
    const area = w * 32, maxArea = Math.max(0, this.width * (this.height - 70) * .24);
    if (!position || w > captionLimit || this.area + area > maxArea) { this.collapse(id, objectId, fullText); return undefined; }
    const label: DrawingLabel = { ...position, width: w, text, fullText, anchor, objectId };
    this.labels.set(id, label); this.area += area; return label;
  }
}
