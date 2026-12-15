/** Create an element with properties and children. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string; /** Tooltip text (shown by `tip.ts`; never the native `title`). */ tip?: string } = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { class: cls, tip, ...rest } = props;
  if (cls) node.className = cls;
  if (tip) node.dataset.tip = tip;
  Object.assign(node, rest);
  node.append(...children);
  return node;
}

/**
 * Show or hide an element only when that changes it. Chrome counts `hidden = true` on an element already hidden as a change of the attribute, and
 * under a `:has()` that asks about `[hidden]` (styles.css) one such write a frame restyled the page's main column (2026-12-04): call this from
 * anything that runs per frame or per data update.
 */
export const setHidden = (node: HTMLElement | null, hidden: boolean): void => { if (node && node.hidden !== hidden) node.hidden = hidden; };
