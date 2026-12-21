# CoinK Community · 1.9

The app entry resolves @coink/edition to apps/community. Local configuration, data and model credentials work without an account. Server startup is server/index.ts. npm workspaces under packages/ contain the canonical implementation of each migrated module. Previous src/, shared/ and server/ paths re-export moved entrypoints for compatibility. Remaining services and styles there support the modules. Avoid cycles and direct edition imports: route product differences through injected contracts.

| Workspace | Responsibility |
|---|---|
| terminal / order-flow | Chart, navigation, footprints and order flow UI |
| market-data / news | Market metadata, prices, stories, feed refresh and sorting |
| data-market / wallet | Provider catalog, keys, single-query quotes and browser approval |
| ai-research / agent-api | Agent investigation, evidence, streaming, MCP and REST |
| contracts / ui / local-storage | Shared types, visual controls and scoped storage |

The chart engine and upstream notices stay under third-party. npm run build compiles the separate chart toolchain from its lock. No other repository or deployment credentials are required.

`index.html` points directly at `src/ui/terminal/main.tsx`. The boot module loads `@coink/terminal/App` or `@coink/news/MarketNews`; the terminal loads other workspaces through their public package names. `@coink/edition` supplies hosted/local navigation and the guide destination. Do not recreate the former root App or DataMarket. Toolbar, navigation and the authenticated health endpoint are maintained separately. `scripts/check-boundaries.mjs` rejects new package-to-host imports outside `scripts/host-imports.json`; reduce this migration inventory as consumers move. Do not regenerate it solely to satisfy a check.
