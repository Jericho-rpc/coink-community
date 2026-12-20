import type { IncomingMessage, ServerResponse } from 'node:http';
import { hostnameOf } from '../request-guard.mts';

/**
 * The recorder's door for AI apps (the Model Context Protocol), an app on this computer (Claude Code, Codex, Gemini CLI,
 * Cursor, VS Code, ...) adds `http://127.0.0.1:8787/mcp` and asks the tools of mcp-tools.mts what the recording holds, and a member's app
 * the tools of member.mts. Nothing it says changes the page or the recording; the one thing a tool writes is a member's download, in its folder.
 *
 * One endpoint answers two eras of the protocol, since the apps people have speak one or the other (probed 2026-12-04, Research_Findings.md):
 * the stateless revision `2026-07-28`, where every request says its version in `_meta` and the client first asks `server/discover`, and
 * the revisions before it (`2025-11-25`, `2025-06-18`), which begin with `initialize`. A request is the newer era only when its `_meta`
 * carries the version key: an older client sends `_meta` of its own (a progress token) and is served as one. The March 2025 revision
 * is not offered: it needs batches, which are refused.
 *
 * Who may ask: a program on this computer. The request must come in over the loopback interface with a loopback Host and no proxy's
 * forwarding headers; a browser's Origin, when there is one, must be this server itself, and a page on another site (`Sec-Fetch-Site`)
 * is refused. Answers are JSON (never a stream), a body is at most `MCP_BODY_BYTES`, and tool calls run one at a time in each lane (the
 * recorder's own, and the members', whose answers wait for a server far away), a few waiting, at most `MCP_CALLS_PER_MINUTE`: the recorder
 * has one thread, and an AI's loop must never hold the recording.
 */
export const MCP_PATH = '/mcp';
export const MODERN_VERSIONS: readonly string[] = ['2026-07-28'];
export const LEGACY_VERSIONS: readonly string[] = ['2025-11-25', '2025-06-18'];
export const MCP_BODY_BYTES = 64 * 1024;
export const MCP_CALLS_PER_MINUTE = 120;
/** Tool calls that may wait while one runs (an app can ask several at once); one more is answered busy. */
export const MCP_QUEUE = 4;
/** How long an app may keep the server's description and its list of tools: they change only with a new version of the server. */
const LIST_TTL_MS = 300_000;
const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion', SERVER_INFO_KEY = 'io.modelcontextprotocol/serverInfo';

const PARSE_ERROR = -32700, INVALID_REQUEST = -32600, METHOD_NOT_FOUND = -32601, INVALID_PARAMS = -32602;
/** The stateless revision's: a header that disagrees with the body, and a version the server does not speak. */
const HEADER_MISMATCH = -32020, UNSUPPORTED_VERSION = -32022;

export interface McpToolResult { text: string; isError?: boolean }
export type McpLane = 'recorder' | 'members' | 'none';
export interface McpAnnotations { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean }
export interface McpTool {
  name: string; title: string; description: string;
  inputSchema: Record<string, unknown>;
  /** Whose turn a call waits for ('recorder' by default; 'none' waits for nobody's). */
  lane?: McpLane | ((args: Record<string, unknown>) => McpLane);
  /** What an app may tell its person about the tool; by default that it reads this recorder and changes nothing. */
  annotations?: McpAnnotations;
  run(args: Record<string, unknown>): McpToolResult | Promise<McpToolResult>;
}
export interface McpServerInfo { name: string; title: string; version: string }
export interface McpOptions {
  info: McpServerInfo;
  /** What an AI should know before its first call: what the data is and how far it can be trusted (sent with discover and initialize). */
  instructions: string;
  tools: readonly McpTool[];
  /** One line per tool call (default: the console). */
  log?: (line: string) => void;
  now?: () => number;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value);

