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
