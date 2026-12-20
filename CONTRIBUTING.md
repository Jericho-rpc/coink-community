# 参与开发 · Contributing

[模块与分支 / Modules](#modules) · [任务看板 / Board](https://github.com/users/coinksi/projects/1) · [现有分支 / Branches](https://github.com/coinksi/coink-community/branches) · [提交 PR / Compare](https://github.com/coinksi/coink-community/compare)

**可以直接提交 PR。** Issue 用于记录需求、Bug 或需要讨论的问题；已有相关 Issue 时再关联。每个任务用一条短分支和独立工作树。

**No issue is required.** Use an issue for a request, bug or discussion. Link it when relevant. Use one short branch and worktree per task.

Read [Development](DEVELOPMENT.md), [Architecture](ARCHITECTURE.md), [Design](DESIGN.md) and [Security](SECURITY.md). Use a fork for contributions. Contributions to CoinK code are under Apache-2.0. Respect the Code of Conduct and upstream licenses.

## Modules

点击目录查看当前版本的代码。分支名是任务示例，不是固定开发线。接手前先查[分支列表](https://github.com/coinksi/coink-community/branches)和[进行中的 PR](https://github.com/coinksi/coink-community/pulls)，确认负责人，避免重复开发。已合并的分支不用重建。

Directories point to this revision. Branch names are examples, not permanent branches. Check active branches and PRs before taking over a task.

| 负责模块 / Area | 代码入口 / Source | 任务分支 / Task branch |
| --- | --- | --- |
| AI 分析 · AI research | [packages/ai-research](packages/ai-research/) | [feature/ai-analysis](https://github.com/coinksi/coink-community/branches?query=feature%2Fai-analysis) · 查找分支 / Find branch |
| 看盘 · Chart | [packages/terminal](packages/terminal/) | `feature/chart-workspace` · 示例 |
| 订单流 · Order flow | [packages/order-flow](packages/order-flow/) | `feature/order-flow` · 示例 |
| 行情 · Market feeds | [packages/market-data](packages/market-data/) | `feature/market-feed` · 示例 |
| 数据市场 · Data market | [packages/data-market](packages/data-market/) | `feature/data-market` · 示例 |
| 新闻 · News | [packages/news](packages/news/) | `feature/news-reader` · 示例 |
| 钱包 · Wallet | [packages/wallet](packages/wallet/) | `fix/wallet-reconnect` · 示例 |
| 外部 Agent · Agent API / MCP | [packages/agent-api](packages/agent-api/) | `feature/agent-api` · 示例 |
| 公共组件 · UI and themes | [packages/ui](packages/ui/) | `design/theme-system` · 示例 |
| 接口契约 · Contracts | [packages/contracts](packages/contracts/) | `refactor/contracts` · 示例 |
| 本地存储 · Local storage | [packages/local-storage](packages/local-storage/) | `feature/local-storage` · 示例 |
| 本地入口 · Local app | [apps/community](apps/community/) | `feature/local-installation` · 示例 |
| 公共服务 · Server | [server](server/) | `refactor/local-services` · 示例 |

AI 分析从 [工作台](packages/ai-research/ResearchDesk.tsx)、[流式回复](packages/ai-research/Streaming.tsx) 和 [研究引擎](packages/ai-research/agent.ts) 入手。Edit these implementations rather than compatibility exports.

## 接手已有任务 · Continue an assigned task

仅在对应分支仍存在时使用下面的命令（Node 24.14+）。若分支已合并，请从最新主线开始新任务。外部贡献者先 [Fork](https://github.com/coinksi/coink-community/fork)，下面的 origin 指向原仓库。

示例认领一个文件，按需替换；已认领的工作树不要重复认领。Use this checkout only while the branch is active. Adjust the claimed file to your scope. Fork first. Keep origin pointing at this repository.

```sh
git clone --branch feature/ai-analysis https://github.com/coinksi/coink-community.git coink-community
cd coink-community
node tools/team.mjs status
node tools/team.mjs claim ai-analysis research packages/ai-research/ResearchDesk.tsx
npm ci
npm run dev
```

AI 分析 / Research: http://127.0.0.1:5173/ai · 首次启动会构建图表 / The first start builds the chart.

## 新任务 · New work

唯一长期分支为 `main`。若 [v1.9 架构 PR #1](https://github.com/coinksi/coink-community/pull/1) 尚未合入，新目录的开发和 PR 暂以 `refactor/community-core` 为基线，将下方 `origin/main` 换为 `origin/refactor/community-core`。架构合入后同步最新主线，再核对 PR 差异。

Use `main` unless the architecture PR is still open. In that case, branch from and target `refactor/community-core` for changes to the new layout. From a local clone, adapt the example to your task and claim the actual files before editing:

```sh
git fetch origin
git worktree add --no-track -b feature/news-filter ../news-filter origin/main
cd ../news-filter
node tools/team.mjs status
node tools/team.mjs claim news-filter core packages/news/Feeds17.tsx
npm ci
npm run dev
```

任务分支用小写英文与短横线，可带 Issue 编号。Use a lower-case slug, optionally prefixed by the issue number, under `feature/`, `fix/`, `hotfix/`, `refactor/`, `perf/`, `design/`, `docs/`, `chore/`, `ci/` or `sync/`. Assign separate `PORT` and `DATA_DIR` values to concurrent worktrees.

## 提交与验收 · Pull requests

1. 提交前后运行 `node tools/team.mjs check news-filter`，替换为你的任务名。Check the claimed files before and after a scoped Conventional Commit.
2. 运行 `node --import tsx scripts/verify.mjs` 和 `npm run build`。Run the relevant checks and report untested cases.
3. 首次配置个人 Fork：将 `YOUR_NAME` 换成你的 GitHub 用户名。Add your fork once with `git remote add fork https://github.com/YOUR_NAME/coink-community.git`, then push with `git push -u fork HEAD`. 在原仓库提 Draft PR，写清行为变化、兼容性及验证结果。Open a draft PR against the agreed base, then mark it ready after checks pass.
4. 所有者审核后 squash 合并并清理分支。Only the owner merges. Merging does not deploy. Do not force-push main or share private logs, credentials, payment signatures or real conversations.
