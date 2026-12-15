/** A host that only serves files (GitHub Pages, Cloudflare Pages): no server answers there, so it is not asked (a round trip of every start, ~0.2 s). */
export const fileHost = (): boolean => location.pathname === '/liquidity/index.html' || /(?:\.github\.io|\.pages\.dev|(?:^|\.)liquiditymapper\.com)$/.test(location.hostname);

/** What a local server's `/api/health` names itself (src/server/http.mts). */
export const LOCAL_SERVICE = 'liquidity-mapper-fast-local';

/** What the page knows about the server it came from. */
export interface LocalServer {
  /** This page comes from a local LiquidityMapperFast server, on any coin and any port: its own `/api/health` names the service. */
  local: boolean;
  /** The path of its read-only door for AI apps (`/mcp`, v2/mcp.mts), or null: none (a recorder started before it had one, or `HLM_MCP=0`). */
  mcp: string | null;
  /** The port the recorder itself listens on, as it says: a page that came through a development proxy is on another one. Null: not said. */
  port: number | null;
  /** The question went unanswered (a busy recorder past the wait, a network error): not an answer, so it is asked again when it matters. */
  failed: boolean;
}

/** What a server's health answer says about it (pure, tested): an answer that is not the local server's is not local. */
export function readHealth(body: unknown): LocalServer {
  const answer = typeof body === 'object' && body !== null ? body as { ok?: unknown; service?: unknown; mcp?: unknown; port?: unknown } : {};
  const local = answer.ok === true && answer.service === LOCAL_SERVICE;
  const mcp = local && typeof answer.mcp === 'string' && answer.mcp.startsWith('/') ? answer.mcp : null;
  const port = local && typeof answer.port === 'number' && Number.isInteger(answer.port) && answer.port > 0 && answer.port < 65_536 ? answer.port : null;
  return { local, mcp, port, failed: false };
}

/** Ask this page's own server about itself. Not the data source (a page on another coin reads the exchanges itself wherever it is served from), and never asked on a file host. */
export async function localServer(waitMs = 1_500): Promise<LocalServer> {
  const not = (failed: boolean): LocalServer => ({ local: false, mcp: null, port: null, failed });
  if (fileHost()) return not(false);
  let response: Response;
  try { response = await fetch('api/health', { signal: AbortSignal.timeout(waitMs), cache: 'no-store' }); } catch { return not(true); }
  // A host without the route answers (a 404, a page of its own): that is an answer. A server that failed or a cut answer is not.
  if (!response.ok) return not(response.status >= 500);
  let text: string;
  try { text = await response.text(); } catch { return not(true); }
  try { return readHealth(JSON.parse(text)); } catch { return not(false); }
}

/**
 * The page's one question to its server about itself, asked at the start (the answer is in by the time anyone presses a button) and asked
 * again, with more time, when a button needs it and the last question went unanswered: a recorder busy at the start must not be taken for
 * the website.
 */
export class ServedBy {
  #answer: Promise<LocalServer> = localServer();
  #again: Promise<LocalServer> | null = null;

  /** The answer, asked again where the last question went unanswered. */
  async now(): Promise<LocalServer> {
    const answer = await this.#answer;
    if (!answer.failed) return answer;
    this.#again ??= localServer(5_000).then(next => { this.#answer = Promise.resolve(next); this.#again = null; return next; });
    return this.#again;
  }
}
