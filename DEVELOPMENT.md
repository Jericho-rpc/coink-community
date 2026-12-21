# Development · Community
Node 24.14+ / npm / Git. Run npm ci, npm run dev (127.0.0.1:5173), or npm run build and npm start. No hosted account required.

## One task per branch
Use the [project board](https://github.com/users/coinksi/projects/1) to agree ownership and dependencies. External contributors fork first. Keep origin pointing at the upstream project and push to your fork. See [Contributing](CONTRIBUTING.md#modules) for the module map and current base.

    git fetch origin main
    git worktree add -b feature/128-news-filter ../news-filter origin/main
    cd ../news-filter
    node tools/team.mjs status
    node tools/team.mjs claim 128-news-filter core packages/news/Feeds17.tsx

Run npm ci in each worktree. Use a distinct PORT and DATA_DIR (for example 5191 and ./data/dev-5191); do not link data directories. Use extend with additional paths before touching shared files. Run node tools/team.mjs check 128-news-filter before and after a scoped commit. Run node --import tsx scripts/verify.mjs and npm run build. Push the task branch and open a draft PR. Local locks only coordinate worktrees in one clone.

After owner squash: git fetch origin main, then node tools/team.mjs release 128-news-filter merged PR_NUMBER (GitHub CLI required). The PR must match the head, branch and base. Keep the branch until merged. Remove only clean, released worktrees.

## Public regression cases
Use tests/contracts, tests/integration or packages/<module>/tests, with short lowercase .test.ts or .spec.ts filenames. Only synthesized data in source files is permitted. No provider keys, production dumps or paid calls. Run a case with node --import tsx --test tests/contracts/market.test.ts. Git archive excludes test trees; clone the repository to run them.

## Local launchers

Windows: `CoinK.cmd` prepares a missing build and starts the server. `CoinK.cmd install` reinstalls from the lockfile. Run `CoinK.cmd upgrade` **inside a new release directory**; this prepares the new version without touching the old installation. Follow [migration instructions](public/guide.html#backup) before starting. The launcher never replaces a populated data directory or generates replacement keys. For systems with restricted scripts use the manual npm commands above.

Linux Docker Engine (host networking) or Docker Desktop with host networking explicitly enabled: `docker build -t coink-local .` then `docker run --rm --init --network host --mount source=coink-data,target=/workspace/data coink-local`. Open http://127.0.0.1:5173. The service still binds only to loopback. Bridge-mode port forwarding is not supported. Do not use a shared host. Supply your own `--env-file` at run time for optional configuration; protect it separately. Stop the container before copying the volume. Do not run two versions on the same volume.

`npm run build` writes `artifacts/entry-sizes.json`, measuring each Vite entry with and without its static dependency graph; dynamically imported modules are separate. To use installed Chrome instead of bundled Chromium with scripts/browser-check.mjs set COINK_BROWSER_CHANNEL=chrome and COINK_BROWSER_DEPS to a separate Playwright installation root.
