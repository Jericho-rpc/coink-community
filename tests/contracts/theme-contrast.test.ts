import assert from 'node:assert/strict';
import test from 'node:test';
import { contrast, onFill, readableOn, textContrast } from '../../packages/ui/theme-contrast.ts';
import { THEMES, isLightTheme, type Theme } from '../../third-party/order-flow-screener/lib/theme.ts';

const names = Object.keys(THEMES) as Theme[];
const surfaces = (name: Theme) => (['--bg-base', '--bg-surface', '--bg-panel', '--bg-panel-alt'] as const).map(k => THEMES[name][k]);

test('contrast follows the WCAG ratio', () => {
  assert.equal(contrast('#000000', '#ffffff').toFixed(2), '21.00');
  assert.equal(contrast('#777777', '#777777').toFixed(2), '1.00');
});

test('palette text colours stay readable on every surface of every theme', () => {
  for (const name of names) {
    const t = THEMES[name];
    const toward = isLightTheme(name) ? '#000000' : '#ffffff';
    for (const token of ['--text-secondary', '--warn', '--sell', '--buy'] as const) {
      const fixed = readableOn(t[token], surfaces(name), toward);
      for (const surface of surfaces(name)) {
        assert.ok(contrast(fixed, surface) >= textContrast, `${name} ${token} ${fixed} on ${surface}`);
      }
    }
  }
});

test('colours that already pass are left alone', () => {
  assert.equal(readableOn(THEMES.dark['--buy'], surfaces('dark'), '#ffffff'), THEMES.dark['--buy']);
  assert.equal(readableOn(THEMES.forest['--warn'], surfaces('forest'), '#ffffff'), THEMES.forest['--warn']);
});

test('a failing colour moves toward the given end and no further than needed', () => {
  const buy = THEMES.light['--buy'];
  const fixed = readableOn(buy, surfaces('light'), '#000000');
  assert.notEqual(fixed, buy);
  const worst = Math.min(...surfaces('light').map(s => contrast(fixed, s)));
  assert.ok(worst >= textContrast && worst < textContrast + 0.6, `worst ${worst}`);
});

test('control labels read on the fill in every theme', () => {
  for (const name of names) {
    const t = THEMES[name];
    assert.ok(contrast(onFill(t['--on-accent'], t['--accent']), t['--accent']) >= textContrast, name);
  }
});

test('values that are not plain hex colours pass through', () => {
  assert.equal(readableOn('rgba(0,0,0,0.5)', ['#ffffff'], '#000000'), 'rgba(0,0,0,0.5)');
  assert.equal(readableOn('#ff0000', [], '#000000'), '#ff0000');
});
