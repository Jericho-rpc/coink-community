import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { decodeHour, HOUR_MS } from '../../app/browser/history-import.ts';
import { ABOUT, HEADERS, SETS, hourLines, isHourly, levelsLines, withNext, type Hour, type SetId } from '../../app/data/csv.ts';
import { dayText, mostDays } from '../../app/data/days.ts';
import { readIndex } from '../../app/liq-rows.ts';
import { RECORDED_COINS } from '../../app/recorded-coins.ts';
import { AskError, choice, count, secondTime, timeOf, type Args } from './mcp-ask.mts';
import type { McpToolResult } from './mcp.mts';
import { MemberError, type Upstream } from './member-upstream.mts';

/**
 * The downloads of the $100 tier for an AI app: a set's recorded days as CSV on this computer, one gzipped file a day, in one folder
 * (`<folder>/<coin>/<set>/<day>.csv.gz`; nothing of the folder or a name comes from the app). A day already there is not read again. One
 * download at a time; it goes on after the call that started it, and `get_download` says how it stands. A file appears under its name only
 * once it is whole, and the download stops where less than `FREE_BYTES` is left on the disk.
 */
const DAY = 86_400_000;
export const FREE_BYTES = 5e9;
/** Hours read ahead of the one being written. */
const AHEAD = 4;
const RETRIES = 4;
/** A day's file written this long after the day ended holds all of it (a late trade stands in the next hour's file). */
const SETTLED_MS = 3 * 3_600_000;
/** BTC's sets that began later than the others. */
const BEGAN: Partial<Record<SetId, number>> = { trades: Date.UTC(2026, 10, 2), footprint: Date.UTC(2026, 10, 3) };
const PIECE = 1 << 18;

interface Job {
  set: SetId; coin: string; days: number[]; folder: string;
  state: 'running' | 'done' | 'failed' | 'cancelled'; why: MemberError | null; done: number; reused: number; bytes: number; missing: string[];
  stop: AbortController; cancelled: boolean; ended: Promise<void>;
}

export interface DownloadOptions { root: string; free?: (folder: string) => number; pause?: (ms: number) => Promise<void> }
const freeOn = (folder: string): number => { const s = fs.statfsSync(folder); return s.bavail * s.bsize; };
const sleep = (ms: number): Promise<void> => new Promise(resolve => { setTimeout(resolve, ms); });

