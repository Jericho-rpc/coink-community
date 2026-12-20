/**
 * Whether this Node.js loads `node:sqlite` without a flag, which every store of the server needs: from 22.13.0 on the 22 line and from 23.4.0
 * on (22.5 to 22.12 and 23.0 to 23.3 had it behind `--experimental-sqlite`). Pure and free of imports, so a start script can say so in words
 * before it imports anything that loads `node:sqlite` (an older Node stops there with ERR_UNKNOWN_BUILTIN_MODULE).
 */
export function loadsSqlite(version: string): boolean {
  const [major = 0, minor = 0] = version.replace(/^v/, '').split('.').map(part => Number.parseInt(part, 10) || 0);
  return major > 23 || (major === 23 && minor >= 4) || (major === 22 && minor >= 13);
}

/** What a start script prints, and exits on, under a Node.js that cannot run the server (22.12 and 23.2 alike: "22.13 or newer" would let 23.2 pass). */
export const NODE_TOO_OLD = (version: string): string =>
  `LiquidityMapperFast needs Node.js 22.13 or later on the 22 line, or 23.4 or later; this is ${version}. Install the current LTS from https://nodejs.org/en/download, then start it again.`;
