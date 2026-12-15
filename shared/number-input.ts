import { z } from 'zod';

/** Forms and CSVs may send decimal strings; booleans, nulls and containers
 * must never become financial values through JavaScript Number coercion. */
export function numberInput(schema: z.ZodNumber) {
  return z.preprocess(value => {
    if (typeof value !== 'string') return value;
    const text = value.trim();
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : value;
  }, schema);
}
