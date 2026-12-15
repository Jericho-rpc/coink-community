import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { togglePanel, type Panel } from '../ui.ts';
import type { LocalServer } from '../served.ts';
import { buildRunLocal } from './panel.ts';

/**
 * The status bar's Run locally button (Karl, 2026-12-04), the first of its buttons on a computer: the top bar is full on smaller screens, and
 * the status bar's right end is where the page's own settings already are. A drawn terminal and its word, or the terminal alone where the bar
 * is short: status-leads.ts decides for it and the Connect AI button beside it. Its panel is panel.ts.
 */
export class RunLocalButton {
  readonly root: HTMLButtonElement;
  #panel: Panel | null = null;

  /**
   * `served` says what the page knows about its server (whether a local server serves this page: the update form), asked again where the
   * start's question went unanswered; `openBackup` opens the Back up and restore panel by an anchor.
   */
  constructor(private served: () => Promise<LocalServer>, private openBackup: (anchor: HTMLElement) => void) {
    this.root = el('button', { type: 'button', class: 'run-local-btn', ariaLabel: t('Run locally'), tip: t('Set up or update the Bitcoin recorder on your computer.'), onclick: () => { void this.toggle(); } },
      el('span', { class: 'run-local-word', textContent: t('Run locally') }));
    this.root.setAttribute('aria-haspopup', 'dialog');
    this.root.setAttribute('aria-expanded', 'false');
  }

  async toggle(): Promise<void> {
    const { local } = await this.served();
    this.#panel = togglePanel(this.root, {
      title: local ? t('Your local copy') : t('Run locally'), width: 440, align: 'right',
      onClose: () => { this.#panel = null; this.root.setAttribute('aria-expanded', 'false'); },
    }, (_tools, body) => buildRunLocal(body, { local, openBackup: this.openBackup, reposition: () => this.#panel?.reposition() }));
    this.root.setAttribute('aria-expanded', String(this.#panel !== null));
  }

  /** Open its panel (from the Connect AI panel, in that one's place); open already, it stays. */
  async open(): Promise<void> { if (!this.#panel) await this.toggle(); }
}
