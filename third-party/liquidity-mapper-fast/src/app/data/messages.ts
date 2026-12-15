import type { SetId } from './csv.ts';

/** A download: UTC days [from, to) of one set. `file` names a file with `{}` for its hour (ms), under the data link, or with `edges` (the levels' distances) the whole address of a day's. */
export interface Job { t: 'download'; set: SetId; coin: string; name: string; file: string; from: number; to: number; markets: readonly string[] | null; edges: readonly number[] | null; /** The newest hour there is a file of. */ last: number }
/** A sample of a set, from one public file. */
export interface SampleAsk { t: 'sample'; id: number; set: SetId; url: string; markets: readonly string[] | null; edges: readonly number[] | null }
export type ToWorker = Job | SampleAsk | { t: 'answer'; id: number; value: unknown };
/** `lost`: the server did not answer; `refused`: not to this pass; `large`: past what a ZIP holds. */
export type FailedWhy = 'lost' | 'refused' | 'large';
export interface SampleAnswer { t: 'sample'; id: number; /** Null: it could not be read. */ rows: string[][] | null; csv: string; /** The whole file's rows as CSV, and as a ZIP holds them. */ bytes: number; packed: number }
export type FromWorker = SampleAnswer | { t: 'link'; id: number } | { t: 'day'; id: number; url: string } | { t: 'write'; id: number; bytes: Uint8Array } | { t: 'progress'; share: number; bytes: number } | { t: 'done'; missing: number; bytes: number } | { t: 'failed'; why: FailedWhy };