export class Downloads {
  #job: Job | null = null;
  /** Ends the download being started, before there is a job. */
  #starting: AbortController | null = null;
  readonly #free: (folder: string) => number;
  readonly #pause: (ms: number) => Promise<void>;
  constructor(private readonly up: Upstream, private readonly options: DownloadOptions) { this.#free = options.free ?? freeOn; this.#pause = options.pause ?? sleep; }

  // ---- The three questions ----------------------------------------------------------------------------------------------------------------

  async start(args: Args): Promise<McpToolResult> {
    if (this.#starting || this.#job?.state === 'running') throw new AskError('a download is running; get_download says how it stands, cancel_download ends it');
    const stop = this.#starting = new AbortController();
    try { return await this.#start(args, stop); } finally { this.#starting = null; }
  }
  async #start(args: Args, stop: AbortController): Promise<McpToolResult> {
    const set = choice(args.set, 'set', SETS, 'flow'), coin = choice(typeof args.coin === 'string' ? args.coin.toUpperCase() : args.coin, 'coin', RECORDED_COINS, 'BTC');
    if (coin !== 'BTC' && (set === 'book' || set === 'levels')) throw new AskError(`${set} is recorded for BTC only`);
    const now = this.up.now(), yesterday = Math.floor(now / DAY) * DAY - DAY;
    const list = await this.up.hours(coin, stop.signal);
    if (!list?.hours.length) throw new AskError(`nothing is recorded for ${coin}`);
    // The last day that is all there.
    let first = list.hours[0]!, last = Math.min(yesterday, Math.floor((list.hours[list.hours.length - 1]! + HOUR_MS) / DAY) * DAY - DAY);
    if (!isHourly(set)) {
      const index = readIndex(await this.up.levels('btc/liquidation-history.json', 600_000));
      if (index?.first == null) throw new MemberError('unreachable', 'the levels cannot be read now; try again in a minute');
      first = index.first; last = yesterday;
    }
    first = Math.floor(Math.max(first, coin === 'BTC' ? BEGAN[set] ?? 0 : 0) / DAY) * DAY;
    const day = (v: unknown, name: string, fallback: number): number => { const t = timeOf(v, name); return t === null ? fallback : Math.floor(t / DAY) * DAY; };
    const to = Math.min(last, day(args.to, 'to', last)), from = Math.max(first, day(args.from, 'from', to));
    if (from > to) throw new AskError(last < first ? `no whole day of ${coin} ${set} is held yet` : `${coin} ${set} is held from ${dayText(first)} to ${dayText(last)}; from must not be after to`);
    const most = mostDays(set, true), n = Math.round((to - from) / DAY) + 1;
    if (n > most) throw new AskError(`at most ${most} days of ${set} in one download (${n} were asked for); start the next when this one is done`);
    if (stop.signal.aborted || !this.up.member) throw new MemberError('stopped', 'stopped before it began');
    const folder = path.join(this.options.root, coin, set);
    fs.mkdirSync(folder, { recursive: true });
    this.#room(folder);
    const job: Job = { set, coin, days: Array.from({ length: n }, (_, i) => from + i * DAY), folder, state: 'running', why: null, done: 0, reused: 0, bytes: 0, missing: [], stop, cancelled: false, ended: Promise.resolve() };
    this.#job = job;
    job.ended = this.#run(job, list).then(
      () => { job.state = 'done'; },
      (error: unknown) => {
        job.state = job.cancelled ? 'cancelled' : 'failed';
        job.why = error instanceof MemberError ? error : (error as { code?: unknown } | null)?.code === 'ENOSPC' ? new MemberError('disk_full', 'this computer\'s disk is full') : new MemberError('failed', 'a file could not be written');
        // The hours being read ahead end too.
        job.stop.abort();
      },
    );
    // A download of days already here is done by now.
    await Promise.race([job.ended, this.#pause(300)]);
    return this.#say(job);
  }

  async status(args: Args): Promise<McpToolResult> {
    const job = this.#job, wait = count(args.wait_seconds, 'wait_seconds', 0, 25, 0);
    if (!job) return { text: JSON.stringify({ state: 'none', folder: this.options.root, here: this.#here(), note: 'no download has been started since the recorder itself started' }) };
    if (job.state === 'running' && wait > 0) await Promise.race([job.ended, sleep(wait * 1000)]);
    return this.#say(job);
  }

  async cancel(): Promise<McpToolResult> {
    if (this.#starting) { this.stop(); return { text: JSON.stringify({ state: 'cancelled' }) }; }
    const job = this.#job;
    if (job?.state !== 'running') return { text: JSON.stringify({ state: job?.state ?? 'none', note: 'no download is running' }) };
    this.stop();
    await job.ended;
    return this.#say(job);
  }

  /** What is in the folder: for each coin and set, how many days and which. */
  #here(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const coin of RECORDED_COINS) for (const set of SETS) {
      let files: string[];
      try { files = fs.readdirSync(path.join(this.options.root, coin, set)).filter(f => f.endsWith('.csv.gz')).sort(); } catch { continue; }
      if (files.length) out[`${coin} ${set}`] = `${files.length} days, ${files[0]!.slice(0, 10)} to ${files[files.length - 1]!.slice(0, 10)}`;
    }
    return out;
  }

  #say(job: Job): McpToolResult {
    const files = job.days.slice(0, job.done).map(d => `${dayText(d)}.csv.gz`), failed = job.state === 'failed';
    return { ...(failed ? { isError: true } : {}), text: JSON.stringify({
      state: job.state, ...(failed && job.why ? { status: job.why.status, error: job.why.message } : {}), coin: job.coin, set: job.set, from: dayText(job.days[0]!), to: dayText(job.days[job.days.length - 1]!),
      days: job.days.length, daysDone: job.done, ...(job.reused ? { alreadyHere: job.reused } : {}), bytesWritten: job.bytes, folder: job.folder,
      files: files.length <= 8 ? files : [files[0], '…', files[files.length - 1]],
      format: 'gzipped CSV, UTF-8, the first line names the columns, every time is UTC', columns: HEADERS[job.set], about: ABOUT[job.set],
      ...(job.missing.length ? { notRecorded: job.missing.slice(0, 24), ...(job.missing.length > 24 ? { notRecordedInAll: job.missing.length } : {}) } : {}),
      ...(job.state === 'running' ? { next: 'call get_download with wait_seconds 20 until state is done' } : job.done ? { read: `Python: pandas.concat(map(pandas.read_csv, sorted(glob.glob(r"${path.join(job.folder, '*.csv.gz')}"))))` } : {}),
      credit: 'Data: liquiditymapper.com',
    }) };
  }

  // ---- The work -----------------------------------------------------------------------------------------------------------------------------

  #room(folder: string): void { if (this.#free(folder) < FREE_BYTES) throw new MemberError('disk_full', 'less than 5 GB is free on this computer\'s disk'); }

  /** Another program (a virus scanner, the app reading yesterday's file) can hold a file for a moment. */
  async #rename(from: string, to: string): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try { fs.renameSync(from, to); return; } catch (error) {
        if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(String((error as { code?: unknown } | null)?.code))) throw error;
        await this.#pause(200 * 2 ** attempt);
      }
    }
  }

