/**
 * What the Run locally panel hands an AI assistant (Karl, 2026-12-04: a prompt to copy "for your AI that guides the AI to clone the repository
 * and set it up locally in the smoothest, most direct, easiest, best practices way"), and the same steps as commands for a person. English on
 * every page, as Copy for AI is: the assistant reads it, and a translation would turn commands, flags and the server's own words into others.
 * The person's language is asked for in one line at the end. Worked out over three rounds with two other assistants and an advisor, then tried
 * by two assistants on a fresh copy; the reasons for each step are in Research_Findings.md. Pure, so the words are tested
 * (tests/app-run-local.test.mts).
 *
 * What it rests on, each said once: the start script is `npm run live` (package.json; the build's own scripts start the same file after
 * building), Node.js loads `node:sqlite` without a flag from 22.13 and 23.4 (`src/server/node-support.mts`, which the start script checks),
 * the server keeps its recordings in `data/runtime/` of the folder it starts in, answers `/api/health` with its service's name and lists each
 * exchange's state under `statuses` of `/api/v2/state`, listens on 127.0.0.1:8787 unless `PORT` says otherwise, and serves its read-only
 * door for AI apps at `/mcp` (step 8; ai-connect/prompt.ts is the prompt that connects one).
 */

/** The repository the prompt and the panel point at. */
export const REPO_URL = 'https://github.com/Karlheinzniebuhr/LiquidityMapperFast';
/** The setup guide in the repository, for what the prompt leaves to it (errors, each system's details). */
export const GUIDE_URL = `${REPO_URL}/blob/master/docs/run-locally.md`;
/**
 * What the panel's table says, for Bitcoin: the venues the website's page reads itself (BROWSER_VENUES) and the venues a local server offers (its
 * catalogue and its own connectors). Numbers here rather than imports, so the page does not load the server's tables: the test holds them to both.
 */
export const WEBSITE_VENUES = 12;
export const LOCAL_VENUES = 29;
/** Where a copy started with the defaults is, on its Bitcoin page (the server's own port unless `PORT` says otherwise). */
export const LOCAL_ADDRESS = 'http://127.0.0.1:8787/?coin=BTC';

/** The English name of each of the page's languages, for the line that asks the assistant to answer in it (its own name follows, from LANGUAGES). */
const ENGLISH_NAMES: Readonly<Record<string, string>> = {
  es: 'Spanish', de: 'German', fr: 'French', pt: 'Portuguese', it: 'Italian', ru: 'Russian', uk: 'Ukrainian', tr: 'Turkish',
  zh: 'Simplified Chinese', ja: 'Japanese', ko: 'Korean',
};

