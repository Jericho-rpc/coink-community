/** Node `Buffer`-returning wrappers around the shared v2 binary wire encoders (`src/shared/wire.ts`). */
import type { ValuedBook } from '../../shared/levels.ts';
import type { LtWindows } from '../../shared/lt-windows.ts';
import type { TapeBatch } from '../../shared/tape.ts';
import {
  WIRE_COLUMNS, WIRE_LEVELS, WIRE_LT, WIRE_TAPE,
  decodeColumns, decodeLevels, decodeLt, decodeTape,
  encodeColumns as encodeColumnsBytes,
  encodeLevels as encodeLevelsBytes,
  encodeLt as encodeLtBytes,
  encodeTape as encodeTapeBytes,
  frameType,
  type ColumnSet, type ColumnsFrame, type ColumnsRequestResult,
  type LevelsFrame, type LiveBook, type LtFrame, type SideArrays,
} from '../../shared/wire.ts';

export {
  WIRE_COLUMNS, WIRE_LEVELS, WIRE_LT, WIRE_TAPE,
  decodeColumns, decodeLevels, decodeLt, decodeTape, frameType,
  type ColumnSet, type ColumnsFrame, type ColumnsRequestResult,
  type LevelsFrame, type LiveBook, type LtFrame, type SideArrays,
};

/** Zero-copy view of a `Uint8Array` as a Node `Buffer`. */
const asBuffer = (bytes: Uint8Array): Buffer => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

export function encodeColumns(results: ColumnsRequestResult[], from: number, to: number, stepMs: number, close = false): Buffer {
  return asBuffer(encodeColumnsBytes(results, from, to, stepMs, close));
}

export function encodeLt(id: number, from: number, to: number, stepMs: number, half: number, done: boolean, results: { instrumentId: string; windows: LtWindows }[]): Buffer {
  return asBuffer(encodeLtBytes(id, from, to, stepMs, half, done, results));
}

export function encodeTape(batch: TapeBatch): Buffer {
  return asBuffer(encodeTapeBytes(batch));
}

export function encodeLevels(books: ValuedBook[], asOf: number): Buffer {
  return asBuffer(encodeLevelsBytes(books, asOf));
}
