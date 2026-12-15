/**
 * Standalone entry point for the sandboxed, zero-`eval`, step-budgeted indicator script VM.
 * Free of DOM, Web Workers, and i18n (`reference.ts` is kept separate because it formats docs).
 */
export {
  createRunner, runScript, sameCandles, sameDepth,
  type ScriptError, type ScriptRunner,
} from './engine.ts';
export {
  API_VERSION, DEPTH_FUNCTIONS, EXCHANGES, FULL_RUN_MS, MAX_PLOTS, MAX_SOURCES,
  PLOTS, RUN_MS, STEPS_PER_CANDLE,
  analyze, exchangeOf, optionTable, persistentNames, sourceFilter, sourcesWith,
  type Analysis,
} from './analysis.ts';
export { ScriptSyntaxError, tokenize, type Token, type TokenKind } from './lexer.ts';
export {
  DEFAULT_SCRIPT_THEME, filterKey, marketInfo, marketsMatching,
  type BarInputs, type MarketInfo, type ScriptTheme, type SourceFilter, type SourceInputs,
} from '../inputs.ts';
export {
  PLOT_FIELDS, newestOf, valuesAt,
  type AlertOut, type AlertSound, type OptionDecl, type PlotKind, type PlotOut, type ScriptResult, type Warning,
} from '../protocol.ts';
export { SCRIPT_API, type OptionValue, type ScriptRecord } from '../types.ts';
