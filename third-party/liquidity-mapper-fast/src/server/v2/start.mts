import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { guardRequest, guardUpgrade } from '../request-guard.mts';
import { slow } from './slow-log.mts';

/**
 * The server's start, answering while it reads its recordings (`installV2Async` in api.mts). Read in one go, a week of recordings held the
 * server's only thread for some 39 s at every start, and a page opened meanwhile found no server and read the exchanges itself for the whole
 * session (2026-12-05, `Research_Findings.md`). Now the stores are read a little at a time (`loadInTurns`), and what the data plane answers
 * waits at a gate (`StartGate`) until they are.
 */

/** The longest the start reads before it lets the event loop go (a page of rows read at once can take a little longer). */
export const LOAD_TURN_MS = 30;
/** How long a request or a WebSocket handshake that came during the load waits for it, at most: the first start of a build that keeps the footprint's sums reads every minute's rows once. */
export const HOLD_MS = 120_000;
/** The most requests and handshakes held at once (a page asks some twenty things as it opens); one past them is answered 503 at once. */
export const MAX_HELD = 512, MAX_HELD_SOCKETS = 64;
/** Held requests answered in one turn of the event loop once the recordings are read, so a page's first questions do not hold it all at once. */
const RELEASE_PER_TURN = 4;

const nextTurn = (): Promise<void> => new Promise<void>(resolve => setImmediate(resolve));

/** What `loadInTurns` drives: a recorder's `loading` (shared/loading.ts). */
export interface LoadSteps { step(more: () => boolean): boolean }

/**
 * Takes each loading's rows in turn, letting the event loop go about every `turnMs`, and answers how long each took (ms, null for none).
 * Rejects with the signal's reason once it is aborted, between two turns. A turn that runs long is logged under its loading's name
 * (`names`, `SLOW_LOG`).
 */
export async function loadInTurns(loadings: readonly (LoadSteps | null)[], signal?: AbortSignal, turnMs = LOAD_TURN_MS, names: readonly string[] = []): Promise<(number | null)[]> {
  const took: (number | null)[] = [];
  for (const [i, loading] of loadings.entries()) {
    if (!loading) { took.push(null); continue; }
    const began = performance.now();
    for (;;) {
      signal?.throwIfAborted();
      const t0 = performance.now(), end = t0 + turnMs;
      let n = 0;
      const done = loading.step(() => (++n & 31) !== 0 || performance.now() < end);
      slow.slice(`start ${names[i] ?? i}`, t0, { rows: n });
      if (done) break;
      await nextTurn();
    }
    took.push(performance.now() - began);
  }
  return took;
}

type RequestListener = (req: IncomingMessage, res: ServerResponse) => void;
type UpgradeListener = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
/**
 * What the gate hands everything to once the recordings are read: the data plane (`V2Handle`). `mcpRefused`: the guard refused a request to
 * `path`, said in the window when that is the door for AI apps' (as `installV2` says it).
 */
export interface GateTarget { handle(req: IncomingMessage, res: ServerResponse): boolean; upgrade: UpgradeListener; mcpRefused?(path: string, reason: string): void }
/**
 * `held`: more paths that wait with the data plane's (the door for AI apps, `/mcp`, which the legacy routes would answer 404). `health`: what
 * `/api/health` answers while the recordings are read (the data plane answers it once they are): the page asks it once (served.ts), so it says
 * from the start whether the door is open; without it the legacy route answers.
 */
export interface GateOptions { holdMs?: number; maxHeld?: number; maxSockets?: number; held?: readonly string[]; health?: (req: IncomingMessage) => unknown }
interface HeldRequest { req: IncomingMessage; res: ServerResponse; timer: NodeJS.Timeout; gone: boolean }
interface HeldSocket { req: IncomingMessage; socket: Duplex; head: Buffer; timer: NodeJS.Timeout; gone: boolean }

/**
 * A request's address, or null where its target is no URL (`//`, which `new URL` refuses): thrown out of a request or upgrade listener, that
 * ended the process, so a browser asked for `http://127.0.0.1:8787//` stopped the server (2026-12-05).
 */
export function requestUrl(req: IncomingMessage): URL | null {
  try { return new URL(req.url ?? '/', 'http://localhost'); } catch { return null; }
}
/** A request's path: '' where it has none (`requestUrl`), which no route of the data plane's is, so the legacy routes answer it. */
const pathOf = (req: IncomingMessage): string => requestUrl(req)?.pathname ?? '';

