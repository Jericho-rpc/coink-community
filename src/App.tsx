import {AccountMenu,SettingsForm} from '@coink/edition';
import {configureTimeDisplay,formatMarketEvidenceTime} from '../shared/market-time';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Plus,Wallet,Bell,BookOpen,Settings,HelpCircle,ChevronRight,ChevronLeft,Check,X,Menu,ExternalLink,ChartNoAxesCombined,Cable} from 'lucide-react';
import Workspace from './components/Workspace';
import {ModelSettingsContext} from './components/ModelDestination';
import type {InstructionCandidate} from './components/ScopedInstructionControls';
import type {MemoryCorrectionRequest,MemoryCorrectionTarget} from './memory-correction';
import MarketPicker from './components/MarketPicker';
import {api,send,coin,quoteCoin,type Item,type Market} from './api';
import {Modal,Spinner} from './components/UI';
import {loadFeature} from './components/LoadFeature';
import {getScopedItem,setScopedItem,storageScopeVersion,isGuestWorkspace} from './storage';
import {useLanguage, setLanguage, useText} from './language';
import './shell.css';
import './secondary.css';
import {readNotificationList} from './notification-responses';
import {readRecordSaved,readRecordWorkspace,type RecordKind} from './record-responses';
import {readAnalysisRecord} from './analysis-record-responses';
import {readPublicSettings,readSettingsSaved} from './settings-responses';
import {MarketContext,useLiveMarket} from './components/useLiveMarket';
import {MarketSelector} from './components/MarketDesk';
import {defaultChoice, type MarketChoice} from './feeds/mapper';
import {bindStatePolling,createStatePolling,STATE_POLL_MS} from './state-polling';
import {initialResearchTarget} from './entry-context';
import {MARKET_INTERVALS,intervalDurationHint} from '../shared/market-intervals';
import {PriceWatch} from './components/PriceWatch';
import {terminalThemes,useTerminalTheme} from './terminal-theme';
import {ModuleLayout} from './components/ModuleLayout';
import type {TerminalFrame,TerminalEvents} from '../shared/terminal-feed';
import OrderFlowTerminal,{sharedSelection} from './components/OrderFlowTerminal';
import type {MapSend,MapSelection} from './components/LiquidityMap';
import {terminalTarget,readTerminalMarket} from './feeds/terminal';
import TerminalStats,{VenueTable} from './components/TerminalStats';

const GuestCharts=loadFeature(()=>import('./components/MultiChart'), '多图与指标');
const BrowserBacktest=loadFeature(()=>import('./components/BrowserBacktest'), '浏览器回测');
const MarketNews=loadFeature(async()=>({default:(await import('./components/MarketNews')).MarketNews}), '市场资讯');
const AlertForm=loadFeature(()=>import('./components/AlertForm'), '条件预警');
const Management=loadFeature(()=>import('./components/Management'), '账户与交易记录');
const RecordForm=loadFeature(async()=>({default:(await import('./components/Management')).RecordForm}), '交易记录表单');
const StrategyStudio=loadFeature(()=>import('./components/StrategyStudio'), '策略实验室');
const AutomationCenter=loadFeature(()=>import('./components/AutomationCenter'), '自动任务与消息');
const MemoryWorkspace=loadFeature(()=>import('./components/MemoryWorkspace'), '个人记忆');
const ResearchReports=loadFeature(()=>import('./components/ResearchReports'), '研究报告');
const DataMarket=loadFeature(()=>import('./components/DataMarket'),'数据市场');
const LiquidityMap=loadFeature(()=>import('./components/LiquidityMap'), '专业看盘');

const DeveloperCenter=loadFeature(()=>import('./components/DeveloperCenter'), 'API 与智能体');
const SessionLibrary=loadFeature(()=>import('./components/SessionLibrary'), '分析记录');
const SessionRemoval=loadFeature(async()=>({default:(await import('./components/SessionLibrary')).SessionRemoval}), '删除分析记录');

