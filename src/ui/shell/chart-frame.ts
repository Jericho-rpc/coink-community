import { useEffect, useState } from 'react';
import { TERMINAL_CHANNEL, type TerminalFrame } from '../../../shared/terminal-feed';

export const chartFrame = () => document.querySelector<HTMLIFrameElement>('.coink-order-flow-workspace > iframe');
export const chartButton = (selector: string) => chartFrame()?.contentDocument?.querySelector<HTMLElement>(selector);

/** The chart is its own build in a same-origin frame and has its own phone layout (coink-phone.ts). It turns on with this mark. */
function mark(on: boolean) {
  try {
    const page = chartFrame()?.contentDocument?.documentElement;
    if (page && page.hasAttribute('data-coink-shell') !== on) page.toggleAttribute('data-coink-shell', on);
    return page;
  } catch { return undefined; /* A private local recorder is another origin and keeps its own bars. */ }
}

/** Live market of the visible chart, and whether one of the chart's own sheets is open. */
export function useChart(on: boolean) {
  const [frame, setFrame] = useState<TerminalFrame>();
  const [covered, cover] = useState(false);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.data?.channel !== TERMINAL_CHANNEL || event.source !== chartFrame()?.contentWindow) return;
      if (event.data.action === 'leave') setFrame(undefined);
      if (event.data.action === 'frame' && Array.isArray(event.data.frame?.rows)) setFrame(event.data.frame);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, []);
  useEffect(() => {
    let page: HTMLElement | undefined, watch: MutationObserver | undefined;
    // The frame loads again for another market, so its page is looked for as long as this layout is on.
    const sync = () => {
      const now = mark(on);
      if (now === page) return;
      page = now; watch?.disconnect();
      const read = () => cover(!!page?.hasAttribute('data-coink-modal'));
      read();
      if (!page) return;
      watch = new MutationObserver(read);
      watch.observe(page, { attributes: true, attributeFilter: ['data-coink-modal'] });
    };
    sync();
    if (!on) return () => watch?.disconnect();
    const timer = window.setInterval(sync, 150);
    return () => { clearInterval(timer); watch?.disconnect(); };
  }, [on]);
  return { frame, covered };
}

/** Change over a day when the loaded candles reach that far, otherwise over the current candle. */
export function change(frame?: TerminalFrame) {
  const last = frame?.rows.at(-1);
  if (!frame || !last) return;
  const day = last[0] - 86400000;
  const from = frame.rows[0][0] <= day ? frame.rows.findLast(row => row[0] <= day)?.[4] : undefined;
  const base = from ?? last[1];
  return { price: last[4], percent: (last[4] / base - 1) * 100, span: from ? '24h' : frame.interval };
}