  async #run(job: Job, list: { hours: number[]; link: string }): Promise<void> {
    const signal = job.stop.signal, stopped = (): void => { if (signal.aborted) throw new MemberError('stopped', 'stopped'); };
    const edges = isHourly(job.set) ? null : readIndex(await this.up.levels('btc/liquidation-history.json', 600_000))?.edges ?? [];
    let link = list.link;
    const there = new Set(list.hours);
    const ended = new Promise<never>((_, reject) => { signal.addEventListener('abort', () => { reject(new MemberError('stopped', 'stopped')); }, { once: true }); });
    ended.catch(() => {});
    /** Waits before another try, where one may help. */
    const again = async (error: unknown, attempt: number): Promise<void> => {
      if (!(error instanceof MemberError) || error.status !== 'unreachable' || attempt >= RETRIES) throw error;
      await Promise.race([this.#pause(1_000 * 2 ** attempt), ended]);
    };
    const readHour = async (t: number): Promise<Hour | null> => {
      for (let attempt = 0, refused = false; ; attempt++) {
        stopped();
        try {
          const bytes = await this.up.linked(`${link}${job.coin.toLowerCase()}/${job.set}/${t}.bin`, signal);
          if (bytes !== 'refused') return bytes && decodeHour(bytes);
          // The link changed (it does every 12 hours): the next one, once for an hour of data.
          if (refused) throw new MemberError('inner_circle_required', 'the data server no longer hands out the files; the Plus button on the local page says how the membership stands');
          const next = await this.up.hours(job.coin, signal);
          if (next) link = next.link;
          refused = true;
        } catch (error) {
          await again(error, attempt);
        }
      }
    };
    const readLevels = async (day: number): Promise<unknown> => {
      for (let attempt = 0; ; attempt++) {
        stopped();
        try { return await Promise.race([this.up.levels(`btc/liquidation-history/${dayText(day)}.json`, 60_000), ended]); } catch (error) { await again(error, attempt); }
      }
    };
    // What a stopped recorder left half written.
    for (const f of fs.readdirSync(job.folder)) if (f.endsWith('.csv.gz.part')) fs.rmSync(path.join(job.folder, f), { force: true });
    fs.writeFileSync(path.join(job.folder, 'README.txt'), [`${job.coin}: ${job.set}. One file a UTC day, gzipped CSV.`, '', `Columns: ${HEADERS[job.set].join(', ')}`, ...ABOUT[job.set], '', 'Every time is UTC. Dollars are US dollars.', 'Data: liquiditymapper.com', ''].join('\n'));
    for (const day of job.days) {
      stopped();
      const file = path.join(job.folder, `${dayText(day)}.csv.gz`), held = fs.statSync(file, { throwIfNoEntry: false });
      if (held && held.mtimeMs >= day + DAY + SETTLED_MS) { job.done++; job.reused++; continue; }
      this.#room(job.folder);
      const part = `${file}.part`, gzip = createGzip({ level: 6 }), out = fs.createWriteStream(part), closed = once(out, 'close'), whole = pipeline(gzip, out);
      // Ends a wait for room in the stream: the download was stopped, or the file failed.
      const halt = new AbortController(), waits = AbortSignal.any([signal, halt.signal]);
      let broke: unknown = null;
      whole.catch((error: unknown) => { broke ??= error; halt.abort(); }); closed.catch(() => {});
      const write = async (text: string): Promise<void> => {
        stopped();
        if (broke || gzip.destroyed) throw broke ?? new Error('the file failed');
        if (!gzip.write(text)) await once(gzip, 'drain', { signal: waits }).catch((error: unknown) => { stopped(); throw broke ?? error; });
      };
      const lines = async (from: Iterable<string>): Promise<void> => { let text = ''; for (const line of from) { text += `${line}\n`; if (text.length >= PIECE) { await write(text); text = ''; } } if (text) await write(text); };
      const missing: string[] = [];
      try {
        await write(`${HEADERS[job.set].join(',')}\n`);
        if (edges) {
          const body = await readLevels(day);
          if (body === null) missing.push(dayText(day)); else await lines(levelsLines(body, edges));
        } else {
          const hours = new Map<number, Promise<Hour | null>>();
          const hourAt = (t: number): Promise<Hour | null> => { let hour = hours.get(t); if (!hour) { hours.set(t, hour = there.has(t) ? readHour(t) : Promise.resolve(null)); hour.catch(() => {}); } return hour; };
          for (let t = day; t < day + DAY; t += HOUR_MS) {
            this.#room(job.folder);
            for (let ahead = t; ahead <= day + DAY && ahead < t + AHEAD * HOUR_MS; ahead += HOUR_MS) void hourAt(ahead);
            const hour = await hourAt(t), next = await hourAt(t + HOUR_MS);
            hours.delete(t);
            if (hour) await lines(hourLines(job.set, withNext(hour, next), { from: t, to: t + HOUR_MS, markets: null })); else missing.push(secondTime(t));
          }
        }
        gzip.end();
        await whole;
        await closed;
        stopped();
        await this.#rename(part, file);
      } catch (error) {
        gzip.destroy(); out.destroy();
        await closed.catch(() => {});
        try { fs.rmSync(part, { force: true }); } catch { /* the next download's sweep takes it */ }
        throw error;
      }
      job.bytes += fs.statSync(file).size; job.missing.push(...missing); job.done++;
    }
  }

  /** The membership was taken back: a download under way ends. */
  stop(): void {
    this.#starting?.abort();
    if (this.#job?.state === 'running') { this.#job.cancelled = true; this.#job.stop.abort(); }
  }
}
