import {Boot,Placeholder} from '../Loading';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { EditionBoundary } from '@coink/edition';
import AppErrorBoundary from '../../../src/components/AppErrorBoundary';
import { loadFeature } from '../../../src/components/LoadFeature';
import '../../../src/styles.css';
import '../../../src/theme.css';
import '../../../src/readability.css';
import './surface.css';
import './terminal.css';
import './desk.css';
import '../shell/shell.css';
import { MobileShell } from '../shell/MobileShell';
const App = loadFeature(() => import('@coink/terminal/App'), '研究空间', { recoverRootAssets:true, fallback:<Boot/> });
const PublicNews = loadFeature(() => import('@coink/news/MarketNews'), '市场资讯',{fallback:<Placeholder/>});
const query = new URLSearchParams(location.search);
const publicNews = query.get('view') === 'news' && (query.has('event') || query.has('article'));
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <EditionBoundary>{publicNews ? <PublicNews/> : <><App/><MobileShell/></>}</EditionBoundary>
    </AppErrorBoundary>
  </React.StrictMode>,
);
