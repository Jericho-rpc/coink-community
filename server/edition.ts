import type { Application, Request, RequestHandler } from 'express';
import type { Store } from './store.ts';

export type ProductEdition = {
  id: 'commercial'; version?: string;
  gate?: RequestHandler;
  mount(app: Application, store: Store): void;
  authenticate?: RequestHandler;
  marketFilter?: (request:Request,feature:'payment'|'proposal'|'market')=>(path:string)=>boolean;
  allows?: (request:Request,feature:'agent'|'market'|'payment'|'proposal',route?:string)=>boolean;
  researchStats?:(run:string,record:{duration:number;status:string;tools:readonly {name:string;state:string;reused?:boolean}[]})=>void;
  researchSteps?:()=>number;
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
