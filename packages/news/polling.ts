import { useState, useEffect } from 'react';
import type { NewsAdapter } from '../contracts/workspace';
export const useNewsUpdates: NewsAdapter = (_feed, active, value, _sort, retry) => {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine && active) retry(n => n + 1);
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, [active, retry]);
  return { value, state: online ? 'poll' : 'offline' };
};
