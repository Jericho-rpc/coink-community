import {useLayoutEffect, useState} from 'react';
import {THEMES, THEME_OPTIONS, isLightTheme, type Theme} from '../../third-party/order-flow-screener/lib/theme';
import {coinkStorage,getScopedItem,requestWorkspaceId,setScopedItem} from '../../src/storage';

const zh:Record<Theme,string>={dark:'曜石黑',light:'日光白',forest:'森林',futuristic:'霓虹','dark-dull':'石墨灰','light-dull':'纸白'};
export const terminalThemes=THEME_OPTIONS.map(o=>({...o,zh:zh[o.value]}));
const key='coink:terminal-theme';
const guestKey='coink:guest:'+key;
const guestTheme=()=>typeof __COINK_BUILD_EDITION__!=='undefined' && __COINK_BUILD_EDITION__==='commercial' && !requestWorkspaceId();
export function useTerminalTheme(fallback:unknown) {
  const [choice,choose]=useState<Theme|undefined>(()=>{
    try {const stored=guestTheme()?coinkStorage.getItem(guestKey)??getScopedItem(key):getScopedItem(key); return terminalThemes.find(o=>o.value===stored)?.value;} catch {return;}
  });
  const theme=choice??(fallback==='light'?'light':'dark');
  const mode:'light'|'dark'=isLightTheme(theme)?'light':'dark';
  useLayoutEffect(()=>{
    const t=THEMES[theme], root=document.documentElement;
    const values:Record<string,string>={
      '--page-bg':t['--bg-base'],'--surface':t['--bg-panel'],'--surface-sidebar':t['--bg-surface'],'--surface-soft':t['--bg-panel-alt'],
      '--surface-active':t['--bg-active'],'--surface-overlay':t['--bg-panel']+'f5','--surface-loading':t['--bg-panel']+'ed',
      '--text-heading':t['--text-primary'],'--text-body':t['--text-primary'],'--text-muted':t['--text-secondary'],'--muted':t['--text-secondary'],
      '--text-accent':t['--text-accent'],'--text-warning':t['--warn'],'--text-danger':t['--sell'],'--text-blue':t['--vwap'],
      '--border':t['--border'],'--outline':t['--border'],'--border-emphasis':t['--text-muted'],'--focus-ring':t['--vwap'],
      '--green':t['--buy'],'--red':t['--sell'],'--accent':t['--vwap'],'--terminal-primary':t['--accent'],'--terminal-inverse':t['--on-accent'],
    };
    root.dataset.theme=mode;root.dataset.terminal=theme;
    for(const [k,v] of Object.entries(values))root.style.setProperty(k,v);
    return ()=>{for(const k of Object.keys(values))root.style.removeProperty(k);delete root.dataset.terminal;delete root.dataset.theme;};
  },[theme,mode]);
  return {theme,mode,select:(name:string)=>{
    const opt=terminalThemes.find(o=>o.value===name);if(!opt)return;
    choose(opt.value);try {if(guestTheme())coinkStorage.setItem(guestKey,opt.value);else setScopedItem(key,opt.value)}catch{/* session only */}
  }};
}
