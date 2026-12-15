/**
 * The Data window's worker: it reads the recorded files, several ahead, writes them as CSV into a ZIP, and hands the ZIP's pieces to the page,
 * which saves each before the next is made. It also makes the sample the window shows. The hour files are read under the data link, which the page
 * asks for with its pass; the pass itself never comes here.
 */
import { decodeHour, HOUR_MS } from '../browser/history-import.ts';
import { HEADERS, hourLines, levelsLines, readme, sampleStart, withNext, type Hour } from './csv.ts';
import { ZipTooLarge, ZipWriter } from './zip.ts';
import type { FromWorker, Job, SampleAsk, ToWorker } from './messages.ts';

const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(message: FromWorker, transfer?: Transferable[]): void };
const DAY_MS = 86_400_000;
/** CSV is handed on in pieces of about this many characters. */
const PIECE = 1 << 20;
/** The ZIP is handed to the page in pieces of about this many bytes. */
const BLOCK = 4 << 20;
/** Hours read ahead of the one being written. */
const AHEAD = 6;
const RETRIES = 4;

let asks = 0;
const waiting = new Map<number, (value: unknown) => void>();
const ask = (message: { t: 'link' } | { t: 'day'; url: string } | { t: 'write'; bytes: Uint8Array }): Promise<unknown> => new Promise(resolve => {
  const id = ++asks;
  waiting.set(id, resolve);
  if (message.t === 'write') scope.postMessage({ ...message, id }, [message.bytes.buffer as ArrayBuffer]); else scope.postMessage({ ...message, id });
});

class Refused extends Error {}
class Unreachable extends Error {}
const pause = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** What `once` reads, or null for a file that is not there (404). Read again while nobody answers; a refusal (403) is one more try. */
async function read<T>(once: () => Promise<{ status: number; value?: T }>): Promise<T | null> {
  let refused = false;
  for (let attempt = 0; ; attempt++) {
    const { status, value } = await once().catch((): { status: number; value?: T } => ({ status: 0 }));
    if (value !== undefined) return value;
    if (status === 404) return null;
    if (status === 403) { if (refused) throw new Refused(); refused = true; }
    if (attempt >= RETRIES) throw new Unreachable();
    await pause(refused && attempt === 0 ? 0 : Math.min(15_000, 1_000 * 2 ** attempt));
  }
}

/** The data link, asked for once; again after a file under it was refused (it ran out) or it did not come. */
let link: Promise<unknown> | null = null;
const readHour = async (file: string): Promise<Hour | null> => {
  const bytes = await read(async () => {
    const asked = link ??= ask({ t: 'link' }), base = await asked;
    if (typeof base === 'string' && base) {
      // The edge keeps a copy; this browser's own cache would only fill up.
      const answer = await fetch(base + file, { cache: 'no-store' });
      if (answer.ok) return { status: 200, value: await answer.arrayBuffer() };
      if (answer.status !== 403) return { status: answer.status };
    }
    if (link === asked) link = null;
    return { status: typeof base === 'string' ? 403 : 0 };
  });
  return bytes && decodeHour(bytes);
};
const readDay = (url: string): Promise<{ body: unknown } | null> => read(async () => {
  const answer = await ask({ t: 'day', url }) as { status: number; body: unknown } | null;
  return answer?.status === 200 ? { status: 200, value: { body: answer.body } } : { status: answer?.status ?? 0 };
});

const dayName = (t: number): string => new Date(t).toISOString().slice(0, 10);
async function writeLines(zip: ZipWriter, lines: Iterable<string>): Promise<void> {
  let text = '';
  for (const line of lines) { text += `${line}\n`; if (text.length >= PIECE) { await zip.write(text); text = ''; } }
  if (text) await zip.write(text);
}

