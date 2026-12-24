import { sosoKeys } from './sosovalue';
import {useLanguage,useText} from '@coink/ui/language';
import type {DataEndpoint} from '../../shared/providers17';
import {billing,coinLevel,cqPlans,freePlan,planLabel,resolutions,type Billing} from './provider-plans';
import './provider-plans.css';

export const keySites: Record<string,string> = {
  SoSoValue:sosoKeys, CoinAnk:'https://coinank.com',CryptoQuant:'https://cryptoquant.com/settings/api',SiftingIO:'https://sifting.io',
};
const links:Record<string,string>={SoSoValue:'https://sosovalue-1.gitbook.io/sosovalue-api-doc/rate-limit',CoinAnk:'https://api-cn.doc.coinank.com/',SiftingIO:'https://sifting.io/pricing',CryptoQuant:'https://docs.cryptoquant.com/guides/plans-and-limits'};
export function PlanGuide({source}:{source:string}){
  const t=useText();
  if(!links[source])return null;
  return <div className="dm-plan-guide">
    {source==='SoSoValue'?t('使用个人 API Key。v1 文档限额为每把密钥每分钟 20 次、每月 10 万次。验证和翻页查询也计次，以控制台为准。','Bring your own API key. v1: 20 requests/minute and 100,000/month per key, including verification and page queries. Check your console for your quota.'):
      source==='CoinAnk'?t('按 API 套餐 1–4 分级。请确认密钥对应的 API 等级，网页会员不代表 API 权限。','API tiers 1–4. Check your API entitlement separately from website membership.'):
      source==='SiftingIO'?t('按市场开通。Free 每个市场每月 10,000 次 REST、每分钟 60 次，支持实时行情和该市场已有历史。Builder 每月 25 万次，Pro 500 万次，Ultra 不限月次数。','Plans are per market. Free: 10,000 REST calls/month, 60/min, live prices and available history. Builder: 250k/month; Pro: 5M; Ultra: no monthly cap.'):
      t('Basic 免费：市场日线，近 30 天，10 次/分钟，每月 1 万积分。Advanced：市场小时线，1 年，60 次/分钟。Professional：含链上日线，1 年，120 次/分钟。Premium：全部可用周期和历史，800 次/分钟。积分不等于请求次数。','Basic: free daily market data, 30 days, 10/min and 10k credits/month. Advanced: hourly market data, 1 year, 60/min. Professional: includes daily on-chain data, 1 year, 120/min. Premium: all available windows and history, 800/min. Credits are not calls.')}
    {' '}<a href={links[source]} target="_blank" rel="noreferrer">{t('官方范围与限制','Official limits')} ↗</a>
    {source==='CryptoQuant'&&<> · <a href="https://docs.cryptoquant.com/guides/api-credits" target="_blank" rel="noreferrer">{t('积分规则','Credits')} ↗</a></>}
  </div>;
}
export function PlanDetail({row}:{row:DataEndpoint}){
  const zh=useLanguage()==='zh',t=useText();
  if(row.method!=='api')return null;
  const windows=resolutions(row);
  return <div className="dm-plan-detail">
    <b>{planLabel(row,zh)}</b> · {windows?windows.map((value,i)=>value==='✕'?null:<span key={i}>{cqPlans[i]}: {value}</span>):
      row.source==='CoinAnk'?coinLevel(row)?t('按此接口的 API 等级授权。','Requires this API tier or higher.'):t('官方标题标注套餐 3，正文标注 API 1，查询前请向供应商核实。','The title lists tier 3 but the body says API 1. Confirm with CoinAnk.'):
      row.version==='情绪'?<a href="https://docs.cryptoquant.com/sentiment/plans-and-access" target="_blank" rel="noreferrer">{t('情绪数据单独授权，携带密钥需 Premium 或企业版。','Keyed sentiment calls require Premium or Enterprise.')} ↗</a>:
      freePlan(row)?t('需开通对应市场的免费或付费计划。','Activate the relevant market on a free or paid tier.'):t('未确认免费范围，请先核对当前套餐权限。','Free access unconfirmed. Check your plan first.')}
    <details><summary>{row.source} · {t('套餐限制','Plan limits')}</summary><PlanGuide source={row.source}/></details>
  </div>;
}
export function BillingTabs({method,change,provider,tier,setTier,configure}:{method:Billing;change:(m:Billing)=>void;provider:string;tier:string;setTier:(s:string)=>void;configure:()=>void}){
  const t=useText();
  const labels={x402:t('按次付费','Pay per call'),api:t('按套餐付费','API plans'),free:t('免费体验','Free tier'),all:t('全部','All')};
  const options=provider==='CoinAnk'?['1','2','3','4']:provider==='CryptoQuant'?cqPlans:[];
  return <>
    <div className="dm-billing" role="group" aria-label={t('计费方式','Billing')}>
      {billing.map(key=><button key={key} type="button" onClick={()=>change(key)} aria-pressed={method===key}>{labels[key]}</button>)}
    </div>
    {(method==='api'||method==='free')&&<div className="dm-plan-help">
      {method==='api'&&!!options.length&&<select aria-label={t('我的套餐','My plan')} value={tier} onChange={e=>setTier(e.target.value)}>
        <option value="">{t('所有等级','All tiers')}</option>
        {options.map(n=><option key={n} value={n}>{provider==='CoinAnk' ? t('套餐 ','Plan ')+n:n}</option>)}
      </select>}
      <span>{method==='free'?t('需自备免费密钥。SiftingIO 按市场计次；CryptoQuant 仅列近 30 天可查的日频市场数据。','Bring a free key. SiftingIO counts per market; CryptoQuant Basic covers 30 days of daily market data.'):t('使用已有 API 套餐，消耗供应商额度。免费计划也可接入。等级筛选仅列已确认的接口。','Use your existing API plan and provider quota. Tier filters show documented access only.')}</span>
      <button type="button" onClick={configure}>{t('导入密钥','Add API key')}</button>
    </div>}
  </>;
}
