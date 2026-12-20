import type { ComponentType } from 'react';
import type { Story, WireResult, WireFeed, WireSort } from '../news/wire';
import type { WalletSession } from '../wallet/wallet';
import type { Quote402 } from './data-market';
export type NewsAdapter = (feed: WireFeed, active: boolean, rest: WireResult<Story[]> | undefined, sort: WireSort, retry: (fn: (n:number)=>number)=>void) => { value?: WireResult<Story[]>; state: string };
export type MarketActions = {
  connected?: WalletSession; showWallet(): void;
  session: { current: WalletSession | null | undefined };
  verify(id:string, params:Record<string,string>, quote:Quote402): void;
};
export type WorkspaceExtensions = {
  useNewsUpdates: NewsAdapter;
  MarketActions: ComponentType<MarketActions>;
  Feedback: ComponentType<{admin:boolean;close():void}>;
};
