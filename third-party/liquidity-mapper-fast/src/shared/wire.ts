/**
 * Shared binary framing for the v2 live stream and historical column endpoints.
 *
 * Layout: u32 LE header length, UTF-8 JSON header, zero padding to 8 bytes, then typed-array
 * payloads in header `parts` order. Part offsets are relative to the start of the payload section
 * and aligned to each element's byte width (8-byte padded by the encoder).
 *
 * Zero-copy contract: when the caller passes an `ArrayBuffer` (same-realm or cross-realm) or a
 * naturally aligned `ArrayBufferView` backed by an `ArrayBuffer`, decoded typed arrays view that
 * backing buffer directly. Callers must not mutate the input bytes while decoded views remain in
 * use. `SharedArrayBuffer` (raw or view-backed) is explicitly rejected with `TypeError` so payload
 * bytes cannot mutate concurrently during or after validation.
 *
 * Internal / unversioned wire protocol shared by `src/server/v2/` and `src/app/`.
 */
import type { ColumnSet, ColumnsFrame } from './columns.ts';
import { packLt } from './columns.ts';
import { usableEpoch, usableStep, type ValuedBook } from './levels.ts';
import { LT_FIELDS, LT_LENGTH } from './lt-sample.ts';
import type { LtWindows } from './lt-windows.ts';
import type { Column } from './recorder.ts';
import { checkTape, type TapeBatch } from './tape.ts';

export type { ColumnSet, ColumnsFrame };

export const WIRE_COLUMNS = 'columns';
export const WIRE_LEVELS = 'levels';
export const WIRE_TAPE = 'tape';
export const WIRE_LT = 'lt';

type PartKind = 'f64' | 'f32' | 'i32';
type TypedPart = Float64Array | Float32Array | Int32Array;
type Part = { kind: PartKind; data: TypedPart };
type BinaryInput = ArrayBuffer | ArrayBufferView;

export interface ColumnsRequestResult { step: number; instrumentId: string; columns: Column[] }
export interface SideArrays { lo: Float64Array; hi: Float64Array; usd: Float64Array }
/**
 * `touch`: a grouped book's top-group span, where its touch may be (`ValuedBook.touch`). `step`: the grid step the book's far levels were
 * merged on, so out to about 250 steps from its mid it keeps its USD per bin of that grid (`ValuedBook.step`); none from an older server,
 * for a grouped book, or for one nothing merged.
 */
export interface LiveBook { id: string; venue: string; timestamp: number; coarse: boolean; bids: SideArrays; asks: SideArrays; touch?: { lo: number; hi: number }; step?: number; epoch?: number }
export interface LevelsFrame { asOf: number; books: LiveBook[] }
/**
 * One part of the answer to a Liquidity Tracker question on the live socket (`{t:'lt', id}`), over [from, to) at `stepMs`: per market the
 * starts of its windows over [from, to) at `stepMs`, and LT_FIELDS numbers each of the half-life asked (NaN where the tracker does not cover
 * the window). `done`: the last.
 */
export interface LtFrame { id: number; from: number; to: number; stepMs: number; half: number; done: boolean; instruments: { id: string; times: Float64Array; values: Float32Array }[] }

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder('utf-8', { fatal: true });

const align8 = (n: number): number => Math.ceil(n / 8) * 8;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isNonNegInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
// Unspoofable cross-realm internal-slot check (ECMA-262 ArrayBuffer.prototype.byteLength throws TypeError for SharedArrayBuffer and non-ArrayBuffers).
const arrayBufferByteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
function isArrayBuffer(v: unknown): v is ArrayBuffer {
  try {
    arrayBufferByteLength.call(v);
    return true;
  } catch {
    return false;
  }
}

function encodeFrame(header: Record<string, unknown>, parts: Part[]): Uint8Array {
  let offset = 0;
  const layout = parts.map(part => {
    const at = offset;
    offset = align8(offset + part.data.byteLength);
    return { kind: part.kind, offset: at, length: part.data.length };
  });
  const json = ENCODER.encode(JSON.stringify({ ...header, parts: layout }));
  const headerEnd = align8(4 + json.byteLength);
  const out = new Uint8Array(headerEnd + offset);
  new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(0, json.byteLength, true);
  out.set(json, 4);
  for (let i = 0; i < parts.length; i++) {
    const data = parts[i]!.data;
    out.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), headerEnd + layout[i]!.offset);
  }
  return out;
}

