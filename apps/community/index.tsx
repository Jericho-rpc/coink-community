import {applyStagedImport} from '../../src/browser-research-export';
import './onboarding.css';
import {useState,type ReactNode} from 'react';
import { setStorageScope } from '../../src/storage';
import { useText } from '../../src/language';
import {loadFeature} from '../../src/components/LoadFeature';
try{applyStagedImport()}catch{window.alert('浏览器资料未恢复，请检查存储空间。 Browser restore failed; check storage.')}
export const SettingsForm=loadFeature(()=>import('./SettingsForm'),'设置');

export function EditionBoundary({ children }: { children: ReactNode }) {
  setStorageScope('community');
  const t=useText();
  const [show,dismiss]=useState(()=>{try{return !localStorage.getItem('coink:welcome:1')&&['/','/chart'].includes(location.pathname)}catch{return false}});
  const close=()=>{dismiss(false);try{localStorage.setItem('coink:welcome:1','seen')}catch{}};
  return <>{children}{show&&<aside aria-label={t('首次使用','Getting started')} className="local-welcome">
    <strong>{t('开始使用 CoinK','Start with CoinK')}</strong>
    <p>{t('看盘、新闻和浏览器回测可直接使用。AI 需配置模型；套餐查询需数据源密钥，按次购买需钱包签名。','Charts, news and backtests work immediately. Configure a model for AI, a provider key for a plan, or a wallet for purchases.')}</p>
    <a href="/guide.html" target="_blank" rel="noreferrer" onClick={close}>{t('配置指南','Setup guide')}</a> <button type="button" className="button" onClick={close}>{t('知道了','Dismiss')}</button>
  </aside>}</>;
}

export function AccountMenu() {
  const t=useText();
  return <div className="local-space" title={t('本地工作区','Local workspace')}><span className="local-avatar"><img width="24" height="24" src="/coink.svg" alt=""/></span><div><b>{t('本地工作区','Local workspace')}</b></div></div>;
}

export function Requests(_: {initial?:string;visit:(name:string)=>void}){return <a href="https://github.com/coinksi/coink-community/issues/new">GitHub Issues ↗</a>}

export { useNewsUpdates } from '../../packages/news/polling';
export { Feedback, MarketActions } from './market';

export const workspaceMode = { hosted: false, guide: (_lang: string) => '/guide.html' };

// Local models have no platform balance or hosted ledger.
export function useResearchAllowance(_visible: boolean, _busy: boolean) {
  return { blocked: false, notice: (_compact: boolean): ReactNode => null };
}
