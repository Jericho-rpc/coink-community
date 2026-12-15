import { replyLine } from '../run-local/prompt.ts';

/**
 * What the Connect AI panel hands an AI app (Karl, 2026-12-04: a button, a pop-up, and a prompt that guides the person's own agent to connect
 * to the MCP server of the copy they run), and the same lines for a person. English on every page, as Run locally's prompt is: the app reads
 * it, and a translation would turn its commands and the server's own words into others; the person's language is asked for in one line at
 * the end. Worked out with the advisor (an app in a sandbox, in WSL or a container, a server added before, a settings file overwritten); the
 * reasons are in Research_Findings.md. Pure, so the words are tested (tests/app-ai-connect.test.mts).
 *
 * What it rests on: the recorder answers `/api/health` with its service's name, `"mcp":"/mcp"` while its door is open and the port it listens
 * on (v2/api.mts), and the door (v2/mcp.mts) answers programs on this computer only, over Streamable HTTP with no login, with the
 * tools of mcp-tools.mts (`get_coverage` first).
 */

/** The name an app gives the server: one name everywhere, so a second setup finds the first. */
export const MCP_NAME = 'liquiditymapper';

/** The address an app adds: the recorder's own port on the loopback address, whatever address the page came through. */
export const mcpUrl = (port: number, path = '/mcp'): string => `http://127.0.0.1:${port}${path}`;
/** Where the app checks that the recorder runs and has the door. */
export const healthUrl = (port: number): string => `http://127.0.0.1:${port}/api/health`;

/**
 * The apps whose own command adds a server for the whole user, each line checked against the app's help or its documentation (2026-12-04):
 * Claude Code's and Codex's help on this computer, Gemini CLI's documentation (`--scope` defaults to the project there), the Antigravity
 * CLI's help (it takes an http URL as it is). An editor (VS Code, Cursor) adds one in its own settings, which have changed form more than once:
 * the panel and the prompt say what to add, never a file to paste over.
 */
export const CONNECT_APPS: readonly { app: string; command(url: string): string }[] = [
  { app: 'Claude Code', command: url => `claude mcp add --transport http --scope user ${MCP_NAME} ${url}` },
  { app: 'Codex', command: url => `codex mcp add ${MCP_NAME} --url ${url}` },
  { app: 'Gemini CLI', command: url => `gemini mcp add --transport http --scope user ${MCP_NAME} ${url}` },
  { app: 'Antigravity CLI', command: url => `agy mcp add ${MCP_NAME} ${url}` },
];

/** The prompt itself for the recorder on `port`, without the line about the language. */
export function connectPromptText(port: number, path = '/mcp'): string {
  const url = mcpUrl(port, path);
  return `Connect yourself to LiquidityMapperFast on my computer, so you can read its Bitcoin recording when I ask about the market.
Its recorder has an MCP server (Streamable HTTP, no login or key): ${url}
It answers only programs on this computer, and nothing you ask it changes the recording.

Who can do this
- An AI app on this computer that can add MCP servers (Claude Code, Codex, Gemini CLI, VS Code, Cursor and similar), running in the same environment as the recorder. From WSL, a container, a virtual machine or a remote session it is not reachable while the recorder runs outside it.
- If you are a chat in a browser or run in the cloud, you cannot reach 127.0.0.1 on my computer: say so, and tell me to paste this into an AI app on my computer.

How to work
- If your sandbox blocks a step, that does not mean the recorder is down: ask for my approval to run it outside the sandbox through your tool's own approval request, or ask me to open the address in my browser and tell you what it shows.
- Add the server with your own command for it, and check that command's help first. Edit a settings file only if there is no command, and ask me first: add one entry beside the servers already there, never replace the file.
- Do not change the recorder, its folder, its data or any .env file, and never make it reachable from outside this computer (no tunnel, proxy, port forwarding or 0.0.0.0).

Steps
1. Open ${healthUrl(port)}. It must answer "service":"liquidity-mapper-fast-local" and "mcp":"${path}". No answer: the recorder is not running; tell me to start it (npm run live in its folder, in a window that stays open) and stop. An answer without "mcp": the recorder was started before its last update; tell me to stop it with Ctrl+C in its window and start it again with npm run live (or to update it first with the page's Run locally button), and stop.
2. List your MCP servers. One named ${MCP_NAME} with this address: it is already added, go to step 4. One named ${MCP_NAME} with another address: ask me before you replace it.
3. Add an MCP server named ${MCP_NAME} with the address above, for my user rather than one project. The usual commands, for reference:
${CONNECT_APPS.map(({ app, command }) => `   ${app}: ${command(url)}`).join('\n')}
   An editor (VS Code, Cursor and others): in its MCP settings, a server reached over HTTP with this name and address.
4. Most apps load a new server only in a new session. If its tools (get_coverage and the others) are not available to you yet, tell me to start a new session and ask there; do not send requests to the address by hand. If they are, call get_coverage and tell me in two sentences what it records.
5. Tell me in one line how to remove it again (your own command for that).`;
}

/** What Copy for AI copies: the prompt, and the language line after it where the page is in another language. */
export function connectPrompt(port: number, path: string, code: string, native: string): string {
  const text = connectPromptText(port, path), line = replyLine(code, native);
  return line ? `${text}\n\n${line}` : text;
}