/**
 * All instruments' columns in one frame: three typed arrays (bins, bid, ask) per instrument, concatenated across columns. The Liquidity
 * Tracker kept with the columns (`packLt`) follows after every instrument's three, its part's index in the instrument's `lt` field, so a
 * page that does not know it reads the frame as before.
 */
export function encodeColumns(results: ColumnsRequestResult[], from: number, to: number, stepMs: number, close = false): Uint8Array {
  const parts: Part[] = [], trackers: Float32Array[] = [];
  const instruments = results.map(({ instrumentId, step, columns }) => {
    let total = 0;
    for (const c of columns) total += c.bins.length;
    const bins = new Int32Array(total), bid = new Float32Array(total), ask = new Float32Array(total);
    let at = 0;
    for (const c of columns) { bins.set(c.bins, at); bid.set(c.bid, at); ask.set(c.ask, at); at += c.bins.length; }
    parts.push({ kind: 'i32', data: bins }, { kind: 'f32', data: bid }, { kind: 'f32', data: ask });
    const lt = packLt(columns), ltPart = lt ? 3 * results.length + trackers.length : undefined;
    if (lt) trackers.push(lt);
    // An answer for each window's close says the minute each is of (`Column.at`): a page tells it from an older server's averages by it.
    return { id: instrumentId, step, times: columns.map(c => c.t), counts: columns.map(c => c.bins.length), samples: columns.map(c => c.n), ...(ltPart !== undefined ? { lt: ltPart } : {}), ...(close ? { at: columns.map(c => c.at ?? c.t) } : {}) };
  });
  for (const lt of trackers) parts.push({ kind: 'f32', data: lt });
  return encodeFrame({ type: WIRE_COLUMNS, from, to, stepMs, instruments }, parts);
}

/** One part of the answer to a Liquidity Tracker question on the live socket (`{t:'lt', id}`). */
export function encodeLt(id: number, from: number, to: number, stepMs: number, half: number, done: boolean, results: { instrumentId: string; windows: LtWindows }[]): Uint8Array {
  const parts: Part[] = [];
  const instruments = results.map(({ instrumentId, windows }) => {
    parts.push({ kind: 'f64', data: Float64Array.from(windows.times) }, { kind: 'f32', data: windows.values });
    return { id: instrumentId, windows: windows.times.length };
  });
  return encodeFrame({ type: WIRE_LT, id, from, to, stepMs, half, done, instruments }, parts);
}

/** Every market order completed since the last batch (`shared/tape.ts`): the ids in the header, six columns as parts. */
export function encodeTape(batch: TapeBatch): Uint8Array {
  return encodeFrame(
    { type: WIRE_TAPE, seq: batch.seq, dropped: batch.dropped, ids: batch.ids },
    [
      { kind: 'i32', data: batch.inst },
      { kind: 'f64', data: batch.t },
      { kind: 'f64', data: batch.price },
      { kind: 'f32', data: batch.usd },
      { kind: 'f64', data: batch.lo },
      { kind: 'f64', data: batch.hi },
    ],
  );
}

/** Live valued books: per instrument bid/ask lo, hi, usd (6 float64 arrays). */
export function encodeLevels(books: ValuedBook[], asOf: number): Uint8Array {
  const parts: Part[] = [];
  const instruments = books.map(book => {
    for (const side of [book.bids, book.asks]) parts.push({ kind: 'f64', data: side.lo }, { kind: 'f64', data: side.hi }, { kind: 'f64', data: side.usd });
    // `touch`: a grouped book's top-group span (`ValuedBook.touch`), only where there is one; a page that does not know it ignores it.
    // `step`: the grid its far levels were merged on (`ValuedBook.step`), only where something merged and only a usable number (JSON would turn
    // NaN or Infinity into null); a page that does not know it ignores it, and an older server sends none. `epoch`: what the book covers
    // (`ValuedBook.epoch`), only where the book has one, so a page's walls and cues start again when more of it became visible.
    return { id: book.instrumentId, venue: book.venue, timestamp: book.timestamp, coarse: book.coarse, bids: book.bids.usd.length, asks: book.asks.usd.length, ...(book.touch ? { touch: [book.touch.lo, book.touch.hi] } : {}), ...(usableStep(book.step) ? { step: book.step } : {}), ...(usableEpoch(book.epoch) ? { epoch: book.epoch } : {}) };
  });
  return encodeFrame({ type: WIRE_LEVELS, asOf, instruments }, parts);
}

