/** Re-export of the shared v2 binary wire decoders and types (`src/shared/wire.ts`). */
export {
  WIRE_COLUMNS, WIRE_LEVELS, WIRE_LT, WIRE_TAPE,
  decodeColumns, decodeLevels, decodeLt, decodeTape, frameType,
  type ColumnSet, type ColumnsFrame, type LevelsFrame, type LiveBook, type LtFrame, type SideArrays,
} from '../shared/wire.ts';
