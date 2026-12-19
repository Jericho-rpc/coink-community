import express, { type Application } from 'express';
import { resolve } from 'node:path';
import { ORDER_FLOW_ASSETS_PATH, ORDER_FLOW_TERMINAL_PATH } from '../shared/order-flow-terminal.ts';
import { MAP_ROOT } from '../shared/liquidity-map.ts';

export function attachProductionFrontend(app: Application, directory: string) {
  const root = resolve(directory);
  app.use(express.static(root, {
    dotfiles: 'deny', index: false,
    setHeaders: (response, path) => {
      if (path.includes('/assets/') || path.includes('\\assets\\')) response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }));
  // A stale import must fail as a resource, rather than receive the SPA HTML
  // with status 200 and potentially cache that response under an asset URL.
  app.use(['/assets', MAP_ROOT, ORDER_FLOW_ASSETS_PATH, ORDER_FLOW_TERMINAL_PATH], (_request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.status(404).type('text/plain').send('页面资源已更新，请重新加载页面。');
  });
  app.get('/{*path}', (_request, response) => {
    response.setHeader('Cache-Control', 'no-cache');
    response.sendFile('index.html', {root, dotfiles: 'deny'});
  });
}