/** A remote address on this computer: the loopback interface, IPv4 or IPv6 (an IPv4 address on an IPv6 socket comes as `::ffff:127.x`). */
export function loopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const a = address.toLowerCase();
  return a === '::1' || a.startsWith('127.') || a.startsWith('::ffff:127.');
}
/** A Host this door answers to: a loopback name or address, never a LAN address or a name listed in `HLM_ALLOWED_HOSTS`. */
export function loopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  const name = hostnameOf(host);
  return name === 'localhost' || name.endsWith('.localhost') || name === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(name);
}
const FORWARDED = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip'];

/** Why a request is not served at all, before its body is read: an HTTP status and a reason, or null to go on. */
export function mcpRefusal(req: Pick<IncomingMessage, 'method' | 'headers'> & { socket: { remoteAddress?: string } }): { status: number; reason: string; allow?: boolean } | null {
  if ((req.method ?? 'GET').toUpperCase() !== 'POST') return { status: 405, reason: 'this endpoint takes POST only', allow: true };
  if (!loopbackAddress(req.socket.remoteAddress)) return { status: 403, reason: 'only a program on this computer may connect' };
  if (!loopbackHost(typeof req.headers.host === 'string' ? req.headers.host : undefined)) return { status: 403, reason: 'the Host must be 127.0.0.1 or localhost' };
  if (FORWARDED.some(name => req.headers[name] !== undefined)) return { status: 403, reason: 'requests through a proxy are not served' };
  const site = req.headers['sec-fetch-site'];
  if (typeof site === 'string' && site !== 'same-origin' && site !== 'none') return { status: 403, reason: 'cross-site request' };
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let host = '';
    try { host = new URL(origin).host.toLowerCase(); } catch { /* the null origin and malformed values are refused below */ }
    if (!host || host !== String(req.headers.host ?? '').trim().toLowerCase()) return { status: 403, reason: 'cross-origin request' };
  }
  const type = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') return { status: 415, reason: 'the body must be application/json' };
  const length = Number(req.headers['content-length']);
  if (Number.isFinite(length) && length > MCP_BODY_BYTES) return { status: 413, reason: `the body may be at most ${MCP_BODY_BYTES} bytes` };
  return null;
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': String(Buffer.byteLength(text)), ...headers });
  res.end(text);
}
const failure = (id: unknown, code: number, message: string, data?: unknown) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } });

/** The request listener for `MCP_PATH`. */
/**
 * Says in the recorder's window why a request to the door was refused, at most once a minute for each reason: an app that is turned away
 * (from WSL or a container, with a browser's headers) shows the person the reason, and a page that keeps knocking cannot fill the window.
 */
export function refusalLog(log: (line: string) => void, now: () => number = Date.now): (reason: string) => void {
  const said = new Map<string, number>();
  return reason => {
    const t = now(), last = said.get(reason);
    if (last !== undefined && t - last < 60_000) return;
    if (said.size >= 32) said.clear();
    said.set(reason, t);
    log(`mcp: refused a request: ${reason} (said at most once a minute)`);
  };
}

/** The door's request listener, and where the server's own guard says what it refused at the door's path. */
export type McpRoute = ((req: IncomingMessage, res: ServerResponse) => void) & { refused(reason: string): void };

