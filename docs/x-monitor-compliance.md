# X Monitor · data flow and third-party notes / 数据流与第三方说明

For reviewers. This file states what the optional **X Monitor** column in News does with data and what it depends on. It is not shown in the product UI and is not legal advice.
供审核者参考：说明可选的「推特监控」栏如何处理数据、依赖什么。不在产品界面中展示，也不构成法律意见。

## What it does / 功能

- Adds a fourth column to News. The account list is empty by default; **nothing is requested until the user adds an account** (maximum 20).
- For each account the local server asks the public FxEmbed API for the account's recent posts every 30 seconds while the page is visible, and shows them with the account's last post time and the round-trip time of the latest request.
- Read-only. It never posts, follows, likes or signs in.

## Data flow / 数据流

| Data | From → to | Notes |
|---|---|---|
| Screen names the user typed, and the numeric id returned for them | Local CoinK server → `https://api.fxtwitter.com` | Fixed host. Only names matching `^[A-Za-z0-9_]{1,15}$` and numeric ids reach the request path. No cookies, tokens, API keys, user ids or headers beyond `Accept` are sent. |
| Public post data (text, time, author name, media links, counters) | `api.fxtwitter.com` → local server → browser | The server keeps only the fields the column renders. Links are rebuilt as `https://x.com/<handle>/status/<id>`; media and avatar links are accepted only from `*.twimg.com` over HTTPS. |
| Avatars and image thumbnails | Browser → `pbs.twimg.com` | Loaded directly by the browser, so that host sees the visitor's IP address. Sent with `referrerPolicy=no-referrer`. Allowed by the existing page policy (`img-src … https:`). The browser never calls `api.fxtwitter.com` itself (`connect-src` does not allow it). |

Requests leave from the machine running the local server, or through the proxy configured by the standard environment variables used by `npm run dev` / `npm start` (`--use-env-proxy`).

## What is stored / 存储

- **Browser (scoped local storage):** `news.x.accounts.v1` (the account list) and `news.x.replies.v1` (show-replies switch).
- **Server:** memory only. Per account: numeric id, up to 40 recent posts and the round-trip time of the latest request. Nothing is written to disk, no database table is added, and everything is cleared when the server stops.
- Bookmarks, read marks, translation and search history are not supported for these posts.

## Third-party dependency / 第三方依赖

- The data source is the **public FxEmbed instance**. It is an unofficial service with no stated service level. The same data is not available from a documented, free, keyless X API.
- In prototype testing on 2026-12-21/22 the instance returned intermittent 404/500 responses for some accounts and some accounts (for example ones that are suspended, restricted or renamed) could not be resolved at all. The cause was not established. The column therefore shows per-account state, keeps the last good data for up to 30 minutes, backs off per account, and stops retrying persistently unresolvable accounts more often than every 30 minutes.
- Request volume is at most about two timeline requests per account per minute (20 accounts → about 40 per minute from one IP), plus an id lookup per account per day or after repeated failures. FxEmbed's public documentation describes a limit of 1,000 requests per minute per IP; this was read, not independently verified.
- If FxEmbed is changed, rate limited or shut down, the column degrades to its error state and the rest of News is unaffected.

## Terms of use / 使用条款

The feature relies on a third-party service that retrieves content published on X. X's terms may restrict automated access to or reuse of that content. **The current X terms were not reviewed against this feature**; the owner should assess whether this is acceptable for the community edition before release.

## Known limitations / 已知限制

- After the first load the server asks FxEmbed only for posts newer than the newest one it holds (`since`). Measured against the public API: it answers 204 when nothing is newer, otherwise it returns the whole page. A repost of an older post is therefore not detected until a newer post appears.
- A repost carries the original post's timestamp, so it is shown but never used as the account's "last post".
- The speed figures are the round-trip time, in milliseconds, of the most recent request from the local server to FxEmbed (including reading the response). They describe the connection to the data source, not how quickly a post appeared on X. The figure beside the column title is the lowest of the latest measurements among the monitored accounts during the last ten minutes. A request that gets no response (timeout, network error) does not replace the previous figure.
- Posts published within the same second as the newest known post can be missed by the `since` check.
- There is no push. Real-time delivery is out of scope for the community edition.

## Removing it / 移除

The server route is mounted by a single line, `mountX(app)`, in `packages/news/wire-routes.ts`; the column is rendered by one element in `packages/news/Feeds17.tsx`. Removing both, and the `x-*` files in `packages/news/`, returns News to its previous behaviour. No other module imports them.
