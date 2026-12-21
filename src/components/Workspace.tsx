import {outputIssue} from '../../shared/research-output';
const AgentAnswer=loadFeature(async()=>({default:(await import('./AgentAnswer')).AgentAnswer}),'研究结果');
import {AssistantMessage} from './AssistantMessage';
import { getLanguage, useText } from '../language';
import {DeskPanel,DeskTabs} from './DeskPanel';
import {StudyCard,StudyControls,marketLabel,type StudyChoice} from './StudyCard';
import {StudyStream,StudyTrace} from './StudyStream';
import {researchFocus,studyEffort,studyPreferences,type StudyPreferences,type StudyMode,type MarketStudy,type StudyFocus,type StudyRequest} from '../../shared/market-study';
import {questionWindow} from '../../shared/study-window';
import {assistantInfoIntent,studyIntent,studyMatchesMarket} from '../../shared/study-intent';
import {inspectMarket,directStudy,requestWindow,studyMarketId,pickWindow,type StudyBridge} from '../feeds/study';
import {readTerminalMarket} from '../feeds/terminal';
import {createPortal} from 'react-dom';
import type {ReactNode} from 'react';
import { analysisMethodLabel } from './analysis-method-labels';
import { matchesCoinkKey } from '../../shared/legacy-coink';
import { usePrivateResearchExport } from './PrivateResearchExport';
import {useContext,useEffect,useId,useMemo,useRef,useState} from 'react';
import {MarketContext} from './useLiveMarket';
import {marketVwap,referenceFor} from '../feeds/market';
import MarketDesk from './MarketDesk';
import {ArrowUp,ChevronDown,ChevronRight,Plus,Paperclip,Mic,PanelRightClose,PanelRightOpen,RefreshCw,Search,Check,Copy,BookmarkPlus,ArrowUpRight,Activity,Layers,BarChart3,Square,FileText,AlertTriangle,X,Download,Radio} from 'lucide-react';
import ReactMarkdown from './Markdown';
import MarketPicker from './MarketPicker';
import MarketDataStatus, { marketStatusNotice } from './MarketDataStatus';
import MarketObservationDetails from './MarketObservationDetails';
import LiquidityHeatmap from './LiquidityHeatmap';
import type { LiveMarketStatus } from '../market-polling';
import './MarketPicker.css';
import MarketChart from './MarketChart';
import {api,analyzeEvents,ApiError,AnalysisDeliveryError,AnalysisRejectedError,send,money,price,coin,quoteCoin,METHODS,SYMBOLS,type Item,type Market,type Message,type Analysis} from '../api';
import {Spinner} from './UI';
import {loadFeature} from './LoadFeature';
import './DeepWorkspace.css';
import { getScopedItem, setScopedItem } from '../storage';
import type { Analysis as SharedAnalysis } from '../../shared/types';
import { availableAnalysisTrade, analysisTradeUnavailableReason } from '../../shared/analysis-plan';
import { allocationPercent } from '../../shared/plan-figures';
import { readAnalysisRecord, analysisRecordHasMessage } from '../analysis-record-responses';
import {chartSourceMatches,type ChartReceipt,type ChartState,type ChartSnapshotInput} from '../../shared/chart';
import { requestedAnalysisMethod } from '../../shared/analysis-method';
import { resolveAnalysisRequest, analysisRequestSummary } from '../../shared/analysis-request';
import { chartEditConflict, isChartEditRequest, isChartExplanationRequest, chartExplanationConflict, chartPriceRequestIssue } from '../../shared/chart-edit';
import { isChartCorrectionRequest } from '../../shared/chart-correction';
import { chartHistoryAt, chartUndoCommandIssue, chartHistoryAction } from '../../shared/chart-history';
import { requestedAlert } from '../../shared/alert-request';
import AiDrawingEvidence from './AiDrawingEvidence';
import AiDrawingRules from './AiDrawingRules';
import ChartEditDetails from './ChartEditDetails';
import { drawingSchool } from '../../shared/drawing-schools';
import { formatMarketTime, analysisSnapshotIssue, marketTimeZoneLabel } from '../../shared/market-time';
import { missingChartSnapshotMessage, savedChartMarket } from '../../shared/chart-snapshot';
import { drawingSnapshotNote } from '../../shared/drawing-provenance';
import { gannConfigSchema, resolveGannRequest } from '../../shared/gann';
import GannControls, { useGannConfig } from './GannControls';
import type { OrderFlowSource } from '../../shared/order-flow';
import { useComposerInput, type ComposerAttachment } from './useComposerInput';
import MessageAttachment from './MessageAttachment';
import AttachmentUsage, { AttachmentDraftScope } from './AttachmentUsage';
import { attachmentPrompt } from '../../shared/attachment';
import { useAnalysisRecovery } from './useAnalysisRecovery';
import { localAnalysisFlight, startAnalysisFlight, type PendingAnalysis } from '../analysis-recovery';
import { useResearchAllowance } from '@coink/edition';
import { ResearchTasks } from '../../packages/ai-research/ResearchTasks';
import AnalysisRecovery from './AnalysisRecovery';
import AnalysisProgress from './AnalysisProgress';
import SavedResultStatus from './SavedResultStatus';
import { useChatScroll } from './useChatScroll';
import ConditionalScenarios, { LegacyScenarioNotice } from './ConditionalScenarios';
import MemoryUsage from './MemoryUsage';
import type { MemoryCorrectionTarget } from '../memory-correction';
import HistoryUsage from './HistoryUsage';
import ScopedInstructionUsage from './ScopedInstructionUsage';
import ScopedInstructionControls,{useScopedInstructions,type InstructionCandidate} from './ScopedInstructionControls';
import AnalysisMemoryOptions,{type MemoryOptions} from './AnalysisMemoryOptions';
import {analysisMemoryOptions,memoryRequestOptions,publicAnalysisMemory,readMemoryRequestOptions} from '../../shared/memory-scope';
import { marketResearchStorage } from '../market-research-storage';
import RequestPurpose from './RequestPurpose';
import AnalysisTaskDrafts from './AnalysisTaskDrafts';
import AnalysisReview from './AnalysisReview';
import {PlanNumbers} from './PlanNumbers';
import NumericValue from './NumericValue';
import MainIndicatorControls from './MainIndicatorControls';
import { useSingleIndicators, SUB_INDICATORS } from './useSingleIndicators';
import {requestWorkspaceId} from '../storage';
import {EXPIRING_ACCOUNT,readExpiredDraft,saveExpiredDraft,clearExpiredDraft,type ExpiredDraft,type ExpiringDetail} from '../expired-draft';

const MultiChart=loadFeature(()=>import('./MultiChart'), '多图工作区');
const OrderFlowPanel=loadFeature(()=>import('./OrderFlowPanel'), '订单流面板');
const DerivativesPanel=loadFeature(()=>import('./DerivativesPanel'), '合约观测');
const MemoryCandidateDialog=loadFeature(()=>import('./MemoryCandidateDialog'), '记忆候选审阅');

const intervalLabels = { '1m':'1分','5m':'5分','15m':'15分','1h':'1时','4h':'4时','1d':'1日','1w':'1周','1M':'1月' } as const;
const englishVwapLabels: Readonly<Record<string, string>> = { '窗口 VWAP': 'Window VWAP', '日 VWAP': 'Daily VWAP', '周 VWAP': 'Weekly VWAP', '月 VWAP': 'Monthly VWAP' };

type PolicyEvaluation = NonNullable<SharedAnalysis['policyEvaluation']>;
const queuedMemoryChoice=(value:MemoryOptions|undefined)=>value?readMemoryRequestOptions({personalDataMode:value.personalDataMode,notesEnabled:value.notesEnabled,excludeEntryIds:value.excludeEntryIds}):null;