const groups = [
  {icon:ChartNoAxesCombined, label:['行情','Markets'], pages:[['workspace','专业看盘','Pro terminal']]},
  {icon:BookOpen, label:['研究','Research'], pages:[['history','分析记录','Analysis'],['reports','研究报告','Reports'],['news','市场资讯','News'],['memory','个人记忆','Memory']]},
  {icon:Wallet, label:['交易','Trading'], pages:[['account','持仓台账','Positions'],['plans','交易计划','Plans'],['strategies','策略实验室','Strategies'],['journal','交易复盘','Journal']]},
  {icon:Bell, label:['消息','Messages'], pages:[['inbox','消息中心','Inbox'],['automations','定时提醒','Reminders']]},
  {icon:Cable, label:['工具','Tools'], pages:[['developer','API 与智能体','API & agents']]},
];
function savedChoice(session:Item):MarketChoice {
 const snapshot=[...session.messages??[]].reverse().find(m=>m.analysis?.chart?.symbol===session.symbol&&m.analysis.chart.interval===session.interval)?.analysis.chart.snapshot;
 const source=snapshot?.market?.exchange??snapshot?.source;
 return {source:['binance','bybit','okx'].includes(source)?source:'auto',type:snapshot?.market?.type==='perpetual'?'perpetual':'spot'};
}
function savedStudyMap(session:Item):MapSelection|undefined {
 const entries=session.messages??[];
 if(entries.some((m:Item)=>m.analysis?.chart))return;
 const s=entries.findLast((m:Item)=>m.study)?.study;
 if(!s||s.tf==='1w'||s.tf==='1M'||!['USD','USDT'].includes(s.market.quote))return;
 return {symbol:s.market.base+'USDT',interval:s.tf,venue:s.market.id.split(':')[0],instrument:s.market.id};
}
function Toolbar({label,page,children}:{label:string;page:string;children:ReactNode}){
 const t=useText(),tabs=useRef<HTMLElement>(null);
 const [edges,setEdges]=useState(0);
 useLayoutEffect(()=>{
  const row=tabs.current!;
  if(page==='workspace'){row.scrollLeft=0;return}
  const reveal=()=>{
   const active=row.querySelector<HTMLElement>('[aria-current=page]');if(!active)return;
   const rect=active.getBoundingClientRect(),viewport=row.getBoundingClientRect();
   if(rect.left<viewport.left||rect.right>viewport.right)row.scrollLeft+=(rect.left+rect.right-viewport.left-viewport.right)/2;
  };
  const resize=new ResizeObserver(reveal);resize.observe(row);reveal();return()=>resize.disconnect();
 },[page,label]);
 useLayoutEffect(()=>{
  const row=tabs.current!,box=row.parentElement!;
  const measure=()=>{
   const more=row.scrollWidth>box.clientWidth+1;
   setEdges(!more?0:(row.scrollLeft>1?1:0)|(row.scrollLeft+row.clientWidth<row.scrollWidth-1?2:0));
  };
  const resize=new ResizeObserver(measure);
  const watch=()=>{resize.disconnect();resize.observe(box);resize.observe(row);for(const item of row.children)resize.observe(item);measure()};
  const changes=new MutationObserver(watch);
  changes.observe(row,{childList:true});row.addEventListener('scroll',measure);watch();
  return ()=>{changes.disconnect();resize.disconnect();row.removeEventListener('scroll',measure)};
 },[label]);
 const slide=(direction:number)=>{const row=tabs.current!;row.scrollBy({left:direction*Math.max(70,row.clientWidth-60)})};
 return <div className="coink-toolbar">
  <nav ref={tabs} className="coink-tabs" aria-label={label}>{children}</nav>
  {!!edges&&<div className="coink-scroll"><button disabled={!(edges&1)} onClick={()=>slide(-1)} aria-label={t('向左滚动','Scroll left')}><ChevronLeft size={14}/></button><button disabled={!(edges&2)} onClick={()=>slide(1)} aria-label={t('向右滚动','Scroll right')}><ChevronRight size={14}/></button></div>}
 </div>;
}

