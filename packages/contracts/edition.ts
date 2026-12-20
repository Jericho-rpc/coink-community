import type { Application, Request, RequestHandler } from 'express';
import type { Store } from '../../server/store.ts';

export interface IdentityAdapter { authenticate?: RequestHandler; gate?: RequestHandler }
export interface StorageAdapter { startBackground?: (store: Store, startLocalWorkers: (workspaceStore: Store) => Array<() => void>) => () => void; close?: () => void }
export interface ModelAdapter { researchSteps?: () => number }
export interface UsageAdapter { researchStats?: (run:string,record:{duration:number;status:string;tools:readonly {name:string;state:string;reused?:boolean}[]})=>void }
export interface DataAccessAdapter {
  configureMarket?: import('../../server/data-market.ts').ConfigureMarket;
  allowOrigin?: (authority:string, primary?:string) => boolean;
}
export type ProductEdition = IdentityAdapter & StorageAdapter & ModelAdapter & UsageAdapter & DataAccessAdapter & {
  id: 'commercial'; version?: string;
  mount(app: Application, store: Store): void;
  marketFilter?: (request:Request,feature:'payment'|'proposal'|'market')=>(path:string)=>boolean;
  allows?: (request:Request,feature:'agent'|'market'|'payment'|'proposal',route?:string)=>boolean;
  canEditNews?: (request: Request) => boolean;
};

export type PublicEditionInfo = {
  edition: 'community' | 'commercial';
  product: 'Coink';
  accountRequired: boolean;
  accountEnabled: boolean;
};