/** The prompt itself, without the line about the language. */
export const SETUP_PROMPT = `Help me install or update LiquidityMapperFast on my computer. Its local server records Bitcoin order books, trades and flow while the computer is awake and online, even with no browser tab open.
Official code (free, MIT licence): ${REPO_URL}
No account, API key or .env file is needed. Other coins keep reading the exchanges in my browser.

How to work
- If you can run commands on my computer, do the setup and say in a sentence what each stage does. Ask before you install software or change system settings; never use sudo or administrator rights.
- If you only have chat or a cloud sandbox, do not install it there. Ask which OS and terminal I use, give me one command at a time with what it should print, and wait for my output.
- If your sandbox blocks git, npm or the exchanges, ask for my approval to run that command outside it, through your tool's own approval request. If your tool cannot ask, I decline, or a firewall blocks it, stop and give me the commands for my own terminal.
- Setup only: use the code as shipped, skip the tests, leave .env files alone, and never stop a program you did not start.

Steps
1. Run git --version, node --version and npm --version. Node.js must be 22.13 or later on the 22 line, or 23.4 or later; for a new install take the current LTS. If one is missing or too old, ask me first, then use https://nodejs.org/en/download, https://git-scm.com/downloads or a version manager I already have.
2. Look for an existing clone first; ask me instead of searching the disk.
   New copy, in a folder under my home directory that OneDrive, iCloud or Dropbox does not sync:
   git clone ${REPO_URL}.git
   cd LiquidityMapperFast
   Existing copy: check that origin is the official repository, run git fetch origin and git status --short --branch, and ask me about local edits, commits or another branch. Already up to date: go to step 5, or to step 6 if its recorder is running. To update: if its recorder is running, ask me to stop it with Ctrl+C in its window, then run git pull --ff-only origin master and go on with step 3. Never delete data/runtime/, which holds the recorded history.
3. In the clone, run npm ci --include=dev, then npm run build (a few minutes). Keep every command in one environment (all Windows or all WSL). On Windows PowerShell, if npm is refused because running scripts is disabled, use npm.cmd. For any other error, show it to me and check docs/run-locally.md.
4. It listens on 127.0.0.1:8787, this computer only. If another program holds that port, leave it and set the PORT environment variable to a free port. Keep that port from then on: the page's saved settings belong to its address.
5. Start npm run live in a terminal window I can see that keeps running after you are gone, such as a new Windows Terminal tab or Terminal window, not hidden and not inside your own session. If you cannot open one, or my operating system would have to grant a permission for it, do not work around that: give me the exact commands for my terminal and wait until I report the line "LiquidityMapperFast local server listening at". A SQLite ExperimentalWarning is normal.
6. On the address it printed, /api/health must answer "service":"liquidity-mapper-fast-local", and within about 30 seconds /api/v2/state must list at least one entry under "statuses" as "live"; other states there ("connecting", "backoff", "mock", "unavailable" and so on) are normal.
7. Tell me plainly whether the recorder is running now. Then give me http://127.0.0.1:<port>/?coin=BTC (its status bar should say the data comes from the server), the folder, how to stop it (Ctrl+C in its window), how to start it again (npm run live in that folder, same port), how to update (ask you again), and how to remove it (stop it and delete the folder; copy data/runtime/ first to keep the history). Mention that it starts empty, records Bitcoin only, and a rolling week of history takes about 2 GB. To bring my layouts: on liquiditymapper.com use Layouts > Back up and restore… > Save a backup, then Restore a backup… on the local page.
8. Offer to connect an AI app to the recorder, so it can read the recording when I ask about the market: an MCP server at http://127.0.0.1:<port>/mcp (Streamable HTTP, no login), named liquiditymapper. If you are an AI app on this computer that can add MCP servers and I agree: list your servers first, add it for my user with your own command, and tell me whether I need a new session to use it. Otherwise tell me that the Connect AI button in the page's status bar has the steps.`;

/** The line that asks for the person's language: none for English. `native` is the language's own name (LANGUAGES in i18n.ts). */
export function replyLine(code: string, native: string): string {
  const english = ENGLISH_NAMES[code];
  return english ? `Please reply in ${english} (${native}).` : '';
}

/** What Copy for AI copies: the prompt, and the language line after it where the page is in another language. */
export function setupPrompt(code: string, native: string): string {
  const line = replyLine(code, native);
  return line ? `${SETUP_PROMPT}\n\n${line}` : SETUP_PROMPT;
}

/**
 * The setup as commands for a person, one to a line and each copied on its own: a block pasted whole runs on after a failed `cd` or build.
 * The last starts the recorder, the one command needed every time after.
 */
export const INSTALL_COMMANDS: readonly string[] = [`git clone ${REPO_URL}.git`, 'cd LiquidityMapperFast', 'npm ci --include=dev', 'npm run build', 'npm run live'];

/** Updating a copy, in its folder, once its recorder was stopped (Ctrl+C in its window): the history in data/runtime/ stays. */
export const UPDATE_COMMANDS: readonly string[] = ['git pull --ff-only origin master', 'npm ci --include=dev', 'npm run build', 'npm run live'];
