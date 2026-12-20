# Integration contracts

- Server: packages/contracts/edition.ts. IdentityAdapter gates access before routes. StorageAdapter scopes background workers and shutdown. ModelAdapter supplies research limits. UsageAdapter receives run receipts. DataAccessAdapter installs optional market services. Without an edition the local server uses its local permission checks.
- Browser: packages/contracts/workspace.ts. NewsAdapter accepts the current feed, active state, REST snapshot, sort and retry callback. WorkspaceExtensions supplies optional market actions and feedback. All modules must tolerate offline and paused states.
- GET /api/news?feed=important&sort=time selects latest-first. Default importance sorts by importance, source count, publication time and stable key. Times are epoch milliseconds. Keep the 24h window and minimum importance of 2.
- Use existing data and order endpoints for quote, explicit approval and readback. A quote is not payment. Do not retry unknown settlements or forward wallet signatures to an agent. New scopes require explicit approval. Agent tool definitions live in packages/agent-api in the public core.
- GET /api/health reports product version and availability. It does not establish account eligibility. Coordinate changes with both applications; add fields compatibly and preserve previous data readers.
