import type { Fetcher } from './history.ts';

/**
 * Which of Binance's hosts a browser reads, for a visitor Binance refuses on its usual ones (used by shared/venues.ts, `webGet` and the
 * trade recovery's fetch).
 *
 * Binance answers some countries with HTTP 451 on its usual hosts. From the United States (measured 2026-12-03) api.binance.com,
 * stream.binance.com:9443 and fapi.binance.com refuse, while these serve: data-api.binance.vision (spot REST, the same paths),
 * data-stream.binance.vision (spot streams, the same paths, on port 443, which a firewall that stops 9443 lets through), fstream.binance.com
 * (the futures streams, which the page reads anyway) and ws-fapi.binance.com (the futures WebSocket API, whose `depth` method answers the
 * same order-book snapshot as fapi.binance.com, with the same `lastUpdateId`). The rest of the futures REST has no host that serves there:
 * such a visitor still gets no Binance perpetual candles, funding, open interest or long/short ratios from Binance.
 *
 * A `Route` makes that choice for one kind of request, in each realm on its own (the page and its worker share no state): the usual host
 * until it refuses before it has ever answered in this realm, then the other one. A refusal is a socket that ends before it opens (Binance
 * refuses the upgrade with a 451), or a request the browser rejects with no answer it may read: Binance's 451 carries no CORS headers
 * (measured from the United States, 2026-12-03), so a page sees it as it sees a network that is down; a 451 it can read counts too. Any
 * answer it can read (a 429, a 500, a body that broke off after its status) shows that the host serves the visitor, and a timeout shows
 * nothing. A host that has answered once keeps the route through any later outage, so a visitor Binance serves never leaves the usual
 * hosts, and the usual host takes the route back whenever it answers (a request begun before the route moved).
 *
 * As a refusal and an outage look alike, a route that left the usual host before that host ever answered asks it again now and then
 * (`pick`): `RECHECK_FIRST_MS` after the move, then after twice as long each time, up to `RECHECK_MAX_MS`. A page opened while the network
 * was down settles on whichever host answers first, and the usual host takes the route back the next time it is asked, if it serves the
 * visitor. A request that rechecks the usual host in vain goes on to the other host at once (`onRoute`); a socket rechecks only when it
 * connects anyway, and one refused is opened on the other host after the usual reconnect pause.
 *
 * Off until a browser turns it on (`useBinanceRoutes`, called by the page and by its worker): the local server, which shares these
 * modules, reads the usual hosts exactly as before.
 */

export type Host = 'usual' | 'other';

let enabled = false;
/** Lets the routes move. The page and its worker turn them on; the server never does. */
export function useBinanceRoutes(on = true): void { enabled = on; }

/** How long after a route left the usual host, unconfirmed, that host is asked again; the pause doubles each time, up to the second. */
export const RECHECK_FIRST_MS = 5 * 60_000, RECHECK_MAX_MS = 60 * 60_000;