export default function App(){
 const [guest]=useState(isGuestWorkspace);
 const [guestCharts,setGuestCharts]=useState<2|4>(2);
 const [entryTarget]=useState(()=>{
   const entry=initialResearchTarget(),orderFlow=entry.view==='order-flow';
   return {...entry,orderFlow,view:guest||entry.view==='liquidity'||orderFlow?'workspace':entry.view};
 });
 const [frame,setFrame]=useState<TerminalFrame>();
 const canDraw=!!frame?.rows.length&&MARKET_INTERVALS.some(i=>i===frame.interval);
 const [remote,setRemote]=useState(false);
 const [panelRequest,setPanelRequest]=useState(0);
 const [autoLines,setAutoLines]=useState(false),[showStats,setShowStats]=useState(false);
 const [chartTools,setChartTools]=useState(()=>!guest&&entryTarget.explicitMarket&&(!entryTarget.symbol.endsWith('USDT')||['1w','1M'].includes(entryTarget.interval)));
 const [recordings,setRecordings]=useState(entryTarget.orderFlow);
 const [compare,setCompare]=useState(false);
 const [wireOpen,toggleWire]=useState(()=>{try{return getScopedItem('coink:news-pane')==='1'}catch{return false}});
 const [extraMarkets,setExtraMarkets]=useState(false);
 const [studies,setStudies]=useState(false);
 const stream=useRef<(events:TerminalEvents)=>void>(()=>{});
 const feed=sharedSelection(frame);
 const sendMap=useRef<MapSend>(()=>{});
 const [choice,setChoice]=useState<MarketChoice>(defaultChoice);
 const [workspaceEpoch,setWorkspaceEpoch]=useState(0);
 const [memoryOpened,setMemoryOpened]=useState(false);
 const [memoryCandidate,setMemoryCandidate]=useState<InstructionCandidate|null>(null);
 const [memoryCorrection,setMemoryCorrection]=useState<MemoryCorrectionRequest|null>(null);
 const [view,setView]=useState(entryTarget.view);const [symbol,setSymbol]=useState(entryTarget.symbol);const [interval,setTimeframe]=useState(entryTarget.interval);const [data,setData]=useState<Item>({settings:{provider:'local',accountBalance:10000,riskPercent:1},plans:[],alerts:[],positions:[],journal:[],sessions:[]});const [session,setSessionState]=useState<Item|null>(null);const [modal,setModal]=useState<{kind:string;item?:Item}|null>(null);const [notice,setNotice]=useState('');const [collapsed,setCollapsed]=useState(true);const [mobile,setMobile]=useState(false);const [bootError,setBootError]=useState('');const notifyTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>{if(view==='memory')setMemoryOpened(true)},[view]);
 const toast=useCallback((s:string)=>{setNotice(s);if(notifyTimer.current)clearTimeout(notifyTimer.current);notifyTimer.current=setTimeout(()=>setNotice(''),4500)},[]);
 useEffect(()=>{if(modal)setNotice('')},[modal]);
 useEffect(()=>()=>{if(notifyTimer.current)clearTimeout(notifyTimer.current)},[]);
 configureTimeDisplay(frame?.zone&&view==='workspace'&&!chartTools?{...data.settings,timeZone:frame.zone==='utc'?'UTC':Intl.DateTimeFormat().resolvedOptions().timeZone}:data.settings);
 const {theme,mode,select:selectTheme}=useTerminalTheme(data.settings.theme);
 const [restoringSession,setRestoringSession]=useState(()=>{try{return !guest&&!entryTarget.explicitMarket&&Boolean(getScopedItem('coink:active-session'))}catch{return false}});
 const [liveMarketContext,setLiveMarketContext]=useState<string|null>(null);
 const marketContext=[choice.source,choice.type,symbol,interval,session?.id??''].join(':');
 const savedMarketView=Boolean(session?.messages?.some((message:Item)=>message.analysis?.chart?.symbol===symbol&&message.analysis.chart.interval===interval));
 const liveMarketActive=view==='workspace'&&!restoringSession&&(!savedMarketView||liveMarketContext===marketContext);
 const onLiveMarketChange=useCallback((live:boolean)=>setLiveMarketContext(live?marketContext:null),[marketContext]);
 const [activeOffer,setOffer]=useState<import('../shared/market-study').MarketStudy['offer']>();
 useEffect(()=>{const open=(e:Event)=>{setOffer((e as CustomEvent).detail);setMarketplace(true);};window.addEventListener('coink:offer',open);return ()=>window.removeEventListener('coink:offer',open);},[]);
 const [marketplace,setMarketplace]=useState(false);
 const mapMode=!chartTools;
 const inMarkets=view==='workspace';
 const activeMap=inMarkets&&mapMode&&!restoringSession;
 const direct=useLiveMarket({symbol,interval,choice,active:liveMarketActive&&chartTools});
 const mapped=useMemo(()=>activeMap&&frame&&liveMarketActive?readTerminalMarket(frame):undefined,[frame,activeMap,liveMarketActive]);
 const selected=frame&&terminalTarget(frame);
 const matches=selected&&selected.symbol===symbol&&selected.interval===interval&&selected.type===choice.type&&selected.source===choice.source;
 const market=mapMode?(matches?mapped??null:null):direct.market;
 const pulse=mapMode?(market&&frame?.trades?{trades:frame.trades,observedMs:frame.observed}:undefined):direct.pulse;
 const loading=mapMode?!frame?.id:direct.loading;
 const marketStatus=mapMode?undefined:direct.status;
 const refresh=mapMode?()=>sendMap.current('refresh'):direct.refresh;
 const resolvedChoice:MarketChoice={...choice,source:market?.market?.exchange??choice.source};
 const sessionNavigation=useRef(0);const activeSession=useRef<Item|null>(null);activeSession.current=session;
 const setSession=useCallback((value:Item|null)=>{sessionNavigation.current++;setSessionState(value);setLiveMarketContext(null);setRestoringSession(false);try{setScopedItem('coink:active-session',value?.id||'')}catch{}},[]);
 useEffect(()=>{if(guest||entryTarget.explicitMarket)return;const controller=new AbortController(),version=sessionNavigation.current;let id='';try{id=getScopedItem('coink:active-session')||''}catch{}if(id)void api('/sessions/'+encodeURIComponent(id),{signal:controller.signal}).then(value=>readAnalysisRecord(value,id)).then(value=>{if(!controller.signal.aborted&&sessionNavigation.current===version){restoreTarget(value);setSessionState(value)}}).catch(cause=>{if(!controller.signal.aborted&&sessionNavigation.current===version)toast('上次的分析记录未恢复：'+(cause as Error).message)}).finally(()=>{if(!controller.signal.aborted)setRestoringSession(false)});else setRestoringSession(false);return()=>controller.abort()},[toast,guest,entryTarget.explicitMarket]);
 const [unread,setUnread]=useState(0),[unreadStatus,setUnreadStatus]=useState<'loading'|'current'|'stale'>('loading');
 const [dataReady,setDataReady]=useState(guest),scope=storageScopeVersion();
 const centerOwnsUnread=dataReady&&(view==='automations'||view==='inbox');
 const unreadPoll=useMemo(()=>createStatePolling({intervalMs:STATE_POLL_MS.unread,identity:storageScopeVersion,visible:()=>!document.hidden,online:()=>navigator.onLine!==false,
  active:!centerOwnsUnread,read:async signal=>readNotificationList(await api('/notifications',{signal})),accept:result=>{setUnread(result.unreadCount);setUnreadStatus('current')},error:()=>setUnreadStatus('stale'),paused:()=>setUnreadStatus('stale')}),[scope]);
 useEffect(()=>guest?undefined:bindStatePolling(unreadPoll),[guest,unreadPoll]);
 useEffect(()=>{if(!guest)unreadPoll.setActive(!centerOwnsUnread)},[guest,unreadPoll,centerOwnsUnread]);
 const acceptUnread=useCallback((count:number)=>{unreadPoll.invalidate();setUnread(count);setUnreadStatus('current')},[unreadPoll]);
 const acceptUnreadStatus=useCallback((trusted:boolean)=>{if(!trusted)setUnreadStatus('stale')},[]);
 const lang=useLanguage(), t=useText();
 const page=view==='backtest'?'strategies':view==='alerts'?'automations':view;
 const group=groups.find(g=>g.pages.some(([id])=>id===page))??groups[0];
 const marketError=mapMode?market?'':remote?t('自有历史 · 仅回放','Private history · Replay only'):frame?.replay?t('回放中 · 分析已暂停','Replay · Analysis paused'):frame?.id&&!selected?t('当前市场或周期不支持图表分析','Analysis unavailable for this market or interval'):frame?.instrument&&frame.id!==frame.instrument?t('替代行情 · 分析已暂停','Reference candles · Analysis paused'):t('等待当前市场的实时 K 线','Awaiting live candles'):direct.error;
 const [mapInitial,setMapInitial]=useState<MapSelection>(()=>entryTarget.explicitMarket?{symbol:entryTarget.symbol,interval:entryTarget.interval,venue:'binancespot'}:{});
 const [mapEpoch,setMapEpoch]=useState(0);
 const requestChart=(s:string,i:string,marketChoice=choice,fromLedger=false)=>{
   if(!fromLedger&&s===symbol&&i===interval)return;
   if(fromLedger){setSession(null);setChoice(marketChoice);setChartTools(false)}
   if(!fromLedger&&mapMode&&s===symbol&&matches&&i!=='1w'&&i!=='1M'){
     sendMap.current('timeframe',{interval:i});return;
   }
   if(s!==symbol){setSymbol(s);setSession(null)}setTimeframe(i);
   if(mapMode||fromLedger){
     resetFrame();
     if(!s.endsWith('USDT')||i==='1w'||i==='1M'){setChartTools(true);return;}
     setMapInitial({symbol:s,interval:i,venue:marketChoice.source==='auto'?'binancespot':marketChoice.source+(marketChoice.type==='spot'?'spot':'')});
     setMapEpoch(n=>n+1);
   }
 };
 const mapSelection=useRef('');
 const acceptFrame=(next?:TerminalFrame)=>{
   setFrame(next);
   if(!next?.id||!next.base)return;
   const id=next.id+'|'+next.interval;
   if(id===mapSelection.current)return;
   const target=terminalTarget(next);
   const saved=activeSession.current&&savedStudyMap(activeSession.current);
   const sameSession=saved?saved.instrument===next.id:target&&target.symbol===symbol&&(target.source===choice.source||choice.source==='auto')&&target.type===choice.type;
   mapSelection.current=id;
   if(!sameSession&&activeSession.current)setSession(null);
   if(target){setSymbol(target.symbol);setChoice({source:target.source,type:target.type});setTimeframe(target.interval)}
   else if(next.quote&&/^[A-Z0-9]+$/.test(next.base+next.quote)){
     setSymbol(next.base+next.quote);
     // Legacy sessions use a one-minute anchor for custom 30m studies; the research snapshot retains its own interval.
     setTimeframe(next.interval==='30m'?'1m':next.interval);
   }
   setMapInitial({symbol:next.base+'USDT',interval:next.interval,venue:next.venue,instrument:next.id});
 };
 const resetFrame=()=>{setFrame(undefined);mapSelection.current='';setRemote(false);setRecordings(false);setStudies(false);setCompare(false);setExtraMarkets(false)};
 const openMap=()=>{
   if(remote)setMapEpoch(v=>v+1);
   if(chartTools){
     setMapInitial({symbol,interval,venue:choice.source==='auto'?'binancespot':choice.source+(choice.type==='spot'?'spot':'')});
     setSession(null);
   }
   setRecordings(false);setChartTools(false);resetFrame();setView('workspace');
 };
 const go=(next:string)=>{
   if(next!==view)resetFrame();
   if(next==='workspace'&&chartTools){openMap();setMobile(false);return;}
   if(next==='workspace'&&savedMarketView&&!liveMarketActive)setSession(null);
   setView(next);setMobile(false);
 };
 const bootstrapPoll=useMemo(()=>createStatePolling({intervalMs:STATE_POLL_MS.bootstrap,identity:storageScopeVersion,visible:()=>!document.hidden,online:()=>navigator.onLine!==false,
  read:async signal=>readRecordWorkspace(await api('/bootstrap',{signal})),accept:value=>{setData(value);setDataReady(true);setBootError('')},error:cause=>setBootError(cause instanceof Error?cause.message:'研究空间暂不可读，已保留上次资料。'),paused:()=>setBootError('资料待核对；页面恢复可见并联网后自动重试，已加载内容会保留。')}),[scope]);
 const refreshData=useCallback(()=>bootstrapPoll.refresh(),[bootstrapPoll]);
 useEffect(()=>guest?undefined:bindStatePolling(bootstrapPoll),[guest,bootstrapPoll]);
 const previousView=useRef(view);
 useEffect(()=>{if(previousView.current!==view){previousView.current=view;if(['workspace','account','plans','alerts','journal','backtest'].includes(view))void bootstrapPoll.recheck()}},[view,bootstrapPoll]);
 useEffect(()=>{if(guest)return;const handler=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key==='k'){e.preventDefault();newTask()}};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)});
 const changeVenue=(next:MarketChoice)=>{
  if(next.source===choice.source&&next.type===choice.type)return;
  setChoice(next);setSession(null);setWorkspaceEpoch(n=>n+1);
 };
 const changeSymbol=(s:string)=>{
  const next=s.endsWith('/USDT')?s.replace('/',''):s;
  if(next!==symbol){setSymbol(next);setSession(null)}
 };
 const changeInterval=(value:string)=>{if(value!==interval){requestChart(symbol,value);setSession(null)}};
 const restoreTarget=(value:Item)=>{
   const map=savedStudyMap(value);resetFrame();setChartTools(!map);
   if(map){setMapInitial(map);setMapEpoch(n=>n+1);}
   setChoice(savedChoice(value));setSymbol(value.symbol);setTimeframe(value.interval);
 };
 const loadSession=async(s:Item)=>{const version=++sessionNavigation.current;try{const value=readAnalysisRecord(await api('/sessions/'+encodeURIComponent(s.id)),s.id);if(version!==sessionNavigation.current)return;if(activeSession.current?.id===value.id)setWorkspaceEpoch(epoch=>epoch+1);restoreTarget(value);setSession(value);setView('workspace');setMobile(false)}catch(e){if(version===sessionNavigation.current)toast((e as Error).message)}};
 const sessionRemoved=(id:string)=>{if(activeSession.current?.id===id)setSession(null);void refreshData()};
 const newTask=()=>{if(remote)openMap();setPanelRequest(n=>n+1);setSession(null);setView('workspace');setMobile(false)};
 const [recordSaving,setRecordSaving]=useState(false),[settingsBusy,setSettingsBusy]=useState(false);
 const closeRecord=()=>{if(!recordSaving)setModal(null)};
 const openSettings=async()=>{if(settingsBusy)return;setSettingsBusy(true);try{const current=readPublicSettings(await api('/settings'));bootstrapPoll.invalidate();setData(value=>({...value,settings:current}));setModal({kind:'settings',item:current})}catch(error){toast((error as Error).message)}finally{setSettingsBusy(false)}};
 const saveRecord=async(kind:string,item:Item)=>{
  if(bootError)throw new Error(t('研究空间尚未核对，请保留草稿，恢复读取后再保存。','Workspace unavailable. Keep your draft until you can reload.'));
  setRecordSaving(true);
  try{
   const saved=readRecordSaved(kind as RecordKind,item,await send('/'+kind+(item.id?'/'+item.id:''),item,item.id?'PATCH':'POST'));
   bootstrapPoll.invalidate();setData(current=>({...current,[kind]:[saved,...(current[kind]??[]).filter((row:Item)=>row.id!==saved.id)]}));setModal(null);
   const created:Record<string,string>={plans:t('已添加到计划','Plan added'),alerts:t('已添加到预警','Alert added'),positions:t('已添加到持仓','Position added'),journal:t('已添加到复盘','Journal entry added')};
   toast(item.id?t('修改已保存','Changes saved'):created[kind]??t('已保存','Saved'));
   void refreshData();
  }finally{setRecordSaving(false)}
 };
 const tabs=['BTCUSDT','ETHUSDT','SOLUSDT'];if(!tabs.includes(symbol))tabs.push(symbol);
 const locateStory=(time:number,source:'news'|'ledger'='news',price?:number,recordTime?:string)=>{
   if(!frame?.connected||frame.replay||frame.instrument!==frame.id||frame.seriesInterval!==frame.interval){toast(t('当前市场的实时 K 线尚未就绪','Live candles unavailable'));return}
   const start=frame.rows.findLastIndex(r=>r[0]<=time),from=frame.rows[start]?.[0];
   const tf=MARKET_INTERVALS.find(i=>i===frame.interval);
   const step=frame.interval==='30m'?1800000:tf?intervalDurationHint[tf]*1000:0;
   if(!from||!step||time>=from+step||time>Date.now()){toast(t('时间不在当前已加载的 K 线内','Time outside the loaded candles'));return}
   sendMap.current('focus',{key:frame.id+'|'+frame.interval,focus:{from,to:from+step,market:frame.id,interval:frame.interval,price}});
   const label=source==='news'?t('已定位报道时间','Report located'):t('记录时间 · 现货参考','Record time · Spot reference');
   const stamp=recordTime??`${new Date(time+28800000).toISOString().slice(5,19).replace('T',' ')} UTC+8`;
   toast(`${label} · ${stamp}`);
 };
 const [anchor,setAnchor]=useState<{symbol:string;time:number;price?:number;recordTime:string}>();
 const openRecordChart=(s:string,time?:number,price?:number)=>{
   const target=s.replace('/','');
   requestChart(target,['1M','1w'].includes(interval)?'1h':interval,{source:'binance',type:'spot'},true);
   const ms=time&&Number.isFinite(time)?(time<1e12?time*1000:time):0;
   setAnchor(ms?{symbol:target,time:ms,price,recordTime:formatMarketEvidenceTime(ms/1000)}:undefined);
   setPanelRequest(0);setWorkspaceEpoch(e=>e+1);setView('workspace');
 };
 useEffect(()=>{
   if(!anchor)return;
   if(!activeMap||remote){setAnchor(undefined);return}
   if(!frame?.id||!frame.rows.length||!frame.connected||frame.seriesInterval!==frame.interval||frame.id!==frame.instrument)return;
   if(frame.base+frame.quote===anchor.symbol&&frame.kind==='spot'&&frame.venue==='binancespot')locateStory(anchor.time,'ledger',anchor.price,anchor.recordTime);
   else toast(t('市场与记录不一致，未标注','Different market. No marker placed.'));
   setAnchor(undefined);
 },[anchor,frame,activeMap,remote]);
 useEffect(()=>{
   if(!anchor)return;
   const timeout=setTimeout(()=>{setAnchor(undefined);toast(t('暂无对应现货 K 线，未标注','No matching spot candles. No marker placed.'))},15000);
   return ()=>clearTimeout(timeout);
 },[anchor]);
 const terminal=mapMode?<div className="terminal-host">{activeMap&&<>
   {showStats&&!remote&&<TerminalStats frame={frame}/>}
   {!remote&&<ModuleLayout/>}
   <LiquidityMap key={scope+':'+mapEpoch} initial={mapInitial} theme={theme} auto={autoLines} market={market} frame={frame} onFrame={acceptFrame} sendRef={sendMap} onRemote={value=>{setRemote(value);setRecordings(false);setStudies(false);setCompare(false);setExtraMarkets(false)}} capture={recordings&&!!feed} stream={stream} compare={compare}/>
   {compare&&!remote&&<VenueTable frame={frame} close={()=>setCompare(false)}/>}
   {wireOpen&&!remote&&<aside className="terminal-wire"><MarketNews panel guest={guest} base={frame?.base} locate={locateStory}/></aside>}
   {extraMarkets&&!remote&&<aside className="flow-tools metals-tools">
     <header className="tool-heading">{t('金银与外汇','Metals & FX')}<button className="icon-btn" aria-label={t('关闭金银与外汇','Close metals & FX')} onClick={()=>setExtraMarkets(false)}><X size={15}/></button></header>
     <OrderFlowTerminal restoreSelection={false} symbol="XAUUSDT" interval="5m" type="perpetual" theme={theme}/>
   </aside>}
   {recordings&&feed&&!remote&&<aside className="flow-tools order-tools">
     <header className="tool-heading">{t('订单流工具','Order flow tools')}<button className="icon-btn" aria-label={t('关闭订单流工具','Close order flow tools')} onClick={()=>setRecordings(false)}><X size={15}/></button></header>
     <OrderFlowTerminal key={scope+feed.feedKey} restoreSelection={false} {...feed} theme={theme} stream={stream}/>
   </aside>}
 </>}</div>:undefined;
 return <ModelSettingsContext.Provider value={dataReady?data.settings:null}><div className={'app '+(guest?'guest-app ':collapsed?'sidebar-collapsed ':'')+(mobile?'mobile-nav-open':'')}>
  {mobile&&<div className="sidebar-scrim" onClick={()=>setMobile(false)}/>}
  {!guest&&<aside className="sidebar coink-rail">
    <a className="brand" aria-label="Coink" href="/" onClick={e=>{e.preventDefault();go('workspace')}}><img width="30" height="30" src="/coink.svg" alt=""/><div>Coink</div></a>
    <button className="new-task" title={t('新建分析','New analysis')+' · Ctrl+K'} aria-label={t('新建分析','New analysis')} onClick={newTask}><Plus size={17}/><span>{t('新建分析','New analysis')}</span></button>
    <div className="sidebar-scroll"><nav aria-label={t('导航','Navigation')}>
      {groups.filter(g=>__COINK_BUILD_EDITION__==='commercial'||g.pages[0][0]!=='developer').map(g=>{const label=t(g.label[0],g.label[1]);return <button key={g.pages[0][0]} aria-label={label} title={label} aria-current={g===group?'page':undefined} className={g===group?'active':''} onClick={()=>go(g.pages[0][0])}>
        <g.icon size={17}/><span>{label}</span>{g.pages[0][0]==='inbox'&&unread>0&&<small className="count">{unread}</small>}
      </button>})}
    </nav></div>
    <div className="sidebar-bottom"><AccountMenu/>
      <button title={t('偏好与模型','Settings')} aria-label={t('偏好与模型','Settings')} disabled={settingsBusy||!dataReady} onClick={()=>void openSettings()}><Settings size={17}/><span>{t('偏好与模型','Settings')}</span></button>
      <button title={t('帮助','Help')} aria-label={t('帮助','Help')} onClick={()=>setModal({kind:'help'})}><HelpCircle size={17}/><span>{t('帮助','Help')}</span></button>
      <button className="collapse-button" title={collapsed?t('展开侧栏','Expand'):t('收起侧栏','Collapse')} onClick={()=>setCollapsed(!collapsed)}>{collapsed?<ChevronRight size={16}/>:<ChevronLeft size={16}/>}<span>{t('收起侧栏','Collapse')}</span></button>
    </div>
  </aside>}
  <main className={inMarkets?'main':'main secondary-main'}><header className="app-topbar coink-bar">
    {guest?<a className="guest-brand" href="/guide.html" title={t('使用文档','User guide')}><img width="23" height="23" src="/coink.svg" alt="Coink"/></a>:<button className="mobile-menu icon-btn" aria-label={t('打开导航','Navigation')} onClick={()=>setMobile(!mobile)}><Menu size={18}/></button>}
    <Toolbar label={t(group.label[0],group.label[1])} page={page}>
      {group.pages.map(([id,zh,en])=><button key={id} aria-current={page===id&&(id!=='workspace'||mapMode&&!savedMarketView)?'page':undefined} onClick={()=>go(id)}>{t(zh,en)}</button>)}
      <button onClick={()=>setMarketplace(true)}>{t('数据市场','Data market')}</button>
      {view==='workspace'&&<>
        {activeMap&&!remote&&liveMarketActive&&<>
          <span id="coink-modules"/>
          <button aria-pressed={wireOpen} onClick={()=>{toggleWire(!wireOpen);try{setScopedItem('coink:news-pane',wireOpen?'0':'1')}catch{/* session only */}}}>{t('市场资讯','News')}</button>
          <button disabled={!frame} aria-pressed={frame?.heat===false} onClick={()=>sendMap.current('heat',{enabled:!frame?.heat})}>{frame?.heat===false?t('显示热图','Show heatmap'):t('隐藏热图','Hide heatmap')}</button>
          <button disabled={!frame} aria-pressed={frame?.obi??false} onClick={()=>sendMap.current('obi',{enabled:!frame?.obi})}>{t('挂单失衡','Book imbalance')}</button>
          <span id="coink-levels"/>
          <button aria-pressed={showStats} onClick={()=>setShowStats(v=>!v)}>{t('量能与波动','Volume & volatility')}</button>
          <button aria-pressed={compare} onClick={()=>setCompare(v=>!v)}>{t('跨所对比','Compare venues')}</button>
          <PriceWatch key={frame?.id} frame={frame} toast={toast}/>
          <button onClick={()=>setModal({kind:'simulate'})}>{t('浏览器回测','Backtest')}</button>
          <button disabled={!canDraw&&!autoLines} title={canDraw?'':t('等待当前市场支持的 K 线','Waiting for supported candles')} aria-pressed={autoLines} onClick={()=>setAutoLines(v=>!v)}>{t('自动画线','Auto draw')}</button>
        </>}
        {!remote&&!chartTools&&liveMarketActive&&<>
          <button aria-pressed={studies} disabled={!studies&&(!matches||frame?.replay)} title={!matches?marketError:''} onClick={()=>setStudies(v=>!v)}>{t('多图与指标','Multi-chart & studies')}</button>
          <button aria-pressed={recordings} disabled={!feed&&!recordings} title={!feed?t('此市场或周期不支持订单流录制','Recording unavailable for this market or interval'):''} onClick={()=>setRecordings(v=>!v)}>{t('订单流工具','Order flow tools')}</button>
          <button aria-pressed={extraMarkets} onClick={()=>setExtraMarkets(v=>!v)}>{t('金银与外汇','Metals & FX')}</button>
        </>}
      </>}
    </Toolbar>
    <div className="topbar-right">
      {view==='workspace'&&!remote&&<span id="coink-analysis-switch"/>}
      {__COINK_BUILD_EDITION__==='community'&&activeMap&&<span id="coink-history-switch"/>}
      <select className="switch-language theme-switch" value={theme} onChange={e=>selectTheme(e.target.value)} aria-label={t('主题','Theme')}>{terminalThemes.map(v=><option key={v.value} value={v.value}>{t(v.zh,v.label)}</option>)}</select>
      <button className="switch-language" lang={lang==='zh'?'en':'zh-CN'} title={t('切换为英文','Switch to Chinese')} onClick={()=>setLanguage(lang==='zh'?'en':'zh')}>{lang==='zh'?'EN':'中文'}</button>
      {guest?<a className="switch-language guest-login" href="/?login=1">{t('登录','Sign in')}</a>:<button className="icon-btn notifications" title={t('消息中心','Inbox')} aria-label={t('消息中心','Inbox')+' · '+(unreadStatus==='current'?unread:'—')} onClick={()=>go('inbox')}><Bell size={16}/>{unread>0&&<i/>}</button>}
    </div>
  </header>
  {marketplace&&<DataMarket activeOffer={activeOffer} close={()=>{setMarketplace(false);setOffer(undefined)}}/>}
  {bootError&&<div className="error-banner" role="alert">{t('工作区加载失败','Workspace unavailable')} · {bootError}<button onClick={refreshData}>{t('重试','Retry')}</button></div>}
  {unreadStatus==='stale'&&<div className="warning-text" role="status">{t('未读数未更新','Unread count unavailable')} · <button onClick={()=>setView('inbox')}>{t('消息中心','Inbox')}</button></div>}
  {!dataReady?<div className="empty" role="status">{!bootError&&<Spinner/>}<h3>{bootError?t('加载失败','Could not load workspace'):t('加载中…','Loading…')}</h3></div>:<section className="workspace-view" hidden={!inMarkets} aria-label={t('行情终端','Market terminal')}>
    {chartTools&&<div className="market-tabs">{tabs.map(s=><button key={s} className={s===symbol?'active':''} onClick={()=>changeSymbol(s)}><span className={'coin-dot '+coin(s).toLowerCase()}/>{coin(s)}<small>{quoteCoin(s)}</small>{s===symbol&&<i/>}</button>)}<button className="add-tab" title={t('更多交易对','Markets')} onClick={()=>setModal({kind:'symbols'})}><Plus size={15}/></button><MarketSelector symbol={symbol} choice={choice} resolved={resolvedChoice} onSelect={changeVenue}/></div>}
    <MarketContext.Provider value={{choice:resolvedChoice,pulse}}>{guest?<div className="workspace pro-workspace terminal-workspace workspace-expanded">
      {terminal}
      {studies&&matches&&!frame?.replay&&<section className="chart-workspace added-studies">
        <div className="chart-layout-bar"><b>{symbol} · {choice.source.toUpperCase()}</b>
          <button className="icon-btn" aria-label={t('关闭多图与指标','Close studies')} onClick={()=>setStudies(false)}><X size={15}/></button>
        </div>
        <div className="chart-container multi-mode"><GuestCharts symbol={symbol} layout={guestCharts} onLayoutChange={setGuestCharts} theme={mode}/></div>
      </section>}
    </div>:<Workspace
      studyBridge={mapMode&&!remote&&frame?{frame,send:sendMap.current}:undefined} openTool={go}
      studies={studies&&!!matches&&!frame?.replay} terminal={terminal}
      requestPanel={panelRequest} analysisHint={mapMode?marketError:''} closeStudies={()=>setStudies(false)}
      pausedTarget={remote?'BTC':mapMode&&frame?.base&&frame.replay?`${frame.base}/${frame.quote} · ${frame.interval}`:undefined}
      toolbarHeight={(frame?.toolbarHeight??160)+(showStats?56:0)}
      analysisSource={remote?'archive':mapMode&&frame?.base&&!selected?frame.id+'|'+frame.interval:choice.source+':'+choice.type}
      terminalRange={frame&&market&&Number.isFinite(frame.from)&&Number.isFinite(frame.to)&&frame.to>frame.from?{from:Math.floor(frame.from/1000),to:Math.ceil(frame.to/1000)}:undefined}
      onMemoryCorrection={(target:MemoryCorrectionTarget)=>{setMemoryCorrection({...target,requestId:crypto.randomUUID()});setView('memory');setMobile(false)}} onMemoryCandidate={candidate=>{setMemoryCandidate(candidate);setView('memory')}} key={workspaceEpoch} active={view==='workspace'} liveMarketActive={liveMarketActive} onLiveMarketChange={onLiveMarketChange} symbol={symbol} setSymbol={changeSymbol} interval={interval} setInterval={changeInterval} setChartTarget={requestChart} market={market} marketError={marketError} marketStatus={marketStatus} loading={loading} refresh={refresh} settings={{...data.settings,theme:mode}} session={session} setSession={setSession} refreshData={refreshData} toast={toast} addPlan={item=>setModal({kind:'plans',item:{...item,symbol:item.symbol||symbol}})} addAlert={()=>toast('后台行情预警已暂停')}/>}</MarketContext.Provider></section>
  }{dataReady&&(memoryOpened||view==='memory')&&<section hidden={view!=='memory'} aria-label={t('个人记忆工作区','Memory workspace')}><MemoryWorkspace toast={toast} candidate={memoryCandidate} onCandidateConsumed={()=>setMemoryCandidate(null)} correction={memoryCorrection} onCorrectionClosed={()=>setMemoryCorrection(null)}/></section>}{dataReady&&!inMarkets&&(view==='history'?<SessionLibrary onOpen={id=>loadSession({id})} onNew={newTask} onChanged={summary=>{if(summary)setSessionState(current=>current?.id===summary.id?{...current,...summary}:current);void refreshData()}} onRemoved={sessionRemoved} toast={toast}/>:view==='strategies'?<StrategyStudio toast={toast} goBacktest={()=>setView('backtest')}/>:view==='automations'||view==='inbox'?<AutomationCenter key={view} toast={toast} initialTab={view==='inbox'?'inbox':'jobs'} onUnreadChange={acceptUnread} onUnreadStatus={acceptUnreadStatus}/>:view==='memory'?null:view==='developer'?<DeveloperCenter/>:view==='reports'?<ResearchReports symbol={symbol}/>:view==='news'?<MarketNews base={coin(symbol)}/>:<Management readOnly={Boolean(bootError)} view={view==='backtest'?'strategies':view} data={data} market={market} symbol={symbol} interval={interval} refresh={refreshData} toast={toast} open={(kind,item)=>setModal({kind,item})} goAnalyze={openRecordChart}/>)}
  {notice&&<div className="toast" role="status"><Check size={16}/><span>{notice}</span><button className="icon-btn" title={t('关闭通知','Dismiss')} onClick={()=>setNotice('')}><X size={14}/></button></div>}
  </main>
  {modal?.kind==='simulate'&&<Modal title={t('浏览器回测','Browser backtest')} wide onClose={()=>setModal(null)}><BrowserBacktest key={frame?.id+'|'+frame?.interval} frame={frame}/></Modal>}
  {modal?.kind==='remove-session'&&modal.item&&<SessionRemoval id={modal.item.id} onClose={()=>setModal(null)} onRemoved={id=>{sessionRemoved(id);setModal(null);toast('分析记录已删除')}}/>}
  {modal&&modal.kind==='settings'&&<Modal title={t('偏好与模型设置','Preferences & models')} onClose={()=>{if(!settingsBusy)setModal(null)}} wide><SettingsForm settings={modal.item??data.settings} theme={theme} onBusy={setSettingsBusy} onSave={async (values,nextTheme)=>{const saved=readSettingsSaved(values,await send('/settings',values,'PUT'));bootstrapPoll.invalidate();setData(current=>({...current,settings:saved}));if(nextTheme)selectTheme(nextTheme);setModal(null);toast(t('设置已保存','Settings saved'));void refreshData()}} toast={toast}/></Modal>}
  {modal&&['plans','alerts','positions','journal'].includes(modal.kind)&&<Modal title={modal.kind==='alerts'?t('确认条件预警','Confirm alert'):`${modal.item?.id?t('编辑','Edit '):t('新建','New ')}${({plans:t('交易计划','plan'),positions:t('手动持仓','position'),journal:t('复盘记录','journal entry')} as Item)[modal.kind]}`} onClose={closeRecord}>{modal.kind==='alerts'?<AlertForm initial={{symbol,interval,...modal.item}} onSave={v=>saveRecord('alerts',v)} onCancel={closeRecord}/>:<RecordForm kind={modal.kind} initial={{symbol,...modal.item}} settings={data.settings} onSave={v=>saveRecord(modal.kind,v)} onCancel={closeRecord}/>}</Modal>}
  {modal?.kind==='symbols'&&<Modal title={t('选择交易对','Choose a symbol')} onClose={()=>setModal(null)}><MarketPicker choice={resolvedChoice} current={symbol} onSelect={s=>{changeSymbol(s);setModal(null)}}/></Modal>}
  {modal?.kind==='help'&&<Modal title={t('关于 Coink','About Coink')} onClose={()=>setModal(null)}><div className="help-content"><h3>Coink 1.4</h3><a href={t('/policies.html','/policies.html#en')} target="_blank" rel="noreferrer">{t('隐私政策与声明','Privacy & terms')}</a>
    <p>{t('浏览器直连交易所。分析使用提交时的图表快照。','Your browser connects to the exchange. Analysis uses the chart at submission time.')}</p>
    {__COINK_BUILD_EDITION__==='community'&&<p><button className="button" onClick={()=>{setModal(null);go('developer')}}>{t('接口状态','API status')}</button></p>}
    <p><a href={t('/guide.html','/guide.html#en')} target="_blank" rel="noreferrer">{t('使用文档与致谢','User guide & credits')} <ExternalLink size={12}/></a></p>
  </div></Modal>}
 </div></ModelSettingsContext.Provider>
}