export function mcpServer({ info, instructions, tools, log = line => console.log(line), now = Date.now }: McpOptions): McpRoute {
  const refused = refusalLog(log, now);
  const byName = new Map(tools.map(tool => [tool.name, tool]));
  const listed = tools.map(({ name, title, description, inputSchema, annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }) => ({ name, title, description, inputSchema, annotations: { title, ...annotations } }));
  const discover = { resultType: 'complete', supportedVersions: [...MODERN_VERSIONS, ...LEGACY_VERSIONS], capabilities: { tools: {} },
    _meta: { [SERVER_INFO_KEY]: info }, instructions, ttlMs: LIST_TTL_MS, cacheScope: 'public' };
  // The calls of the last minute, and each lane's turn: one call runs, at most MCP_QUEUE wait.
  const recent: number[] = [];
  const turns = { recorder: { running: false, waiting: [] as (() => void)[] }, members: { running: false, waiting: [] as (() => void)[] } };

  const call = async (params: Json): Promise<{ error: { code: number; message: string } } | { result: Json }> => {
    const name = params.name, args = params.arguments ?? {};
    const tool = typeof name === 'string' ? byName.get(name) : undefined;
    if (!tool) return { error: { code: INVALID_PARAMS, message: `Unknown tool: ${typeof name === 'string' ? name.slice(0, 80) : String(name)}` } };
    const answer = (text: string, isError = false): { result: Json } => ({ result: { content: [{ type: 'text', text }], isError } });
    if (!isObject(args)) return answer(JSON.stringify({ error: 'arguments must be an object' }), true);
    const t = now();
    while (recent.length && recent[0]! <= t - 60_000) recent.shift();
    if (recent.length >= MCP_CALLS_PER_MINUTE) {
      const wait = Math.max(1, Math.ceil((recent[0]! + 60_000 - t) / 1000));
      log(`mcp: ${tool.name} refused, ${MCP_CALLS_PER_MINUTE} calls in the last minute`);
      return answer(JSON.stringify({ status: 'rate_limited', error: `at most ${MCP_CALLS_PER_MINUTE} calls a minute; try again in ${wait} s`, retryAfterSeconds: wait }), true);
    }
    const lane = typeof tool.lane === 'function' ? tool.lane(args) : tool.lane ?? 'recorder', turn = lane === 'none' ? null : turns[lane];
    if (turn?.running) {
      if (turn.waiting.length >= MCP_QUEUE) {
        log(`mcp: ${tool.name} refused, busy`);
        return answer(JSON.stringify({ status: 'busy', error: 'the recorder is answering other calls; try again in a second', retryAfterSeconds: 1 }), true);
      }
      await new Promise<void>(resolve => turn.waiting.push(resolve));
    } else if (turn) turn.running = true;
    recent.push(t);
    const started = performance.now();
    try {
      const out = await tool.run(args);
      log(`mcp: ${tool.name} ${Math.round(performance.now() - started)} ms, ${out.text.length} chars${out.isError ? ', error' : ''}`);
      return answer(out.text, out.isError === true);
    } catch (error) {
      log(`mcp: ${tool.name} failed: ${error instanceof Error ? error.message : String(error)}`);
      return answer(JSON.stringify({ error: 'internal error in the recorder; the call can be tried again' }), true);
    } finally { if (turn) { const next = turn.waiting.shift(); if (next) next(); else turn.running = false; } }
  };

  const respond = async (req: IncomingMessage, res: ServerResponse, message: unknown): Promise<void> => {
    if (Array.isArray(message)) return send(res, 400, failure(null, INVALID_REQUEST, 'batches are not supported'));
    if (!isObject(message) || message.jsonrpc !== '2.0') return send(res, 400, failure(null, INVALID_REQUEST, 'not a JSON-RPC 2.0 message'));
    const method = message.method;
    // A response to a request this server never sends, or a notification: nothing to answer.
    if (typeof method !== 'string') return 'result' in message || 'error' in message ? void send202(res) : send(res, 400, failure(null, INVALID_REQUEST, 'no method'));
    if (!('id' in message)) return send202(res);
    const id = message.id;
    if (!(typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)))) return send(res, 400, failure(null, INVALID_REQUEST, 'the id must be a string or a number'));
    if (message.params !== undefined && !isObject(message.params)) return send(res, 400, failure(id, INVALID_PARAMS, 'params must be an object'));
    const params: Json = isObject(message.params) ? message.params : {};
    const meta = isObject(params._meta) ? params._meta : null;
    const version = meta && typeof meta[VERSION_KEY] === 'string' ? meta[VERSION_KEY] as string : null;
    const header = (name: string): string | undefined => { const value = req.headers[name]; return typeof value === 'string' ? value.trim() : undefined; };

    if (version !== null) {
      // The stateless revision: the version in every request, the headers saying the same as the body.
      if (!MODERN_VERSIONS.includes(version)) return send(res, 400, failure(id, UNSUPPORTED_VERSION, 'Unsupported protocol version', { supported: MODERN_VERSIONS, requested: version }));
      const agree = (name: string, value: unknown): boolean => { const said = header(name); return said === undefined || said === value; };
      if (!agree('mcp-protocol-version', version)) return send(res, 400, failure(id, HEADER_MISMATCH, 'the MCP-Protocol-Version header does not match _meta'));
      if (!agree('mcp-method', method)) return send(res, 400, failure(id, HEADER_MISMATCH, 'the Mcp-Method header does not match the method'));
      if (method === 'tools/call' && !agree('mcp-name', params.name)) return send(res, 400, failure(id, HEADER_MISMATCH, 'the Mcp-Name header does not match the tool'));
      if (method === 'server/discover') return send(res, 200, { jsonrpc: '2.0', id, result: discover });
      if (method === 'tools/list') return send(res, 200, { jsonrpc: '2.0', id, result: { resultType: 'complete', tools: listed, ttlMs: LIST_TTL_MS, cacheScope: 'public' } });
      if (method === 'tools/call') {
        const out = await call(params);
        return 'error' in out ? send(res, 400, failure(id, out.error.code, out.error.message)) : send(res, 200, { jsonrpc: '2.0', id, result: { resultType: 'complete', ...out.result } });
      }
      return send(res, 404, failure(id, METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 80)}`));
    }

    // The revisions before it: `initialize` first, then the version in a header (absent from a client that predates the header).
    const said = header('mcp-protocol-version');
    if (said !== undefined && method !== 'initialize' && !LEGACY_VERSIONS.includes(said) && !MODERN_VERSIONS.includes(said)) {
      return send(res, 400, failure(id, INVALID_REQUEST, `Unsupported MCP-Protocol-Version: ${said.slice(0, 40)}`, { supported: [...LEGACY_VERSIONS] }));
    }
    if (method === 'initialize') {
      const asked = params.protocolVersion;
      const protocolVersion = typeof asked === 'string' && LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0]!;
      return send(res, 200, { jsonrpc: '2.0', id, result: { protocolVersion, capabilities: { tools: {} }, serverInfo: info, instructions } });
    }
    if (method === 'ping') return send(res, 200, { jsonrpc: '2.0', id, result: {} });
    if (method === 'server/discover') return send(res, 200, { jsonrpc: '2.0', id, result: discover });
    if (method === 'tools/list') return send(res, 200, { jsonrpc: '2.0', id, result: { tools: listed } });
    if (method === 'tools/call') {
      const out = await call(params);
      return send(res, 200, 'error' in out ? failure(id, out.error.code, out.error.message) : { jsonrpc: '2.0', id, result: out.result });
    }
    return send(res, 200, failure(id, METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 80)}`));
  };

  const route = (req: IncomingMessage, res: ServerResponse): void => {
    const refusal = mcpRefusal(req);
    if (refusal) {
      send(res, refusal.status, failure(null, INVALID_REQUEST, refusal.reason), refusal.allow ? { allow: 'POST' } : {});
      if (refusal.status === 413) req.resume();
      // A GET is how an older client asks for a stream it may do without: the 405 is the protocol's answer, not a problem to report.
      if (!refusal.allow) refused(refusal.reason);
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0, over = false;
    req.on('data', (chunk: Buffer) => {
      if (over) return;
      size += chunk.length;
      if (size > MCP_BODY_BYTES) { over = true; send(res, 413, failure(null, INVALID_REQUEST, `the body may be at most ${MCP_BODY_BYTES} bytes`), { connection: 'close' }); req.resume(); return; }
      chunks.push(chunk);
    });
    req.on('error', () => { if (!res.headersSent) res.destroy(); });
    req.on('end', () => {
      if (over) return;
      let message: unknown;
      try { message = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { send(res, 400, failure(null, PARSE_ERROR, 'the body is not valid JSON')); return; }
      respond(req, res, message).catch(error => {
        log(`mcp: request failed: ${error instanceof Error ? error.message : String(error)}`);
        if (!res.headersSent) send(res, 500, failure(null, -32603, 'internal error')); else res.end();
      });
    });
  };
  return Object.assign(route, { refused });
}

function send202(res: ServerResponse): void {
  res.writeHead(202, { 'cache-control': 'no-store', 'content-length': '0' });
  res.end();
}
