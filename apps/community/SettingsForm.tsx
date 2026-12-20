import {ModelCatalogue,Migration} from './LocalTools';
import {SettingsCenter,type Category} from '../../src/components/SettingsCenter';
import { useText } from '../../src/language';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Activity,Cpu,Download} from 'lucide-react';
import {ApiError,download,send,type Item} from '../../src/api';
import {sameModelEndpoint} from '../../shared/model-endpoint';
import type {ModelConnection} from '../../shared/model-connection';
import {readModelTest} from '../../src/settings-responses';
import {Field,Spinner} from '../../src/components/UI';
import TimeDisplayFields,{RiskFields} from '../../src/components/TimeDisplayFields';
import ResearchDataControls from '../../src/components/ResearchDataControls';

export default function SettingsForm({settings,theme,onSave,toast,onBusy}:{settings:Item;theme?:string;onSave:(v:Item,theme?:string)=>Promise<void>;toast:(s:string)=>void;onBusy?:(busy:boolean)=>void}){ const tr=useText();
 const [chosenTheme,chooseTheme]=useState<string>();
 const initial=settings;
 const [v,setV]=useState<Item>(()=>({...settings,apiKey:'',clearApiKey:false}));
 const [busy,setBusy]=useState(false),[testing,setTesting]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false),[capability,setCapability]=useState(settings.modelCapability);
 const [diagnostic,setDiagnostic]=useState<ModelConnection>();
 const inFlight=useRef(false),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;onBusy?.(false)}},[onBusy]);
 const locked=busy||testing||conflict||uncertain;
 const set=(key:string,value:unknown)=>{setError('');if(['provider','baseUrl','model','apiKey','clearApiKey'].includes(key)){setCapability(undefined);setDiagnostic(undefined)}setV(s=>({...s,[key]:value,...(key==='clearApiKey'&&value?{apiKey:''}:{}),...(key==='baseUrl'&&!sameModelEndpoint(s.baseUrl||'',String(value))?{clearApiKey:false}:{}),...(['accountBalance','riskPercent'].includes(key)?{budgetConfirmed:false}:{})}))};
 const modelEdited=['baseUrl','model'].some(key=>initial[key]!==v[key])||Boolean(v.apiKey);
 const configuring=!!(v.baseUrl?.trim()||v.model?.trim()||v.apiKey);
 const ready=Boolean(v.baseUrl?.trim()&&v.model?.trim());
 const payload=(testingModel=false)=>{const keys=page==='model'?['baseUrl','model','apiKey','clearApiKey','provider','effort']:page==='risk'?['accountBalance','riskPercent','budgetConfirmed']:['theme','displayLocale','timeZone'];const {modelCapability:_capability,modelCredential:_credential,...draft}={...settings,...Object.fromEntries(keys.filter(k=>k in v).map(k=>[k,v[k]]))};const values:Item={...draft,provider:page!=='model'?initial.provider:testingModel||configuring&&(modelEdited||initial.provider!=='local')?'openai-compatible':'local',accountBalance:Number(draft.accountBalance),riskPercent:Number(draft.riskPercent),expectedRevision:initial.revision??0};if(!v.apiKey)delete values.apiKey;return values};
 const sameEndpoint=sameModelEndpoint(initial.baseUrl||'',v.baseUrl||'');
 const storedKeyAvailable=Boolean(sameEndpoint&&(initial.modelCredential?.stored??initial.hasApiKey));
 const serverKeyAvailable=Boolean(sameEndpoint&&initial.modelCredential?.serverAvailable);
 const inheritedKeyAvailable=Boolean(storedKeyAvailable&&!v.clearApiKey||serverKeyAvailable);
 const keyHint=tr(v.clearApiKey?`保存后清除此地址的已保存密钥。${serverKeyAvailable?'此地址仍可使用启动配置的密钥。':'本次测试将不使用该密钥。'}`:storedKeyAvailable?'此地址有已保存密钥；留空继续使用。':serverKeyAvailable?'此地址使用启动配置中的密钥；留空继续使用。':initial.hasApiKey?'模型地址已变化，请填写新服务的密钥。':'密钥只提交给研究服务，不在界面回传。',v.clearApiKey?(serverKeyAvailable?'The server key will remain available.':'Save to remove the stored key.'):inheritedKeyAvailable?'Leave blank to keep using the existing key.':initial.hasApiKey?'Enter a key for the new endpoint.':'The server does not return saved keys.');
 const perform=async(test:boolean)=>{
  if(inFlight.current||conflict||uncertain)return;inFlight.current=true;onBusy?.(true);setError('');if(test){setCapability(undefined);setDiagnostic(undefined)}test?setTesting(true):setBusy(true);
  try{const input=payload(test);if(test){const result=readModelTest(input,await send('/settings/test',input));if(mounted.current){setCapability(result.capability);setDiagnostic(result.diagnostic);toast(tr('模型工具调用与结果回放已验证；请保存设置后应用','Tool call and replay verified. Save to apply.'))}}else {await onSave(input,page==='display'?chosenTheme:undefined);if(page==='model')setV(old=>({...old,apiKey:'',clearApiKey:false}))}}
  catch(cause){if(mounted.current){setError((cause as Error).message);if(cause instanceof ApiError&&cause.status===409)setConflict(true);else if(!test&&(!(cause instanceof ApiError)||cause.status>=500||cause.status===408))setUncertain(true)}}
  finally{inFlight.current=false;if(mounted.current){setBusy(false);setTesting(false);onBusy?.(false)}}
 };
 const submit=(event:FormEvent)=>{event.preventDefault();if(page!=='data')void perform(false)};
 const exportDraft=()=>{const {apiKey:_key,hasApiKey:_has,revision:_revision,...fields}=payload();download('Coink-settings-draft.json',JSON.stringify({product:'Coink',kind:'settings',payload:fields,apiKeyOmitted:Boolean(v.apiKey)},null,2),'application/json')};
 const [page,selectPage]=useState<Category>(settings.startModel?'model':'display');
 const select=(next:Category)=>{if(!conflict&&!uncertain)setError('');selectPage(next)};
 const unsaved=Boolean(v.apiKey||v.clearApiKey||['baseUrl','model','provider','effort','theme','displayLocale','timeZone','accountBalance','riskPercent','budgetConfirmed'].some(k=>v[k]!==initial[k]));
 return <SettingsCenter page={page} select={select} locked={busy||testing} available={['display','model','risk','data']}><form data-unsaved={unsaved} className="settings-form" onSubmit={submit}>
  <div className="settings-body">
  <fieldset className="record-form-fields" disabled={locked}>
   <fieldset disabled={page!=='display'} hidden={page!=='display'}><TimeDisplayFields value={v} onChange={set} theme={chosenTheme??theme} onTheme={chooseTheme}/></fieldset>
   <fieldset disabled={page!=='model'} hidden={page!=='model'} className="preference-section">
   <h3><Cpu size={15}/>{tr('AI 模型','AI model')}<small>{!ready?tr('未连接','Not connected'):modelEdited?tr('待保存','Unsaved'):capability?.status==='available'?tr('工具已验证','Tools verified'):tr('待验证','Unverified')}</small></h3>
   {page==='model'&&<ModelCatalogue locked={busy||testing||unsaved}/>}
   <div className="form-grid model-fields">
    <Field label={tr('API 基础地址','API base URL')}><input type="url" required={page==='model'&&configuring} value={v.baseUrl} maxLength={2048} onChange={e=>set('baseUrl',e.target.value)} placeholder="https://api.deepseek.com/v1"/></Field>
    <Field label={tr('模型名称','Model')}><input required={page==='model'&&configuring} maxLength={200} value={v.model} onChange={e=>set('model',e.target.value)} placeholder="deepseek-v4-flash"/></Field>
    <Field label={tr('API 密钥','API key')} hint={keyHint}><input type="password" maxLength={4096} autoComplete="off" disabled={v.clearApiKey===true} value={v.apiKey} onChange={e=>set('apiKey',e.target.value)} placeholder={inheritedKeyAvailable?tr('此地址已有可用密钥','A key is available'):tr('输入 API Key','Enter API key')}/></Field>
    <div className="field"><span>{tr('连接检查','Connection')}</span><button type="button" className="button" onClick={()=>void perform(true)} disabled={testing||!ready}>{testing?<Spinner/>:<Activity size={14}/>}{tr('测试模型连接','Test connection')}</button></div>
   </div>
   {storedKeyAvailable&&<label className="note"><input type="checkbox" checked={v.clearApiKey===true} onChange={e=>set('clearApiKey',e.target.checked)}/>{tr('保存时清除此地址的密钥','Remove the stored key when saving')}</label>}
   {serverKeyAvailable&&<p className="note">{tr('此地址可使用启动配置中的密钥。','A server key is available for this endpoint.')}</p>}
   {ready&&<p className="note" role="status">{capability?.status==='unavailable'?tr('已发现模型能力不可用。修复服务后请重新测试，普通回答不会解除门禁。',"Model tools unavailable. Retest after fixing the service. Ordinary replies do not restore access."):capability?.evidence==='tool-roundtrip'?tr('已验证工具调用与结果回放。',"Tool calls and replay verified."):capability?.evidence==='forced-tool-observed'?tr('分析中已观察到工具调用；尚未单独验证工具结果回放。',"Observed a tool call, but replay has not been verified."):tr('尚未验证此配置的模型工具能力。',"Model tools not checked.")}{tr("测试会发送最多两次模型请求，计入调用预算；日常分析复用能力记录。","The test sends up to two billable requests. Analyses reuse the capability check.")}</p>}
   {diagnostic&&<div className="note" role="status" aria-label={tr("本次模型连接结果","Connection test result")}><b>{tr("本次连接检查通过；设置尚未保存","Connection verified · Settings not yet saved")}</b><p>{tr("协议：","Protocol: ")}{diagnostic.protocol==='responses'?'Responses':'Chat Completions'}{tr("；实际请求地址："," · Endpoint: ")}{diagnostic.endpoint}</p><p>{tr("请求模型：","Requested model: ")}{diagnostic.requestedModel}{tr("。网关两轮报告："," · Gateway responses: ")}{diagnostic.reportedModels.map(value=>value??tr('未报告','Not reported')).join(' / ')}。{diagnostic.identity==='same'?tr('两轮报告均与请求名称一致。',"Both reports match the requested model."):diagnostic.identity==='different'?tr('报告名称与请求不同，请向供应商核对别名或路由。',"Reported model differs. Check gateway aliases and routing."):tr('网关未完整报告模型名称，无法核对身份。',"The gateway did not report a verifiable model name.")}</p><p>{tr("已验证两次请求的工具调用与结果回放；这些标识由网关提供，不能证明底层供应商、内部路由或分析质量。检查时间：","Tool calls and result replay worked in two requests. The gateway names do not verify the underlying provider, routing or analysis quality. Checked: ")}{new Date(diagnostic.checkedAt).toLocaleString()}{tr("。更改配置后需重新测试，再保存应用。",". Retest after changing the configuration, then save.")}</p></div>}
   </fieldset>
   <fieldset disabled={page!=='risk'} hidden={page!=='risk'}><RiskFields value={v} change={set} confirm={flag=>set('budgetConfirmed',flag)}/></fieldset>
  </fieldset>
  <div hidden={page!=='data'}><Migration/><ResearchDataControls/></div>
  </div>
  {error&&<p className="form-error" role="alert">{error}</p>}
  {conflict&&<p className="note">{tr("当前草稿已保留。请导出后关闭窗口，重新打开并核对最新设置；密钥不包含在草稿中。","Draft kept. Export it, close the window and reopen settings to check the latest values. Keys are excluded.")}</p>}
  {uncertain&&<p className="note" role="status">{tr("尚未确认保存结果。请关闭后重新打开设置核对，避免重复覆盖；可先导出不含密钥的草稿。","Save unconfirmed. Reopen settings before retrying. You can export a draft without keys.")}</p>}
  <div hidden={page==='data'} className="form-footer"><button type="button" className="button" disabled={busy||testing} onClick={exportDraft}><Download size={13}/>{tr("导出设置草稿","Export draft")}</button><button className="button primary" disabled={locked}>{busy?<Spinner/>:null}{tr('保存当前分类','Save this category')}</button></div>
 </form></SettingsCenter>
}
