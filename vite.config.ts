import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import express from 'express';
import { resolve } from 'node:path';
import { coinkEnv } from './shared/legacy-coink';
const edition = coinkEnv(process.env, 'VITE_COINK_BUILD_EDITION') === 'commercial' ? 'commercial' : 'community';
const terminal = resolve('third-party/order-flow-screener');
export default defineConfig({
  plugins: [react(), {
    name: 'coink-liquidity-dev',
    apply: 'serve',
    configureServer(server) {
      const directory=resolve('dist',edition,'liquidity');
      if(!existsSync(resolve(directory,'index.html')))execFileSync(process.execPath,[resolve('scripts/build-liquidity.mjs'),edition],{stdio:'inherit',windowsHide:true});
      const files=express();
      files.use(express.static(directory,{index:false,fallthrough:false}));
      server.middlewares.use('/liquidity',files);
    },
  }, {
    name: 'order-flow-license-notices',
    apply: 'build',
    async generateBundle() {
      const sdks = ['binance', 'bitget-api', 'bybit-api', 'coinbase-api', 'gateio-api', 'kucoin-api', 'okx-api', '@siebly/htx-api', '@siebly/hyperliquid-api', '@siebly/kraken-api'];
      const libraries = ['react-grid-layout', 'react-resizable', 'zustand', 'orderflow-lucide', 'events', 'buffer', 'base64-js', 'ieee754', 'axios'];
      const notices = [
        ['TradingView Lightweight Charts™',resolve('third-party/lightweight-charts/NOTICE')],
        ['Lightweight Charts / Apache-2.0',resolve('third-party/lightweight-charts/LICENSE')],
        ['LiquidityMapperFast / Karl · MIT', resolve('third-party/liquidity-mapper-fast/LICENSE')],
        ['Flowsurface indicator-engine · anchored VWAP TypeScript adaptation · Apache-2.0', resolve('third-party/flowsurface-indicator-engine/LICENSE')],
        ['TradingAgents · Copyright 2026 Tauric Research · Apache-2.0', resolve('third-party/tradingagents/LICENSE')],
        ['Order Flow Screener / zadescoxp · Apache-2.0', resolve(terminal, 'LICENSE')],
        ['Geist and Geist Mono · SIL Open Font License', resolve(terminal, 'assets/fonts/OFL-Geist.txt')],
        ...sdks.map(name => [name, resolve('node_modules', name, 'LICENSE.md')]),
        ...libraries.map(name => [name, resolve('node_modules', name, 'LICENSE')]),
      ];
      const text = await Promise.all(notices.map(async ([name, path]) => `${name}\n${'='.repeat(name.length)}\n\n${(await readFile(path, 'utf8')).trim()}`));
      this.emitFile({ type: 'asset', fileName: 'order-flow-assets/licenses.txt', source: text.join('\n\n') + '\n' });
    },
  }],
  resolve: { alias: [
    // The website owns its entry and the presentation slots used by the shared research workspace.
      { find: /^\/src\/main\.tsx$/, replacement: resolve('src/ui/terminal/main.tsx') },
      { find: /^\.\/(AgentAnswer|QuoteInvitation|RequestPurpose)$/, replacement: resolve('src/ui/terminal/$1.tsx') },
    { find: '@coink/edition', replacement: resolve('src/edition-community.tsx') },
    { find: /^@\//, replacement: `${terminal}/` },
    { find: /^(?:node:)?https$/, replacement: resolve(terminal, 'lib/shims/https.vite.ts') },
    { find: /^(?:node:)?crypto$/, replacement: resolve(terminal, 'lib/shims/crypto.vite.ts') },
  ] },
  define: { __COINK_BUILD_EDITION__: JSON.stringify(edition) },
  server: {
    host: '127.0.0.1',
    watch: { ignored: ['**/dist/**', '**/artifacts/**', '**/data/**'] },
  },
  build: {
    outDir: `dist/${edition}`,
    emptyOutDir: true,
    manifest: true,
    rollupOptions: { input: { coink: resolve('index.html'), orderFlowTerminal: resolve('order-flow-terminal.html') }, output: { onlyExplicitManualChunks: true, manualChunks(id) {
      const path = id.replaceAll('\\', '/');
      if (/\/node_modules\/(react|react-dom|scheduler)\//.test(path) || path.includes('commonjsHelpers')) return 'react';
      if (path.includes('/node_modules/lightweight-charts/')) return 'chart';
      if (/\/node_modules\/(react-markdown|remark-gfm)\//.test(path)) return 'markdown';
    } } },
  },
});
