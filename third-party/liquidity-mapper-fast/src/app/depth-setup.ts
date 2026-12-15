/**
 * What one Depth pane reads and writes of its setup (depth-copies.ts): the first pane the page's own keys (`depthSource`, `depthBands`,
 * `liqBands`, and for its levels the page's one choice, `liqLevels`, which the liquidation column shares), a copy its own record in
 * `depthCopies`. The pane reads nothing of its setup but through here, so a copy never changes the first pane, the column or another copy.
 */
import type { Store } from './store.ts';
import type { DepthSettings, DepthSource } from './depth-settings.ts';
import { copyNumber, depthCopyId, type DepthCopy, type DepthPaneId } from './depth-copies.ts';
import { appLevels, type LevelsModel } from './levels-control.ts';
import { liqLevelsUrl, readLiqLevels, traderSplit, type LiqLevelSettings, type TraderSplit } from './liq-url.ts';
import { FREE_VIEW, chosenSplit, liveDepthView, plusOn, type LiqView } from './liq-view.ts';
import { plus } from './plus/pass.ts';

/** Resolve a saved or requested Depth pane source: `'liq'` falls back to `'book'` when the levels service is disabled. */
export const resolveDepthSource = (raw: DepthSource, levelsUrl: string = liqLevelsUrl()): DepthSource =>
  raw === 'liq' && levelsUrl !== '' ? 'liq' : 'book';

export interface DepthSetup {
  readonly id: DepthPaneId;
  /** The first Depth pane: its levels are the page's choice (the liquidation column's too), and the depth sound's switch is in its header. */
  readonly first: boolean;
  /** Its number in its name ("Depth 2"); null for the first. */
  readonly n: number | null;
  source(): DepthSource;
  /** Its bands for a source (each source keeps its own). */
  bands(source: DepthSource): DepthSettings;
  setSource(source: DepthSource): void;
  setBands(source: DepthSource, bands: DepthSettings): void;
  /** What its levels draw now: the choice as with no split (`depthView`), the free view without Plus. */
  view(): LiqView;
  /**
   * The page's split of traders under which it draws everyone's levels (the first pane's alone: a copy has no split), or null: the split as
   * chosen, which the comparison lock of the tiers draws as one group in the column but never changes here (the Depth pane is not locked).
   */
  allUnder(): TraderSplit | null;
  /** The choice its levels button opens: the page's, or the copy's own. */
  levels(): LevelsModel;
  /** Its setup as a copy's record (what a new copy of it starts with). */
  record(n: number): DepthCopy;
}

/** The first Depth pane's setup: the page's own keys. */
export function firstDepthSetup(store: Store): DepthSetup {
  const s = (): Store['state'] => store.state;
  return {
    id: 'depth', first: true, n: null,
    source: () => resolveDepthSource(s().depthSource),
    bands: source => source === 'liq' ? s().liqBands : s().depthBands,
    setSource: source => { store.set({ depthSource: resolveDepthSource(source) }); },
    setBands: (source, bands) => { store.set(source === 'liq' ? { liqBands: bands } : { depthBands: bands }); },
    view: () => liveDepthView(s().liqLevels),
    allUnder: () => { const split = chosenSplit(s().liqLevels)?.split ?? 'none'; return traderSplit(split) ? split : null; },
    levels: () => appLevels(store),
    record: n => {
      const v = liveDepthView(s().liqLevels);
      return { n, source: resolveDepthSource(s().depthSource), depthBands: s().depthBands, liqBands: s().liqBands, levels: { liq: v.liq, stops: v.stops, takes: v.takes, group: v.group } };
    },
  };
}

/**
 * A copy's setup: its record in `depthCopies`, found by its number each time (a copy's record is replaced, never changed in place). After the
 * copy was removed, the last record seen stands until the pane is taken off the page; nothing is written then.
 */
export function copyDepthSetup(store: Store, n: number): DepthSetup {
  let held: DepthCopy | null = null;
  const rec = (): DepthCopy => {
    const found = store.state.depthCopies.find(c => c.n === n);
    if (found) held = found;
    // Never without a record: a pane is made for a copy the store holds (main.ts).
    return held ?? { n, source: 'book', depthBands: store.state.depthBands, liqBands: store.state.liqBands, levels: { ...FREE_VIEW } };
  };
  const write = (patch: Partial<Omit<DepthCopy, 'n'>>): void => {
    if (!store.state.depthCopies.some(c => c.n === n)) return;
    store.set({ depthCopies: store.state.depthCopies.map(c => c.n === n ? { ...c, ...patch } : c) });
  };
  const levels: LevelsModel = {
    get: () => ({ ...rec().levels, split: 'none' }),
    // Read as the page's choice is (`readLiqLevels`): at least one kind on, a group of the page's; the split is not the copy's.
    set: (change: Partial<LiqLevelSettings>) => {
      const l = readLiqLevels({ ...rec().levels, ...pickLevels(change), split: 'none' });
      write({ levels: { liq: l.liq, stops: l.stops, takes: l.takes, group: l.group } });
    },
    subscribe: listener => {
      const offStore = store.subscribe((_state, changed) => { if (changed.has('depthCopies')) listener(); }), offPlus = plus().subscribe(listener);
      let done = false;
      return () => { if (done) return; done = true; offStore(); offPlus(); };
    },
    member: () => plusOn(),
  };
  return {
    id: depthCopyId(n), first: false, n,
    source: () => resolveDepthSource(rec().source),
    bands: source => source === 'liq' ? rec().liqBands : rec().depthBands,
    setSource: source => { write({ source: resolveDepthSource(source) }); },
    setBands: (source, bands) => { write(source === 'liq' ? { liqBands: bands } : { depthBands: bands }); },
    view: () => plusOn() ? rec().levels : FREE_VIEW,
    allUnder: () => null,
    levels: () => levels,
    record: m => ({ ...rec(), source: resolveDepthSource(rec().source), n: m }),
  };
}

/** The kinds and the group of a change to the levels choice (a copy has no column, no switch for the levels and no split of its own). */
function pickLevels(change: Partial<LiqLevelSettings>): Partial<Pick<LiqLevelSettings, 'liq' | 'stops' | 'takes' | 'group'>> {
  const out: Partial<Pick<LiqLevelSettings, 'liq' | 'stops' | 'takes' | 'group'>> = {};
  if (change.liq !== undefined) out.liq = change.liq;
  if (change.stops !== undefined) out.stops = change.stops;
  if (change.takes !== undefined) out.takes = change.takes;
  if (change.group !== undefined) out.group = change.group;
  return out;
}

/** The setup of the Depth pane `id`: the first pane's, or a copy's. */
export function depthSetupOf(store: Store, id: DepthPaneId): DepthSetup {
  const n = copyNumber(id);
  return n === null ? firstDepthSetup(store) : copyDepthSetup(store, n);
}