type Props={onMemoryCorrection?:(target:MemoryCorrectionTarget)=>void;onMemoryCandidate?:(candidate:InstructionCandidate)=>void;active?:boolean;liveMarketActive:boolean;symbol:string;setSymbol:(s:string)=>void;interval:string;setInterval:(i:string)=>void;setChartTarget:(symbol:string,interval:string)=>void;market:Market|null;marketError?:string;marketStatus?:LiveMarketStatus;loading:boolean;refresh:()=>void;settings:Item;session:Item|null;setSession:(s:Item|null)=>void;refreshData:()=>void;toast:(s:string)=>void;addPlan:(p:Item)=>void;addAlert:(p:Item)=>void};
export default function Workspace(p:Props & {researchStart?:React.ComponentType<{onDraft?:(question:string)=>void;market:string}>;researchProgress?:React.ComponentType<{stage:string;trace?:StudyTrace;model:string}>;aiHost?:HTMLDivElement|null;showAI?:boolean;hideAI?:()=>void;material?:{body:string};materialUsed?:()=>void;studyBridge?:StudyBridge;openTool?:(view:string)=>void;terminal?:ReactNode;studies?:boolean;closeStudies?:()=>void;terminalRange?:{from:number;to:number};requestPanel?:number;analysisHint?:string;analysisSource?:string;pausedTarget?:string;toolbarHeight?:number}){
  const text = useText();
 const {choice,pulse}=useContext(MarketContext);
 const [deskOpen,setDeskOpen]=useState(false);
 const [reviewId,setReviewId]=useState('');
 const returnToTape=useRef('');
 const mainUnavailable=p.settings.provider==='local'||p.settings.modelAvailable===false||['paused','unavailable','unconfigured'].includes(p.settings.modelCapability?.status);
 const [v2,setV2]=useState<boolean>(),[choices,setChoices]=useState<StudyChoice[]>([]);
 const [showTools,toggleTools]=useState(false),[school,setSchool]=useState(false),[picking,pick]=useState(false);
 const [focus,setFocus]=useState<StudyFocus>(),[range,selectRange]=useState<StudyFocus>(),[reuse,setReuse]=useState<MarketStudy>();
 const [pinnedAgent,pinAgent]=useState<string>();
 const [object,setObject]=useState<string>();
 const [preferences,chooseModel]=useState<StudyPreferences>(()=>{try{return studyPreferences.parse(JSON.parse(getScopedItem('coink:study-model')||'{}'));}catch{return {};}});
 const [infoReply,setInfoReply]=useState<{question:string;answer:string;key:string}>();
 const [personalName,setPersonalName]=useState('');
 const [defaultEffort,setDefaultEffort]=useState<StudyPreferences['effort']>();
 const [mainEffort,setMainEffort]=useState(false);
 const [modelRevision,bumpModelRevision]=useState(0);
 useEffect(()=>{
   const sync=()=>{try{setScopedItem('coink:study-model','{}')}catch{/* in-memory reset still applies */}chooseModel({});setChoices([]);setPersonalName('');setInfoReply(undefined);bumpModelRevision(v=>v+1)};
   window.addEventListener('coink:ai-config',sync);
   return ()=>window.removeEventListener('coink:ai-config',sync);
 },[]);
 const [agentV4,setAgentV4]=useState(false);
 const [canStream,setCanStream]=useState(false);
 const traces=useRef(new Map<string,StudyTrace>());
 const [partial,keepPartial]=useState<{key:string;id:string;text:string}>();
 useEffect(()=>{
   for(const [id,trace] of traces.current)if(trace.session!==p.session?.id)traces.current.delete(id);
 },[p.session?.id]);
 useEffect(()=>{
   const c=new AbortController();
   void api('/study/models',{signal:c.signal}).then(r=>{
     if(c.signal.aborted)return;
     setChoices(Array.isArray(r.models)?r.models:[]);
     setPersonalName(typeof r.mainModel==='string'?r.mainModel:'');
     setDefaultEffort(studyEffort.safeParse(r.defaultEffort).data);
     setMainEffort(r.mainEffort===true);
     setCanStream(r.stream===true);setAgentV4(r.agentV4===true);
     setV2(!(r.enabled===false));
   }).catch(e=>{
     // A transient settings failure must never reroute an ordinary question to a drawing run.
     if(!c.signal.aborted)setV2(!(e instanceof ApiError&&e.status===404));
   });
   return ()=>c.abort();
 },[p.settings.revision,p.settings.model,p.settings.provider,modelRevision]);
 const [lastError,setLastError]=useState('');
 const [clarify,setClarify]=useState<{content:string;key:string;reason:string}>();
 const [memoryReview,setMemoryReview]=useState(false);
 const exporting=usePrivateResearchExport();
 const [memoryOptions,setMemoryOptions]=useState<MemoryOptions>(()=>memoryRequestOptions());
 const [memoryScopeReviewed,setMemoryScopeReviewed]=useState(true);
 const restoreMemoryOptions=(value:unknown)=>{const known=readMemoryRequestOptions(value);setMemoryOptions(known??publicAnalysisMemory());setMemoryScopeReviewed(Boolean(known));};
 const changeMemoryOptions=(value:MemoryOptions)=>{setMemoryOptions(value);setMemoryScopeReviewed(true);};
 const theme=p.settings.theme==='dark'?'dark':'light';
 const mainLabel=mainUnavailable?text('模型未连接','No model connected'):personalName||p.settings.model||text('自定义模型', 'Custom model');
 const selectedModel=preferences.modelId?choices.find(m=>m.id===preferences.modelId):undefined;
 const modelName=canStream&&v2&&!deskOpen&&!school&&preferences.modelId?selectedModel?.model??text('配置不可用','Unavailable'):mainLabel;
 const requireModel=(study=false)=>{
   if(allowance.blocked)return false;
   const alternative=study&&preferences.modelId;
   if(alternative?canStream&&selectedModel?.available:!mainUnavailable)return true;
   const warning=alternative?text('所选模型不可用，请重新选择研究模型。','Selected model unavailable. Choose another research model.'):p.settings.modelPolicy==='hosted'?text('站点模型暂不可用，请稍后再试。','Site model unavailable. Try again later.'):text('请先在「偏好与模型」中连接模型。','Connect a model in Settings first.');
   setLastError(warning);p.toast(warning);return false;
 };
 const [gannConfig,setGannConfig,gannStorageWarning,gannStorageKey]=useGannConfig(p.symbol,p.interval,p.market);
 const [flowOpen,setFlowOpen]=useState(false);
 const [derivativesOpen,setDerivativesOpen]=useState(false);
 const [indicatorPreferences,updateIndicators,indicatorStorageWarning]=useSingleIndicators();
 const {ema,ma,boll,bbi,volume,indicator,parameters}=indicatorPreferences;
 const symbolDropdown=useRef<HTMLDivElement>(null),symbolTrigger=useRef<HTMLButtonElement>(null),symbolMenuId=useId();
 const [method,setMethod]=useState('道氏理论');
 useEffect(()=>{if(method==='订单流')setFlowOpen(true)},[method]);const [showSymbols,setShowSymbols]=useState(false);const [search,setSearch]=useState('');const [panel,setPanel]=useState(Boolean(p.session));const [input,setInput]=useState('');const [busy,setBusy]=useState(false);const [messages,setMessages]=useState<Message[]>([]);const [analysis,setAnalysis]=useState<Analysis|null>(null);const [book,setBook]=useState(false);
 const [analysisPane,setAnalysisPane]=useState(0);
 const [layout,setLayout]=useState<1|2|4>(()=>{try{const saved=Number(getScopedItem('coink:chart-layout'));return saved===2||saved===4?saved:1}catch{return 1}});
 useEffect(()=>setAnalysisPane(index=>Math.min(index,layout-1)),[layout]);
 useEffect(()=>{
  if(!showSymbols)return;
  const outside=(event:Event)=>{if(event.target instanceof Node&&!symbolDropdown.current?.contains(event.target))setShowSymbols(false)};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setShowSymbols(false);symbolTrigger.current?.focus()}};
  document.addEventListener('pointerdown',outside);document.addEventListener('focusin',outside);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside);document.removeEventListener('keydown',escape)};
 },[showSymbols]);
 useEffect(()=>{if(p.active===false)setShowSymbols(false)},[p.active]);
 const [draftId,setDraftId]=useState<string>(()=>crypto.randomUUID());
 const recoveredSelection=useRef<Analysis|null>(null);
 useEffect(()=>{try{setScopedItem('coink:chart-layout',String(layout))}catch{}},[layout]);
 const file=useRef<HTMLInputElement>(null);const abort=useRef<AbortController|null>(null);
 const [stageMessage, setStage] = useState<string | readonly [string, string]>('');
 const stage = typeof stageMessage === 'string' ? stageMessage : text(...stageMessage);
 const [preview,setPreview]=useState<ChartState|null>(null);const [receipt,setReceipt]=useState<ChartReceipt|null>(null);const [animateAi,setAnimateAi]=useState(true);const [replay,setReplay]=useState(0);
 const [playbackSpeed,setPlaybackSpeed]=useState(1);const [playbackPaused,setPlaybackPaused]=useState(false);
 const [chartView,setChartView]=useState<'analysis'|'live'>('analysis');
 const queued=useRef<{message:string;symbol:string;interval:string;source?:string;sessionId:string|null;method:string;attachment:ComposerAttachment|null;requestText:string;memoryOptions:MemoryOptions}|null>(null);
 const pendingUser=useRef<string|null>(null);const activeRequest=useRef<string|null>(null);const visibleRange=useRef<{from:number;to:number}|undefined>(undefined);const mounted=useRef(true);
 const pendingDraft=useRef<{context:string;content:string}|null>(null);
 const contextFor=(symbol:string,interval:string,id?:string)=>p.researchProgress&&id?'research:'+id:[symbol,interval,p.analysisSource,id||'draft:'+draftId].join(':');
 const contextKey=contextFor(p.symbol,p.interval,p.session?.id);const currentContext=useRef(contextKey);currentContext.current=contextKey;
 useEffect(()=>setMemoryReview(false),[contextKey,p.active]);
 const recovery=useAnalysisRecovery(busy,contextKey,p.session?.id,draftId);const reconnectId=useRef<string|undefined>(undefined);
 const instructions=useScopedInstructions(p.session?.id,contextKey,memoryOptions.personalDataMode==='exclude-all');
 const ResearchProgress=p.researchProgress;
 const chatScroll=useChatScroll(contextKey,messages.length,busy,p.active!==false&&(ResearchProgress?Boolean(p.showAI):panel),stage,Boolean(ResearchProgress));
 const foreground=useRef(p.active!==false);foreground.current=p.active!==false;
 const {attachment,pendingAttachment,attach,clearAttachment,adoptAttachment,listening,voice,cancelCapture}=useComposerInput(contextKey,busy||!panel||p.active===false,text=>setInput(value=>value+text),p.toast);
 const [draftOwner]=useState(requestWorkspaceId);
 const [draftRecovery,setDraftRecovery]=useState(()=>{try{return {value:draftOwner?readExpiredDraft(draftOwner):null,error:''}}catch(cause){return {value:null,error:(cause as Error).message}}});
 const [restoringDraft,setRestoringDraft]=useState(false);
 const draftRestoreGeneration=useRef(0);
 useEffect(()=>{draftRestoreGeneration.current++;},[contextKey,p.active]);
 const applyRecovered=useRef<ExpiredDraft|null>(null);
 const threadDraft='coink:thread-draft:'+(p.session?.id??'new');
 const priorDraft=useRef('');
 useEffect(()=>{if(!ResearchProgress)return;try{if(priorDraft.current!==threadDraft){priorDraft.current=threadDraft;setInput(getScopedItem(threadDraft)||'');return}setScopedItem(threadDraft,input)}catch{}},[threadDraft,input]);
 const liveDraft=useRef({input,attachment,requestText:instructions.requestText,symbol:p.symbol,interval:p.interval,method,sessionId:p.session?.id??null,memoryOptions:memoryScopeReviewed?memoryRequestOptions(memoryOptions):undefined});
 liveDraft.current={input,attachment,requestText:instructions.requestText,symbol:p.symbol,interval:p.interval,method,sessionId:p.session?.id??null,memoryOptions:memoryScopeReviewed?memoryRequestOptions(memoryOptions):undefined};
 useEffect(()=>{
  const capture=(event:Event)=>{const detail=(event as CustomEvent<ExpiringDetail>).detail;if(!draftOwner||detail?.userId!==draftOwner)return;const value=liveDraft.current,content=value.input||pendingDraft.current?.content||'';if(!content&&!value.attachment&&!value.requestText){detail.result='empty';return}try{detail.result=saveExpiredDraft({schema:1,owner:draftOwner,savedAt:Date.now(),symbol:value.symbol,interval:value.interval,sessionId:value.sessionId,method:value.method,content,requestText:value.requestText,attachment:value.attachment,attachmentOmitted:false,...(value.memoryOptions?{memoryOptions:value.memoryOptions}:{})})}catch{detail.result='failed'}};
  window.addEventListener(EXPIRING_ACCOUNT,capture);return()=>window.removeEventListener(EXPIRING_ACCOUNT,capture);
 },[draftOwner]);
 const restoreDraft=async()=>{
  const value=draftRecovery.value;if(!value||restoringDraft||input.trim()||busy)return;const generation=draftRestoreGeneration.current,key=currentContext.current,before=liveDraft.current;setRestoringDraft(true);
  try{const session=value.sessionId?readAnalysisRecord(await api('/sessions/'+encodeURIComponent(value.sessionId)),value.sessionId):null;if(!mounted.current)return;if(requestWorkspaceId()!==draftOwner)throw new Error('账户已切换，未载入草稿');
   const current=liveDraft.current;if(!foreground.current||draftRestoreGeneration.current!==generation||currentContext.current!==key||activeRequest.current||current.input!==before.input||current.attachment!==before.attachment||current.requestText!==before.requestText||current.method!==before.method||JSON.stringify(current.memoryOptions)!==JSON.stringify(before.memoryOptions))throw new Error('恢复期间页面或输入已变化，原草稿仍保留，请核对后重新恢复。');
   if(value.symbol===p.symbol&&value.interval===p.interval&&value.sessionId===(p.session?.id??null)){setInput(value.content);setMethod(value.method);adoptAttachment(value.attachment);instructions.setRequestText(value.requestText);restoreMemoryOptions(value.memoryOptions)}else{applyRecovered.current=value;p.setChartTarget(value.symbol,value.interval);p.setSession(session)}
   setStage(['本人草稿已恢复，请核对后点击发送；尚未提交。', 'Your draft was restored. Review it and send when ready.']);setDraftRecovery({value:null,error:''});if(draftOwner)clearExpiredDraft(draftOwner);
   if(value.attachmentOmitted)p.toast('文字草稿已恢复，原附件需要重新选择。');
  }catch(cause){if(mounted.current)setDraftRecovery(current=>({...current,error:(cause as Error).message}))}finally{if(mounted.current)setRestoringDraft(false)}
 };
 const stop=()=>{if(activeRequest.current&&agentV4){
   const answer=traces.current.get(activeRequest.current)?.read().lead?.answer;
   if(answer&&!outputIssue(answer))keepPartial({key:contextKey,id:activeRequest.current,text:answer.replace(/\[e\d+\]/gi,'')});
 }if(activeRequest.current&&agentV4&&__COINK_BUILD_EDITION__==='commercial')void api(`/analysis-requests/${activeRequest.current}/stop`,{method:'POST',body:'{}'}).catch(()=>recovery.verify());const submitted=Boolean(activeRequest.current);queued.current=null;if(pendingDraft.current?.context===contextKey){const saved=pendingDraft.current.content;setInput(value=>value||saved)}pendingDraft.current=null;if(pendingUser.current){const id=pendingUser.current;setMessages(m=>m.filter(x=>x.id!==id));pendingUser.current=null;}activeRequest.current=null;abort.current?.abort();abort.current=null;setBusy(false);setPreview(null);setStage(submitted?['已请求停止，请在研究任务中核对结果。', 'Stop requested. Check Research tasks for the result.']:['待发送请求已取消。', 'Pending request cancelled.']);};
 useEffect(()=>{setLastError('');activeRequest.current=null;pendingDraft.current=null;pendingUser.current=null;abort.current=null;const pending=queued.current,transferring=pending?.symbol===p.symbol&&pending.source===p.analysisSource&&pending.interval===p.interval&&pending.sessionId===(p.session?.id??null);if(pending&&!transferring)queued.current=null;setBusy(Boolean(transferring));setPreview(null);setChartView(transferring?'live':'analysis');setReceipt(current=>{const saved=[...p.session?.messages||[]].reverse().find((m:Message)=>m.analysis?.chart)?.analysis?.chart;return current&&saved?.runId===current.runId&&saved.revision===current.revision?current:null});setStage(transferring?[`正在加载 ${p.symbol} · ${p.interval} 行情…`, `Loading ${p.symbol} · ${p.interval} market data…`]:pending?['已切换会话或图表，待发送的分析已取消', 'Pending analysis cancelled because the session or chart changed.']:'');if(transferring&&pending)adoptAttachment(pending.attachment);setMessages(p.session?.messages||[]);const restored=recoveredSelection.current;recoveredSelection.current=null;const selected=restored||[...p.session?.messages||[]].reverse().find((x:Message)=>x.analysis)?.analysis||null;setAnalysis(selected);if(transferring&&pending)restoreMemoryOptions(queuedMemoryChoice(pending.memoryOptions));else if(selected)restoreMemoryOptions(analysisMemoryOptions(selected));else restoreMemoryOptions(memoryRequestOptions());if(restored)setMethod(restored.method);else if(p.session?.method)setMethod(p.session.method);},[contextKey]);

 // Navigation detaches the view; the registered transport still saves its own
 // result. Explicit stop and account changes cancel the owned transport.
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;activeRequest.current=null}},[]);
 useEffect(()=>{const value=applyRecovered.current;if(!value||value.symbol!==p.symbol||value.interval!==p.interval||value.sessionId!==(p.session?.id??null))return;applyRecovered.current=null;setInput(value.content);setMethod(value.method);adoptAttachment(value.attachment);instructions.setRequestText(value.requestText);restoreMemoryOptions(value.memoryOptions);setStage(['本人草稿已恢复，请核对后点击发送；尚未提交。', 'Your draft was restored. Review it and send when ready.'])},[contextKey]);
 const run=async(message?:string,queuedMethod?:string,queuedAttachment?:ComposerAttachment|null,queuedRequestText?:string,queuedMemoryOptions?:MemoryOptions)=>{
   const runAttachment=queuedAttachment===undefined?attachment:queuedAttachment;
   const content=(message??input).trim()||(runAttachment?attachmentPrompt:'');if(!content||activeRequest.current)return;
   if(v2===undefined&&message===undefined){p.toast(text('正在读取模型设置','Loading model settings'));return;}
   if(agentV4&&!queuedMethod&&!runAttachment&&message===undefined){await askAgent(content);return;}
   const info=!queuedMethod&&!runAttachment&&!queuedRequestText&&!instructions.requestText&&assistantInfoIntent(content);
   if(info){
     const missing=preferences.modelId&&!school&&!deskOpen&&canStream&&v2?!selectedModel?.available:mainUnavailable;
     const answer=info==='identity'?(missing?text('当前没有可用的模型。请在「偏好与模型 → AI 模型」中选择。','No available model. Choose one in Settings → AI models.'):!personalName&&(!modelName||modelName==='CoinK AI')?text('我是 CoinK 市场研究助手。当前无法确认具体型号，请核对模型设置。','I’m CoinK’s research assistant. Check model settings for the selected model.'):text(`我是 CoinK 市场研究助手。当前${school?'画图':'研究'}选择的模型是 ${modelName}。`,`I’m CoinK’s research assistant. Selected ${school?'drawing':'research'} model: ${modelName}.`)):
       info==='thanks'?text('不客气。','You’re welcome.'):text((info==='hello'?'你好！':'')+'我可以核对行情、比较成交和盘口、分析异动，也可以在主图上画线。你可以直接提问，或点击「选 K 线」指定时间。','I can check market data, compare trades and depth, investigate moves, or draw on your chart. Ask a question or select a candle.');
     setInfoReply({question:content,answer,key:contextKey});setInput('');setLastError('');setClarify(undefined);chatScroll.scrollToLatest();return;
   }
   setInfoReply(undefined);
   if(v2===undefined){p.toast(text('正在读取分析设置','Loading analysis settings'));return;}
   if(v2&&!queuedMethod&&!runAttachment){
     const intent=studyIntent(content,school,true);
     if(intent==='study'&&!range&&!reuse&&!object&&(/^(?:怎么看|分析一下|看看|帮我分析|分析|怎么样|看看行情|分析行情|analy[sz]e|what do you think)[？！?！。 .]*$/i.test(content)||/哪个币种|哪个周期|哪种周期|which timeframe/i.test(content))){
       setClarify({content,key:contextKey,reason:text('要分析当前图表，还是指定其他币种或周期？','Use the current chart, or specify another market or timeframe?')});
       return;
     }
     if(intent==='plan'||intent==='positions'){p.openTool?.(intent==='plan'?'plans':'account');return;}
     if(intent!=='legacy'){await ask(content,'agent',undefined,intent);return;}
     setSchool(false);
   }
   const resolution=resolveAnalysisRequest(content,{symbol:p.symbol,interval:p.interval,method:queuedMethod??method,marketType:choice.type});
   if(resolution.issue){p.toast(resolution.issue);return;}
   const purposeScope=resolution.scope!,teaching=purposeScope.purpose==='teaching';
   const executionContent=resolution.normalizedMessage??content;
   if(!teaching&&!queuedMemoryOptions&&!memoryScopeReviewed){p.toast('请展开“本次个人资料”并明确核对范围后再发送。');return;}
   const runMemoryOptions={...memoryRequestOptions(queuedMemoryOptions??memoryOptions),reconfirmHistoricalConstraints:(queuedMemoryOptions??memoryOptions).reconfirmHistoricalConstraints===true};
   if(teaching&&runAttachment){p.toast('概念教学不读取附件，请移除附件后单独提问。');return;}
   const historyAction=teaching?undefined:chartHistoryAction(content),undoing=Boolean(historyAction),undoIssue=teaching?undefined:chartUndoCommandIssue(content);
   if(undoIssue){p.toast(undoIssue);return;}
   if(undoing&&runAttachment){p.toast('请先移除附件；AI图形撤销/重做只使用已保存版本。');return;}
   if(content.length>20000){p.toast('问题最多支持 20,000 个字符，请精简后再发送。');return;}
   if(!instructions.ready){p.toast(instructions.error||'请先核对会话说明，保存或放弃会话草稿后再分析。');return;}
   const runRequestText=queuedRequestText??instructions.requestText;
   if(runRequestText.length>2000||runRequestText&&!runRequestText.trim()){p.toast('本次说明须为1–2000个字符，不能只有空白。');return;}
   if(recovery.locked){p.toast(recovery.storageError||text('正在同步上一条研究…','Syncing previous research…'));return;}
   if(pendingAttachment&&queuedAttachment===undefined){p.toast('请等待附件读取完成，或先取消附件');return;}
   cancelCapture();
   const correcting=!teaching&&isChartCorrectionRequest(executionContent);
   const alertRequest=teaching||resolution.taskPlan||correcting?{kind:'none' as const}:requestedAlert(executionContent);if(alertRequest.kind==='issue'){p.toast(alertRequest.message);return;}
   const editing=!teaching&&alertRequest.kind!=='draft'&&isChartEditRequest(executionContent),explaining=!teaching&&alertRequest.kind!=='draft'&&isChartExplanationRequest(executionContent),usingSavedChart=editing||explaining,editChart=usingSavedChart?displayedChart:undefined;
   if(!editing&&!correcting&&!undoing&&alertRequest.kind!=='draft'&&!requireModel())return;
   const conflict=teaching?undefined:chartEditConflict(executionContent)||chartExplanationConflict(executionContent);if(conflict){p.toast(conflict);return;}
   const priceIssue=teaching?undefined:chartPriceRequestIssue(executionContent);if(priceIssue){p.toast(priceIssue);return;}
   if(usingSavedChart&&!editChart){p.toast(explaining?'请先打开要解释的分析图形，再发送问题。':'请先打开要修改的分析图形，再发送编辑指令。');return;}
   if(usingSavedChart&&!frozenMarket){p.toast(missingChartSnapshotMessage);return;}
   if(correcting&&runAttachment){p.toast('原图纠错只使用已保存快照，请移除附件后单独发送。');return;}
   if(undoing&&!(historyAction==='undo'?canUndoChart:canRedoChart)){p.toast(undoUnavailable);return;}
   const requestedMethod=requestedAnalysisMethod(executionContent,usingSavedChart?(matchedAnalysis?.method??method):(queuedMethod??method));
   if(!teaching&&requestedMethod.issue){p.toast(requestedMethod.issue);return;}
   const runMethod=teaching?(queuedMethod??method):requestedMethod.method;
   if(usingSavedChart&&runMethod!==matchedAnalysis?.method){p.toast('图形编辑与解释沿用原图流派；切换流派请另发一次新分析。');return;}
   if(runMethod!==method){setMethod(runMethod);}
   const target=purposeScope;
   if(usingSavedChart&&(target.symbol!==p.symbol||target.interval!==p.interval)){p.toast('图形编辑与解释不能切换品种或周期，请先打开对应的分析图形。');return;}
   if(target.symbol!==p.symbol||target.interval!==p.interval){queued.current={message:content,...target,source:p.analysisSource,sessionId:ResearchProgress||target.symbol===p.symbol?(p.session?.id??null):null,method:runMethod,attachment:runAttachment,requestText:runRequestText,memoryOptions:structuredClone(runMemoryOptions)};setBusy(true);setStage([`正在切换到 ${target.symbol} · ${target.interval}…`, `Switching to ${target.symbol} · ${target.interval}…`]);p.setChartTarget(target.symbol,target.interval);return;}
   if(alertRequest.kind==='draft'){
     const first=alertRequest.conditions[0];
     p.addAlert({symbol:p.symbol,source:p.market?.market?.exchange,market:p.market?.market,interval:p.interval,title:content.slice(0,120),conditions:alertRequest.conditions,condition:first.condition,value:first.value??0});return;
   }
   if(!usingSavedChart&&!teaching){
     if(!p.liveMarketActive){queued.current={message:content,...target,source:p.analysisSource,sessionId:p.session?.id??null,method:runMethod,attachment:runAttachment,requestText:runRequestText,memoryOptions:structuredClone(runMemoryOptions)};setChartView('live');setPreview(null);setBusy(true);setStage(['正在核对当前行情；已保存的分析保持原样…', 'Checking the latest data. Saved analyses are kept.']);return;}
     if(p.marketStatus?.stale){p.toast(marketStatusNotice(p.marketStatus, Boolean(p.market), text));if(!p.loading&&!['offline','paused'].includes(p.marketStatus.phase))p.refresh();return;}
     if(p.marketError){p.toast(p.analysisHint||text('行情更新失败，请刷新成功后再分析', 'Could not refresh market data. Refresh before starting an analysis.'));return;}
     if(runMethod==='江恩理论'){const parsed=gannConfigSchema.safeParse(resolveGannRequest(gannConfig,content));if(!parsed.success){p.toast(parsed.error.issues[0]?.message||'请检查江恩坐标与价格单位');return;}}
     if(!p.market||p.market.symbol!==p.symbol||p.market.interval!==p.interval){p.toast(text('请等待当前图表行情加载后再分析', 'Wait for the current chart to load before analyzing.'));return;}
     const snapshotIssue=analysisSnapshotIssue({capturedAt:p.market.updatedAt,interval:p.interval as ChartSnapshotInput['interval'],candles:p.market.candles});
     if(snapshotIssue){p.toast(snapshotIssue);p.refresh();return;}
   }
   if(selectedOlder&&!usingSavedChart){setAnalysis(latestAnalysis);setPreview(null);}
   setLastError('');
   const requestId=crypto.randomUUID(),key=contextKey,controller=new AbortController();
   try{recovery.begin({requestId,symbol:p.symbol,interval:p.interval,method:runMethod,message:content,...(p.session?.id?{sessionId:p.session.id}:{}),createdAt:Math.floor(Date.now()/1000),memoryOptions:memoryRequestOptions(runMemoryOptions),...(runAttachment?{attachmentName:runAttachment.name}:{})});}catch(cause){p.toast((cause as Error).message);return;}
   const flight=startAnalysisFlight(requestId,key,p.session?.id,controller);
   setMemoryOptions(current=>({...current,reconfirmHistoricalConstraints:false}));
   activeRequest.current=requestId;abort.current=controller;
   const valid=()=>mounted.current&&flight.current()&&activeRequest.current===requestId&&currentContext.current===key&&!controller.signal.aborted;
   const snapshot:ChartSnapshotInput|undefined=usingSavedChart||teaching?undefined:{
     symbol:p.symbol,interval:p.interval as ChartSnapshotInput['interval'],source:p.market!.source as ChartSnapshotInput['source'],
     market:structuredClone(p.market!.market),isDemo:p.market!.isDemo,capturedAt:p.market!.updatedAt,candles:structuredClone(p.market!.candles),
     ...(!frozenMarket && p.terminal?{visibleRange:p.terminalRange}:layout===1&&!frozenMarket?{visibleRange:visibleRange.current}:{})};
   if(snapshot?.market?.type==='spot'&&snapshot.market.quote==='USDT'&&runMethod==='订单流'&&pulse){
     snapshot.trades=pulse.trades.filter(t=>t.time<=snapshot.capturedAt*1000&&/^[\w-]{1,80}$/.test(t.id)).slice(-500);
   }
   const user:Message={id:crypto.randomUUID(),role:'user',content,createdAt:Date.now()/1000,...(runAttachment?{attachment:runAttachment}:{})};
   chatScroll.scrollToLatest();pendingDraft.current={context:key,content};pendingUser.current=user.id;setBusy(true);setChartView('analysis');setInput('');setStage(['正在准备分析…', 'Preparing analysis…']);setMessages(m=>[...m,user]);
   try{
     if(snapshot&&runMethod==='SMT背离'){
       snapshot.reference=await referenceFor(snapshot,controller.signal).catch(()=>undefined);
       if(!valid()){flight.complete();recovery.complete(requestId);return;}
     }
     const result=await analyzeEvents({symbol:p.symbol,interval:p.interval,method:runMethod,...(runMethod==='江恩理论'&&!usingSavedChart?{gann:resolveGannRequest(gannConfig,content)}:{}),message:content,memoryOptions:runMemoryOptions,
       instructionOptions:{...instructions.options,...(runRequestText?{requestText:runRequestText}:{})},sessionId:p.session?.id,requestId,delivery:'events',
       ...(editChart?{chartRunId:editChart.runId,...((undoing||correcting)?{[correcting?'chartCorrection':'chartUndo']:{expectedRevision:editChart.revision,snapshotId:editChart.snapshotId,source:editChart.snapshot.source,isDemo:editChart.snapshot.isDemo,marketId:editChart.snapshot.market?.id??null}}:{})}
         :{chartSnapshot:snapshot}),attachment:runAttachment||undefined},controller.signal,event=>{
       if(!valid()||event.requestId!==requestId)return;
       if(event.type==='status')setStage(event.text||['正在处理…', 'Working…']);
       if(event.type==='chart'&&event.chart?.symbol===p.symbol&&event.chart.interval===p.interval){setPreview(event.chart);}
     });
      if(result.requestId!==requestId||!result.message||(!result.analysis&&!result.teaching)) throw new Error('分析返回结果不完整，图形预览已撤回');
      if(!valid()) {
        if(flight.current()&&!controller.signal.aborted){
          flight.complete();
          if(mounted.current){p.refreshData();p.toast(`${p.symbol} · ${p.interval} 的后台分析已保存，可从最近分析打开。`);}
        }
        return;
      }
     setMessages(m=>[...m,result.message!]);if(result.analysis){p.closeStudies?.();setAnalysis(result.analysis);setMethod(result.analysis.method);}setPreview(null);setStage(result.teaching?'概念回复已保存；原图保持':result.recovered?['已恢复并载入保存的分析', 'Saved analysis recovered and loaded.']:['分析已保存', 'Analysis saved.']);clearAttachment();instructions.clearRequest();
     if(result.message.review){setReviewId(result.message.id);if(p.terminal&&!displayedChart)returnToTape.current=result.message.id;}
     recovery.complete(requestId);
     pendingDraft.current=null;pendingUser.current=null;activeRequest.current=null;abort.current=null;setBusy(false);
     p.setSession({...p.session,id:result.sessionId,messages:[...messages,user,result.message],method:result.analysis?.method??method,symbol:p.symbol,interval:p.interval});
     p.refreshData();
     if(!foreground.current)p.toast(text('分析已保存，可在分析记录中查看。','Saved to analysis history.'));
   }catch(e){if(!valid()&&flight.current()&&e instanceof AnalysisRejectedError)flight.complete();if(valid()){setLastError((e as Error).message);if(e instanceof AnalysisRejectedError)recovery.complete(requestId);setMessages(m=>m.filter(x=>x.id!==user.id));pendingDraft.current=null;pendingUser.current=null;setPreview(null);setInput(value=>value||content);setStage(e instanceof AnalysisDeliveryError?(e.timedOut?'分析等待超时，保存状态待确认；预览已撤回':'连接中断，保存状态待确认；预览已撤回'):['分析未完成，图形预览已撤回', 'Analysis did not finish and the drawing preview was removed.']);p.toast((e as Error).message);}}
   finally{flight.finish();if(mounted.current&&activeRequest.current===requestId){setBusy(false);activeRequest.current=null;abort.current=null;}}
 };
 useEffect(()=>{
   const pending=queued.current;if(!pending)return;
   if(!queuedMemoryChoice(pending.memoryOptions)){queued.current=null;setBusy(false);setInput(value=>value||pending.message);restoreMemoryOptions(null);setStage(['待发送请求缺少可核对的原资料范围，请先确认本次资料范围；尚未发送。', 'Confirm the scope of personal data to use before sending the pending request.']);return;}
   if(p.symbol!==pending.symbol||pending.source!==p.analysisSource||p.interval!==pending.interval||(p.session?.id??null)!==pending.sessionId){queued.current=null;setBusy(false);setStage(['已切换会话或图表，待发送的分析已取消', 'Pending analysis cancelled because the session or chart changed.']);return;}
   if(!p.liveMarketActive||p.marketStatus?.phase==='paused')return;
   if(!p.loading&&!p.marketStatus?.stale&&instructions.ready&&p.market?.symbol===pending.symbol&&p.market.interval===pending.interval){queued.current=null;setBusy(false);setStage('');void run(pending.message,pending.method,pending.attachment,pending.requestText,pending.memoryOptions);}
   else if(!p.loading&&p.marketError){queued.current=null;setBusy(false);setStage(['行情加载失败，请刷新行情后重新发送', 'Could not load market data. Refresh and send again.']);}
 },[p.symbol,p.interval,p.session?.id,p.market,p.loading,p.marketStatus,p.marketError,p.liveMarketActive,instructions.ready]);
 // A new session rebinds the live chart context. Keep the existing terminal and subscriptions
 // on screen after a review. Only an explicit chart action opens the archived drawing layer.
 const lastSavedId=p.session?.messages?.at(-1)?.id;
 useEffect(()=>{
   if(returnToTape.current&&returnToTape.current===lastSavedId){returnToTape.current='';setChartView('live');}
 },[lastSavedId,contextKey]);
 const latestAnalysis=[...messages].reverse().find(m=>m.analysis)?.analysis||null;
 const viewAnalysis=(selected:Analysis|null)=>{
   if(!selected?.chart)return;
   const targetContext=contextFor(selected.symbol,selected.interval,p.session?.id);
   recoveredSelection.current=targetContext===contextKey?null:selected;
   p.closeStudies?.();p.setChartTarget(selected.symbol,selected.interval);
   setAnalysis(selected);restoreMemoryOptions(analysisMemoryOptions(selected));setMethod(selected.method);setPreview(null);setChartView('analysis');
   setReceipt(current=>current&&current.runId===selected.chart!.runId&&current.revision===selected.chart!.revision?current:null);
   setStage('');
 };
 const selectedOlder=Boolean(analysis?.chart&&latestAnalysis?.chart&&analysis.chart.runId!==latestAnalysis.chart.runId);
 const historical=selectedOlder&&chartView==='analysis'&&!preview;
 const matchedAnalysis=analysis?.symbol===p.symbol&&analysis.interval===p.interval?analysis:null;
 useEffect(()=>{if(matchedAnalysis?.orderFlow)setFlowOpen(true)},[matchedAnalysis?.orderFlow]);
 const candidateChart=preview||matchedAnalysis?.chart;
 const selectedChart=candidateChart?.symbol===p.symbol&&candidateChart.interval===p.interval?candidateChart:undefined;
 const displayedChart=chartView==='analysis'?selectedChart:undefined;
 useEffect(()=>setPlaybackPaused(false),[contextKey,displayedChart?.runId,displayedChart?.revision,replay]);
 const frozenMarket=useMemo(()=>displayedChart?savedChartMarket(displayedChart):undefined,[displayedChart]);
 const chartMarket=frozenMarket??p.market;
 const vwap=useMemo(()=>chartMarket?marketVwap(chartMarket):null,[chartMarket?.candles,chartMarket?.interval]);
 const refreshCurrentMarket=()=>{setChartView('live');setPreview(null);if(p.liveMarketActive)p.refresh();};
 const drawingStorage=marketResearchStorage(chartMarket,p.symbol,p.interval);
 const selectedSchool=drawingSchool(method);
 const displayedSchool=drawingSchool(displayedChart?.drawingMethod?.school||matchedAnalysis?.method||method);
 // A matching provider cannot reproduce an earlier series. Only replay
 // against the exact saved candles, including the then unfinished final bar.
 const sourceMatches=Boolean(frozenMarket&&displayedChart&&chartSourceMatches(displayedChart,frozenMarket));
 const currentSavedChart=latestAnalysis?.chart;
 const historyState=chartHistoryAt(messages.flatMap(m=>m.analysis?.chart?[m.analysis as unknown as SharedAnalysis]:[]),displayedChart?.runId);
 const canNavigateChart=Boolean(!busy&&!historical&&!recovery.locked&&frozenMarket&&sourceMatches&&displayedChart&&displayedChart.runId===currentSavedChart?.runId&&!historyState.issue);
 const canUndoChart=canNavigateChart&&historyState.undo.length>0,canRedoChart=canNavigateChart&&historyState.redo.length>0;
 const prepareDrawingDelete=(id:string)=>{if(busy||historical||!displayedChart?.objects.some(d=>d.id===id))return;if(input.trim()||attachment||pendingAttachment){p.toast('消息框中已有草稿或附件，请先处理后再准备删除。');return;}setPanel(true);setInput('删除图形 '+id);setStage(['已准备所选图形的删除指令，核对后发送才会删除。', 'Review and send the prepared instruction to delete the selected drawing.']);};
 const undoUnavailable=historical?text('历史预览不能撤销或重做；请返回最近分析图形。', 'Return to the latest analysis drawing to undo or redo changes.'):recovery.locked?text('请先核对待恢复的保存结果。', 'Review the saved result pending recovery first.'):historyState.issue??text('当前没有对应的AI图形历史。新分析建立新历史；手绘请用独立按钮。', 'No AI drawing history is available here. A new analysis starts a new history. Use the separate manual drawing controls for your own drawings.');
 // Receipts belong to a specific run and revision. Keep the matching receipt
 // when reselecting the same result or cancelling a request with no new chart.
 const onReceipt=(next:ChartReceipt)=>{if(next.runId!==displayedChart?.runId||next.revision!==displayedChart.revision)return;setReceipt(old=>old&&JSON.stringify(old)===JSON.stringify(next)?old:next);};
 const chartStatus=!displayedChart?'':!frozenMarket?text(missingChartSnapshotMessage, 'The original candle snapshot is missing or corrupt. Run a new analysis to show annotations.'):!chartMarket?text('正在加载图表行情…', 'Loading chart data…'):layout===1&&!sourceMatches?text('行情来源已改变，请重新分析', 'Market data source changed. Run a new analysis.'):receipt?.runId!==displayedChart.runId||receipt.revision!==displayedChart.revision?text('等待图表显示', 'Waiting for the chart'):receipt.status==='drawing'?(playbackPaused?text('画线已暂停；可继续、立即显示或重放', 'Drawing paused. Resume, show all, or replay.'):text('正在逐项画线…', 'Drawing annotations…')):receipt.status==='applied'?text(`已加载 ${receipt.count} 个AI图形`, `${receipt.count} AI drawings loaded`):receipt.status==='hidden'?text('AI标注已隐藏，可在图表设置中显示', 'AI annotations are hidden. Turn them on in chart settings.'):receipt.reason==='no-matching-pane'?text('当前窗口未显示分析周期，请切换周期或返回单图', 'This pane does not show the analysis interval. Switch intervals or return to a single chart.'):text('图表尚无法投影全部锚点', 'The chart cannot yet show all drawing anchors');
 const latestSavedMessage=[...messages].reverse().find(message=>message.role==='assistant'&&(message.analysis||message.teaching));
 const resultMessage=latestSavedMessage?.teaching?latestSavedMessage:matchedAnalysis?[...messages].reverse().find(message=>message.role==='assistant'&&(message.analysis===matchedAnalysis||matchedAnalysis.chart&&message.analysis?.chart?.runId===matchedAnalysis.chart.runId&&message.analysis?.chart?.revision===matchedAnalysis.chart.revision)):undefined;
 const messageSource=(m?:Message)=>m?.teaching?.mode??(m?.analysis?.modelFallback?'local-fallback':m?.analysis?.modelProvider?'model':m?.analysis?.chart?.editedFromRunId||m?.analysis?.chart?.historyReceipt||m?.analysis?.correction?'chart':'local');
 const resultSource=messageSource(resultMessage);
 const latest=chartMarket?.candles.at(-1);
  const quotePeers=chartMarket?[chartMarket.ticker.price,chartMarket.ticker.high,chartMarket.ticker.low]:[];
  const candlePeers=latest?[latest.open,latest.high,latest.low,latest.close]:[];
  const chartQuote=chartMarket?.market?.quote??quoteCoin(p.symbol),chartBase=chartMarket?.market?.base??coin(p.symbol);
 useEffect(()=>{if(p.session?.id)setPanel(true)},[p.session?.id]);
 const requested=useRef(new URLSearchParams(location.search).get('open')==='research'?0:p.requestPanel);
 function newConversation(){
   // Opening another chat detaches this view. Only an explicit stop cancels a task.
   queued.current=null;abort.current=null;activeRequest.current=null;setBusy(false);
   setInfoReply(undefined);setDraftId(crypto.randomUUID());p.setSession(null);setInput('');setMessages([]);
   setAnalysis(null);setPreview(null);setReceipt(null);setStage('');setPanel(true);
 }
 useEffect(()=>{
   if(p.requestPanel&&p.requestPanel!==requested.current)newConversation();
   requested.current=p.requestPanel;
 },[p.requestPanel]);
 const integrated=Boolean(p.terminal);
 const bridge=p.studyBridge,frame=bridge?.frame;
 const visibleId=!integrated&&displayedChart&&frozenMarket?studyMarketId(frozenMarket):frame?.id||(p.market&&studyMarketId(p.market))||'';
 const mapAction=(name:string,payload:Record<string,unknown>)=>bridge?.send(name,{key:frame!.id+'|'+frame!.interval,...payload});
 const [playCount,playMarks]=useState<number>();
 const multiActive=layout>1&&(!p.terminal||p.studies);
 const [mutedMarks,muteMarks]=useState<Set<string>>(()=>new Set());
 const toggleVisible=(id:string)=>muteMarks(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next});
 const [markStyle,styleMarks]=useState<Record<string,'solid'|'dashed'>>({});
 const [markId,chooseMark]=useState('');
 const pendingMark=useRef<{run:string;id:string}|null>(null);
 const [floating,moveEditor]=useState<{x:number;y:number}>();
 const mark=displayedChart?.objects.find(o=>o.id===markId);
 const runKey=displayedChart?displayedChart.runId+':'+displayedChart.revision:'';
 const project=!!(integrated&&sourceMatches&&frozenMarket&&displayedChart&&!displayedChart.snapshot.isDemo&&frame&&!frame.replay&&frame.id===frame.instrument&&frame.interval===frame.seriesInterval&&frame.id===studyMarketId(frozenMarket)&&frame.interval===displayedChart.interval&&!multiActive);
 useEffect(()=>{const next=pendingMark.current;pendingMark.current=null;muteMarks(new Set());styleMarks({});chooseMark(next&&next.run===runKey?next.id:'');moveEditor(undefined);playMarks(undefined)},[runKey,contextKey]);
 useEffect(()=>{
   if(playCount===undefined||!project||!displayedChart||playbackPaused)return;
   if(playCount>=displayedChart.objects.length){playMarks(undefined);return;}
   const timer=setTimeout(()=>playMarks(playCount+1),450);
   return()=>clearTimeout(timer);
 },[playCount,project,runKey,playbackPaused]);
 useEffect(()=>{
   if(!bridge||!frame||frame.replay)return;
   const marks=project?displayedChart!.objects.slice(0,playCount).filter(o=>!o.hidden&&!mutedMarks.has(o.id)).map(({id,type,label,color,points,lineStyle,lineWidth,lineExtent,pointLabels})=>({id,type,label,color,points,lineStyle:markStyle[id]??lineStyle,lineWidth,lineExtent,pointLabels})):[];
   mapAction('applyDrawingOverlay',{run:runKey,requestId:crypto.randomUUID(),marks});
 },[project,runKey,playCount,mutedMarks,markStyle,frame?.id,frame?.interval,frame?.replay,bridge?.send]);
 useEffect(()=>{if(project)mapAction('selectDrawing',{run:runKey,id:markId,requestId:crypto.randomUUID()})},[markId,project,runKey,playCount,mutedMarks,markStyle,bridge?.send]);
 useEffect(()=>{
   if(!floating)return;
   const dismiss=(e:Event)=>{if(!(e.target instanceof Element&&e.target.closest('.mark-popover')))moveEditor(undefined)};
   window.addEventListener('resize',dismiss);document.addEventListener('pointerdown',dismiss);
   return()=>{window.removeEventListener('resize',dismiss);document.removeEventListener('pointerdown',dismiss)};
 },[floating]);
 const clearSelection=()=>{pinAgent(undefined);setFocus(undefined);selectRange(undefined);setReuse(undefined);setObject(undefined);pick(false);mapAction('pick',{enabled:false});};
 const select=(f?:StudyFocus)=>{
   pick(false);if(!f||f.market!==visibleId)return;
   setFocus(f);selectRange(f);pinAgent(undefined);setReuse(undefined);setPanel(true);
   window.dispatchEvent(new CustomEvent('coink:float',{detail:'ai'}));setInput(v=>v||text('这段行情为什么异动？','What explains this move?'));
 };
 useEffect(()=>{
   const onPick=(e:Event)=>{const m=(e as CustomEvent).detail;if(m.action==='drawing-picked'&&m.run===runKey&&m.key===visibleId+'|'+frame?.interval){chooseMark(m.id);const rect=document.querySelector('.coink-order-flow-workspace iframe')?.getBoundingClientRect();if(rect)moveEditor({x:Math.max(6,Math.min(innerWidth-310,rect.left+m.x)),y:Math.max(48,Math.min(innerHeight-120,rect.top+m.y+12))})}if(m.action==='picked'){if(m.clear)clearSelection();else select(m.focus);}};
   const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){moveEditor(undefined);chooseMark('');clearSelection()}};
   window.addEventListener('coink:study-result',onPick);window.addEventListener('keydown',onKey);
   return ()=>{window.removeEventListener('coink:study-result',onPick);window.removeEventListener('keydown',onKey);};
 },[visibleId,frame?.interval,integrated,runKey]);
 const selectedResult=useRef<{session:string;mark:StudyFocus}|undefined>(undefined);
 useEffect(()=>{
   const pending=selectedResult.current;selectedResult.current=undefined;
   clearSelection();setSchool(false);
   if(pending&&pending.session===p.session?.id&&pending.mark.market===visibleId)setFocus(pending.mark);
 },[contextKey,displayedChart?.runId]);
 // Send only the committed selection. A first reply creates a session and can
 // rebind the iframe in the same render; the old bridge must not clear its mark.
 useEffect(()=>{
   if(!integrated||!bridge||!frame||frame.replay)return;
   if(focus&&(focus.market!==frame.id||focus.interval!==frame.interval))return;
   mapAction('focus',{focus});
 },[integrated,bridge?.send,frame?.id,frame?.interval,frame?.instrument,frame?.connected,frame?.replay,focus,contextKey]);
 useEffect(()=>{if(!panel||!p.active){pick(false);mapAction('pick',{enabled:false});}},[panel,p.active]);
 const locate=(target:StudyFocus)=>{
   if(target.market!==visibleId||target.interval!==(integrated?frame?.interval:p.interval)){p.toast(text('请打开对应市场与周期','Open the matching market and timeframe'));return;}
   if(!integrated&&layout!==1){p.toast(text('请先放大单图','Enlarge a single chart first'));return;}
   if(p.aiHost)window.dispatchEvent(new CustomEvent("coink:float",{detail:"chart"}));
   setFocus({...target});
   if(matchMedia('(width < 761px)').matches)setPanel(false);
 };
 useEffect(()=>{const interpret=(e:Event)=>{if(p.active&&!busy){setPanel(true);void ask(text('解读本次获准的外部数据，区分事后资料和图表证据。','Interpret the authorized data separately from chart evidence.'),'agent',undefined,'study',(e as CustomEvent).detail);}};window.addEventListener('coink:interpret',interpret);return ()=>window.removeEventListener('coink:interpret',interpret);});
 const askAgent=async(content:string,compare?:{requestId:string},receipt?:string,resume?:string)=>{
   if(!content||busy||activeRequest.current||(!resume&&recovery.locked)||!instructions.ready||pendingAttachment||!requireModel(true))return;
   let previous=resume;
   const accepted=()=>{if(previous&&recovery.complete(previous))previous=undefined};
   const source=bridge?.frame,marketAtSend=p.market,sent=Date.now();
   const observed=source?.observed||pulse?.observedMs||(marketAtSend?.updatedAt??0)*1000||undefined;
   const marketId=source?.id??(marketAtSend?.market?studyMarketId(marketAtSend):''),tf=source?.interval??p.interval;
   const requestId=crypto.randomUUID(),key=contextKey,controller=new AbortController(),signal=controller.signal;
   const flight=startAnalysisFlight(requestId,key,p.session?.id,controller);
   activeRequest.current=requestId;abort.current=controller;
   const valid=()=>mounted.current&&flight.current()&&activeRequest.current===requestId&&currentContext.current===key&&!signal.aborted;
   const user:Message={id:crypto.randomUUID(),role:'user',content,createdAt:Date.now()/1000};
   const trace=new StudyTrace();trace.session=p.session?.id;traces.current.set(requestId,trace);
   const memoryOptions=publicAnalysisMemory();
   const agent={resume,version:4,language:getLanguage(),zone:marketTimeZoneLabel,market:marketId,tf,observed,
     range:range?{from:range.from,to:range.to}:undefined,chart:displayedChart?{runId:displayedChart.runId,snapshotId:displayedChart.snapshotId,revision:displayedChart.revision,object}:undefined,
     selectedMethod:!!school,preferences,freeOnly:!!receipt||!!resume,reuse:compare||receipt||resume?undefined:pinnedAgent??reuse?.requestId,compare:compare?.requestId,receipt,instructions:instructions.requestText||undefined};
   setBusy(true);setInfoReply(undefined);setClarify(undefined);setLastError('');setStage(['正在等待模型…','Waiting for model…']);
   setMessages(v=>[...v,user]);setInput('');pendingUser.current=user.id;pendingDraft.current={context:key,content};chatScroll.scrollToLatest();
   try{
     try { recovery.begin({requestId,symbol:p.symbol,interval:p.interval,method,message:content,sessionId:p.session?.id,createdAt:Math.floor(Date.now()/1000),memoryOptions},resume); }
     catch (cause) { p.toast((cause as Error).message); throw cause; }
     // Keep interrupted work available in the task list until resumed or dismissed.
     keepPartial(undefined);reconnectId.current=requestId;
     const result=await analyzeEvents({requestId,sessionId:p.session?.id,method,symbol:p.symbol,interval:p.interval,delivery:'agent-v4',message:content,agent,memoryOptions},signal,e=>{
       if(!valid())return;
       if(e.type!=='status'||!e.text?.includes('AI_LOST'))accepted();
       if(e.type==='status'&&e.text)setStage(e.text.replace(/ · AI_LOST$/, ''));if(e.tools)trace.updateTools(e.tools);
       if(e.type==='study-delta'&&e.delta)trace.append(e.delta);
       if(e.type==='agent-read'&&e.agentRead){
         const job=e.agentRead,market=source?readTerminalMarket(source,sent):marketAtSend;
         const post=(data?:unknown,snapshot?:ChartSnapshotInput)=>valid()?api('/study/'+requestId+'/read',{method:'POST',signal,body:JSON.stringify({agent:job,data,snapshot})}):undefined;
         void (async()=>{
           if(!observed||source&&(!source.connected||source.replay||source.instrument!==source.id||source.seriesInterval!==source.interval||!source.rows.length)||!bridge&&!market)return post();
           const data=bridge?await requestWindow(bridge,job.range,observed,signal):await directStudy(market!,job.range,observed,pulse?.trades??[],signal);
           const snap:ChartSnapshotInput|undefined=!job.range&&market?.market&&studyMarketId(market)===job.market&&market.updatedAt===Math.floor(observed/1000)&&data.interval===p.interval&&!market.isDemo?{symbol:p.symbol,interval:p.interval as ChartSnapshotInput['interval'],source:market.market.exchange,market:market.market,isDemo:false,capturedAt:market.updatedAt,candles:market.candles}:undefined;
           if(snap&&school&&method==='SMT背离')snap.reference=await referenceFor(snap,signal).catch(()=>undefined);
           return post(data,snap);
         })().catch(()=>post()).catch(()=>{});
       }
       if(e.type==='study-read'&&e.challenge){const job=e.challenge;
         if(job.observed!==observed||job.base!==(source?.base??marketAtSend?.market?.base??p.symbol.split('/')[0]))return;
         void inspectMarket(job,bridge,marketAtSend,signal).then(page=>valid()?api('/study/'+requestId+'/read',{method:'POST',signal,body:JSON.stringify({challenge:job,page})}):undefined).catch(()=>{});
       }
     });
     if(!valid()||!result.message?.agent)return;
     trace.finish(result.sessionId!);const next=[...messages,user,result.message];setMessages(next);setStage('');setSchool(false);
     if(result.analysis){setAnalysis(result.analysis);setChartView('analysis');setMethod(result.analysis.method);}
     if(result.message.agent.focus)locate(result.message.agent.focus);
     recovery.complete(requestId);clearSelection();instructions.setRequestText('');
     p.setSession({...p.session,id:result.sessionId,messages:next,symbol:p.symbol,interval:p.interval,method:result.analysis?.method??p.session?.method??method});p.refreshData();
   }catch(err){if(valid()){
     if(err instanceof AnalysisRejectedError)recovery.complete(requestId);
     setMessages(v=>v.filter(m=>m.id!==user.id));setInput(v=>v||content);setLastError(err instanceof Error&&!(err instanceof AnalysisDeliveryError)&&err.name!=='AbortError'?err.message:'');setStage('');
   }}finally{flight.finish();controller.abort();if(mounted.current&&activeRequest.current===requestId){activeRequest.current=null;abort.current=null;pendingUser.current=null;pendingDraft.current=null;setBusy(false);}}
 };
 const ask=async(content:string,requested:StudyMode,compare?:MarketStudy,intent:'study'|'mixed'|'linked'='study',receipt?:string,verify?:StudyRequest['verify'])=>{
   if(agentV4&&requested==='agent'){await askAgent(content,compare,receipt);return;}
   if(recovery.locked){p.toast(recovery.storageError||text('正在同步上一条研究…','Syncing previous research…'));return;}
   if(!v2||busy||activeRequest.current||pendingAttachment||!instructions.ready)return;
   if(attachment||instructions.requestText){p.toast(text('请先处理附件和本次说明','Finish your attachment and notes first'));return;}
   setInfoReply(undefined);
   const draw=intent==='mixed',pin=intent==='linked'||!!object;
   if((draw||requested!=='local')&&!requireModel(!draw))return;
   const source=bridge?.frame;
   const currentMarket=p.market??(source?readTerminalMarket(source):undefined);
   const market=currentMarket??frozenMarket;
   const observed=source?.observed||pulse?.observedMs||(market?.updatedAt??0)*1000;
   const same=messages.flatMap(m=>m.study&&m.study.market.id===visibleId&&m.study.tf===(frame?.interval??p.interval)?[m.study]:[]);
   const relative=content.normalize('NFKC').match(/(?:半\s*小时前|half an hour ago)|(?:一(?:个)?\s*小时前|(?:one|an?) hour ago)|(?<![\d.])(\d{1,3})\s*(分钟|小时|minutes?|hours?)\s*(?:前|ago)/i);
   const comparing=/对比|相比|变化|比较|区别|不同|之前|上次|复盘|changed?|compar|difference|since/i.test(content);
   const continuing=!compare&&!range&&!reuse&&!pin&&!draw&&intent==='study';
   if(continuing&&(relative&&comparing||/(?:与|和|对比|相比)上次|上次.{0,5}(?:对比|相比)|compare (?:to |with )?(?:last|previous)/i.test(content))){
     const minutes=relative?(relative[1]?Number(relative[1])*(/小时|hour/i.test(relative[2])?60:1):/半|half/i.test(relative[0])?30:60):0;
     const distance=(s:MarketStudy)=>Math.abs(observed-s.observed-minutes*60000);
     compare=minutes?same.filter(s=>!s.event&&s.observed<observed&&distance(s)<=Math.min(120000,minutes*6000)).sort((a,b)=>distance(a)-distance(b))[0]:same.at(-1);
     if(!compare){setLastError(text('本会话缺少对应快照，请选择一条已有记录再对比。','No matching snapshot. Select a saved study to compare.'));return;}
   }
   const follow=continuing&&/^(?:那(?:么)?|还有|为什么呢|为什么[？?]?$|继续|再详细|除此以外|进一步|刚才的|你刚才|这说明|what about|why\??$|elaborate|tell me more)/i.test(content)&&!/(?:现在|当前|最新|今天|刚刚|\d[:：]\d|\d+\s*(?:分钟前|小时前)|now|latest|today)/i.test(content);
   const previous=compare?undefined:reuse??(follow?same.at(-1):undefined);
   const chart=pin?displayedChart:undefined;
   if(pin&&!chart){p.toast(text('请先打开要关联的原图','Open the saved drawing first'));return;}
   if(draw&&(!currentMarket||historical||previous||range)){p.toast(text('组合画线需要当前图表和实时行情','Combined drawings need a current live chart'));return;}
   if(!previous&&!bridge&&!market){p.toast(text('等待当前市场行情','Waiting for market data'));return;}
   const kind=source?.kind??market?.market?.type;
   const asksSpot=/现货|\bspot\b/i.test(content),asksPerp=/永续|合约|\b(?:perps?|perpetual|futures)\b/i.test(content);
   if(requested==='local'&&!previous&&asksSpot!==asksPerp&&asksPerp!==(kind==='perpetual')&&!/对比|比较|联动|跨所|持仓量|资金费率|强平|爆仓|\b(?:compare|oi|funding|liquidations?)\b/i.test(content)){
     p.toast(text('请切换到对应的现货或永续图表','Select the matching spot or perpetual chart'));return;
   }
   if(!studyMatchesMarket(content,p.symbol,p.interval)){setLastError(text(`当前图表为 ${p.symbol}，要研究哪个交易对？请切换图表或修改问题。`,`Current chart: ${p.symbol}. Which pair? Switch charts or revise your question.`));return;}
   if(/交割|季度合约|dated futures/i.test(content)){setLastError(text('当前只有现货和永续数据，请指定要研究的市场。','Only spot and perpetual data are available. Which market?'));return;}
   setClarify(undefined);
   if(!previous&&source&&(!source.connected||source.replay||source.instrument!==source.id||source.seriesInterval!==source.interval||!source.rows.length)){
     p.toast(source.replay?text('请先退出回放，再读取实时行情','Exit replay before reading live data'):!source.connected?text('交易所连接中，请稍后重试','Waiting for the exchange connection'):text('正在同步当前周期的 K 线，请稍后重试','Syncing candles for this interval. Try again shortly.'));return;
   }
   const requestId=crypto.randomUUID(),key=contextKey,controller=new AbortController(),signal=controller.signal;
   const flight=startAnalysisFlight(requestId,key,p.session?.id,controller);
   activeRequest.current=requestId;abort.current=controller;
   const valid=()=>mounted.current&&flight.current()&&activeRequest.current===requestId&&currentContext.current===key&&!signal.aborted;
   let dispatched=false;
   const user:Message={id:crypto.randomUUID(),role:'user',content,createdAt:Date.now()/1000};
   const trace=canStream&&!draw&&requested!=='local'?new StudyTrace():undefined;
   if(trace){
     trace.session=p.session?.id;
     for(const id of traces.current.keys())if(!messages.some(m=>m.study?.requestId===id))traces.current.delete(id);
     traces.current.set(requestId,trace);
   }
   setBusy(true);setLastError('');setStage(['读取交易所与图表证据…','Reading market evidence…']);
   setMessages(v=>[...v,user]);setInput('');pendingUser.current=user.id;pendingDraft.current={context:key,content};chatScroll.scrollToLatest();
   try{
     const frozen=!source&&!p.market&&!!frozenMarket;
     const zone=/北京时间|中国标准时间|Beijing time/i.test(content)?'Asia/Shanghai':/\bUTC\b/i.test(content)?'UTC':marketTimeZoneLabel;
     const selected=previous||compare?undefined:range?{from:range.from,to:Math.min(range.to,observed)}:questionWindow(content,observed,zone);
     if(!previous&&frozen&&!selected)throw Error(text('当前是历史图表，请返回实时行情，或选取图上时段。','This is a saved chart. Return to live data or select a chart window.'));
     const data=previous?undefined:bridge?await requestWindow(bridge,selected,observed,signal):await directStudy(market!,selected,observed,pulse?.trades??[],signal,frozen);
     if(!valid())return;
     if(data&&selected&&!range)data.zone=zone;
     const study:StudyRequest={version:3,verify,receipt,freeOnly:!!receipt,mode:draw?'local':requested,language:previous?.language??getLanguage(),roles:{},data,
       stream:trace?true:undefined,
       preferences:trace&&(preferences.modelId||preferences.effort||preferences.fallbackId)?preferences:undefined,
       reuse:previous?.requestId,compare:compare?.requestId,draw:draw||undefined,
       chartRef:chart&&{runId:chart.runId,revision:chart.revision,snapshotId:chart.snapshotId,object}};
     const picked=draw?requestedAnalysisMethod(content,method):undefined;if(picked?.issue)throw Error(picked.issue);
     const runMethod=picked?.method??method;
     const snap:ChartSnapshotInput|undefined=!previous&&!selected&&currentMarket?.market&&currentMarket.updatedAt===Math.floor(observed/1000)?{
       symbol:p.symbol,interval:p.interval as ChartSnapshotInput['interval'],source:currentMarket.market.exchange,market:currentMarket.market,isDemo:false,capturedAt:currentMarket.updatedAt,candles:currentMarket.candles}:undefined;
     if(draw&&!snap)throw Error(text('请刷新当前行情','Refresh market data'));
     if(draw&&snap&&runMethod==='SMT背离')snap.reference=await referenceFor(snap,signal).catch(()=>undefined);
     if(!valid())return;
     const memoryOptions=publicAnalysisMemory();
     recovery.begin({requestId,symbol:p.symbol,interval:p.interval,method:runMethod,message:content,sessionId:p.session?.id,createdAt:Math.floor(Date.now()/1000),memoryOptions});
     dispatched=true;
     const result=await analyzeEvents({requestId,sessionId:p.session?.id,method:runMethod,symbol:p.symbol,interval:p.interval,delivery:'study-events',message:content,study,chartSnapshot:snap,memoryOptions,
       ...(draw&&runMethod==='江恩理论'?{gann:resolveGannRequest(gannConfig,content)}:{})},signal,e=>{
         if(!valid())return;
         if(e.type==='status'&&e.text)setStage(e.text);
         if(e.type==='study-read'&&e.challenge){
           const job=e.challenge;
           if(job.observed!==(previous?.observed??observed)||job.base!==(previous?.market??data?.market)?.base||previous&&job.snapshot!==previous.snapshotId)return;
           void inspectMarket(job,bridge,market,signal).then(page=>valid()?api('/study/'+requestId+'/read',{method:'POST',signal,body:JSON.stringify({challenge:job,page})}):undefined).catch(()=>{});
         }
         if(e.type==='study-delta'&&e.delta)trace?.append(e.delta);
       });
     if(!valid()||!result.message?.study)return;
     trace?.finish(result.sessionId!);
     const next=[...messages,user,result.message];setMessages(next);setStage('');setSchool(false);
     if(draw&&result.analysis){p.closeStudies?.();setAnalysis(result.analysis);restoreMemoryOptions(analysisMemoryOptions(result.analysis));setChartView('analysis');setMethod(result.analysis.method);}
     if(!draw&&!displayedChart&&(integrated||chartView==='live'))returnToTape.current=result.message.id;
     const mark=researchFocus(result.message.study)??(selected?{...selected,market:visibleId,interval:source?.interval??p.interval}:undefined);
     if(!draw&&mark){if(!p.session)selectedResult.current={session:result.sessionId!,mark};setFocus(mark);}
     recovery.complete(requestId);
     if(!draw&&mark){setReuse(undefined);setObject(undefined);selectRange(undefined);pick(false);}else clearSelection();
     p.setSession({...p.session,id:result.sessionId,messages:next,symbol:p.symbol,interval:p.interval,method:draw?runMethod:p.session?.method??method});p.refreshData();
   }catch(e){if(valid()){
     if(dispatched&&e instanceof AnalysisRejectedError)recovery.complete(requestId);
     setMessages(v=>v.filter(m=>m.id!==user.id));setInput(v=>v||content);setLastError((e as Error).message);setStage('');
   }}finally{flight.finish();controller.abort();if(mounted.current&&activeRequest.current===requestId){activeRequest.current=null;abort.current=null;pendingUser.current=null;pendingDraft.current=null;setBusy(false);}}
 };
 const panelSlot=p.active&&document.getElementById('coink-analysis-switch');
 const paused=integrated&&p.pausedTarget;
 useEffect(()=>{if(p.aiHost)setPanel(!!p.showAI)},[p.aiHost,p.showAI]);
 useEffect(()=>{if(p.material&&p.showAI){const body=p.material.body;setInput(v=>v?v+'\n'+body:body);p.materialUsed?.()}},[p.material,p.showAI]);
 const showAnalysis=(p.aiHost?p.showAI:panel)&&!paused;
 const allowance=useResearchAllowance(Boolean(showAnalysis&&p.aiHost),busy);
 useEffect(()=>{
  const showNews=()=>{if(innerWidth<1550&&!document.querySelector('.terminal-workspace[data-modular]'))setPanel(false)};
  window.addEventListener('coink:show-news',showNews);return()=>window.removeEventListener('coink:show-news',showNews);
 },[]);
 useEffect(()=>{if(showAnalysis&&integrated)window.dispatchEvent(new Event('coink:show-ai'))},[showAnalysis,integrated]);
 const openReview=(id:string)=>{setReviewId(id);setDeskOpen(true);};
 const deskPanel=messages.some(m=>m.review)?<> <DeskTabs open={deskOpen} setOpen={setDeskOpen} busy={busy}/>{deskOpen&&<DeskPanel
   messages={messages} selectedId={reviewId} openReview={openReview} onView={viewAnalysis} busy={busy} onChat={()=>setDeskOpen(false)}/>}</>:null;
 const taskMatches = (request: PendingAnalysis) => request.sessionId === p.session?.id && request.symbol === p.symbol && request.interval === p.interval;
 const tasks = <ResearchTasks recovery={recovery} busy={busy}
   canResume={request => !allowance.blocked && taskMatches(request) && agentV4}
   resume={request => {
     if (!instructions.ready || pendingAttachment || attachment || (input.trim() && input.trim() !== request.message.trim())) {
       p.toast(text('请先处理当前草稿或附件，等待会话加载完成。','Finish the current draft or attachment and wait for the chat to load.')); return;
     }
     void askAgent(request.message, undefined, undefined, request.requestId);
   }}
   open={async (id, request) => {
     const key = currentContext.current;
     const session = id ? readAnalysisRecord(await api('/sessions/'+encodeURIComponent(id)), id) : null;
     if (!mounted.current || currentContext.current !== key || activeRequest.current || requestWorkspaceId() !== draftOwner) throw Error();
     if (request) {
       p.setChartTarget(request.symbol, request.interval);
       if (!id) setDraftId(request.draftId ?? crypto.randomUUID());
       p.toast(text('请在原市场和周期下，从研究任务选择继续。','Resume from Research tasks on the original market and interval.'));
     } else if (session) p.setChartTarget(session.symbol, session.interval);
     p.setSession(session);
     setMessages(session?.messages ?? []);
     p.refreshData();
   }}
   cancel={async id => {
     if (id === activeRequest.current) { stop(); return true; }
     const local = localAnalysisFlight(id);
     local?.abort();
     if (__COINK_BUILD_EDITION__ === 'community') return Boolean(local);
     const response = await api('/analysis-requests/'+id+'/stop', {method:'POST',body:'{}'});
     return response.stopped === true;
   }} />;
 const toolsVisible=(!v2&&(!p.researchStart||v2===false))||showTools||school||!!attachment||!!instructions.requestText||!agentV4&&!!input&&studyIntent(input,school,true)==='legacy';
 const ResearchStart=p.researchStart;
 const sourceStatus=integrated&&<div className={ResearchStart?'study-source rd-context':'study-source'}>{frame?<><span>{marketLabel(frame.id)} · {frame.interval}</span><span data-online={frame.connected}>{frame.replay?text('回放中','Replay'):!frame.connected?text('离线','Offline'):frame.instrument!==frame.id||frame.seriesInterval!==frame.interval||!frame.rows.length?text('同步 K 线中','Syncing candles'):text('在线','Online')}</span></>:p.analysisHint||[p.symbol,choice.source.toUpperCase(),choice.type==='spot'?text('现货','Spot'):text('永续','Perp'),p.interval].join(' · ')}</div>;
 const starting=!allowance.blocked&&!!ResearchStart&&!messages.length&&!busy&&infoReply?.key!==contextKey&&clarify?.key!==contextKey;
 const compactControls=!!ResearchStart&&v2&&!deskOpen;
 const studyControls=v2&&!deskOpen?<StudyControls compact={compactControls} busy={busy} choices={choices}
   defaultEffort={defaultEffort} mainEffort={mainEffort} canStream={canStream} preferences={preferences} mainLabel={mainLabel}
   onPreferences={r=>{chooseModel(r);try{setScopedItem('coink:study-model',JSON.stringify(r));}catch{p.toast(text('仅本页生效','This tab only'));}}}
   drawing={school} onDraw={()=>{setSchool(!school);if(!school){p.closeStudies?.();clearSelection()}}} handleViews={showTools} onViews={()=>toggleTools(v=>!v)} unavailable={mainUnavailable}
   picking={picking} pick={()=>{
     if(!integrated&&layout!==1){p.toast(text('请先放大单图','Enlarge a single chart first'));return;}
     if(!picking&&(!visibleId||integrated&&(!frame||frame.replay))){p.toast(text('请先打开行情图表','Open a live market chart first'));return;}
     if(compactControls&&!picking&&integrated&&location.pathname==='/ai')window.dispatchEvent(new CustomEvent('coink:float',{detail:'ai'}));
     pick(!picking);if(integrated)mapAction('pick',{enabled:!picking});
   }} clear={clearSelection} selection={pinnedAgent||reuse?text('追问原快照','Follow up on snapshot'):object?text('已选图形','Selected drawing'):range?`${formatMarketTime(range.from/1000,'clock')} – ${formatMarketTime(range.to/1000,'clock')}`:focus?text('临时标记','Highlight'):undefined}
   check={metric=>ask(input.trim()||text('核对市场数据','Check market evidence'),'local',undefined,'study',undefined,metric)}/>:deskPanel;
 const studyCard=(s:MarketStudy)=><StudyCard study={s} trace={traces.current.get(s.requestId)} busy={busy||!v2||recovery.locked} locate={locate} previous={s.comparison?messages.find(m=>m.study?.requestId===s.comparison)?.study:undefined}
   follow={()=>{if(!v2)return;if(s.market.id!==visibleId||s.tf!==(frame?.interval??p.interval)){p.toast(text('请打开对应市场与周期','Open the matching market and timeframe'));return;}clearSelection();setReuse(s);setSchool(false);document.querySelector<HTMLTextAreaElement>('.assistant-panel .composer textarea')?.focus();}}
   compare={()=>{if(input.trim()){p.toast(text('请先处理对话草稿','Finish your draft first'));return;}void ask(text('对比原快照和现在的变化','Compare the saved snapshot with now'),'agent',s);}}/>;
 const legacyOnChart=chartView==='analysis'&&!selectedChart&&chartMarket?.market?.id&&matchedAnalysis?.observation?.market?.id===chartMarket.market.id;
 return <div style={{'--terminal-toolbar':`${p.toolbarHeight??160}px`} as React.CSSProperties} className={'workspace pro-workspace '+(integrated?'terminal-workspace ':'')+(panel&&!p.aiHost?'':frozenMarket||integrated?'workspace-expanded':'desk-open')}>
  {mark&&floating&&project&&p.active!==false&&createPortal(<div className="mark-popover" role="toolbar" aria-label={text('AI 图形操作','Drawing actions')} style={{left:floating.x,top:floating.y}}>
    <b>AI · {mark.label}</b>
    <button onClick={()=>styleMarks(prev=>({...prev,[mark.id]:(prev[mark.id]??mark.lineStyle)==='solid'?'dashed':'solid'}))}>{(markStyle[mark.id]??mark.lineStyle)==='solid'?text('改虚线','Dash'):text('改实线','Solid')}</button>
    <button onClick={()=>{toggleVisible(mark.id);moveEditor(undefined);setPanel(true)}}>{text('临时隐藏','Hide temporarily')}</button><button onClick={()=>{moveEditor(undefined);setPanel(true)}}>{text('编辑与追问','Edit & ask')}</button>
    <button disabled={busy||historical} onClick={()=>{moveEditor(undefined);run((mark.hidden?'显示图形 ':'隐藏图形 ')+mark.id)}}>{mark.hidden?text('显示','Show'):text('隐藏','Hide')}</button>
    <button disabled={busy||historical} onClick={()=>{moveEditor(undefined);prepareDrawingDelete(mark.id)}}>{text('准备删除','Prepare deletion')}</button>
    <button aria-label={text('关闭图形操作','Close drawing actions')} onClick={()=>{moveEditor(undefined);chooseMark('')}}>×</button></div>,document.querySelector('.app')??document.body)}
  {panelSlot&&createPortal(<button aria-label={text('AI 分析','AI analysis')} aria-pressed={panel} onClick={()=>setPanel(!panel)}><Activity size={14}/><span>{text('AI 分析','AI analysis')}</span></button>,panelSlot)}
  {memoryReview&&p.session?.id&&<MemoryCandidateDialog key={p.session.id} sessionId={p.session.id} symbol={p.session.symbol} onClose={()=>setMemoryReview(false)} onSaved={()=>{p.toast('记忆已确认保存，下一次新分析可选择使用');p.refreshData();}}/>}
  {p.terminal}
  {panel&&paused&&p.aiHost&&createPortal(<aside className="assistant-panel">
    <header className="assistant-header"><strong>{text('图表分析','Chart analysis')}</strong><button onClick={()=>p.hideAI?p.hideAI():setPanel(false)}>{text('收起','Collapse')}</button></header>
    <div className="chart-ai-status" role="status">{paused} · {p.analysisHint}</div>
  </aside>,p.aiHost)}
  {(!integrated||p.studies)&&<section className={'chart-workspace'+(integrated?' added-studies':flowOpen?' has-order-flow':'')}>
   {!integrated&&<>
   <div className="chart-toolbar"><div className="symbol-dropdown" ref={symbolDropdown}><button ref={symbolTrigger} aria-label={text('选择图表交易对', 'Choose a trading pair')} aria-expanded={showSymbols} aria-controls={showSymbols?symbolMenuId:undefined} className="symbol-button" onClick={()=>setShowSymbols(!showSymbols)}><span className={'coin-icon coin-'+coin(p.symbol).toLowerCase()}>{coin(p.symbol).slice(0,1)}</span><strong>{coin(p.symbol)}<small>/ {quoteCoin(p.symbol)}</small></strong><span className="market-tag">{(chartMarket?.market?.type??choice.type)==='perpetual'?text('永续', 'Perp'):text('现货', 'Spot')}</span><ChevronDown size={14}/></button>{showSymbols&&<div id={symbolMenuId} className="dropdown symbol-menu"><MarketPicker current={p.symbol} onSelect={symbol=>{p.setSymbol(symbol);setShowSymbols(false)}}/></div>}</div><div className="timeframes">{(['1m','5m','15m','1h','4h','1d','1w','1M'] as const).map(interval=><button className={p.interval===interval?'selected':''} key={interval} onClick={()=>p.setInterval(interval)}>{text(intervalLabels[interval], interval)}</button>)}</div><div className="chart-utilities"><button className={'icon-btn derivatives-trigger '+(derivativesOpen?'active':'')} disabled={Boolean(frozenMarket)||chartQuote!=='USDT'} title={text('USDT永续合约观测', 'USDT perpetual market data')} aria-label={text('USDT永续合约观测', 'USDT perpetual market data')} aria-pressed={derivativesOpen} onClick={()=>setDerivativesOpen(!derivativesOpen)}><BarChart3 size={16}/></button><button className={'icon-btn '+(flowOpen?'active':'')} disabled={Boolean(frozenMarket&&!matchedAnalysis?.orderFlow)||chartQuote!=='USDT'} title={text('订单流 Delta/CVD', 'Order flow Delta/CVD')} aria-label={text('订单流 Delta/CVD', 'Order flow Delta/CVD')} aria-pressed={flowOpen} onClick={()=>setFlowOpen(!flowOpen)}><Activity size={16}/></button><button className={'icon-btn '+(book?'active':'')} title={text('挂单流动性快照热力图', 'Order book liquidity heatmap')} aria-label={text('挂单流动性快照热力图', 'Order book liquidity heatmap')} aria-pressed={book} onClick={()=>setBook(!book)}><Layers size={17}/></button><button className="icon-btn" title={text('刷新行情', 'Refresh market data')} disabled={busy} onClick={refreshCurrentMarket}>{p.loading?<Spinner/>:<RefreshCw size={15}/>}</button><button className="icon-btn" title={panel?text('收起分析', 'Collapse analysis'):text('展开分析', 'Expand analysis')} aria-pressed={panel} onClick={()=>setPanel(!panel)}>{panel?<PanelRightClose size={17}/>:<PanelRightOpen size={17}/>}</button></div></div>
   <div className="chart-layout-bar"><div className="chart-layout-switch" role="group" aria-label={text('图表布局', 'Chart layout')}>{([1,2,4] as const).map(value=><button key={value} aria-pressed={layout===value} className={layout===value?'selected':''} onClick={()=>setLayout(value)}>{value===1?text('单图', 'Single'):value===2?text('双图', 'Two charts'):text('四图', 'Four charts')}</button>)}</div>{layout>1&&<small>{text('图表', 'Chart')} {Math.min(analysisPane,layout-1)+1} · {p.interval}</small>}<MarketDataStatus market={chartMarket} liveStatus={frozenMarket?undefined:p.marketStatus}/></div>
   <div className="quote-line">
    <strong className={(chartMarket?.ticker.change||0)>=0?'positive':'negative'}><NumericValue value={chartMarket?.ticker.price} peers={quotePeers} scale={chartMarket?.priceScale} unit={chartQuote} label={text('当前报价', 'Current price')}/></strong>
    <span className={'change-pill '+((chartMarket?.ticker.change||0)>=0?'positive':'negative')}>{chartMarket?(chartMarket.ticker.change>=0?'+':'')+money(chartMarket.ticker.change)+'% · '+(chartMarket.ticker.window==='24h'?'24h':chartMarket.candles.length+text('根', ' bars')):'—'}</span>
    <div className="desk-vwap"><small title="HLC3 · UTC">{vwap ? text(vwap.label, englishVwapLabels[vwap.label] ?? vwap.label) : 'VWAP'}</small><b title={String(vwap?.value??'—')}>{vwap?.value==null?'—':vwap.value.toLocaleString('en-US',{maximumSignificantDigits:7})}</b></div>
    <div><small>{chartMarket?.ticker.window!=='24h'?text('窗口', 'Window'):'24h'} {text('最高', 'High')}</small><b><NumericValue value={chartMarket?.ticker.high} peers={quotePeers} scale={chartMarket?.priceScale} unit={chartQuote} label={text('窗口最高价', 'Window high price')}/></b></div>
    <div><small>{chartMarket?.ticker.window!=='24h'?text('窗口', 'Window'):'24h'} {text('最低', 'Low')}</small><b><NumericValue value={chartMarket?.ticker.low} peers={quotePeers} scale={chartMarket?.priceScale} unit={chartQuote} label={text('窗口最低价', 'Window low price')}/></b></div>
    <div><small>{chartMarket?.ticker.window!=='24h'?text('窗口', 'Window'):'24h'} {text('成交量', 'Volume')}</small><b><NumericValue value={chartMarket?.ticker.volume} unit={chartBase} label={text('基础资产成交量', 'Base asset volume')}/></b></div>
   </div>
   {!frozenMarket&&p.marketStatus?.stale&&p.market&&!p.marketError&&<div className="demo-strip" role="status">{text('行情暂停 ·', 'Feed paused ·')} {formatMarketTime(p.market.updatedAt,'clock')}</div>}
   {!frozenMarket&&p.marketError&&<div className="demo-strip" role="alert"><AlertTriangle size={13}/><span title={p.marketError}>{p.market?text('行情中断 · 保留上次快照', 'Feed interrupted · Showing the last snapshot'):text(p.marketError, 'Market data is unavailable.')}</span><button onClick={refreshCurrentMarket}>{text('重试', 'Retry')}</button></div>}
   {chartMarket?.isDemo&&<div className="demo-strip"><AlertTriangle size={13}/>{text('当前显示演示行情，不能生成新的实时分析；已保存记录仅供演示查看。', 'You’re viewing demo data. Saved demo analyses are available to view. New live analyses require live market data.')}<button title={chartMarket.warning||text('数据源连接失败', 'Market data connection failed')} onClick={()=>p.toast(chartMarket.warning||text('请检查数据源网络后重试', 'Check your connection to the exchange and try again'))}>{text('详情', 'Details')}</button></div>}
   <div className="ohlc-line"><span>{latest?formatMarketTime(latest.time):text('加载行情', 'Loading market data')}</span>{latest&&<><span>{text('开', 'O')} <b><NumericValue value={latest.open} peers={candlePeers} scale={chartMarket?.priceScale} unit={chartQuote} label={text('开盘价', 'Open price')}/></b></span><span>{text('高', 'H')} <b><NumericValue value={latest.high} peers={candlePeers} scale={chartMarket?.priceScale} unit={chartQuote} label={text('最高价', 'High price')}/></b></span><span>{text('低', 'L')} <b><NumericValue value={latest.low} peers={candlePeers} scale={chartMarket?.priceScale} unit={chartQuote} label={text('最低价', 'Low price')}/></b></span><span>{text('收', 'C')} <b className={latest.close>=latest.open?'positive':'negative'}><NumericValue value={latest.close} peers={candlePeers} scale={chartMarket?.priceScale} unit={chartQuote} label={text('收盘价', 'Close price')}/></b></span></>}</div>
   </>}
   {integrated&&<div className="chart-layout-bar"><b>{p.symbol} · {choice.source.toUpperCase()} · {p.interval}</b><div className="chart-layout-switch">{([1,2,4] as const).map(n=><button key={n} aria-pressed={layout===n} className={layout===n?'selected':''} onClick={()=>{setLayout(n)}}>{n===1?text('单图','Single'):n===2?text('双图','Dual'):text('四图','Quad')}</button>)}</div><button className="icon-btn" aria-label={text('关闭多图与指标','Close studies')} onClick={()=>{p.closeStudies?.()}}><X size={15}/></button></div>}
   {integrated&&layout===1&&!p.market&&<div className="chart-ai-status" role="status">{p.analysisHint}</div>}
   {resultMessage&&<SavedResultStatus kind={resultMessage.teaching?'teaching':'analysis'} source={resultSource} busy={busy} chart={resultMessage.analysis?.chart} displayedChart={displayedChart} receipt={receipt}/>}
   {(displayedChart||stage||matchedAnalysis?.chart)&&<div className="chart-ai-status" role="status">
    <span>{preview?text('本轮预览 · 尚未确认保存 · ', 'Preview · Save unconfirmed · '):''}{displayedChart?(frozenMarket?`${historical?text('历史分析快照', 'Historical analysis snapshot'):text('分析快照', 'Analysis snapshot')} · ${formatMarketTime(frozenMarket.updatedAt,'snapshot')} ${marketTimeZoneLabel} · `:text('当前显示实时行情 · ', 'Showing live data · ')):chartView==='live'?text('实时行情 · AI标注已收起 · ', 'Live data · AI annotations collapsed · '):''}{chartStatus||stage||''}{stage&&chartStatus?' · '+stage:''}</span>
    {displayedChart&&<>
     {historical&&<button disabled={busy} onClick={()=>viewAnalysis(latestAnalysis)}>{text('返回最新图形', 'Back to latest drawing')}</button>}
     <button disabled={busy} onClick={()=>{setChartView('live');setPreview(null)}}>{text('返回实时行情', 'Back to live data')}</button>
     <small>{displayedChart.snapshot.candleCount} {text('根 ·', ' bars ·')} {displayedChart.interval} · {displayedChart.snapshot.isDemo?text('演示', 'Demo'):displayedChart.snapshot.source}</small>
     <button disabled={!frozenMarket} onClick={()=>{setAnimateAi(true);setPlaybackPaused(false);setReplay(v=>v+1);setReceipt(null)}}>{text('重放画线', 'Replay drawing')}</button><button disabled={!frozenMarket||!animateAi||receipt?.runId!==displayedChart.runId||receipt.revision!==displayedChart.revision||receipt.status!=='drawing'} aria-pressed={playbackPaused} onClick={()=>setPlaybackPaused(value=>!value)}>{playbackPaused?text('继续画线', 'Resume drawing'):text('暂停画线', 'Pause drawing')}</button><button disabled={!frozenMarket} onClick={()=>{setPlaybackPaused(false);setAnimateAi(false)}}>{text('立即显示', 'Show all')}</button>
     <span title={canUndoChart?text('恢复编辑前的原始图形，保存为新版本；不调用模型，不影响手绘。', 'Restore the pre-edit drawings as a new version. Manual drawings are kept and no model is called.'):undoUnavailable}><button disabled={!canUndoChart} onClick={()=>void run('撤销上一次AI图形操作')}>{text('撤销上一步AI图形操作', 'Undo last AI drawing change')}</button></span>
     <span title={canRedoChart?text('恢复刚撤销的完整AI图形，保存为新版本；不影响手绘。', 'Restore the last undone AI drawings as a new version. Manual drawings are kept.'):undoUnavailable}><button disabled={!canRedoChart} onClick={()=>void run('重做上一次AI图形操作')}>{text('重做上一步AI图形操作', 'Redo last AI drawing change')}</button></span>
     <small>{text(`AI图形：可撤销 ${historyState.undo.length} 步 · 可重做 ${historyState.redo.length} 步。手绘使用独立按钮；新分析开启新历史。`, `AI drawings: ${historyState.undo.length} to undo · ${historyState.redo.length} to redo. Manual drawings use separate controls. New analyses start a new history.`)}</small>
     <label><input type="checkbox" disabled={!frozenMarket} checked={animateAi} onChange={e=>{setPlaybackPaused(false);setAnimateAi(e.target.checked)}}/>{text('画线动画', 'Drawing animation')}</label>
     <select aria-label={text('画线速度', 'Drawing speed')} disabled={!frozenMarket} value={playbackSpeed} onChange={e=>{setPlaybackSpeed(Number(e.target.value));setReplay(v=>v+1)}}><option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option></select>
    </>}
    {!displayedChart&&matchedAnalysis?.chart&&<button disabled={busy} onClick={()=>viewAnalysis(latestAnalysis)}>{text('查看最近分析图形', 'Show latest analysis drawings')}</button>}
   </div>
   }
   <div className={'chart-container '+(multiActive?'multi-mode':'')}>{multiActive?<MultiChart analysisTarget={{paneIndex:Math.min(analysisPane,layout-1),interval:p.interval,market:p.market,status:p.marketStatus,loading:p.loading,error:p.marketError,disabled:busy,refresh:p.refresh,onSelect:(index,interval)=>{setAnalysisPane(index);if(interval!==p.interval)p.setInterval(interval)}}} active={p.active!==false&&p.liveMarketActive} theme={theme} analysis={chartView==='analysis'?matchedAnalysis:null} aiChart={displayedChart} animateAi={animateAi} replayAi={replay} playbackSpeed={playbackSpeed} playbackPaused={playbackPaused} onAiReceipt={onReceipt} onPrepareDelete={!busy&&!historical?prepareDrawingDelete:undefined} symbol={p.symbol} layout={layout as 2|4} onLayoutChange={setLayout} />:<MarketChart focus={focus?.market===visibleId?focus:undefined} onStudyPick={picking?(a,b)=>select(pickWindow(a,b,visibleId,p.interval as import('../../shared/market-study').StudyInterval,(chartMarket?.updatedAt??0)*1000)):undefined} onStudyDrawing={id=>{if(!v2)return;clearSelection();setObject(id);setPanel(true);}} exportContext={{symbol:p.symbol,interval:p.interval,source:chartMarket?.source,isDemo:chartMarket?.isDemo,capturedAt:chartMarket?.updatedAt,view:frozenMarket?'snapshot':p.marketStatus?.stale?'stale':'current',marketType:chartMarket?.market?.type==='spot'?text('现货', 'Spot'):chartMarket?.market?.type==='perpetual'?text('永续', 'Perp'):undefined,exchangeSymbol:chartMarket?.market?.exchangeSymbol}} priceScale={chartMarket?.priceScale} key={drawingStorage.key??drawingStorage.ephemeralKey} history={!frozenMarket&&chartMarket?.market?{symbol:p.symbol,interval:p.interval as import('../../shared/types').Interval,market:chartMarket.market,active:p.active!==false&&!p.marketStatus?.stale}:undefined} candles={chartMarket?.candles||[]} drawings={legacyOnChart?matchedAnalysis?.drawings||[]:[]} chartPatterns={legacyOnChart?matchedAnalysis?.chartPatterns||[]:[]} aiChart={sourceMatches?displayedChart:undefined} animateAi={animateAi} replayAi={replay} playbackSpeed={playbackSpeed} playbackPaused={playbackPaused} onAiReceipt={onReceipt} onPrepareDelete={!busy&&!historical?prepareDrawingDelete:undefined} onVisibleRange={range=>{visibleRange.current=range}} indicatorParameters={parameters} quoteUnit={quoteCoin(p.symbol)} volumeUnit={coin(p.symbol)} showVolume={volume} showEMA={ema} showMA={ma} showBoll={boll} showBBI={bbi} subIndicator={indicator} storageKey={drawingStorage.key} storageWarning={drawingStorage.warning} theme={theme} onPriceSelect={v=>p.toast(text(`选中价格 ${price(v)} ${quoteCoin(p.symbol)}`, `Selected price ${price(v)} ${quoteCoin(p.symbol)}`))}/ >}{layout===1&&p.loading&&!chartMarket&&<div className="chart-loading"><Spinner/>{text('正在获取市场数据', 'Loading market data')}</div>}</div>
   {!integrated&&book&&<LiquidityHeatmap market={chartMarket??null} frozen={Boolean(displayedChart&&chartView==='analysis')} paused={p.active===false||Boolean(p.marketStatus?.stale)} error={p.marketError} loading={p.loading} onRefresh={p.refresh} onClose={()=>setBook(false)}/>}
   {!integrated&&derivativesOpen&&!frozenMarket&&<DerivativesPanel symbol={p.symbol} onClose={()=>setDerivativesOpen(false)}/>}
   {!integrated&&flowOpen&&chartMarket&&(!frozenMarket||matchedAnalysis?.orderFlow)&&<OrderFlowPanel symbol={p.symbol} source={chartMarket.source as OrderFlowSource} snapshot={chartView==='analysis'?matchedAnalysis?.orderFlow:undefined} onClose={()=>setFlowOpen(false)}/>}
   {layout===1&&<MainIndicatorControls value={parameters} onChange={parameters=>updateIndicators({parameters})}/>}
   {indicatorStorageWarning&&<p className="mc-storage-warning" role="status">{indicatorStorageWarning}</p>}
   {layout===1&&<div className="indicator-toolbar"><span>{text('主图指标', 'Main chart indicators')}</span><button className={ema?'selected':''} aria-pressed={ema} onClick={()=>updateIndicators({ema:!ema})}>EMA</button><button className={ma?'selected':''} aria-pressed={ma} onClick={()=>updateIndicators({ma:!ma})}>MA</button><button className={boll?'selected':''} aria-pressed={boll} onClick={()=>updateIndicators({boll:!boll})}>BOLL</button><button className={bbi?'selected':''} aria-pressed={bbi} onClick={()=>updateIndicators({bbi:!bbi})}>BBI</button><span className="separator"/>{!integrated&&<button aria-label={text('显示挂单流动性热力图', 'Show order book liquidity heatmap')} aria-pressed={book} className={book?'selected':''} onClick={()=>setBook(!book)}>{text('流动性', 'Liquidity')}</button>}<button className={volume?'selected':''} aria-pressed={volume} onClick={()=>updateIndicators({volume:!volume})}>{text('成交量', 'VOLUME')}</button>{SUB_INDICATORS.map(i=><button key={i} className={indicator===i?'selected':''} aria-pressed={indicator===i} onClick={()=>updateIndicators({indicator:i})}>{i}</button>)}<span className="bar-spacer"/><small>{marketTimeZoneLabel}</small></div>}
  </section>}
  {!integrated&&!showAnalysis&&!frozenMarket&&<MarketDesk symbol={p.symbol} market={p.market} stale={Boolean(p.marketStatus?.stale)} onAnalysis={()=>setPanel(true)}/>}
  {showAnalysis&&p.aiHost&&createPortal(<aside className="assistant-panel">
   {ResearchStart?<header className="assistant-header rd-head">
    <div><strong>{p.session?.title||text('新对话','New chat')}</strong></div>
    <button title={text('新对话','New chat')} className="icon-btn" onClick={newConversation}><Plus size={17}/></button>
   </header>:<header className="assistant-header">
    <div><span className="assistant-avatar"><Activity size={16}/></span><strong>{ResearchProgress&&p.session?.title||text('市场研究', 'Market research')}</strong></div>
    <button title={text('新对话', 'New chat')} className="icon-btn" onClick={newConversation}><Plus size={17}/></button>
    <button onClick={()=>p.hideAI?p.hideAI():setPanel(false)}>{text('收起','Collapse')}</button>
   </header>}
   {integrated&&displayedChart&&<div className="drawing-tools">
     {mutedMarks.size>0&&<button onClick={()=>muteMarks(new Set())}>{text('恢复临时隐藏','Restore hidden')} · {mutedMarks.size}</button>}
     <button disabled={!canUndoChart} onClick={()=>void run('撤销上一次AI图形操作')}>{text('撤销上一步AI图形操作', 'Undo last AI drawing change')}</button>
<button disabled={!canRedoChart} onClick={()=>void run('重做上一次AI图形操作')}>{text('重做上一步AI图形操作', 'Redo last AI drawing change')}</button>
     <span>{project?text('AI 图层','AI overlay'):text('市场或周期不匹配，未叠加','Chart mismatch · overlay off')} · {formatMarketTime(frozenMarket?.updatedAt??displayedChart.snapshot.capturedAt,'snapshot')}</span>
     {project&&displayedChart.objects.length>0&&<>
       <button disabled={busy} onClick={()=>{setPlaybackPaused(false);playMarks(0)}}>{text('主图重放','Replay on chart')}</button>
       {playCount!==undefined&&<><button onClick={()=>setPlaybackPaused(v=>!v)}>{playbackPaused?text('继续','Resume'):text('暂停','Pause')}</button><button onClick={()=>playMarks(undefined)}>{text('立即显示','Show all')}</button></>}
       <button onClick={()=>{const {firstTime,lastTime}=displayedChart.snapshot;mapAction('restoreViewport',{from:firstTime*1000,to:lastTime*1000})}}>{text('定位原时段','Locate original period')}</button>
     </>}
     <button disabled={busy} onClick={()=>setChartView('live')}>{text('收起图层','Hide layer')}</button>
     {mark&&<><b>{mark.label}</b>{mark.explanation&&<small>{mark.explanation}</small>}<button disabled={busy||historical} onClick={()=>run((mark.hidden?'显示图形 ':'隐藏图形 ')+mark.id)}>{mark.hidden?text('显示','Show'):text('隐藏','Hide')}</button><button disabled={busy||historical} onClick={()=>prepareDrawingDelete(mark.id)}>{text('准备删除','Prepare deletion')}</button><button onClick={()=>chooseMark('')}>×</button></>}
     {displayedChart.objects.some(o=>o.pointLabels?.length||o.priceAction||o.region)&&<small>{text('点击主图标注查看依据','Select a chart annotation for details')}</small>}
   </div>}
   {!ResearchStart&&sourceStatus}
   {!allowance.blocked&&!compactControls&&studyControls}<div hidden={allowance.blocked||!toolsVisible} className="memory-candidate-launch"><button className="button" disabled={busy||!p.session?.messages?.some((row:Message)=>row.role==='user')} onClick={()=>setMemoryReview(true)}>{text('从本会话提炼记忆', 'Review this chat for memories')}</button></div><div className="chat-scroll" ref={chatScroll.container} onScroll={chatScroll.onScroll}><div ref={chatScroll.content}>
   {allowance.blocked&&!messages.length&&allowance.notice(false)}
   {starting&&<ResearchStart market={p.symbol}/>}
   {!allowance.blocked&&!ResearchStart&&!messages.length&&<div className="chat-welcome"><div className="suggestions">{[{id:'market',title:text('分析当前行情', 'Analyze this market'),sub:text('结构、关键价位与后续情景', 'Structure, key levels, and scenarios'),icon:BarChart3,prompt:text('分析当前行情，给出市场结构、关键支撑阻力和可能情景。','Explain the market structure and important levels.')},{id:'drawings',title:text(method+'自动画线', analysisMethodLabel(method, text)+' drawings'),sub:selectedSchool.hint,icon:Layers,prompt:selectedSchool.prompt},{id:'risk',title:text('评估持仓风险', 'Review position risk'),sub:text('预算、台账敞口与浮盈亏', 'Budget, recorded exposure, and unrealized P&L'),icon:Activity,prompt:text('打开我的持仓台账','Open my positions')}].map(s=><button key={s.id} onClick={()=>agentV4&&s.id!=='risk'?askAgent(s.prompt):run(s.prompt)} disabled={busy||!agentV4&&s.id!=='risk'&&(!p.market&&!frame?.rows.length||!!p.market?.isDemo||Boolean(p.marketStatus?.stale)||p.loading)}><s.icon size={17}/><span><b>{s.title}</b></span><ArrowUpRight size={14}/></button>)}</div></div>}

   {(draftRecovery.value||draftRecovery.error)&&<section className="expired-draft-recovery" aria-label={text('本人草稿恢复', 'Recover my draft')}><strong>{text('原账户有一份待确认草稿', 'A draft from the original account is available')}</strong>{draftRecovery.value&&<><p>{draftRecovery.value.symbol} · {draftRecovery.value.interval} · {draftRecovery.value.content.length} {text('个字符。只保存在当前标签页，不会自动重发。', 'characters. This draft stays in this tab and is never resent automatically.')}{draftRecovery.value.attachmentOmitted?text('附件未保留，请恢复后重新选择。', 'Reattach any files after restoring the draft.'):''}</p>{input.trim()&&<p>{text('请先保留或清空当前输入，再恢复原草稿。', 'Save or clear your current input before restoring the earlier draft.')}</p>}<div><button type="button" disabled={restoringDraft||busy||Boolean(input.trim())} onClick={()=>void restoreDraft()}>{text('确认恢复本人草稿', 'Restore my draft')}</button><button type="button" disabled={restoringDraft||busy} onClick={()=>{try{if(draftOwner)clearExpiredDraft(draftOwner);setDraftRecovery({value:null,error:''})}catch(cause){setDraftRecovery(current=>({...current,error:(cause as Error).message}))}}}>{text('放弃此恢复草稿', 'Discard draft')}</button></div></>}{draftRecovery.error&&<p role="alert">{draftRecovery.error}</p>}</section>}
   {messages.map(m=><AssistantMessage key={m.id} role={m.role} meta={m.study?[marketLabel(m.study.market.id),m.study.tf,formatMarketTime(m.study.to/1000,'snapshot'),m.study.comparison?text('历史对照','Comparison'):text('研究快照','Study snapshot')].join(' · '):m.analysis?.chart?[m.analysis.symbol,m.analysis.interval,formatMarketTime(m.analysis.chart.snapshot.capturedAt,'snapshot')].join(' · '):undefined}>{m.role==='assistant'&&<div className="message-label"><span className="assistant-avatar small"><Activity size={12}/></span>CoinK{ResearchProgress?' AI':''} <small>{m.agent?m.agent.model:m.study?(m.study.mode==='local'?(m.analysis?.modelProvider??text('数据核对','Evidence')):m.study.mode==='agent'?text('自主调查','Investigation'):m.study.mode==='deep'?text('深入思考','Deep review'):text('快速分析','Quick review')):m.teaching?(m.teaching.mode==='model'?m.teaching.model:text('本地概念说明', 'Local concept explanation')):messageSource(m)==='chart'?text('图形操作','Chart operation'):m.analysis?.modelProvider??text('历史记录 · 本地规则','Historical rules')}</small></div>}{m.analysis?.attachmentReceipt&&<AttachmentUsage value={m.analysis.attachmentReceipt}/>}{m.study&&studyCard(m.study)}{m.agent?<AgentAnswer agent={m.agent} content={m.content} locate={locate} onSelect={!allowance.blocked&&agentV4&&!busy&&!m.agent.external?(compare=>{if(input.trim()){p.toast(text('请先处理对话草稿','Finish your draft first'));return}clearSelection();if(compare)void askAgent(text('将这次研究与最新可用资料对比','Compare this research with the latest available data'),m.agent);else{pinAgent(m.agent!.requestId);document.querySelector<HTMLTextAreaElement>('.assistant-panel .composer textarea')?.focus()} }):undefined}/>:m.study&&!m.analysis?null:m.review?<button className="desk-reopen" disabled={busy} onClick={()=>openReview(m.id)}>{text('查看专业研判','Open market review')} · {formatMarketTime(m.review.observedMs/1000,'clock')} <ArrowUpRight size={14}/></button>:m.study?<details><summary>{text('画线说明','Drawing notes')}</summary><div className="markdown"><ReactMarkdown chart={m.role==='assistant'?m.analysis?.chart:undefined}>{m.content}</ReactMarkdown></div></details>:<div className="markdown"><ReactMarkdown chart={m.role==='assistant'?m.analysis?.chart:undefined}>{m.content}</ReactMarkdown></div>}{m.analysis?.chart&&<div className="drawing-tags">{m.analysis.chart.objects.map((o:{id:string;label:string;hidden?:boolean})=><button key={o.id} disabled={busy} aria-pressed={displayedChart?.runId===m.analysis?.chart?.runId&&markId===o.id} onClick={()=>{if((displayedChart?.runId!==m.analysis?.chart?.runId||displayedChart?.revision!==m.analysis?.chart?.revision)&&m.analysis?.chart){pendingMark.current={run:m.analysis.chart.runId+':'+m.analysis.chart.revision,id:o.id};viewAnalysis(m.analysis)}else {if(mutedMarks.has(o.id))toggleVisible(o.id);moveEditor(undefined);chooseMark(o.id)}}}>{o.hidden?'○ ':'◇ '}{o.label}</button>)}</div>}{m.analysis?.chart&&<ChartEditDetails chart={m.analysis.chart}/>}{!m.agent&&m.analysis&&<AnalysisTaskDrafts analysis={m.analysis} disabled={busy} onOpen={p.addAlert}/>}{!m.agent&&m.analysis&&<AnalysisReview analysis={m.analysis as unknown as SharedAnalysis} disabled={busy} onView={()=>viewAnalysis(m.analysis!)} onPrevious={id=>{const previous=messages.find(item=>item.id===id);if(previous?.analysis)viewAnalysis(previous.analysis);}}/>}{!m.agent&&m.analysis?.observation&&<MarketObservationDetails observation={m.analysis.observation}/ >}{!m.agent&&m.analysis&&<LegacyScenarioNotice scenarios={m.analysis.scenarios}/ >}{!m.agent&&m.analysis&&<><MemoryUsage memory={m.analysis.context?.researchMemory} onCorrect={p.onMemoryCorrection} correctionDisabled={busy}/><HistoryUsage value={m.analysis.historyContext}/><ScopedInstructionUsage value={m.analysis.scopedInstructions}/></>}{m.attachment&&<MessageAttachment attachment={m.attachment}/ >}{!m.agent&&m.analysis&&(m.analysis.intent==='strategy'||!m.analysis.intent)&&<AnalysisCard analysis={m.analysis} addPlan={p.addPlan}/ >}{m.role==='assistant'&&<div className="message-actions"><button title={text('复制回答', 'Copy answer')} className="icon-btn" onClick={async()=>{try{await navigator.clipboard.writeText(m.content);p.toast(text('已复制当前回答到本机剪贴板', 'Answer copied to the clipboard'))}catch{p.toast(text('复制失败，请选中回答文字手动复制', 'Copy failed. Select the answer text to copy it manually.'))}}}><Copy size={13}/></button><button title={text('查看本轮图形', 'Show drawings for this answer')} className="icon-btn" onClick={()=>viewAnalysis(m.analysis||null)} disabled={busy||!m.analysis?.chart}><Layers size={13}/></button><button title={text('私有导出当前回答', 'Export this answer privately')} aria-label={text('私有导出当前回答', 'Export this answer privately')} className="icon-btn" onClick={()=>exporting.openExport({title:text('当前回答','Current answer'),name:`CoinK-answer-${m.id.replace(/[^a-zA-Z0-9_-]/g,"").slice(0,12)}.md`,type:"text/markdown;charset=utf-8",scope:text('仅含这条回答的文字。完整会话、附件和可恢复图形请到分析记录导出 JSON。','Answer text only. For the full conversation, attachments and restorable drawings, export JSON from Analysis history.'),content:[text('# CoinK 当前回答','# CoinK answer'),m.analysis?`${m.analysis.symbol} · ${m.analysis.interval} · ${m.analysis.method}`:m.teaching?`${m.teaching.scope.symbol} · ${m.teaching.scope.interval} · ${text('概念教学','Concept lesson')}`:text('保存的回答','Saved answer'),`${text('消息编号：','Message ID: ')}${m.id}`,m.analysis?.chart?`${text('图形快照编号：','Chart snapshot ID: ')}${m.analysis.chart.snapshotId}`:"","",m.content].join("\n")})}><Download size={13}/></button></div>}</AssistantMessage>)}
   {infoReply&&infoReply.key===contextKey&&<><AssistantMessage role="user">{infoReply.question}</AssistantMessage><AssistantMessage role="assistant"><div className="message-label">CoinK <small>{text('助手信息 · 未调用模型','Assistant info · No model call')}</small></div><div className="markdown" role="status"><p>{infoReply.answer}</p></div></AssistantMessage></>}
   {!allowance.blocked&&clarify&&clarify.key===contextKey&&clarify.content===input.trim()&&!busy&&<div className="study-clarify" role="status">{clarify.reason}
     <button type="button" onClick={()=>void ask(clarify.content,'agent')}>{text('使用当前图表','Use chart')} · {p.symbol} · {frame?.interval??p.interval}</button>
     <button type="button" onClick={()=>{setClarify(undefined);document.querySelector<HTMLTextAreaElement>('.assistant-panel .composer textarea')?.focus();}}>{text('补充问题','Edit question')}</button>
   </div>}
{!allowance.blocked&&!busy&&ResearchProgress&&messages.at(-1)?.agent&&messages.at(-2)?.role==='user'&&!messages.at(-1)?.agent?.external&&<button className="ck-sources" disabled={recovery.locked||!!input.trim()} onClick={()=>{if(window.confirm(text('重新生成将调用模型，可能产生费用。继续吗？','Regenerate with a new model call? Charges may apply.')))void askAgent(messages.at(-2)!.content)}}>{text('重新生成','Regenerate')}</button>}
   {!busy && partial?.key===contextKey && !['saved','deleted'].includes(recovery.states[partial.id]?.status) && <div className="research-tail"><details open><summary>{text('已停止 · 未完成草稿','Stopped · Partial draft')}</summary><p>{partial.text}</p></details></div>}
   {!busy&&recovery.requests.map(request=>{
     const state=recovery.states[request.requestId];
     if(state && ['failed','interrupted'].includes(state.status) && (input.trim() || ('message' in request && messages.some(m=>m.role==='assistant' && m.createdAt > request.createdAt)) || ('message' in request && recovery.requests.some(other=>'message' in other && other.createdAt>request.createdAt)))) return null;
     if(ResearchProgress&&state?.status==='saved'&&('metadataMissing'in request||request.createdAt<Date.now()/1000-600||request.sessionId!==p.session?.id||request.symbol!==p.symbol||request.interval!==p.interval))return null;
     const recoveryCard=(<AnalysisRecovery auto={'message' in request&&(!!request.sessionId||reconnectId.current===request.requestId)&&request.sessionId===p.session?.id&&request.symbol===p.symbol&&request.interval===p.interval&&request.createdAt>Date.now()/1000-600} resume={!allowance.blocked&&'message' in request&&state?.canResume&&agentV4&&request.sessionId===p.session?.id&&request.symbol===p.symbol&&request.interval===p.interval?()=>void askAgent(request.message,undefined,undefined,request.requestId):undefined} key={request.requestId} request={request} state={partial?.id===request.requestId&&state?{...state,draft:undefined}:state} checking={recovery.checking} verify={recovery.verify} finish={()=>recovery.complete(request.requestId)} open={async result=>{const context=currentContext.current;const session=readAnalysisRecord(await api('/sessions/'+encodeURIComponent(result.sessionId!)),result.sessionId!);if(!mounted.current||currentContext.current!==context)throw new Error('页面已切换，请重新打开恢复结果。');if(!analysisRecordHasMessage(session,result.message! as import('../../shared/types').ChatMessage))throw new Error('保存的分析已变化或删除，请重新核对。');setLastError('');if((result.message?.study||result.message?.agent)&&!result.analysis){p.setSession(session);setMessages(session.messages);setStage('');chatScroll.scrollToLatest();recovery.complete(request.requestId);p.refreshData();return;}if(result.teaching){p.setChartTarget(result.teaching.scope.symbol,result.teaching.scope.interval);p.setSession(session);setMessages(session.messages);setPreview(null);setStage(['已恢复保存的概念回复；没有新增图形', 'Saved concept explanation recovered. No drawings were added.']);chatScroll.scrollToLatest();recovery.complete(request.requestId);p.refreshData();return;}const restored=result.analysis!;recoveredSelection.current=context===contextFor(restored.symbol,restored.interval,session.id)?null:restored;p.setChartTarget(restored.symbol,restored.interval);p.setSession({...session,interval:restored.interval,method:restored.method});setMessages(session.messages);setAnalysis(restored);restoreMemoryOptions(analysisMemoryOptions(restored));setMethod(restored.method);setChartView('analysis');setPreview(null);setReceipt(current=>current&&current.runId===restored.chart?.runId&&current.revision===restored.chart?.revision?current:null);setStage(['已恢复保存的分析与原始图形', 'Saved analysis and original drawings recovered.']);chatScroll.scrollToLatest();recovery.complete(request.requestId);p.refreshData();}}/>);
     return recoveryCard;
   })}
   {busy&&ResearchProgress?<ResearchProgress key={activeRequest.current??'pending'} stage={stage} model={modelName??''} trace={activeRequest.current?traces.current.get(activeRequest.current):undefined}/>:busy&&<AnalysisProgress stage={stage}/>}
   {busy&&!ResearchProgress&&activeRequest.current&&traces.current.has(activeRequest.current)&&<StudyStream key={activeRequest.current} trace={traces.current.get(activeRequest.current)!} onFollow={chatScroll.scrollToLatest} live/>}
  </div></div>{chatScroll.unread&&<div className="chat-jump"><button onClick={chatScroll.scrollToLatest}><ChevronDown size={14}/>{text('查看最新内容', 'Jump to latest')}</button></div>}{displayedChart&&<details className="ai-object-list"><summary>{text(`AI 图形 · ${displayedChart.objects.length} 项`, `AI drawings · ${displayedChart.objects.length}`)}{busy?text(' · 预览中', ' · Preview'):''}</summary><p className="ai-drawing-method">{displayedChart.drawingMethod?.name}{displayedChart.drawingMethod?` · 默认精简显示，本轮上限 ${displayedChart.drawingMethod.maxDrawings} 项${matchesCoinkKey(displayedChart.drawingMethod.id,'coink-evidence-v1')?'；评分不代表胜率':''}。`:null}</p><p>{historical?(frozenMarket?text('当前为当时保存的K线与标注，返回最新图形后可编辑。解释沿用此快照；新行情问题会创建新的分析。', 'These are the candles and annotations saved with this analysis. Return to the latest drawing to edit. Explanations use this snapshot. Questions about live data start a new analysis.'):text('原K线副本不可用，已暂停历史标注；列表保留当时记录，背景为当前行情。快照不可用时无法解释或编辑原图；新行情问题会创建新的分析。', 'The original candles are unavailable, so historical annotations are paused. The list shows the saved record over current market data. A snapshot is required to explain or edit the original drawing.')):displayedSchool.example+text(' 悬停图形或展开依据可查看规则。', ' Hover a drawing or expand its evidence to review the rules.')}</p><AiDrawingRules state={displayedChart}/>{displayedChart.objects.map(d=><div key={d.id}><div className="ai-object-info"><span title={d.explanation} style={{color:d.color}}>{d.label||d.type}{d.gann||d.gannBox||d.gannSquareNine||d.gannTimeCycles?text(' · 数学参考', ' · Mathematical reference'):d.status==='tentative'?text(' · 候选', ' · Candidate'):''}</span>{drawingSnapshotNote(displayedChart,d)&&<p className="ai-drawing-source">{drawingSnapshotNote(displayedChart,d)}</p>}<AiDrawingEvidence drawing={d}/>{!allowance.blocked&&v2&&!d.hidden&&<button disabled={busy} onClick={()=>{clearSelection();setObject(d.id);setInput(v=>v||text('结合订单流说明此图形','Explain this drawing using order flow'));}}>{text('关联研究','Study')}</button>}</div><button title={d.hidden?text('显示图形', 'Show drawing'):text('隐藏图形', 'Hide drawing')} disabled={busy||historical} onClick={()=>run((d.hidden?'显示图形 ':'隐藏图形 ')+d.id)}>{d.hidden?text('显示', 'Show'):text('隐藏', 'Hide')}</button><button title={text('删除 ', 'Delete ')+d.label} disabled={busy||historical} onClick={()=>run('删除图形 '+d.id)}>{text('删除', 'Delete')}</button></div>)}</details>}<div className="composer-area">{!busy&&recovery.storageError&&<section className="analysis-recovery" role="alert" aria-label={text('分析恢复记录读取失败', 'Could not load the analysis recovery record')}><strong><AlertTriangle size={14}/>{text('分析恢复记录待核对', 'Review outstanding analysis recovery')}</strong><p>{recovery.storageError}</p><div><button onClick={recovery.verify}><RefreshCw size={12}/>{text('重新读取恢复记录', 'Reload recovery record')}</button></div></section>}{recovery.notice&&<p className="analysis-recovery-notice" role="status">{recovery.notice}</p>}<>{lastError&&<p className="form-error" role="alert">{lastError}</p>}</>
   {allowance.blocked ? <>{messages.length>0&&allowance.notice(true)}{tasks}</> : <>
   <div hidden={!toolsVisible} className="study-private-options"><AnalysisMemoryOptions key={contextKey} symbol={p.symbol} query={input} value={memoryOptions} onChange={changeMemoryOptions} disabled={busy} reviewed={memoryScopeReviewed}/><ScopedInstructionControls scope={instructions} query={input} excluded={memoryOptions.personalDataMode==='exclude-all'} disabled={busy} onLongTerm={p.onMemoryCandidate?text=>p.onMemoryCandidate!({id:crypto.randomUUID(),text,symbol:p.symbol,...(p.session?.id?{sessionId:p.session.id}:{})}):undefined}/><div className="composer-context"><label className="method-picker"><Layers size={14} aria-hidden="true"/><select aria-label={text('分析流派', 'Analysis method')} value={method} disabled={busy} onChange={event=>{const selected=event.target.value;setSchool(true);setMethod(selected);setStage([`已选择${selected}，下次分析将使用对应画线规则`, `Selected ${analysisMethodLabel(selected, (_zh, en) => en)}. The next analysis will use its drawing rules.`])}}>{METHODS.map(item=><option key={item} value={item}>{analysisMethodLabel(item, text)}</option>)}</select></label><span aria-label={text('本次分析目标', 'Analysis target')}>{layout>1?text(`图表 ${Math.min(analysisPane,layout-1)+1} · `, `Chart ${Math.min(analysisPane,layout-1)+1} · `):''}{coin(p.symbol)} · {p.interval} {text('· 仅此周期', '· This interval only')}</span></div>{method==='江恩理论'&&gannStorageWarning&&<p className="mc-storage-warning" role="status">{gannStorageWarning}</p>}{method==='江恩理论'&&<GannControls key={gannStorageKey} config={gannConfig} onChange={setGannConfig} disabled={busy}/>}<RequestPurpose message={input} symbol={p.symbol} interval={p.interval} method={method} snapshot={displayedChart?{capturedAt:displayedChart.snapshot.capturedAt,available:Boolean(frozenMarket),method:matchedAnalysis?.method}:undefined} onPrepare={setInput} disabled={busy||recovery.locked}/></div>{ResearchProgress&&!busy&&stage&&<small className="rd-status" role="status">{stage}</small>}{attachment&&<AttachmentDraftScope attachment={attachment}/>}{ResearchStart&&sourceStatus}<div className="composer">{compactControls&&studyControls}{pendingAttachment&&<div className="attachment" role="status"><FileText size={13}/><span className="attachment-name" title={pendingAttachment}>{text('正在读取：', 'Reading: ')}{pendingAttachment}</span><button className="icon-btn" title={text('取消附件读取', 'Cancel attachment import')} disabled={busy} onClick={clearAttachment}><X size={12}/></button></div>}{attachment&&<div className="attachment"><FileText size={13}/><span className="attachment-name" title={attachment.name}>{attachment.name}</span><button className="icon-btn" title={text('移除附件', 'Remove attachment')} disabled={busy} onClick={clearAttachment}><X size={12}/></button></div>}<textarea aria-label={text('向 AI 提问', 'Ask AI')} placeholder={ResearchStart?(starting?text('询问行情、资金流或新闻，或输入画线指令','Ask about price, flows, news or chart drawings'):text('继续追问，或输入画线指令','Ask a follow-up or request a drawing')):text('输入问题或画线指令', 'Enter a question or a drawing instruction')} value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();run()}}}/><div className="composer-bottom">{tasks}<button title={text('添加图片或文本附件', 'Attach an image or text file')} className="icon-btn" disabled={busy} onClick={()=>file.current?.click()}><Paperclip size={17}/></button><input ref={file} type="file" hidden disabled={busy} accept=".txt,.csv,.json,.md,.png,.jpg,.jpeg,.webp,.gif" onChange={e=>{attach(e.target.files?.[0]);e.target.value=''}}/>{!compactControls&&<span className="model-label">{(canStream&&v2&&!deskOpen&&!school&&preferences.modelId?selectedModel?.available:!mainUnavailable)&&<span className="live-dot" aria-hidden="true"/>}<span className="model-name" title={modelName}>{modelName}{agentV4?' · CoinK AI':''}</span></span>}<button className={'icon-btn '+(listening?'recording':'')} title={listening?text('停止语音输入', 'Stop voice input'):text('语音输入', 'Voice input')} aria-label={listening?text('停止语音输入', 'Stop voice input'):text('语音输入', 'Voice input')} aria-pressed={listening} disabled={busy} onClick={voice}><Mic size={16}/></button>{ResearchProgress&&busy&&<span className="rd-running">{text('生成中','Generating')}</span>}<button className="send-btn" title={busy?text('停止生成', 'Stop generation'):text('发送消息', 'Send message')} disabled={!busy&&(!instructions.ready||recovery.locked||(!input.trim()&&!attachment)||Boolean(pendingAttachment))} onClick={()=>busy?stop():run()}>{busy?<Square size={13}/>:<ArrowUp size={18}/>}</button></div></div><small className="composer-disclaimer">{frozenMarket?text('图形解释与编辑沿用此快照；新分析使用当前行情。', 'Drawing explanations and edits use this snapshot. New analyses use current market data.'):''}</small>{starting&&!input.trim()&&!attachment&&!pendingAttachment&&<ResearchStart market={p.symbol} onDraft={value=>{setInput(value);p.aiHost?.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()}}/>}
   </>}
  </div></aside>,p.aiHost)}
 {exporting.dialog}</div>
}
export function AnalysisCard({ analysis: a, addPlan }: { analysis: Analysis & { policyEvaluation?: PolicyEvaluation }; addPlan: (p: Item) => void }) {
  const text = useText();
 const trade = availableAnalysisTrade(a), evaluation = trade ? a.policyEvaluation : undefined, blocked = evaluation?.status === 'not_recommended';
 const tradePeers=trade?[trade.entry,trade.stopLoss,trade.takeProfit,...(trade.takeProfits??[]).map(tp=>tp.price)]:[];
 return <div className="analysis-card"><header><span><Activity size={14}/>{analysisMethodLabel(a.method, text)} · {trade ? trade.directionSource === 'user-request' ? text('假设方向测算', 'Requested direction estimate') : text('条件交易预案', 'Conditional trade plan') : text('结构观察', 'Market structure')}</span>{!a.modelProvider&&<b className={a.bias === 'bullish' ? 'positive' : a.bias === 'bearish' ? 'negative' : 'muted'}>{a.bias === 'bullish' ? text('规则偏多', 'Bullish bias') : a.bias === 'bearish' ? text('规则偏空', 'Bearish bias') : text('中性观察', 'Neutral observation')}</b>}</header>
  {trade ? <>
   <p className="note">{a.observation?.market?.type==='perpetual'?text('永续', 'Perp'):text('现货', 'Spot')} · {a.observation?.market?.unifiedSymbol??a.symbol} {text('· 报价单位', '· Quote unit')} {quoteCoin(a.symbol)}</p>
   <div className="trade-levels"><div><small>{trade.direction === 'long' ? text('做多', 'Long') : text('做空', 'Short')}{text('参考入场', 'Entry reference')}</small><b><NumericValue value={trade.entry} peers={tradePeers} unit={quoteCoin(a.symbol)} label={text('参考入场价', 'Reference entry price')}/></b></div><div><small>{text('止损价格', 'Stop price')}</small><b className="negative"><NumericValue value={trade.stopLoss} peers={tradePeers} unit={quoteCoin(a.symbol)} label={text('止损价', 'Stop price')}/></b></div><div><small>{text('目标', 'Target')}{trade.takeProfits?.length===1?'1':'2'}{text('价格', 'Price')}</small><b className="positive"><NumericValue value={trade.takeProfit} peers={tradePeers} unit={quoteCoin(a.symbol)} label={text('参考目标价', 'Reference target price')}/></b></div></div>
   <ProfitTargets targets={trade.takeProfits} entry={trade.entry} stop={trade.stopLoss} unit={quoteCoin(a.symbol)} netRiskRewards={evaluation?.targetNetRiskRewards}/>
   {trade.calculation?<PlanNumbers calculation={trade.calculation} quantity={trade.quantity} baseUnit={coin(a.symbol)} quoteUnit={quoteCoin(a.symbol)}/>:<div className="trade-meta"><span>{text('历史目标盈亏比', 'Historical target risk/reward')} <b><NumericValue value={trade.riskReward} unit="R"/></b></span><span>{text('历史止损风险', 'Historical stop risk')} <b><NumericValue value={trade.riskAmount} unit={quoteCoin(a.symbol)}/></b></span></div>}
   {trade.basis&&<p className="trade-basis">{trade.basis}</p>}
   {evaluation && <PolicyAssessment evaluation={evaluation} quantity={trade.quantity} targetCount={trade.takeProfits?.length ?? evaluation.targetNetRiskRewards.length}/>}
  </> : <p className="trade-basis" role="status">{analysisTradeUnavailableReason(a)}</p>}

  <ConditionalScenarios scenarios={a.scenarios} context={a.scenarioContext} originalSeriesAvailable={Boolean(a.chart?.snapshot.candles?.length)}/>
  {trade && <button className="button full" disabled={blocked} onClick={() => addPlan({...trade,symbol:a.symbol,method:a.method,notes:[a.summary,trade.basis].filter(Boolean).join('\n\n'),status:'watching',...(a.chart?{sourceRequestId:a.chart.runId,analysisReference:{requestId:a.chart.runId,method:a.method,bias:a.bias,original:structuredClone(trade),adjusted:false,...(a.observation?{observation:structuredClone(a.observation)}:{})}}:{})})}><Plus size={14}/>{blocked ? text('未通过已保存规则 · 暂不添加计划', 'Saved rules failed · Plan cannot be added yet') : text('添加到交易计划', 'Add to trading plan')}</button>}
  {blocked && <p className="card-note negative">{text('保留预案供审阅；调整规则或交易条件后，请重新分析。', 'Review this plan and run a new analysis after changing the rules or trade conditions.')}</p>}
  <p className="card-note">{a.isDemo ? text('基于演示数据 · ', 'Based on demo data · ') : ''}{trade ? text('规则预案需人工确认；', 'Review the plan before using it. ') : ''}{text('情景描述观察条件，不提供发生概率。', 'Scenarios describe conditions to watch.')}</p>
 </div>;
}

