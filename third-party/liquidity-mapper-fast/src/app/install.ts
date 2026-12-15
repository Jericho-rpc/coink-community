import { el } from './dom.ts';
import { togglePanel } from './ui.ts';
import { t } from './i18n.ts';

/**
 * "Install": offers to install the page as an app (its own window, an icon on the desktop or dock) when the browser says it can.
 * Chrome and Edge announce that with `beforeinstallprompt`, an event fired once and often before this module has arrived, so a line in the
 * head of index.html catches it first and leaves it on `window.__lmfInstall`, where this module finds it when it loads. Browsers that never fire it
 * (Safari, Firefox) get no button; the guide says how to install from their menus. An iPhone or iPad has no prompt at all, so there the
 * button opens a short explanation of Share, then Add to Home Screen. Nothing here needs a service worker: the page is
 * installable as it is, and a worker that cached the build could serve a stale one.
 */
interface InstallEvent extends Event { prompt?: () => Promise<void>; userChoice?: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let pending: InstallEvent | null = null;
let prompting = false;
const listeners = new Set<() => void>();
const standalone = (): boolean => (typeof matchMedia === 'function' && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches)) || !!(typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone);

/** iOS and iPadOS, in any browser on them: all of them install a page through the Share menu, and none offers a prompt. */
const onIos = (): boolean => typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const manualInstall = (): boolean => onIos() && !standalone();

/**
 * Faceted-glass LED-meter download arrow (Fable + Karl, 2026-12-06): 6 crisp horizontal bars forming a download arrow & tray (also echoing a
 * miniature liquidity histogram) inside the classic 38 px toolbar button. Each bar has a diagonal glass facet split (`#install-facet`), and a
 * silky phosphor light pulse cascades top-to-bottom into the tray (4 cycles on load, re-triggering on hover, static for reduced motion).
 */
function ledArrowIcon(): HTMLElement | SVGSVGElement {
  if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') return el('span', { class: 'install-led' });
  const NS = 'http://www.w3.org/2000/svg';
  const node = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const svg = node('svg', { viewBox: '0 0 20 20', width: '20', height: '20', 'aria-hidden': 'true', class: 'install-led' });
  const defs = node('defs', {});
  const grad = node('linearGradient', { id: 'install-facet', x1: '0', y1: '0', x2: '1', y2: '1' });
  grad.append(
    node('stop', { offset: '0', 'stop-color': 'currentColor', 'stop-opacity': '1' }),
    node('stop', { offset: '0.5', 'stop-color': 'currentColor', 'stop-opacity': '1' }),
    node('stop', { offset: '0.5', 'stop-color': 'currentColor', 'stop-opacity': '0.74' }),
    node('stop', { offset: '1', 'stop-color': 'currentColor', 'stop-opacity': '0.74' }),
  );
  defs.append(grad);
  const group = node('g', { fill: 'url(#install-facet)' });
  const segs: readonly [number, number, number, number][] = [
    [8, 1.5, 4, 2], [8, 4.5, 4, 2], [3, 7.5, 14, 2], [5.5, 10.5, 9, 2], [8, 13.5, 4, 2], [3, 17, 14, 2],
  ];
  segs.forEach(([x, y, width, height], i) => {
    group.append(node('rect', { style: `--i:${i}`, x: String(x), y: String(y), width: String(width), height: String(height), rx: '0.4' }));
  });
  svg.append(defs, group);
  return svg;
}

if (typeof window !== 'undefined') {
  pending = (window as Window & { __lmfInstall?: InstallEvent }).__lmfInstall ?? null;
  delete (window as Window & { __lmfInstall?: InstallEvent }).__lmfInstall;
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); pending = event as InstallEvent; for (const listener of listeners) listener(); });
  window.addEventListener('appinstalled', () => { pending = null; prompting = false; for (const listener of listeners) listener(); });
}

export class InstallButton {
  readonly root: HTMLButtonElement;

  constructor(options: { compact?: boolean } = {}) {
    const tip = t('Install this page as an app: it opens in its own window, starts from your desktop or dock, and keeps the depth it has recorded. Free, nothing to sign up for.');
    if (options.compact) {
      this.root = el('button', {
        type: 'button', class: 'install-bar', ariaLabel: t('Install'), hidden: true, tip,
        onclick: () => { void this.#install(); },
      },
        ledArrowIcon(),
        el('span', { class: 'install-label', textContent: t('Install') }));
    } else {
      this.root = el('button', {
        type: 'button', class: 'install', textContent: t('Install'), hidden: true, tip,
        onclick: () => { void this.#install(); },
      });
    }
    // Native automated install only: on Chrome/Edge/Android only show once `beforeinstallprompt` is ready so tapping launches the OS install
    // prompt directly; on iOS/iPadOS (where WebKit has no install API) open the Add to Home Screen steps; always hidden once installed.
    const sync = (): void => {
      this.root.hidden = (pending === null && !manualInstall()) || standalone();
      this.root.disabled = prompting;
      if (prompting) this.root.dataset.busy = '1'; else delete this.root.dataset.busy;
    };
    listeners.add(sync); sync();
  }

  async #install(): Promise<void> {
    if (prompting) return;
    const event = pending;
    if (!event?.prompt) {
      if (manualInstall()) togglePanel(this.root, { title: t('Add to Home Screen'), width: 340, align: 'right' }, (_tools, body) => {
        body.append(
          el('p', { class: 'lead', textContent: t('On an iPhone or iPad the page is installed from the Share menu:') }),
          el('ol', { class: 'steps' },
            el('li', { textContent: t('Tap the Share button (the square with an arrow pointing up) in the browser\'s bar.') }),
            el('li', { textContent: t('Scroll the list and choose Add to Home Screen.') }),
            el('li', { textContent: t('Tap Add. It then opens full screen from its own icon, like an app.') })),
          el('p', { class: 'panel-note', textContent: t('Nothing is downloaded or signed up for: it is the same page.') }));
      });
      return;
    }
    // Keep the button visible (disabled + pulsing LED arrow) while Chrome prepares the native modal; hide once the prompt finishes.
    prompting = true;
    try {
      const shown = event.prompt();
      for (const listener of listeners) listener();
      await shown;
      await event.userChoice;
    } catch { /* dismissed or blocked: the browser offers the event again later */ } finally {
      if (pending === event) pending = null; // the browser allows one prompt per event
      prompting = false;
      for (const listener of listeners) listener();
    }
  }
}
