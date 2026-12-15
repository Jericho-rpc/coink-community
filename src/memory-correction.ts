/** Navigation contains identity/version only. Historical text must never seed an editor. */
export type MemoryCorrectionTarget =
  | { kind: 'preferences'; revision: number }
  | { kind: 'entry'; entryId: string; revision: number };

export type MemoryCorrectionRequest = MemoryCorrectionTarget & { requestId: string };
