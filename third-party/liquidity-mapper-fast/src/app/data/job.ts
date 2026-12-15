/**
 * The download under way, the page's side: it answers its worker (the link to read by, the levels' days, the pieces of the ZIP) and saves the pieces as they come, into the
 * file chosen where the browser lets a page write one, else held and saved at the end. It goes on while the Data window is closed; one at a time.
 */
import { el } from '../dom.ts';
import { downloadLink, levelsDay } from './access.ts';
import type { FailedWhy, FromWorker, Job, ToWorker } from './messages.ts';

export type JobState =
  | { at: 'idle' }
  | { at: 'running'; name: string; share: number; bytes: number }
  | { at: 'done'; name: string; bytes: number; /** The hours, or the days of a set read by the day, that were not recorded. */ missing: number; hourly: boolean }
  | { at: 'failed'; why: FailedWhy | 'disk' };

interface Saver { write(bytes: Uint8Array): Promise<void>; close(): Promise<void>; drop(): void }
interface FileStream { write(data: BufferSource): Promise<void>; close(): Promise<void>; abort(): Promise<void> }
type Picker = (o: { suggestedName: string; types: { accept: Record<string, string[]> }[] }) => Promise<{ createWritable(): Promise<FileStream> }>;
const picker = (): Picker | null => (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker?.bind(window) ?? null;
/** Whether a download is written to the disk as it comes; otherwise it is held in memory until its end, and is kept shorter. */
export const savesAsItGoes = (): boolean => picker() !== null;

export function saveFile(name: string, parts: BlobPart[], type: string): void {
  const url = URL.createObjectURL(new Blob(parts, { type })), link = el('a', { href: url, download: name });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Where the ZIP goes, asked for at the press (a browser shows its picker only then); null when the person turned it down. */
async function saverFor(name: string): Promise<Saver | null> {
  const pick = picker();
  if (!pick) {
    const parts: Uint8Array[] = [];
    return { write: async bytes => { parts.push(bytes); }, close: async () => saveFile(name, parts as BlobPart[], 'application/zip'), drop: () => { parts.length = 0; } };
  }
  try {
    const stream = await (await pick({ suggestedName: name, types: [{ accept: { 'application/zip': ['.zip'] } }] })).createWritable();
    return { write: bytes => stream.write(bytes as BufferSource), close: () => stream.close(), drop: () => { stream.abort().catch(() => {}); } };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}

class Downloads {
  #state: JobState = { at: 'idle' };
  #stop: (() => void) | null = null;
  #starting = false;
  /** Called on every change (the window's, while it is open). */
  onChange: () => void = () => {};
  get state(): JobState { return this.#state; }
  #set(state: JobState): void { this.#state = state; this.onChange(); }
  /** The last one's outcome let go of. */
  clear(): void { if (this.#state.at !== 'running') this.#state = { at: 'idle' }; }
  /** Nothing once the file is being closed. */
  cancel(): void { if (!this.#stop) return; this.#stop(); this.#set({ at: 'idle' }); }

  async start(job: Job): Promise<void> {
    if (this.#state.at === 'running' || this.#starting) return;
    const first = new Date(job.from).toISOString().slice(0, 10), last = new Date(job.to - 1).toISOString().slice(0, 10);
    const name = `${job.name}-${first}${last === first ? '' : `-to-${last}`}.zip`;
    this.#starting = true;
    let saver: Saver | null;
    try { saver = await saverFor(name); } catch { this.#set({ at: 'failed', why: 'disk' }); return; } finally { this.#starting = false; }
    if (!saver) return;
    const out = saver, worker = new Worker(new URL('./data.worker.ts', import.meta.url), { type: 'module' });
    const say = (message: ToWorker): void => worker.postMessage(message);
    const leaving = (event: BeforeUnloadEvent): void => event.preventDefault();
    let over = false;
    const end = (state: JobState | null, keep: boolean): void => {
      if (over) return;
      over = true; this.#stop = null; worker.terminate(); window.removeEventListener('beforeunload', leaving);
      if (!keep) out.drop();
      if (state) this.#set(state);
    };
    this.#stop = () => end(null, false);
    window.addEventListener('beforeunload', leaving);
    worker.onerror = () => end({ at: 'failed', why: 'lost' }, false);
    worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const m = event.data;
      const answer = (id: number) => (value: unknown): void => { if (!over) say({ t: 'answer', id, value }); };
      if (m.t === 'link') void downloadLink(job.coin).then(answer(m.id));
      else if (m.t === 'day') void levelsDay(m.url).then(answer(m.id));
      else if (m.t === 'write') out.write(m.bytes).then(() => { if (!over) say({ t: 'answer', id: m.id, value: null }); }, () => end({ at: 'failed', why: 'disk' }, false));
      else if (m.t === 'progress') { if (!over) this.#set({ at: 'running', name, share: m.share, bytes: m.bytes }); }
      else if (m.t === 'failed') end({ at: 'failed', why: m.why }, false);
      else if (m.t === 'done') {
        if (over) return;
        // Past its last piece it can no longer be cancelled: the file is being closed.
        this.#stop = null;
        out.close().then(() => end({ at: 'done', name, bytes: m.bytes, missing: m.missing, hourly: job.edges === null }, true), () => end({ at: 'failed', why: 'disk' }, false));
      }
    };
    this.#set({ at: 'running', name, share: 0, bytes: 0 });
    say(job);
  }
}
export const downloads = new Downloads();
