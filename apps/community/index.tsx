import type { ReactNode } from 'react';
import { setStorageScope } from '../../src/storage';
import { useText } from '../../src/language';
export { default as SettingsForm } from '../../src/components/SettingsForm';

export function EditionBoundary({ children }: { children: ReactNode }) {
  setStorageScope('community');
  return children;
}

export function AccountMenu() {
  const t=useText();
  return <div className="local-space" title={t('本地工作区','Local workspace')}><span className="local-avatar coink-cat"><img src="/coink-cat.jpeg" alt=""/></span><div><b>{t('本地工作区','Local workspace')}</b></div></div>;
}

export function Requests(_: {initial?:string;visit:(name:string)=>void}){return <a href="https://github.com/coinksi/coink-community/issues/new">GitHub Issues ↗</a>}

export { useNewsUpdates } from '../../packages/news/polling';
export { Feedback, MarketActions } from './market';
