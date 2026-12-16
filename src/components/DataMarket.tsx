import {QuerySpan} from './QuoteInvitation';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Database,Search,WalletCards,X,ArrowUpRight,ChevronRight} from 'lucide-react';
import {api} from '../api';
import {useLanguage,useText} from '../language';
import {getScopedItem,setScopedItem,removeScopedItem,isGuestWorkspace} from '../storage';
import {check402,dataUrl,price402,reviewed402,type Route402,type Quote402} from '../../shared/data-market';
import {connect,sign,type Wallet} from '../feeds/wallet';
import './DataMarket.css';
const post=(path:string,body:unknown)=>api(path,{method:'POST',body:JSON.stringify(body)});
function Result({value,save}:{value:unknown;save:boolean}){
 const t=useText(),[mode,setMode]=useState(0),[status,setStatus]=useState('');
 const raw=JSON.stringify(value,null,2),v=(value as {data?:unknown})?.data??value;
 const rows=(Array.isArray(v)?v:[v]).slice(0,250).filter(x=>x&&typeof x==='object');
 const keys=Array.from(new Set(rows.flatMap(row=>Object.keys(row)))).slice(0,20);
 const [field,select]=useState('');const numbers=keys.filter(k=>rows.length>1&&rows.every(r=>typeof r[k]==='number'));
 const series=rows.map(r=>Number(r[field||numbers[0]])),lo=Math.min(...series),hi=Math.max(...series);
 return <div className="dm-result"><div className="dm-inline">{[t('表格','Table'),'JSON',t('曲线','Chart')].map((name,i)=><button key={i} disabled={i===2&&!numbers.length} aria-pressed={mode===i} onClick={()=>setMode(i)}>{name}</button>)}
 {save&&<><button onClick={()=>void navigator.clipboard.writeText(raw).then(()=>setStatus(t('已复制','Copied')))}>{t('复制','Copy')}</button><button onClick={()=>{try{setScopedItem('coink:last-purchase',JSON.stringify({expires:Date.now()+86400000,value}));setStatus(t('已保存 24 小时','Saved for 24 hours'));}catch{setStatus(t('本地空间不足','Storage full'));}}}>{t('保存到本机','Save locally')}</button><a download="coink.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(raw)}>{t('下载','Download')}</a></>}{status}</div>
 {mode===0&&<><small>{t('预览前 250 行，完整数据见 JSON','Up to 250 rows · see JSON for full data')}</small><table><thead><tr>{keys.map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{keys.map(k=><td key={k}>{JSON.stringify(r[k])}</td>)}</tr>)}</tbody></table></>}
 {mode===1&&<pre>{raw}</pre>}{mode===2&&<><select onChange={e=>select(e.target.value)}>{numbers.map(k=><option key={k}>{k}</option>)}</select> {lo} – {hi}<svg viewBox="0 0 600 180"><polyline stroke="currentColor" fill="none" points={series.map((v,i)=>`${i*596/(series.length-1)+2},${175-(v-lo)*170/(hi-lo||1)}`).join(' ')}/></svg></>}</div>;
}
const labels:Record<string,string>={'K-Line':'K 线',Liquidation:'爆仓',Indicators:'指标','Funding Rate':'资金费率','Order Book':'订单簿','Open Interest':'持仓量','Long/Short':'多空比','Order Flow':'订单流','Fund Flow':'资金流','Market Orders':'市价单','Large Trades':'大额成交',News:'新闻',Rankings:'排行榜','Coin Info':'币种',symbol:'交易对',exchange:'交易所',interval:'周期',size:'数量',endTime:'截止时间（毫秒）',productType:'市场类型',baseCoin:'币种',exchangeType:'交易所类型'};
export default function DataMarket({close,activeOffer}:{close:()=>void;activeOffer?:import('../../shared/market-study').MarketStudy['offer']}){
 const t=useText(),lang=useLanguage(),guest=isGuestWorkspace(),dlg=useRef<HTMLDialogElement>(null);
 const [catalog,load]=useState<{routes:Route402[];at:number;stale:boolean}>(),[filter,search]=useState(''),[vendor,setVendor]=useState('coinank'),[group,pick]=useState(''),[max,limit]=useState('');
 const [status,notify]=useState(''),[busy,wait]=useState(false),[account,access]=useState<{allowed:boolean;admin:boolean;orders:{id:string;state:string;amount:string;tx:string}[]}>(),[params,edit]=useState<Record<string,string>>({});
 const [wallets,setWallets]=useState<Wallet[]>([]),[wallet,choose]=useState(0),[connected,link]=useState<Awaited<ReturnType<typeof connect>>>();
 const [receipt,keep]=useState<string>();
 const [row,select]=useState<Route402>(),[quote,price]=useState<Quote402>(),[value,show]=useState<unknown>(),[feedback,help]=useState(false),[orders,history]=useState(false);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;wait(true);notify('');try{await fn();}catch(e){notify((e as Error).message);}finally{wait(false);}};
 const [reading,setReading]=useState(false);
 const getCatalog=()=>run(async()=>{setReading(true);try{const list=await api('/data-market/catalog');load(list);const offer=activeOffer;if(offer&&offer.expires>Date.now()){const found=list.routes.find((r:Route402)=>r.path===offer.path&&r.enabled&&!list.stale);if(found){select(found);edit(offer.params);}else notify(t('当前没有可核验的报价，未付款。','Quote unavailable. No payment.'));}if(!list.routes.some((r:Route402)=>r.provider==='coinank'))setVendor('');}finally{setReading(false)}});
 useEffect(()=>{
   dlg.current?.showModal();void getCatalog();if(!guest)void api('/data-market/account').then(access).catch(()=>{});
   const found:Wallet[]=[],add=(provider:Wallet['provider'],name:string)=>{if(provider&&typeof provider.request==='function'&&!found.some(w=>w.provider===provider)){found.push({provider,name});setWallets([...found]);}};
   const announced=(e:Event)=>{const d=(e as CustomEvent).detail;if(d?.info?.name)add(d.provider,String(d.info.name).slice(0,50));};
   window.addEventListener('eip6963:announceProvider',announced);window.dispatchEvent(new Event('eip6963:requestProvider'));
   if(!found.length)add((window as unknown as {ethereum:Wallet['provider']}).ethereum,'EVM');
   try{if(JSON.parse(getScopedItem('coink:last-purchase')||'null')?.expires<Date.now())removeScopedItem('coink:last-purchase');}catch{/* malformed local entry */}
   return ()=>window.removeEventListener('eip6963:announceProvider',announced);
 },[]);
 const routes=catalog?.routes??[],vendors=Array.from(new Set(routes.map(r=>r.provider)));
 const filtered=useMemo(()=>routes.filter(r=>(!vendor||vendor===r.provider)&&(!max||Number(r.price_usdc)<=Number(max))&&[r.path,r.provider,r.category,r.description,r.description_en,labels[r.category]].join(' ').toLowerCase().includes(filter.trim().toLowerCase())),[routes,vendor,max,filter]);
 const categories=Array.from(new Set(filtered.map(r=>r.category))),items=filtered.filter(r=>!group||r.category===group);
 function reset(){keep(undefined);price(undefined);select(undefined);show(undefined);notify('');edit({});}
 const local=(s:string)=>lang==='zh'?labels[s]??s:s;
 return <dialog className="data-market" ref={dlg} onCancel={e=>{e.preventDefault();if(!busy||reading)close();}}>
 <header><Database size={17}/><strong>{t('数据市场','Data market')}</strong><span>Claw402 · Base</span><div className="dm-inline">
 {account?.allowed&&<>{wallets.length>1&&<select aria-label="Wallet" disabled={busy} onChange={e=>{choose(+e.target.value);link(undefined);price(undefined);}}>{wallets.map((w,i)=><option key={i} value={i}>{w.name}</option>)}</select>}
 <button disabled={busy} onClick={()=>void run(async()=>{if(!wallets[wallet])throw Error(t('未发现浏览器钱包，请启用 Base 钱包插件','No EVM wallet found'));link(await connect(wallets[wallet].provider));})}><WalletCards size={15}/>{connected?`${connected.balance.toFixed(2)} USDC · ${connected.address.slice(0,6)}…${connected.address.slice(-4)}`:t('连接钱包','Connect wallet')}</button></>}
 <button disabled={busy&&!reading} aria-label={t('关闭数据市场','Close data market')} onClick={close}><X size={16}/></button></div></header>
 <div className="dm-controls"><label><Search size={15}/><input placeholder={t('搜索数据、接口或供应商','Search data, APIs or providers')} value={filter} onChange={e=>{search(e.target.value);pick('');}}/></label>
 <select aria-label={t('供应商','Provider')} value={vendor} onChange={e=>{setVendor(e.target.value);pick('');}}><option value="">{t('全部供应商','All providers')} · {routes.length}</option>{vendors.map(k=><option key={k} value={k}>{k==='coinank'?'CoinAnk':k} · {routes.filter(r=>r.provider===k).length}</option>)}</select>
 <input type="number" placeholder={t('最高 USDC','Max USDC')} min="0" step="0.001" onChange={e=>limit(e.target.value)}/>
 {!guest&&<button disabled={busy} aria-pressed={orders} onClick={()=>{history(!orders);help(false);reset();}}>{t('我的查询','My queries')}</button>}</div>
 {status&&(catalog||feedback||orders)&&<div role="alert">{status}</div>}
 {feedback?<Feedback admin={!!account?.admin} close={()=>help(false)}/>:orders?<article><button onClick={()=>history(false)}>{t('返回目录','Catalog')}</button>
 {account?.orders.map(o=><p key={o.id}>{o.state} · {price402(o.amount)} USDC · {o.id} {o.tx}</p>)}{!account?.orders.length&&<p>{t('暂无付款记录','No orders')}</p>}
 <button onClick={()=>{const saved=JSON.parse(getScopedItem('coink:last-purchase')||'null');if(saved?.expires>Date.now())show(saved.value);else notify(t('没有有效的本地记录','No local record'));}}>{t('查看上次保存','Last local copy')}</button> <button onClick={()=>{removeScopedItem('coink:last-purchase');show(undefined);}}>{t('清除本地副本','Clear local copy')}</button>{!!value&&<Result value={value} save/>}</article>:
 row?<article><button disabled={busy} onClick={reset}>← {t('返回目录','Catalog')}</button><h2>{lang==='zh'?row.description:row.description_en||row.description}</h2><code>{row.method} {row.path}</code>
 {row.path===activeOffer?.path&&<p>{activeOffer.purpose}</p>}
 <p>{t('查看报价不会扣款。每笔付款都需你在钱包中确认。','Quotes are free. Each purchase needs your wallet confirmation.')}{!row.ai&&row.enabled&&t(' 此接口仅供本人查看，不向 AI 发送结果。',' View only. Results are not sent to AI.')}</p>
 <div className="dm-params">{row.allowed_params.map(k=><label key={k}>{local(k)}{row.required_params.includes(k)?' *':''}<input disabled={busy} value={params[k]??''} onChange={e=>{price(undefined);const next={...params,[k]:e.target.value.trim()};if(!next[k])delete next[k];edit(next);}}/></label>)}</div>
 <QuerySpan params={params}/>
 {guest?<a href="/?login=1">{t('登录查看付款权限','Sign in to check access')}</a>:!account?.allowed||!row.fixed||!reviewed402.includes(row.path)?<p>{t('仅供浏览，暂未开放此接口','Browse only')}</p>:<button disabled={busy||!!value||row.required_params.some(k=>!params[k])} onClick={()=>void run(async()=>{price(undefined);const q=await post('/data-market/quote',{path:row.path,params});if(!check402(q.requirements)||q.url!==dataUrl(row.path,params))throw Error('Invalid quote');price(q);})}>{busy?t('请稍候…','Working…'):t('获取实时报价','Get quote')}</button>}
 {quote&&<section><p>{price402(quote.requirements.amount)} USDC · Base · {new Date(quote.expires).toLocaleTimeString()}</p><p>{t('收款方','Recipient')} {quote.requirements.payTo}</p><code>{quote.url}</code>
 {quote.enabled&&!connected&&<p>{t('请先连接 Base 钱包，付款时需在钱包内单独确认。','Connect a Base wallet first. Confirm each payment in your wallet.')}</p>}{!quote.enabled?<p>{t('授权范围或收款方未核准，付款已关闭','License or payee not verified · payment disabled')}</p>:<button disabled={busy||!connected||!!value} onClick={()=>void run(async()=>{if(!connected||quote.url!==dataUrl(row.path,params))return;const proof=await sign(wallets[wallet].provider,connected.address,quote);price(undefined);const r=await post('/data-market/pay',proof);show(r.json);if(r.readable)keep(r.id);access(await api('/data-market/account'));})}>{t('确认付款','Pay once')} {price402(quote.requirements.amount)} USDC</button>} <button disabled={busy} onClick={()=>price(undefined)}>{t('取消','Cancel')}</button></section>}
 {receipt&&<button onClick={()=>{window.dispatchEvent(new CustomEvent('coink:interpret',{detail:receipt}));close();}}>{t('交给 AI 解读 · 消耗模型额度','Interpret with AI · model charges')}</button>}{!!value&&<Result value={value} save={row.save}/>}</article>:
 <div className="dm-body"><nav>{['',...categories].map(k=><button key={k} aria-pressed={group===k} onClick={()=>pick(k)}>{k?local(k):t('全部分类','All categories')}<span>{k?filtered.filter(r=>r.category===k).length:filtered.length}</span></button>)}</nav>
 <article>{!catalog&&busy?t('正在读取目录…','Reading catalog…'):!catalog?<div role="alert">{status||t('目录暂不可用','Catalog unavailable')} <button disabled={busy} onClick={getCatalog}>{t('重试','Retry')}</button></div>:!items.length?t('没有符合条件的接口','No matches'):items.map(r=><button className="dm-row" key={r.method+r.path} onClick={()=>{reset();select(r);}}><div><strong>{lang==='zh'?r.description:r.description_en||r.description}</strong><small>{r.provider} · {local(r.category)} · {r.method} {r.path}</small></div><span>{r.fixed?r.price_usdc+' USDC':t('按量或待核验','Variable / pending')}</span><ChevronRight size={15}/></button>)}</article></div>}
 <footer>{catalog?.stale&&<button disabled={busy} onClick={getCatalog}>{t('刷新目录','Reload catalog')}</button>}{catalog&&<small>{catalog.stale?t('旧目录','Stale'):t('参考价','Indicative')} · {new Date(catalog.at).toLocaleTimeString()}</small>}<button disabled={busy} onClick={()=>help(!feedback)}>{t('隐私与付款反馈','Private support')}</button><a target="_blank" rel="noreferrer" href={t('/policies.html','/policies.html#en')}>{t('条款与许可','Terms')} <ArrowUpRight size={12}/></a></footer>
 </dialog>;
}
function Feedback({admin,close}:{admin:boolean;close:()=>void}){
 const guest=isGuestWorkspace(),[own,mine]=useState<{id:string;body:string;reply?:string;created:number}[]>([]);
 const refresh=async()=>mine(await api('/contact/mine'));
 useEffect(()=>{if(!guest)void refresh().catch(()=>{});},[guest]);
 const t=useText(),[body,type]=useState(''),[id,setId]=useState(''),[token,key]=useState(''),[status,note]=useState(''),[items,list]=useState<{id:string;body:string;reply?:string}[]>([]);
 const act=async(fn:()=>Promise<void>)=>{try{await fn();}catch(e){note((e as Error).message);}};
 return <article><button onClick={close}>← {t('返回','Back')}</button><h2>{t('站内私密反馈','Private support')}</h2><p>{t('请勿填写密钥或签名。保存编号和查询凭证，凭证仅显示一次。','Never submit secrets or signatures. Keep both the ID and the one-time displayed lookup code.')}</p>
 <textarea maxLength={3000} value={body} onChange={e=>type(e.target.value)}/><button disabled={body.trim().length<3} onClick={()=>void act(async()=>{const r=await post(guest?'/contact/private':'/contact/mine',{body});key(r.token);setId(r.id);type('');note(t('已提交，请保存下方两项','Submitted. Save both fields.'));if(!guest)await refresh();})}>{t('提交','Submit')}</button>
 <div className="dm-params"><label>{t('编号','ID')}<input value={id} onChange={e=>setId(e.target.value)}/></label><label>{t('查询凭证','Lookup code')}<input value={token} onChange={e=>key(e.target.value)}/></label></div>
 <button onClick={()=>void act(async()=>note((await post('/contact/status',{id,token})).reply||t('等待处理','Pending')))}>{t('查询进度','Check status')}</button> {status}
 {!guest&&<details><summary>{t('我的反馈','My requests')} · {own.length}</summary>{own.map(r=><p key={r.id}>{new Date(r.created).toLocaleString()} · {r.id}<br/>{r.body}<br/>{r.reply||t('等待处理','Pending')}</p>)}</details>}
 {admin&&<><button onClick={()=>void act(async()=>list(await api('/contact/admin')))}>{t('管理反馈','Review requests')}</button>{items.map(r=><p key={r.id}>{r.id} · {r.body} · {r.reply}<button disabled={!body.trim()} onClick={()=>void act(async()=>{await post('/contact/admin',{id:r.id,reply:body});type('');note('OK');})}>{t('将上方内容作为回复','Reply with message above')}</button></p>)}</>}
 </article>;
}
