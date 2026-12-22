/**
 * The Chart deck's "+PnL positions" (under the tiers only; the toolbar holds it where the page hands it over, `Toolbar.placePositions`): a
 * split button, its lamp lit while the layer is on, with a small New mark, and its key opening a panel whose first row is the switch, then
 * whose positions (+PnL, −PnL, Everyone) and the smallest one shown (the pane's header offers both) and how they stand. Below Plus's level the button wears the Plus
 * mark instead, and a press, the visitor's own, opens the Plus panel (`togglePlus`, the locks' opener); so does the panel's button. Nothing
 * here opens Plus by itself.
 */
import { el } from '../dom.ts';
import { coinkSurface } from '../coink-surface.ts';
import { t, language } from '../i18n.ts';
import { helpButton, openHelpAt } from '../help.ts';
import { groupName } from '../liq-view.ts';
import { heading, note, segmented, sizeRow, switchRow, togglePanel, type Panel } from '../ui.ts';
import { SIZE_MAX_USD } from '../sizes.ts';
import { MIN_SIZES, POSITIONS_GROUPS, type PositionsGroup } from './model.ts';
import { pressPositions } from './switch.ts';
import type { Positions } from './positions.ts';

/** What the layer is, in one sentence: the button's tooltip and the panel's switch. */
export const positionsTip = (): string => t('BTC positions on Hyperliquid, by opening time and average entry price.');
/** What the smallest size does, here and in the pane's header. */
export const minSizeTip = (): string => t('Shows only positions of this size and larger on the chart. The bars under it still count every position.');
/** The traders' choice, in the order the pane and the panel offer it. */
export const groupChoices = (): [PositionsGroup, string][] => POSITIONS_GROUPS.map(g => [g, groupName(g)]);

export interface PositionsToggle { readonly root: HTMLElement; sync(): void; destroy(): void }

/** The split button for `positions`; `status` says how the layer stands (a line for its panel), or null. */
export function createPositionsToggle(positions: Positions, status: () => string | null): PositionsToggle {
  const prefs = positions.prefs;
  const main = el('button', { type: 'button', class: 'led-btn pos-btn', tip: positionsTip() });
  const label = el('span', { textContent: t('+PnL positions') });
  const fresh = el('span', { class: 'plus-tag pos-new', textContent: t('New') });
  const lock = el('span', { class: 'plus-tag locked pos-lock', textContent: language()==='zh'?'需授权':'Locked', hidden: true });
  fresh.setAttribute('aria-hidden', 'true'); lock.setAttribute('aria-hidden', 'true');
  main.append(label, fresh, lock);
  const keyLabel = `${t('Settings')}: ${t('+PnL positions')}`;
  const key = el('button', { type: 'button', class: 'split-cfg', ariaLabel: keyLabel, tip: keyLabel });
  const root = el('span', { class: 'split pos-split' }, main, key);
  let panel: Panel | null = null;

  // A member's press switches the layer; below Plus's level it opens the Plus panel, from this button, on this click.
  main.onclick = () => {
    const press = pressPositions(positions.switchState, positions.absent === 'other-coin');
    if (press === 'plus') { key.click(); return; }
    if (press === 'say') { key.click(); return; }
    if (press === 'switch') prefs.set({ on: !prefs.value.on });
  };
  const build = (tools: HTMLElement, body: HTMLElement): void => {
    tools.append(helpButton('positions'));
    if (positions.switchState === 'locked') {
      body.append(note(positionsTip()),note(language()==='zh'?'当前数据源未授权。':'Data access required.'));
      return;
    }
    const said = status();
    // Another coin: that they are BTC's alone, and no switch for what this coin cannot show.
    if (positions.absent === 'other-coin') { if (said) body.append(note(said)); return; }
    const v = prefs.value;
    // The question the dots raise, answered by the help this panel's "?" opens; put away while that shows (positions.css).
    const why = el('button', { type: 'button', class: 'pos-why', textContent: t('Why are some dots away from the price?') });
    why.onclick = () => { openHelpAt(why, 'positions', 'why'); };
    body.append(
      switchRow(t('Show +PnL positions'), positionsTip(), v.on, on => { prefs.set({ on }); }),
      heading(t('Traders')),
      segmented(groupChoices(), v.group, group => { prefs.set({ group: group as PositionsGroup }); }),
      note(t('+PnL: traders in profit. −PnL: traders at a loss.')),
      sizeRow(t('Smallest position'), minSizeTip(), { sign: '≥', value: v.minUsd, presets: MIN_SIZES, min: 1, max: SIZE_MAX_USD, none: t('Any size') }, minUsd => { prefs.set({ minUsd }); }),
      why,
    );
    if (said) body.append(note(said));
  };
  key.onclick = () => { panel = togglePanel(key, { title: t('+PnL positions'), width: 380, align: 'left', onClose: () => { panel = null; } }, build); };

  const sync = (): void => {
    const state = positions.switchState, on = state === 'on', locked = state === 'locked';
    const lamp = on && positions.shown ? 'on' : 'off';
    if (main.dataset.state !== lamp) main.dataset.state = lamp;
    main.setAttribute('aria-pressed', String(lamp === 'on'));
    root.hidden = coinkSurface() && (locked || state === 'hidden');
    if (root.hidden) panel?.close();
    lock.hidden = !locked; fresh.hidden = locked;
    panel?.render(build);
  };
  const offPrefs = prefs.subscribe(sync);
  sync();
  return { root, sync, destroy: () => { offPrefs(); panel?.close(); } };
}