function asBytes(input: BinaryInput): { buffer: ArrayBuffer; byteOffset: number; byteLength: number } {
  if (ArrayBuffer.isView(input)) {
    const buf = input.buffer;
    if (!isArrayBuffer(buf)) throw new TypeError('SharedArrayBuffer views are not supported');
    return { buffer: buf, byteOffset: input.byteOffset, byteLength: input.byteLength };
  }
  if (isArrayBuffer(input)) {
    return { buffer: input, byteOffset: 0, byteLength: input.byteLength };
  }
  throw new TypeError('Expected a non-shared ArrayBuffer or ArrayBufferView');
}

function open(input: BinaryInput): { header: Record<string, unknown> & { type: string; parts: unknown[] }; part(index: number): TypedPart; finish(): void } {
  const { buffer, byteOffset, byteLength } = asBytes(input);
  const view = new DataView(buffer, byteOffset, byteLength);
  // Intentional: throws RangeError when byteLength < 4 (matches DataView contract tested by app-client.test.mts).
  const length = view.getUint32(0, true);
  if (length === 0 || 4 + length > byteLength) throw new Error('Malformed frame header length');
  const parsed: unknown = JSON.parse(DECODER.decode(new Uint8Array(buffer, byteOffset + 4, length)));
  if (!isRecord(parsed) || typeof parsed.type !== 'string') throw new Error('Malformed frame header');
  if (!Array.isArray(parsed.parts)) throw new Error('Frame has no part table');
  const base = align8(4 + length);
  if (base > byteLength) throw new Error('Malformed frame header padding');
  const parts = parsed.parts;
  const payloadBytes = byteLength - base;
  const claimed = new Set<number>();
  const ranges: [number, number][] = [];
  let maxEnd = 0;
  let totalClaimedBytes = 0;
  let unordered = false;
  return {
    header: parsed as Record<string, unknown> & { type: string; parts: unknown[] },
    part(index: number): TypedPart {
      if (!isNonNegInt(index) || index >= parts.length) throw new Error(`Frame part ${index} is missing`);
      if (claimed.has(index)) throw new Error(`Frame part ${index} is aliased`);
      claimed.add(index);
      const spec = parts[index];
      if (!isRecord(spec)) throw new Error(`Frame part ${index} is malformed`);
      const kind = spec.kind, offset = spec.offset, count = spec.length;
      if (kind !== 'f64' && kind !== 'f32' && kind !== 'i32') throw new Error(`Frame part ${index} has invalid kind`);
      const bytes = kind === 'f64' ? 8 : 4;
      if (!isNonNegInt(offset) || offset % bytes !== 0) throw new Error(`Frame part ${index} has invalid offset`);
      if (!isNonNegInt(count)) throw new Error(`Frame part ${index} has invalid length`);
      if (offset > payloadBytes || count > Math.floor((payloadBytes - offset) / bytes)) throw new Error('Frame part exceeds the buffer');
      const byteLen = count * bytes;
      if (byteLen > 0) {
        // Pigeonhole cap prevents repeated overlapping ranges from amplifying allocations on unaligned views.
        totalClaimedBytes += byteLen;
        if (totalClaimedBytes > payloadBytes) throw new Error(`Frame part ${index} overlaps another part`);
        const end = offset + byteLen;
        if (offset < maxEnd) unordered = true;
        else maxEnd = end;
        ranges.push([offset, end]);
      }
      const start = byteOffset + base + offset;
      // Zero-copy view whenever the caller's backing view is naturally aligned (always true for ArrayBuffer).
      if (start % bytes === 0) {
        return kind === 'f64' ? new Float64Array(buffer, start, count)
          : kind === 'f32' ? new Float32Array(buffer, start, count) : new Int32Array(buffer, start, count);
      }
      const copy = new Uint8Array(byteLen);
      copy.set(new Uint8Array(buffer, start, byteLen));
      return kind === 'f64' ? new Float64Array(copy.buffer)
        : kind === 'f32' ? new Float32Array(copy.buffer) : new Int32Array(copy.buffer);
    },
    finish(): void {
      if (!unordered) return;
      ranges.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < ranges.length; i++) {
        if (ranges[i]![0] < ranges[i - 1]![1]) throw new Error('Frame parts overlap');
      }
    },
  };
}

