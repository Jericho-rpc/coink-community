import type { Application, Request, RequestHandler } from 'express';
import type { Store } from './store.ts';

export type ProductEdition = {
  id: 'commercial';
  mount(app: Application, store: Store): void;
  authenticate?: RequestHandler;
  canEditNews?: (request: Request) => boolean;
  startBackground?: (store: Store, startLocalWorkers: (workspaceStore: Store) => Array<() => void>) => () => void;
  close?: () => void;
};

export type PublicEditionInfo = {
  edition: 'community' | 'commercial';
  product: 'Coink';
  accountRequired: boolean;
  accountEnabled: boolean;
};
