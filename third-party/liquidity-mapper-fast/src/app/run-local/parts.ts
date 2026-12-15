import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { copyText } from '../clipboard.ts';

/**
 * The pieces the Run locally and Connect AI panels share: a prompt or a command shown as English, copied by its own button (a tick for a
 * moment after), or selected for the person where the browser would not copy, and a section folded under its title.
 */

/** A button's check mark for a moment after it copied (drawn by its class: no words to translate, nothing that moves). */
export function confirm(target: HTMLElement): void {
  target.classList.add('done');
  window.setTimeout(() => target.classList.remove('done'), 1_400);
}

/** Select what a command says, for a browser that would not copy: the person copies it themselves. */
export function selectText(node: Node): void {
  const range = document.createRange(); range.selectNodeContents(node);
  const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
}

/** English text (a prompt, a command): read as English and left alone by a page translator, which would turn commands into other words. */
export function asEnglish<T extends HTMLElement>(node: T): T {
  node.lang = 'en'; node.setAttribute('translate', 'no');
  return node;
}

/** A command that may break after each slash, so the 440 px panel breaks an address between its parts, not inside a name. */
export function commandCode(command: string): HTMLElement {
  const code = asEnglish(el('code'));
  command.split(/(?<=\/)/).forEach((part, i) => { if (i > 0) code.append(el('wbr')); code.append(part); });
  return code;
}

/** The small button beside a command that copies it, or selects `code` and says how to copy where the browser would not. */
export function copyButton(text: string, code: Node, say: (text: string) => void): HTMLButtonElement {
  const copy = el('button', { type: 'button', class: 'rl-copy', ariaLabel: t('Copy'), tip: t('Copy') });
  copy.onclick = () => {
    void copyText(text).then(ok => {
      if (ok) { confirm(copy); say(''); return; }
      selectText(code); say(t('Text selected. Press Ctrl+C or ⌘C to copy.'));
    });
  };
  return copy;
}

/** Commands one to a line, each copied on its own: a block pasted whole runs on after a failed `cd` or build. */
export function commandList(commands: readonly string[], say: (text: string) => void): HTMLElement {
  return el('ol', { class: 'rl-commands' }, ...commands.map(command => {
    const code = commandCode(command);
    return el('li', {}, code, copyButton(command, code, say));
  }));
}

/** A section folded under its title; opened or closed, the panel is placed again (`reposition`: it grows up from a button at the foot). */
export function foldedSection(title: string, reposition: () => void, ...content: Node[]): HTMLDetailsElement {
  const details = el('details', { class: 'rl-more' }, el('summary', { textContent: title }), el('div', { class: 'rl-more-body' }, ...content));
  details.addEventListener('toggle', () => reposition());
  return details;
}
