import {useEffect,useRef,useState} from 'react';
import {Download,Upload} from 'lucide-react';
import {Modal,Spinner} from './UI';
import {useText} from '../language';
import {ApiError,download,send} from '../api';
import {scopedStorageKey} from '../storage';
import {clearDamagedLedgerImport,clearLedgerImport,readLedgerImportRecovery,saveLedgerImport,type PendingLedgerImport,type DamagedLedgerImport} from '../import-recovery';
import {readLedgerImportResult} from '../record-responses';
import {ledgerCsvTemplate,ledgerCsvDocument,mappedLedgerCsv,ledgerColumnNames,type LedgerColumnMapping,type LedgerImportKind,type LedgerImportRow} from '../../shared/ledger-csv';

export default function LedgerImport({kind,onClose,onImported}:{kind:LedgerImportKind;onClose:()=>void;onImported:(message:string)=>void}){
 const [prefix]=useState(()=>scopedStorageKey(`coink:pending-ledger-import:${kind}:`));
 const [restored]=useState(()=>{try{const r=readLedgerImportRecovery(prefix,kind);return{request:r.records[0]??null,damaged:r.damaged,error:''}}catch{return{request:null,damaged:[],error:'无法读取本机导入恢复记录，请恢复浏览器存储并核对已有台账后重新打开。'}}});
 const [damaged,setDamaged]=useState<DamagedLedgerImport[]>(restored.damaged);
 const [rows,setRows]=useState<LedgerImportRow[]>(restored.request?.rows??[]),[filename,setFilename]=useState(restored.request?.filename??''),[error,setError]=useState(restored.error),[busy,setBusy]=useState(false);
 const [unconfirmed,setUnconfirmed]=useState<PendingLedgerImport|null>(restored.request);
 const [reviewed,setReviewed]=useState(false);
 const [sourceText,setSourceText]=useState(''),[headers,setHeaders]=useState<string[]>([]),[mapping,setMapping]=useState<LedgerColumnMapping>({}),[mappingConfirmed,setMappingConfirmed]=useState(false);
 const submitting=useRef(false);
 const t=useText();
 const fileRequest=useRef(0),label=kind==='positions'?t('持仓','positions'):t('复盘','journal');
 useEffect(()=>()=>{fileRequest.current++},[]);
 useEffect(()=>{if(!sourceText||unconfirmed)return;setMappingConfirmed(false);try{setRows(mappedLedgerCsv(sourceText,kind,mapping));setError('');}catch(cause){setRows([]);setError((cause as Error).message);}},[sourceText,mapping,kind]);
 const read=async(file?:File)=>{
  if(submitting.current||unconfirmed||restored.error||damaged.length)return;
  const generation=++fileRequest.current;setRows([]);setSourceText('');setHeaders([]);setMapping({});setMappingConfirmed(false);setFilename(file?.name??'');setError('');if(!file)return;
  try{if(file.size>1024*1024)throw new Error('CSV 文件不能超过 1 MB');if(file.name.length>250)throw new Error('CSV 文件名不能超过 250 个字符');let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()).replace(/^\uFEFF/,'');}catch{throw Error('CSV 不是有效 UTF-8 文本，请按 UTF-8 导出后重试。');}const document=ledgerCsvDocument(text);if(generation===fileRequest.current){setHeaders(document.headers);setMapping(document.mapping);setSourceText(text);}}
  catch(cause){if(generation===fileRequest.current)setError((cause as Error).message)}
 };
 const submit=async()=>{
  if(submitting.current||!rows.length||restored.error||damaged.length||!unconfirmed&&!mappingConfirmed)return;submitting.current=true;setBusy(true);setError('');setReviewed(false);
  const previouslyPending=Boolean(unconfirmed);let request:PendingLedgerImport|undefined,sent=false;
  try{
   const recovery=readLedgerImportRecovery(prefix,kind);setDamaged(recovery.damaged);
   if(recovery.damaged.length)throw new Error('本机导入恢复记录损坏，请先导出原文并核对台账。');
   const saved=recovery.records[0];
   if(saved&&saved.requestId!==unconfirmed?.requestId){setRows(saved.rows);setFilename(saved.filename);setUnconfirmed(saved);setError('发现一批待核对的导入，已恢复原记录。请先确认这次导入结果。');return}
   request=unconfirmed??{requestId:crypto.randomUUID(),kind,rows:structuredClone(rows),filename,createdAt:Math.floor(Date.now()/1000)};
   request=saveLedgerImport(prefix,request);setUnconfirmed(request);sent=true;
   const result=readLedgerImportResult(request,await send('/import',{kind:request.kind,rows:request.rows,requestId:request.requestId}));
   const missing=result.missing;
   clearLedgerImport(prefix,request.requestId,request);setUnconfirmed(null);
   onImported(t(result.replayed?`此前已导入 ${result.imported} 条${label}，本次未重复添加${missing?`（${missing} 条已删除）`:''}`:`已导入 ${result.imported} 条${label}`,result.replayed?`Already imported: ${result.imported}. No duplicates added.${missing?` Deleted: ${missing}.`:''}`:`Imported ${result.imported} ${label} entries.`));
  }catch(cause){
   if(sent&&!previouslyPending&&cause instanceof ApiError&&cause.status>=400&&cause.status<500&&cause.status!==408&&request){try{clearLedgerImport(prefix,request.requestId,request);setUnconfirmed(null)}catch{/* Keep the recovery record when storage cannot clear it. */}}
   setError((cause as Error).message);
  }finally{submitting.current=false;setBusy(false)}
 };
 return <Modal title={t(`导入${label} CSV`,`Import ${label} CSV`)} wide onClose={()=>{if(!busy)onClose()}}><div className="deep-form">
  <p>{t('UTF-8 · 最大 1 MB · 最多 200 条。确认后追加独立手动记录，有错误则整批取消。','UTF-8 · Up to 1 MB and 200 rows. Confirmation adds manual entries. An invalid row blocks the entire import.')}</p>
  <div className="deep-actions"><button className="button" onClick={()=>download(`${kind}-template.csv`,ledgerCsvTemplate(kind),'text/csv;charset=utf-8')}><Download size={13}/>{t('下载模板','Template')}</button><label className="button csv-picker"><Upload size={13}/>{t('选择 CSV','Select CSV')}<input aria-label={t(`选择${label} CSV`,`Choose ${label} CSV`)} type="file" accept=".csv,text/csv" disabled={busy||!!unconfirmed||!!restored.error||damaged.length>0} onChange={event=>{void read(event.target.files?.[0]);event.target.value=''}}/></label></div>
  <details className="form-hint"><summary>{t('字段与重复检查','Fields and duplicates')}</summary>
    <p>{t('价格和费用以 USDT 计，数量用基础币，方向填 long 或 short。','Use USDT for prices and fees, base units for quantities, and long or short for direction.')}</p>
    <p>{t('已有 ID 不覆盖。无 ID 且成交关键字段相同会阻止整批导入，独立成交请填写不同 UUID。重试同一请求不会重复新增。','Existing IDs are never overwritten. Duplicate fills without IDs block the batch. Use unique UUIDs for separate fills. Retrying the same request will not duplicate entries.')}</p>
  </details>
  {damaged.map(record=><DamagedImport key={record.key+record.raw} record={record} onClear={()=>{try{clearDamagedLedgerImport(prefix,kind,record);setDamaged(current=>current.filter(row=>row.key!==record.key));setError('')}catch(cause){setError((cause as Error).message)}}}/>)}
  {unconfirmed&&<p className="note" role="status">{t('这批导入的保存结果待确认，原文件内容已保留在当前浏览器。关闭或刷新后重新打开导入，可继续核对同一次请求；核对成功后清除本机恢复记录。','Import is unconfirmed. The file stays in this browser until verified. Reopen this dialog to verify the same request.')}</p>}
  {filename&&<p>{filename}{rows.length?t(` · ${rows.length} 条待导入`,` · ${rows.length} pending`):''}</p>}
  {!!headers.length&&!unconfirmed&&<section aria-label={t('CSV 列映射','CSV mapping')}><h3>{t('列映射','Column mapping')}</h3><p className="muted">{t('未选的列不导入。必须保留来源、关联和已有 ID。请核对金额单位和时间格式。','Unmapped columns are skipped. Keep source, links and IDs. Verify units and timestamps.')}</p><div className="table-wrap"><table><thead><tr><th>{t('CSV 原列名','CSV column')}</th><th>{t('导入到','Map to')}</th></tr></thead><tbody>{headers.map(header=><tr key={header}><td>{header}</td><td><select aria-label={t(`列 ${header} 映射到`,`Map ${header} to`)} value={mapping[header]??''} disabled={busy||['id','source','planId','positionId','status','reversedAt'].includes(header)} onChange={e=>setMapping(old=>({...old,[header]:e.target.value}))}><option value="">{t('不导入此列','Skip column')}</option>{Object.entries(ledgerColumnNames).map(([field,name])=><option key={field} value={field}>{t(`${name} · ${field}`,field)}</option>)}</select></td></tr>)}</tbody></table></div></section>}
  <p className="muted">{kind==='journal'?t('closedAt 为成交时间，须带时区或用 Unix 秒。按成交价、数量和费用重算净盈亏。关联平仓和撤销记录请保留原账本。','Use a zoned time or Unix seconds for closedAt. Net P&L is recalculated. Retain the original ledger for linked and reversed fills.'):t('entryFees 为开仓总费用；openedAt 可留空，填写时须带时区或用 Unix 秒。杠杆只影响保证金估算。','entryFees is the total entry fee. Leave openedAt blank or use a zoned time or Unix seconds. Leverage affects margin estimates only.')}</p>
  {!!rows.length&&<div className="table-wrap"><table><thead><tr><th>{t('交易对','Market')}</th><th>{t('方向','Side')}</th><th>{t('入场价','Entry')}</th>{kind==='journal'&&<th>{t('出场价','Exit')}</th>}<th>{t('数量','Quantity')}</th>{kind==='positions'&&<th>{t('杠杆','Leverage')}</th>}<th>{kind==='journal'?t('总费用','Fees'):t('开仓费用','Entry fees')}</th><th>{kind==='journal'?t('成交时间','Fill time'):t('开仓时间','Entry time')} (UTC)</th></tr></thead><tbody>{rows.slice(0,20).map((row,i)=><tr key={i}><td>{row.symbol}</td><td>{row.direction==='long'?t('做多','Long'):t('做空','Short')}</td><td>{row.entry}</td>{kind==='journal'&&<td>{row.exit}</td>}<td>{row.quantity}</td>{kind==='positions'&&<td>{row.leverage}×</td>}<td>{(kind==='journal'?row.fees:row.entryFees)??0}</td><td>{(kind==='journal'?row.createdAt:row.openedAt)?new Date((kind==='journal'?row.createdAt!:row.openedAt!)*1000).toISOString():t('未知','Unknown')}</td></tr>)}</tbody></table>{rows.length>20&&<p className="muted">{t(`预览前 20 条；确认将导入全部 ${rows.length} 条。`,`Showing 20 rows. Confirmation imports all ${rows.length} rows.`)}</p>}</div>}
  {error&&<p className="negative" role="alert">{error}</p>}
  {!!rows.length&&!unconfirmed&&<label className="checkbox-field"><input type="checkbox" checked={mappingConfirmed} disabled={busy} onChange={e=>setMappingConfirmed(e.target.checked)}/>{t('我已核对列映射、待导入预览、单位和重复导入规则','I checked the mapping, preview, units and duplicate rules.')}</label>}
  {unconfirmed&&!busy&&<details><summary>{t('已经在台账核对过这批记录？','Already verified in the ledger?')}</summary><p className="note">{t('结束恢复只清除当前浏览器的待核对记录，不会更改台账。重新导入同一文件会新增记录，请先检查已有数据。','Ending recovery clears this pending request in this browser only. Check the ledger first. Importing again may add new entries.')}</p><label className="checkbox-field"><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/>{t('我已核对已有台账，确认不再提交这批导入','I checked the ledger and will not resubmit this import.')}</label><button className="button small" disabled={!reviewed} onClick={()=>{try{clearLedgerImport(prefix,unconfirmed.requestId,unconfirmed);onClose()}catch(cause){setError((cause as Error).message)}}}>{t('结束这次导入恢复','End recovery')}</button></details>}
  <div className="deep-actions"><button className="button" disabled={busy} onClick={onClose}>{t('取消','Cancel')}</button><button className="button" disabled={busy||!rows.length} onClick={()=>download(`Coink-${kind}-import-draft.json`,JSON.stringify({product:'Coink',...(unconfirmed??{kind,filename,rows})},null,2),'application/json')}><Download size={13}/>{t('导出草稿','Export draft')}</button><button className="button primary" disabled={busy||!rows.length||!!restored.error||damaged.length>0||!unconfirmed&&!mappingConfirmed} onClick={()=>void submit()}>{busy?<Spinner/>:<Upload size={13}/ >}{unconfirmed?t('确认导入结果','Verify import'):t(`确认导入${rows.length?` ${rows.length} 条`:''}`,`Import${rows.length?` ${rows.length}`:''}`)}</button></div>
 </div></Modal>;
}

function DamagedImport({record,onClear}:{record:DamagedLedgerImport;onClear:()=>void}){
 const [reviewed,setReviewed]=useState(false);
 return <article className="deep-callout" aria-label="损坏的导入恢复记录"><p>本机导入恢复记录损坏，已保留原文。请先导出并核对台账；清除只影响这一条本机恢复记录。</p><button className="button small" onClick={()=>download('Coink-damaged-import.json',JSON.stringify({product:'Coink',...record},null,2),'application/json')}><Download size={13}/>导出导入恢复原文</button><label className="checkbox-field"><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/>我已保存原文并核对台账，只清除此条损坏记录</label><button className="button small" disabled={!reviewed} onClick={onClear}>清除此条损坏记录</button></article>;
}
