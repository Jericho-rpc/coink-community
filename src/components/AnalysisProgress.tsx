import { useEffect, useState } from 'react';
import { Spinner } from './UI';

export default function AnalysisProgress({stage}:{stage:string}) {
  const [started]=useState(()=>Date.now());
  const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{const timer=window.setInterval(()=>setElapsed(Math.max(0,Math.floor((Date.now()-started)/1000))),1000);return()=>window.clearInterval(timer)},[started]);
  return <div className="thinking"><Spinner/><div><span role="status" aria-live="polite">{stage||'正在审阅行情与技术证据…'}</span><small aria-hidden="true">已等待 {Math.floor(elapsed/60).toString().padStart(2,'0')}:{(elapsed%60).toString().padStart(2,'0')}</small></div></div>;
}