function PolicyAssessment({ evaluation: e, quantity, targetCount }: { evaluation: PolicyEvaluation; quantity: number; targetCount: number }) {
  const text = useText();
 const unknown = e.checks.filter(check => check.status === 'unknown').length;
 return <section className="analysis-policy" aria-label={text('已保存交易规则评估', 'Saved trading rule assessment')}>
  <div className="analysis-policy-heading"><b>{text('已保存交易规则', 'Saved trading rules')}</b><span className={e.status === 'not_recommended' ? 'negative' : 'positive'}>{e.status === 'not_recommended' ? text('不建议采用当前预案', 'Current plan is not recommended') : text('数值规则达标', 'Numeric rules passed')}</span></div>
  <p>{text('入场偏好', 'Entry preference')}: {e.policy.entryMode === 'left' ? text('左侧', 'Early entry') : text('右侧', 'Confirmed entry')} · {text('单笔风险', 'Risk per trade')} {money(e.policy.riskPercent)}{text('% · 往返成本', '% · Round trip cost')} {money(e.policy.roundTripCostBps)} bps</p>
  <dl><div><dt>{text('风险上限', 'Risk limit')}</dt><dd>${money(e.riskBudgetUsdt)}</dd></div><div><dt>{text('预估往返成本', 'Estimated round trip cost')}</dt><dd>${money(quantity * e.unitCostUsdt)}</dd></div><div><dt>{text('目标', 'Target')} {targetCount === 1 ? 1 : 2} {text('最低净盈亏比', 'Minimum net reward/risk')}</dt><dd>{money(e.policy.minNetRiskReward)}R</dd></div></dl>
  {e.breakEven ? <p>{text(`保本参考：扣除预估成本后，浮盈达到 ${money(e.breakEven.triggerR)}R，价格参考 ${price(e.breakEven.triggerPrice)}；建议止损参考 ${price(e.breakEven.stopPrice)}。`, `Break-even guidance: after estimated costs, unrealized profit reaches ${money(e.breakEven.triggerR)}R at ${price(e.breakEven.triggerPrice)}. Suggested stop: ${price(e.breakEven.stopPrice)}.`)}</p> : <p>{text('保本建议：未启用，或当前预案无法给出有效参考。', 'Break-even guidance is disabled or unavailable for this plan.')}</p>}
  <p className="analysis-policy-caution">{text('保本仅为建议，不自动移动止损。数值达标不代表入场条件或交易纪律已验证。', 'Break-even guidance does not move stops automatically. Passing numeric rules does not verify entry conditions or trading discipline.')}</p>
  <details open={e.status === 'not_recommended'}><summary>{text(`条件检查 · ${unknown} 项待核实`, `Condition checks · ${unknown} unverified`)}</summary><ul>{e.checks.map(check => <li key={check.code}><b className={check.status === 'failed' ? 'negative' : check.status === 'passed' ? 'positive' : ''}>{check.label} · {check.status === 'passed' ? text('通过', 'Passed') : check.status === 'failed' ? text('未通过', 'Failed') : text('尚未验证', 'Unverified')}</b><span>{check.detail}</span></li>)}</ul></details>
 </section>;
}

export function ProfitTargets({targets,entry,stop,netRiskRewards,unit='USDT'}:{targets?:{price:number;allocation:number}[];entry:number;stop:number;netRiskRewards?:number[];unit?:string}) {
  const text = useText();
 if(!targets?.length)return null;const risk=Math.abs(entry-stop),peers=[entry,stop,...targets.map(tp=>tp.price)];
 return <div className="profit-targets">{targets.map((tp,i)=><div key={i}><span>TP {i+1} <small>{allocationPercent(tp.allocation)}%</small></span><b><NumericValue value={tp.price} peers={peers} unit={unit} label={text(`目标${i+1}价格`, `Target ${i+1} price`)}/></b><small><NumericValue value={netRiskRewards?.[i]??(risk?Math.abs(tp.price-entry)/risk:null)} unit={netRiskRewards?.[i]!==undefined?text('净R', 'Net R'):'R'} label={text(`目标${i+1}盈亏比`, `Target ${i+1} reward/risk`)}/></small></div>)}</div>;
}