export function frameType(buffer: BinaryInput): string { return open(buffer).header.type; }

/** A trade-dust batch (`encodeTape`), checked with `shared/tape.ts` `checkTape`; null when malformed. */
export function decodeTape(buffer: BinaryInput): TapeBatch | null {
  const { header, part, finish } = open(buffer);
  if (header.type !== WIRE_TAPE) throw new Error(`Expected a tape frame, got ${header.type}`);
  const inst = part(0), t = part(1), price = part(2), usd = part(3), lo = part(4), hi = part(5);
  finish();
  return checkTape({ seq: header.seq, dropped: header.dropped, ids: header.ids, inst, t, price, usd, lo, hi });
}

/** Decode a Liquidity Tracker slice frame (`encodeLt`), checking part kinds, lengths, range bounds, and ascending starts. */
export function decodeLt(buffer: BinaryInput): LtFrame {
  const { header, part, finish } = open(buffer);
  if (header.type !== WIRE_LT) throw new Error(`Expected a tracker frame, got ${header.type}`);
  const raw = header.instruments;
  const { id, from, to, stepMs, half } = header;
  if (!isFiniteNum(id) || !isFiniteNum(from) || !isFiniteNum(to) || !isFiniteNum(stepMs) || !(stepMs > 0) || !isFiniteNum(half) || !Array.isArray(raw)) {
    throw new Error('Malformed tracker frame');
  }
  const instruments = raw.map((item, i) => {
    if (!isRecord(item) || typeof item.id !== 'string' || !isNonNegInt(item.windows)) throw new Error('Malformed tracker frame');
    const times = part(i * 2), values = part(i * 2 + 1);
    if (!(times instanceof Float64Array) || !(values instanceof Float32Array)) throw new Error('Malformed tracker frame');
    if (times.length !== item.windows || values.length !== times.length * LT_FIELDS) throw new Error('Malformed tracker frame');
    if (from > to && times.length > 0) throw new Error('Malformed tracker frame');
    for (let k = 0; k < times.length; k++) {
      const t = times[k]!;
      if (!Number.isFinite(t) || t < from || t >= to || (k > 0 && !(t > times[k - 1]!))) throw new Error('Malformed tracker frame');
    }
    return { id: item.id, times, values };
  });
  finish();
  return { id, from, to, stepMs, half, done: header.done === true, instruments };
}