/** One kind of request's choice of host (see the module's header). `now`: the clock (tests). */
export class Route {
  #on: Host = 'usual';
  #answered: Record<Host, boolean> = { usual: false, other: false };
  /** When the usual host is next asked while the route is on the other one and the usual one has never answered (0: no move yet). */
  #recheckAt = 0;
  #recheckMs = RECHECK_FIRST_MS;
  constructor(private readonly now: () => number = () => Date.now()) {}
  /** The host the route is on: always the usual one while routes are off. Reading it changes nothing. */
  get on(): Host { return enabled ? this.#on : 'usual'; }
  /**
   * The host a new request or connection asks: `on`, except that once a recheck of the usual host is due it is asked instead, that once
   * (the next one is due after twice the pause).
   */
  pick(): Host {
    if (!enabled) return 'usual';
    if (this.#on === 'other' && !this.#answered.usual && this.#recheckAt > 0 && this.now() >= this.#recheckAt) {
      this.#recheckMs = Math.min(RECHECK_MAX_MS, this.#recheckMs * 2);
      this.#recheckAt = this.now() + this.#recheckMs;
      return 'usual';
    }
    return this.#on;
  }
  /**
   * A request or socket on `host` answered: that host serves this visitor. The usual host takes the route back whenever it answers (a
   * request begun before the route moved can show that the move was a passing failure); the other takes it only from a host that never did.
   */
  answered(host: Host): void {
    if (!enabled) return;
    this.#answered[host] = true;
    if (host === 'usual' || !this.#answered[this.#on]) this.#moveTo(host);
  }
  /** A request or socket on `host` was refused: the route moves to the other host, unless it has moved already or `host` once answered. */
  refused(host: Host): void {
    if (!enabled || host !== this.#on || this.#answered[host]) return;
    this.#moveTo(host === 'usual' ? 'other' : 'usual');
  }
  #moveTo(host: Host): void {
    this.#on = host;
    // The first move away from a usual host that never answered starts the rechecks (`pick`).
    if (host === 'other' && !this.#answered.usual && this.#recheckAt === 0) this.#recheckAt = this.now() + this.#recheckMs;
  }
  /** Back to the usual host with nothing learnt (tests). */
  reset(): void { this.#on = 'usual'; this.#answered = { usual: false, other: false }; this.#recheckAt = 0; this.#recheckMs = RECHECK_FIRST_MS; }
}

/** This realm's routes: the spot streams, the spot REST, and where the perpetual's book snapshot is read. */
export const BINANCE_ROUTES = { spotStream: new Route(), spotRest: new Route(), perpSnapshot: new Route() } as const;

/** Binance spot's stream and REST bases on each host: the same paths and answers on both. */
export const SPOT_STREAM: Readonly<Record<Host, string>> = { usual: 'wss://stream.binance.com:9443', other: 'wss://data-stream.binance.vision' };
export const SPOT_REST: Readonly<Record<Host, string>> = { usual: 'https://api.binance.com', other: 'https://data-api.binance.vision' };
/** Binance USD-M futures' WebSocket API (its `depth` method needs no key; request weight 20 at 1000 levels, as the REST snapshot's). */
export const PERP_SOCKET_API = 'wss://ws-fapi.binance.com/ws-fapi/v1';

/** The host a Binance spot address is on. */
export const spotHostOf = (url: string): Host => url.startsWith(SPOT_STREAM.other) || url.startsWith(SPOT_REST.other) ? 'other' : 'usual';

/** `error` (a body that failed to read after its answer came), marked with the answer's status: its host answered (`refusal`, `hostAnswered`). */
export function answeredBy<E>(error: E, status: number): E {
  if (error !== null && typeof error === 'object') (error as { answered?: number }).answered = status;
  return error;
}

const fields = (error: unknown): { status?: unknown; answered?: unknown } => error !== null && typeof error === 'object' ? error as { status?: unknown; answered?: unknown } : {};

/** Whether a failed request says its host refuses this visitor: a 451, or a rejection with no answer at all (see the module's header). */
export function refusal(error: unknown): boolean {
  const { status, answered } = fields(error);
  if (typeof answered === 'number') return false;
  if (typeof status === 'number') return status === 451;
  return error instanceof TypeError;
}

/** Whether a failed request still shows that its host answered this visitor: a status other than 451, or a body read after its answer came. */
export function hostAnswered(error: unknown): boolean {
  const { status, answered: after } = fields(error);
  return typeof after === 'number' || (typeof status === 'number' && status !== 451);
}

/** A request given up on purpose (its connection ended, its caller left): it says nothing of the host. */
const givenUp = (error: unknown): boolean => error !== null && typeof error === 'object' && (error as { name?: unknown }).name === 'AbortError';

/**
 * One request on a route: asked of the host `pick` names, and once more of the other host when that one refuses and the route moves, so
 * the first refusal costs no reconnect; a recheck of the usual host (`pick`) that fails in any way goes on to the host the route is on. Any
 * other failure, and a refusal that leaves the route where it was, reaches the caller as it came. A host that answered with a failure (a
 * 429) is taken as serving the visitor, and a host that never answered and fails the second ask in any way gives the route back.
 */
export async function onRoute<T>(route: Route, ask: (host: Host) => Promise<T>): Promise<T> {
  const first = route.pick(), rechecking = first !== route.on;
  try {
    const answer = await ask(first);
    route.answered(first);
    return answer;
  } catch (error) {
    if (hostAnswered(error)) { route.answered(first); throw error; }
    if (givenUp(error)) throw error;
    if (!rechecking) {
      if (!refusal(error)) throw error;
      route.refused(first);
    }
    const second = route.on;
    if (second === first) throw error;
    try {
      const answer = await ask(second);
      route.answered(second);
      return answer;
    } catch (again) {
      // Failed there too (a network that is down, a socket that timed out): a host that has never answered gives the route back, so the
      // next request starts where this one did.
      if (hostAnswered(again)) route.answered(second);
      else if (!givenUp(again)) route.refused(second);
      throw again;
    }
  }
}

/** `get` with Binance spot's REST (`https://api.binance.com/...`) asked by its route; every other address as it is. */
export const spotRouted = (get: Fetcher): Fetcher => (url, init) => {
  if (!url.startsWith(`${SPOT_REST.usual}/`)) return get(url, init);
  const path = url.slice(SPOT_REST.usual.length);
  return onRoute(BINANCE_ROUTES.spotRest, host => get(`${SPOT_REST[host]}${path}`, init));
};
