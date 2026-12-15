/**
 * Pure script metadata types and API version shared between the sandboxed `lang/` VM,
 * worker protocol, and browser storage (`records.ts`). Free of DOM and `localStorage`.
 */

/**
 * The version of the language and of the data a script reads (its words, its functions, the units of its inputs). Each script records the one
 * it was written for, so a later version that changes a meaning can read an older script as it was meant.
 */
export const SCRIPT_API = 3;

/** A value of a script's option: what a person sets for it, or a plot's style read from a file. */
export type OptionValue = number | string | boolean | null | OptionValue[] | { [key: string]: OptionValue };

export interface ScriptRecord {
  id: string;
  name: string;
  /** The script's text. */
  source: string;
  /** The values set for its options, by name (`options.length` in the text). */
  options: Record<string, OptionValue>;
  on: boolean;
  /** Hidden: it runs and alerts but draws nothing, and its line in the map legend (or its row) stays, to show it again. */
  hidden?: boolean;
  /** The `SCRIPT_API` it was written for. */
  api: number;
  /** Its row's height in the pane (px). */
  height: number;
  /**
   * Where it draws: a row of its own in the Scripts pane, or on the map, where the plots on the price scale (`priceScaleId` 'right', the
   * default of the scripts' language) are drawn at their prices and the others each on a scale of their own inside their margins.
   */
  place: 'pane' | 'map';
}
