import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { togglePanel, type Panel } from '../ui.ts';
import type { LocalServer } from '../served.ts';
import type { AiMember } from './member.ts';
import { buildConnectAi } from './panel.ts';

/**
 * The status bar's Connect AI button (Karl, 2026-12-04: "my vote goes for 'connect ai'"), right after Run locally: a drawn plug and its word,
 * or the plug alone where the bar is short (status-leads.ts decides for both buttons). Its panel is panel.ts.
 */
export class ConnectAiButton {
  readonly root: HTMLButtonElement;
  #panel: Panel | null = null;

  /** `served` says what the page knows about its server (asked again where the start's question went unanswered); `openRunLocal` opens that panel. */
  constructor(private served: () => Promise<LocalServer>, private openRunLocal: () => void, private member: AiMember) {
    this.root = el('button', { type: 'button', class: 'connect-ai-btn', ariaLabel: t('Connect AI'), tip: t('Let an AI app on your computer read the recorded data.'), onclick: () => { void this.toggle(); } },
      el('span', { class: 'connect-ai-word', textContent: t('Connect AI') }));
    this.root.setAttribute('aria-haspopup', 'dialog');
    this.root.setAttribute('aria-expanded', 'false');
  }

  async toggle(): Promise<void> {
    const served = await this.served();
    this.#panel = togglePanel(this.root, {
      title: t('Connect your AI'), width: 440, align: 'right',
      onClose: () => { this.#panel = null; this.root.setAttribute('aria-expanded', 'false'); },
    }, (_tools, body) => buildConnectAi(body, { served, member: this.member, openRunLocal: this.openRunLocal, reposition: () => this.#panel?.reposition() }));
    this.root.setAttribute('aria-expanded', String(this.#panel !== null));
  }
}
