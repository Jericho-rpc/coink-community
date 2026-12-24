import { useEffect, useState } from 'react';
import type { AutomationJob, AutomationPlanPreview as PlanPreview } from '../../shared/runtime';
import { api } from '../api';
import { useText } from '../language';
import { readAutomationPreview } from '../automation-responses';

export default function AutomationPlanPreview({schedule,enabled,missedPolicy,onReady}:{schedule:AutomationJob['schedule'];enabled:boolean;missedPolicy:AutomationJob['missedPolicy'];onReady:(value:boolean)=>void}) {
  const key=JSON.stringify({schedule,enabled,missedPolicy});
  const [result,setResult]=useState<{key:string;data?:PlanPreview;error?:string}|null>(null),[refresh,setRefresh]=useState(0);
  const [shift, setShift] = useState(0);
  useEffect(()=>{
    let current=true;onReady(false);const controller=new AbortController();
    const timer=setTimeout(()=>{
      const input=JSON.parse(key) as {schedule:AutomationJob['schedule'];enabled:boolean;missedPolicy:AutomationJob['missedPolicy']};
      void api('/automations/preview',{method:'POST',body:JSON.stringify(input),signal:controller.signal}).then(raw=>{
        const data=readAutomationPreview(raw,input);
        if(current){setShift(0);setResult({key,data});onReady(true);}
      }).catch(error=>{if(current)setResult({key,error:error instanceof Error?error.message:'计划预览暂不可用，请重试。'})});
    },300);
    return()=>{current=false;clearTimeout(timer);controller.abort()};
  },[key,refresh,onReady]);
  const data=result?.key===key?result.data:undefined,error=result?.key===key?result.error:undefined;
  useEffect(() => {
    if (!data?.nextRunAt) return;
    const start = Date.now();
    const deadline = start + (data.nextRunAt - data.evaluatedAt) * 1000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      if (document.hidden || navigator.onLine === false) return;
      if (data.schedule.type === 'interval') {
        // Relative plans start at save time. Shift the validated preview locally.
        setShift(Math.max(0, Math.floor((Date.now() - start) / 1000)));
        timer = setTimeout(update, 30000);
        return;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        onReady(false);
        setRefresh(value => value + 1);
      } else timer = setTimeout(update, Math.min(remaining, 2147483647));
    };
    update();
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('online', update);
    };
  }, [data, onReady]);
  const t=useText(),title=t('执行前计划预览','Schedule preview');
  const format=(value:number)=>new Intl.DateTimeFormat(t('zh-CN','en-GB'),{timeZone:data!.schedule.timezone,dateStyle:'full',timeStyle:'long',hourCycle:'h23'}).format((value+shift)*1000);
  return <section className="deep-callout" aria-label={title} aria-live="polite">
    <h3>{title}</h3>
    {data?<><p>{t(data.description,schedule.type==='manual'?'Manual only':schedule.value)}</p><p><b>{t('下次执行：','Next run: ')}{data.nextRunAt?format(data.nextRunAt):data.enabled?t('无自动执行时间','No scheduled run'):t('暂停中','Paused')}</b> · {data.schedule.timezone}</p>
      {data.upcoming.length>1&&<details><summary>{t('后续时间参考','Upcoming runs')}</summary><ul>{data.upcoming.slice(1).map(at=><li key={at}>{format(at)}</li>)}</ul></details>}<p>{t(data.notice,'Scheduled times are estimates. Reminders run while the scheduler is active.')}</p></>
      :error?<p role="alert">{error}<button type="button" className="button small" onClick={()=>setRefresh(value=>value+1)}>{t('重新预览','Retry')}</button></p>:<p role="status">{t('正在核对计划与下次执行时间…','Checking schedule…')}</p>}
  </section>;
}