/** Decode a recorded columns frame (`encodeColumns`), checking part kinds, disjointness, tracker section bounds, and ascending starts. */
export function decodeColumns(buffer: BinaryInput): ColumnsFrame {
  const { header, part, finish } = open(buffer);
  if (header.type !== WIRE_COLUMNS) throw new Error(`Expected a columns frame, got ${header.type}`);
  const { from, to, stepMs, instruments: raw } = header;
  if (!isFiniteNum(from) || !isFiniteNum(to) || !isFiniteNum(stepMs) || !(stepMs > 0) || !Array.isArray(raw)) {
    throw new Error('Malformed columns frame');
  }
  const ltBase = raw.length * 3;
  // Merged queries round the first window start down to a multiple of `stepMs` (`DepthRecorder.query`), while every start stays `< to`.
  // Empty inverted-range frames (`from > to`, e.g. a chart panned ahead of `now`) decode as 0 columns; populated inverted frames throw.
  const minTime = Math.floor(from / stepMs) * stepMs;
  const instruments = raw.map((item, i) => {
    if (!isRecord(item) || typeof item.id !== 'string' || !isFiniteNum(item.step) || item.step < 0) throw new Error('Malformed columns frame');
    const { times, counts, samples, lt: ltPart, at } = item;
    if (!Array.isArray(times) || !Array.isArray(counts) || !Array.isArray(samples)) throw new Error('Malformed columns frame');
    if (counts.length !== times.length || samples.length !== times.length) throw new Error('Malformed columns frame');
    // An unrecorded market validly carries `step: 0` with empty columns; populated columns require a positive grid step and `from <= to`.
    if (times.length > 0 && (from > to || !(item.step > 0))) throw new Error('Malformed columns frame');
    let total = 0;
    let prevT = -Infinity;
    for (let k = 0; k < times.length; k++) {
      const t = times[k], c = counts[k], s = samples[k];
      if (!isFiniteNum(t) || t < minTime || t >= to || (k > 0 && !(t > prevT)) || !isNonNegInt(c) || !isNonNegInt(s)) throw new Error('Malformed columns frame');
      prevT = t;
      total += c;
    }
    // The minute each window's book is of, in an answer for each window's close (`ColumnSet.at`): one that is not a time for every window
    // fails the answer (it is never read as the averages a server from before sends without it).
    if (at !== undefined && !(Array.isArray(at) && at.length === times.length && at.every(m => typeof m === 'number' && Number.isSafeInteger(m)))) {
      throw new Error('Malformed columns frame: at');
    }
    const bins = part(i * 3), bid = part(i * 3 + 1), ask = part(i * 3 + 2);
    if (!(bins instanceof Int32Array) || !(bid instanceof Float32Array) || !(ask instanceof Float32Array)) {
      throw new Error('Malformed columns frame: part kind');
    }
    if (bins.length !== total || bid.length !== total || ask.length !== total) {
      throw new Error('Malformed columns frame: counts mismatch');
    }
    // The tracker kept with the columns lives strictly in the appended section (`index >= 3 * instruments.length`), never inside book arrays.
    let lt: TypedPart | null = null;
    if (ltPart !== undefined) {
      if (!isNonNegInt(ltPart) || ltPart < ltBase) throw new Error('Malformed columns frame: lt');
      lt = part(ltPart);
    }
    return {
      id: item.id,
      step: item.step,
      times: times as number[],
      counts: counts as number[],
      samples: samples as number[],
      ...(at !== undefined ? { at: at as number[] } : {}),
      bins,
      bid,
      ask,
      ...(lt instanceof Float32Array && lt.length === times.length * LT_LENGTH ? { lt } : {}),
    };
  });
  finish();
  return { from, to, stepMs, instruments };
}

/** Decode a live valued-books frame (`encodeLevels`), checking part kinds, disjointness, and side array lengths. */
export function decodeLevels(buffer: BinaryInput): LevelsFrame {
  const { header, part, finish } = open(buffer);
  if (header.type !== WIRE_LEVELS) throw new Error(`Expected a levels frame, got ${header.type}`);
  const { asOf, instruments: raw } = header;
  if (!isFiniteNum(asOf) || !Array.isArray(raw)) throw new Error('Malformed levels frame');
  const readSide = (at: number, declared: unknown): SideArrays => {
    if (declared !== undefined && !isNonNegInt(declared)) throw new Error('Malformed levels frame: side count');
    const lo = part(at), hi = part(at + 1), usd = part(at + 2);
    if (!(lo instanceof Float64Array) || !(hi instanceof Float64Array) || !(usd instanceof Float64Array)) {
      throw new Error('Malformed levels frame: part kind');
    }
    if (lo.length !== hi.length || hi.length !== usd.length || (declared !== undefined && usd.length !== declared)) {
      throw new Error('Malformed levels frame: side length');
    }
    return { lo, hi, usd };
  };
  // A touch span is taken only when it is two ordered finite prices (an older server sends none).
  const touchOf = (value: unknown): { lo: number; hi: number } | undefined =>
    Array.isArray(value) && value.length === 2 && isFiniteNum(value[0]) && isFiniteNum(value[1]) && value[1] > value[0] ? { lo: value[0], hi: value[1] } : undefined;
  const books = raw.map((item, i) => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.venue !== 'string' || !isFiniteNum(item.timestamp) || typeof item.coarse !== 'boolean') {
      throw new Error('Malformed levels frame');
    }
    const touch = touchOf(item.touch), step = item.step;
    // A merge step is taken only when it is a finite number above zero (an older server sends none): a reader that compares books on this grid
    // would divide by anything else, so a malformed one is left out, not thrown on, and the reader falls back to the grid it can infer.
    return {
      id: item.id,
      venue: item.venue,
      timestamp: item.timestamp,
      coarse: item.coarse,
      bids: readSide(i * 6, item.bids),
      asks: readSide(i * 6 + 3, item.asks),
      ...(touch ? { touch } : {}),
      ...(usableStep(step) ? { step } : {}),
      ...(usableEpoch(item.epoch) ? { epoch: item.epoch } : {}),
    };
  });
  finish();
  return { asOf, books };
}
