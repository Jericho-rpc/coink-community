import { openMenu, type MenuItem } from '../menu.ts';
import { setTip } from '../tip.ts';
import { t } from '../i18n.ts';

/** A line as the Lines menu lists it: its key, its name and its colour. */
export interface MenuLine { key: string; label: string; color: string }

/** What the Lines button needs of its pane. */
export interface LineMenuHost {
  /** The pane's lines now, in its order. */
  lines(): readonly MenuLine[];
  /** The keys hidden among them now (line-isolate.ts `hiddenAmong`), from the store: read right after a switch, before the pane draws again. */
  hidden(): ReadonlySet<string>;
  /** A line shown or hidden; a press on the last line drawn changes nothing. */
  toggle(key: string): void;
  showAll(): void;
  /** The line a pointer or the keys are on in the menu, brought forward on the plot; null when it leaves. */
  preview(key: string | null): void;
}

/**
 * The header's Lines button (line-isolate.ts): a checklist of the pane's lines, each with a switch and its colour, Show all first; it stays open
 * while lines are switched, and a row under the pointer brings its line forward. The button says how many are drawn while some are hidden
 * ("Lines 3/5"), so a line hidden with the table off is never lost.
 */
export class LineMenu {
  readonly button = document.createElement('button');
  #open: { close(): void; check(id: string, on: boolean): void } | null = null;
  #text = '';

  constructor(private readonly host: LineMenuHost) {
    const b = this.button;
    b.type = 'button'; b.className = 'line-menu';
    setTip(b, t('Show or hide each line; the scale fits the lines shown. Pointing at a line\'s row in the table or here brings it forward.'));
    this.sync('');
    b.onclick = () => { if (this.#open) { this.#open.close(); return; } this.#show(); };
  }

  /** The button's words: "Lines", or "Lines 3/5" while some are hidden (written only on a change: the pane draws every frame). */
  sync(count: string): void {
    const text = count ? `${t('Lines')} ${count}` : t('Lines');
    if (text !== this.#text) { this.#text = text; this.button.textContent = text; this.button.classList.toggle('on', count !== ''); }
  }

  #show(): void {
    const lines = this.host.lines(), hidden = this.host.hidden();
    const items: MenuItem[] = [
      { id: '\u0001all', label: t('Show all') },
      ...lines.map(line => ({ id: line.key, label: line.label, swatch: [line.color], checked: !hidden.has(line.key) })),
    ];
    this.#open = openMenu(this.button, items, '', {
      onPreview: id => this.host.preview(id === null || id === '\u0001all' ? null : id),
      onSelect: id => {
        if (id === '\u0001all') this.host.showAll(); else this.host.toggle(id);
        const now = this.host.hidden();
        for (const line of lines) this.#open?.check(line.key, !now.has(line.key));
      },
    }, 'right', { title: t('Lines'), stays: true, keepPanel: true });
    const open = this.#open;
    // The menu forgets itself once closed (another press, Escape, a press elsewhere), so the next press opens it again.
    const observer = new MutationObserver(() => { if (!this.button.classList.contains('open')) { if (this.#open === open) this.#open = null; this.host.preview(null); observer.disconnect(); } });
    observer.observe(this.button, { attributes: true, attributeFilter: ['class'] });
  }
}
