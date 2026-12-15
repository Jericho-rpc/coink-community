/**
 * A ZIP file written as it comes (deflate, sizes after each file's data), so a download of any length never stands in memory. Plain ZIP, which
 * every desktop opens: a file in it, and the whole, stay under 4 GB (`ZipTooLarge` past that).
 */
const LIMIT = 0xffffffff;
export class ZipTooLarge extends Error {}

const TABLE = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
/** CRC-32, going on from `crc` (0 to begin). */
export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = ~crc;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

/** Takes the ZIP's bytes in order; the next piece is made once it settles. */
export type Sink = (bytes: Uint8Array) => Promise<void>;
interface Entry { name: Uint8Array; crc: number; packed: number; size: number; at: number }

export class ZipWriter {
  #at = 0;
  #entries: Entry[] = [];
  #open: { entry: Entry; writer: WritableStreamDefaultWriter<BufferSource>; pumped: Promise<void> } | null = null;
  readonly #text = new TextEncoder();
  /** The files' date and time, as DOS writes them. */
  readonly #stamp: [time: number, date: number];
  constructor(private sink: Sink, now: Date = new Date()) {
    this.#stamp = [now.getUTCHours() << 11 | now.getUTCMinutes() << 5 | now.getUTCSeconds() >> 1, Math.max(0, now.getUTCFullYear() - 1980) << 9 | now.getUTCMonth() + 1 << 5 | now.getUTCDate()];
  }
  /** Bytes written so far. */
  get size(): number { return this.#at; }

  async #put(bytes: Uint8Array): Promise<void> {
    this.#at += bytes.length;
    if (this.#at > LIMIT) throw new ZipTooLarge();
    await this.sink(bytes);
  }

  async file(name: string): Promise<void> {
    await this.end();
    const entry: Entry = { name: this.#text.encode(name), crc: 0, packed: 0, size: 0, at: this.#at };
    await this.#put(record([[4, 0x04034b50], [2, 20], [2, 0x0808], [2, 8], [2, this.#stamp[0]], [2, this.#stamp[1]], [4, 0], [4, 0], [4, 0], [2, entry.name.length], [2, 0]], entry.name));
    const stream = new CompressionStream('deflate-raw'), reader = stream.readable.getReader();
    const pumped = (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        entry.packed += value.length; await this.#put(value);
      }
    })();
    // Awaited at the file's end; a failure before that (the sink's) must not count as unhandled.
    pumped.catch(() => {});
    this.#open = { entry, writer: stream.writable.getWriter(), pumped };
  }

  async write(text: string): Promise<void> {
    const open = this.#open;
    if (!open) throw new Error('no file is open');
    const bytes = this.#text.encode(text);
    open.entry.crc = crc32(bytes, open.entry.crc); open.entry.size += bytes.length;
    if (open.entry.size > LIMIT) throw new ZipTooLarge();
    // A sink that failed ends the pump, and the stream would then wait for a reader for ever.
    await Promise.race([open.writer.write(bytes), open.pumped.then(() => new Promise<never>(() => {}))]);
  }

  /** Ends the file being written. */
  async end(): Promise<void> {
    const open = this.#open;
    if (!open) return;
    this.#open = null;
    const closed = open.writer.close();
    closed.catch(() => {});
    await open.pumped; await closed;
    const e = open.entry;
    await this.#put(record([[4, 0x08074b50], [4, e.crc], [4, e.packed], [4, e.size]]));
    this.#entries.push(e);
  }

  /** Ends the last file and the ZIP. */
  async finish(): Promise<void> {
    await this.end();
    const start = this.#at;
    for (const e of this.#entries) await this.#put(record([[4, 0x02014b50], [2, 20], [2, 20], [2, 0x0808], [2, 8], [2, this.#stamp[0]], [2, this.#stamp[1]], [4, e.crc], [4, e.packed], [4, e.size], [2, e.name.length], [2, 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, e.at]], e.name));
    await this.#put(record([[4, 0x06054b50], [2, 0], [2, 0], [2, this.#entries.length], [2, this.#entries.length], [4, this.#at - start], [4, start], [2, 0]]));
  }
}

/** A ZIP record: its little-endian fields (bytes, value), then `tail`. */
function record(fields: readonly [2 | 4, number][], tail: Uint8Array = new Uint8Array(0)): Uint8Array {
  const out = new Uint8Array(fields.reduce((n, [size]) => n + size, tail.length)), view = new DataView(out.buffer);
  let at = 0;
  for (const [size, value] of fields) { if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true); at += size; }
  out.set(tail, at);
  return out;
}
