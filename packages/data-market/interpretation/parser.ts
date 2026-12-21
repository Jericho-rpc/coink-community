import Papa from 'papaparse';
import { exactNumbers } from './precision.ts';
import type { OriginalPayload } from './types.ts';

export function parsePayload(value: unknown, original?: OriginalPayload): unknown {
  if (!original) return value;
  if (original.format === 'json') return exactNumbers(original.text);
  if (original.format !== 'csv') return original.text;
  const parsed = Papa.parse<string[]>(original.text, {delimiter:',', skipEmptyLines:false, dynamicTyping:false});
  if (parsed.errors.length) throw Error('Invalid CSV');
  // No implicit header removal: a CSV without headers starts with a real data row.
  return parsed.data;
}