/** Takes the ZIP's bytes and hands them on a block at a time. */
class Blocks {
  #block = new Uint8Array(BLOCK);
  #at = 0;
  async put(bytes: Uint8Array): Promise<void> {
    for (let from = 0; from < bytes.length;) {
      const n = Math.min(BLOCK - this.#at, bytes.length - from);
      this.#block.set(bytes.subarray(from, from + n), this.#at);
      this.#at += n; from += n;
      if (this.#at === BLOCK) await this.flush();
    }
  }
  async flush(): Promise<void> {
    if (!this.#at) return;
    const bytes = this.#block.subarray(0, this.#at);
    this.#block = new Uint8Array(BLOCK); this.#at = 0;
    await ask({ t: 'write', bytes: bytes.length === BLOCK ? bytes : bytes.slice() });
  }
}

async function download(job: Job): Promise<void> {
  const blocks = new Blocks(), zip = new ZipWriter(bytes => blocks.put(bytes));
  const missing: number[] = [], markets = job.markets && new Set(job.markets);
  const unit = job.edges ? DAY_MS : HOUR_MS, total = Math.round((job.to - job.from) / unit);
  let day = NaN, done = 0;
  // The hours on their way. The one after the hour being written is always among them (`withNext`).
  const hours = new Map<number, Promise<Hour | null>>();
  const hourAt = (t: number): Promise<Hour | null> => {
    let hour = hours.get(t);
    if (!hour) { hours.set(t, hour = t <= job.last ? readHour(job.file.replace('{}', String(t))) : Promise.resolve(null)); hour.catch(() => {}); }
    return hour;
  };
  for (let t = job.from; t < job.to; t += unit, done++) {
    if (Math.floor(t / DAY_MS) !== day) {
      day = Math.floor(t / DAY_MS);
      await zip.file(`${job.name}-${dayName(t)}.csv`);
      await zip.write(`${HEADERS[job.set].join(',')}\n`);
    }
    if (job.edges) {
      const answer = await readDay(job.file.replace('{}', dayName(t)));
      if (answer) await writeLines(zip, levelsLines(answer.body, job.edges)); else missing.push(t);
    } else {
      for (let ahead = t; ahead < job.to && ahead < t + AHEAD * unit; ahead += unit) void hourAt(ahead);
      const hour = await hourAt(t), next = await hourAt(t + unit);
      hours.delete(t);
      if (!hour) missing.push(t);
      else await writeLines(zip, hourLines(job.set, withNext(hour, next), { from: t, to: t + unit, markets }));
    }
    scope.postMessage({ t: 'progress', share: (done + 1) / total, bytes: zip.size });
  }
  await zip.file('README.txt');
  await zip.write(readme(job.set, job.coin, job.from, job.to, missing));
  await zip.finish();
  await blocks.flush();
  scope.postMessage({ t: 'done', missing: missing.length, bytes: zip.size });
}

/** The last sample's file, so another set or market of it needs no reading. */
let held: { url: string; hour: Hour | null; body: unknown } | null = null;

async function sample(a: SampleAsk): Promise<void> {
  if (held?.url !== a.url) {
    const answer = await fetch(a.url);
    if (!answer.ok) throw new Unreachable();
    held = a.edges ? { url: a.url, hour: null, body: await answer.json() } : { url: a.url, hour: decodeHour(await answer.arrayBuffer()), body: null };
  }
  const everything = { from: -Infinity, to: Infinity, markets: a.markets && new Set(a.markets) };
  const lines = held.hour ? [...hourLines(a.set, held.hour, everything)] : a.edges ? [...levelsLines(held.body, a.edges)] : [];
  const start = sampleStart(a.set, lines), head = HEADERS[a.set].join(',');
  let bytes = 0;
  for (const line of lines) bytes += line.length + 1;
  // How small the ZIP is, from a piece of it.
  const piece = lines.slice(start, start + 20_000).join('\n');
  let packed = 0;
  if (piece) packed = (await new Response(new Blob([piece]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()).byteLength;
  scope.postMessage({
    t: 'sample', id: a.id, rows: lines.slice(start, start + 6).map(l => l.split(',')), csv: `${[head, ...lines.slice(start, start + 1_000)].join('\n')}\n`,
    bytes, packed: piece ? Math.round(bytes * packed / piece.length) : 0,
  });
}

scope.onmessage = event => {
  const m = event.data;
  if (m.t === 'answer') { const resolve = waiting.get(m.id); waiting.delete(m.id); resolve?.(m.value); }
  else if (m.t === 'sample') sample(m).catch(() => scope.postMessage({ t: 'sample', id: m.id, rows: null, csv: '', bytes: 0, packed: 0 }));
  else download(m).catch((error: unknown) => scope.postMessage({ t: 'failed', why: error instanceof Refused ? 'refused' : error instanceof ZipTooLarge ? 'large' : 'lost' }));
};