function unavailable(res: ServerResponse, why: string): void {
  if (res.headersSent || res.writableEnded) return;
  const body = JSON.stringify({ error: why });
  res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '5', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

/**
 * The request and upgrade listeners of a server whose data plane is still reading its recordings. A request under `/api/v2/` waits (at most
 * `HOLD_MS`, `MAX_HELD` of them) and is answered once they are read, in the order it came; `/api/v2/ready` is answered at once, `{ ready }`;
 * everything else (the page's files, the legacy routes) goes to the server's own listeners as it always did. A handshake on `/api/v2/ws`
 * waits the same way. Once `ready`, the gate is the request router `installV2` is: the data plane first, then the legacy listeners.
 */
export class StartGate {
  readonly #server: Server;
  readonly #legacy: RequestListener[];
  readonly #onRequest: RequestListener;
  readonly #onUpgrade: UpgradeListener;
  readonly #held = new Set<HeldRequest>();
  readonly #sockets = new Set<HeldSocket>();
  readonly #holdMs: number;
  readonly #maxHeld: number;
  readonly #maxSockets: number;
  readonly #alsoHeld: readonly string[];
  readonly #health: ((req: IncomingMessage) => unknown) | null;
  #target: GateTarget | null = null;
  /** Why nothing more is held: the load failed or was stopped (answered 503 with it). */
  #refusal: string | null = null;

  constructor(server: Server, { holdMs = HOLD_MS, maxHeld = MAX_HELD, maxSockets = MAX_HELD_SOCKETS, held = [], health }: GateOptions = {}) {
    this.#server = server; this.#holdMs = holdMs; this.#maxHeld = maxHeld; this.#maxSockets = maxSockets; this.#alsoHeld = held; this.#health = health ?? null;
    this.#legacy = server.listeners('request') as RequestListener[];
    this.#onRequest = (req, res) => { this.#request(req, res); };
    this.#onUpgrade = (req, socket, head) => { this.#upgrade(req, socket, head); };
    server.removeAllListeners('request');
    server.on('request', this.#onRequest);
    server.on('upgrade', this.#onUpgrade);
  }

  /** Requests waiting now (for tests and the log). */
  get waiting(): number { return this.#held.size + this.#sockets.size; }

  #toLegacy(req: IncomingMessage, res: ServerResponse): void { for (const listener of this.#legacy) listener(req, res); }
  #route(target: GateTarget, req: IncomingMessage, res: ServerResponse): void { if (!target.handle(req, res)) this.#toLegacy(req, res); }

  #request(req: IncomingMessage, res: ServerResponse): void {
    const path = pathOf(req);
    if (!guardRequest(req, res, undefined, reason => this.#target?.mcpRefused?.(path, reason))) return;
    const target = this.#target;
    if (target) { this.#route(target, req, res); return; }
    if (path === '/api/health' && req.method === 'GET' && this.#health) {
      const body = JSON.stringify(this.#health(req));
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) });
      res.end(body);
      return;
    }
    if (!path.startsWith('/api/v2/') && !this.#alsoHeld.includes(path)) { this.#toLegacy(req, res); return; }
    if (path === '/api/v2/ready' && req.method === 'GET') {
      const body = JSON.stringify({ ready: false });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) });
      res.end(body);
      return;
    }
    if (this.#refusal !== null) { unavailable(res, this.#refusal); return; }
    if (this.#held.size >= this.#maxHeld) { unavailable(res, 'the server is still reading its recordings'); return; }
    const held: HeldRequest = { req, res, gone: false, timer: setTimeout(() => { this.#held.delete(held); unavailable(res, 'the server is still reading its recordings'); }, this.#holdMs) };
    held.timer.unref();
    // A page that gave up (closed, reloaded, its own timeout) is not answered later.
    res.once('close', () => { held.gone = true; if (this.#held.delete(held)) clearTimeout(held.timer); });
    this.#held.add(held);
  }

  #upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const target = this.#target;
    if (target) { target.upgrade(req, socket, head); return; }
    if (!guardUpgrade(req, socket)) return;
    // Another path is another listener's, as it always was.
    if (pathOf(req) !== '/api/v2/ws') return;
    if (this.#refusal !== null || this.#sockets.size >= this.#maxSockets) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nretry-after: 5\r\nconnection: close\r\ncontent-length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    const held: HeldSocket = { req, socket, head, gone: false, timer: setTimeout(() => { this.#sockets.delete(held); socket.destroy(); }, this.#holdMs) };
    held.timer.unref();
    // The socket is nobody else's while it waits: an error on it (a page gone) must not reach the process as an unhandled one.
    const gone = (): void => { held.gone = true; if (this.#sockets.delete(held)) clearTimeout(held.timer); };
    socket.on('error', gone); socket.once('close', gone);
    this.#sockets.add(held);
  }

  /** The recordings are read: the handshakes held are handed over now, the requests a few a turn, in the order they came. */
  ready(target: GateTarget): void {
    this.#target = target;
    for (const held of this.#sockets) { clearTimeout(held.timer); if (!held.gone && !held.socket.destroyed) target.upgrade(held.req, held.socket, held.head); }
    this.#sockets.clear();
    const queue = [...this.#held];
    this.#held.clear();
    for (const held of queue) clearTimeout(held.timer);
    const release = (): void => {
      for (let i = 0; i < RELEASE_PER_TURN && queue.length; i++) {
        const held = queue.shift()!;
        if (held.gone) continue;
        try { this.#route(target, held.req, held.res); }
        catch (error) { console.error('v2: a request held for the start failed:', error); unavailable(held.res, 'internal error'); }
      }
      if (queue.length) setImmediate(release);
    };
    release();
  }

  /** Nothing more will be read (the load failed, or the server is stopping): what waits is answered 503, and what comes is too. */
  fail(why = 'the server is stopping'): void {
    if (this.#target) return;
    this.#refusal = why;
    for (const held of this.#sockets) { clearTimeout(held.timer); held.socket.destroy(); }
    this.#sockets.clear();
    for (const held of this.#held) { clearTimeout(held.timer); unavailable(held.res, why); }
    this.#held.clear();
  }

  /** The data plane is closing: handshakes are no longer handed to it (requests still go through, to the legacy routes and its answers). */
  close(): void { this.fail(); this.#server.off('upgrade', this.#onUpgrade); }
}
