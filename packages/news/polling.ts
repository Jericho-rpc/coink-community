import {useEffect,useState} from 'react';
import type {NewsAdapter} from '../contracts/workspace';

// Only the visible, unpaused timeline refreshes. Search and saved stories stay fixed.
export const useNewsUpdates:NewsAdapter=(_feed,active,value,_sort,retry)=>{
  const [online,network]=useState(navigator.onLine);
  useEffect(()=>{
    const update=()=>network(navigator.onLine);
    window.addEventListener('online',update);
    window.addEventListener('offline',update);
    return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)};
  },[]);
  useEffect(()=>{
    if(!active||!online)return;
    const timer=setInterval(()=>{if(!document.hidden)retry(n=>n+1)},30000);
    return ()=>clearInterval(timer);
  },[active,online,retry]);
  return {value,state:online?'poll':'offline'};
};
