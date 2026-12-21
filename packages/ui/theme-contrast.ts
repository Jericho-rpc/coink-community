// Text colours taken from a theme palette must stay readable on every surface that theme paints.
// The light and graphite palettes pick their buy, sell and warning hues for chart fills, which leaves
// them below 4.5:1 as small text, so the app-level text tokens are nudged just far enough to pass.
const hex = /^#[0-9a-f]{6}$/i;
const parse = (value: string) => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16));
const channel = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = (value: string) => { const [r, g, b] = parse(value); return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b); };

export function contrast(a: string, b: string) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const mix = (from: string, to: string, share: number) => {
  const a = parse(from), b = parse(to);
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * share).toString(16).padStart(2, '0')).join('');
};

export const textContrast = 4.5;

/** Returns `color` unchanged when it already reads on all surfaces, otherwise the nearest blend toward `toward` that does. */
export function readableOn(color: string, surfaces: string[], toward: '#000000' | '#ffffff', target = textContrast) {
  const solid = surfaces.filter(s => hex.test(s));
  if (!hex.test(color) || !solid.length) return color;
  const worst = (c: string) => Math.min(...solid.map(s => contrast(c, s)));
  if (worst(color) >= target) return color;
  for (let share = 0.04; share <= 1.0001; share += 0.04) {
    const next = mix(color, toward, share);
    if (worst(next) >= target) return next;
  }
  return toward;
}

/** Label colour for a filled control: the palette's own when it reads on the fill, otherwise near-black or white. */
export function onFill(label: string, fill: string, target = textContrast) {
  if (!hex.test(label) || !hex.test(fill) || contrast(label, fill) >= target) return label;
  return contrast('#0b0b14', fill) >= contrast('#ffffff', fill) ? '#0b0b14' : '#ffffff';
}
