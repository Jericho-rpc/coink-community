import Papa from 'papaparse';
import {z} from 'zod';
import type {JournalEntry,Position} from './types';
import {ledgerImportFieldIssue} from './ledger';

export type LedgerImportKind='positions'|'journal';
export type LedgerImportRow={symbol:string;direction:'long'|'short';entry:number;quantity:number;notes:string;id?:string;leverage?:number;entryFees?:number;openedAt?:number;exit?:number;fees?:number;createdAt?:number;tags?:string[]};
const symbols=['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','DOGEUSDT','AVAXUSDT','LINKUSDT','SUIUSDT','TONUSDT'];
const columns=new Set(['id','symbol','direction','entry','exit','quantity','leverage','entryFees','remainingEntryFees','exitFees','fees','openedAt','closedAt','createdAt','notes','tags','pnl','pnlPercent','source','planId','positionId','status','reversedAt']);
export const ledgerColumnNames:Record<string,string>={id:'记录UUID',symbol:'交易对',direction:'方向 long/short',entry:'入场价 USDT',exit:'出场价 USDT',quantity:'基础资产数量',leverage:'杠杆参考',entryFees:'开仓总费用',remainingEntryFees:'未分摊开仓费',exitFees:'平仓费用',fees:'总费用 USDT',openedAt:'开仓时间',closedAt:'平仓时间',createdAt:'创建时间（不能替代开仓）',notes:'原笔记',tags:'复盘标签',pnl:'原盈亏（导入时重新计算）',pnlPercent:'原收益率（重新计算）',source:'来源标记',planId:'关联计划',positionId:'关联持仓',status:'记录状态',reversedAt:'撤销时间'};
export type LedgerColumnMapping=Record<string,string>;
const protectedColumns=new Set(['id','source','planId','positionId','status','reversedAt']);
export function ledgerCsvDocument(text:string){
 const parsed=Papa.parse<Record<string,string>>(text,{header:true,skipEmptyLines:'greedy',transformHeader:field=>field.trim()});
 if(parsed.errors.length)throw Error(`CSV 格式错误：${parsed.errors[0].message}`);
 if(Object.keys(parsed.meta.renamedHeaders??{}).length)throw Error('CSV 包含重复列名，请保留唯一的列名');
 const headers=parsed.meta.fields??[];if(!headers.length||!parsed.data.length||parsed.data.length>200)throw Error('每次请导入 1–200 条记录');
 return {headers,records:parsed.data,mapping:Object.fromEntries(headers.map(header=>[header,columns.has(header)?header:''])) as LedgerColumnMapping};
}
export function mappedLedgerCsv(text:string,kind:LedgerImportKind,mapping:LedgerColumnMapping,now=Math.floor(Date.now()/1000)){
 const document=ledgerCsvDocument(text),used=new Set<string>();
 for(const header of document.headers){const target=mapping[header]??'';if(protectedColumns.has(header)&&target!==header)throw Error(`来源列 ${header} 不能忽略或改作其他字段，请保留关联和重复核对依据`);if(target&&(!columns.has(target)||used.has(target)))throw Error(`列映射 ${target} 无效或重复，每个目标字段只能对应一列`);if(target)used.add(target);}
 const records=document.records.map(row=>Object.fromEntries(document.headers.filter(header=>mapping[header]).map(header=>[mapping[header],row[header]])));
 return parseLedgerCsv(Papa.unparse({fields:[...used],data:records}),kind,now);
}
// Identical no-ID facts are ambiguous, not proof of two distinct fills.
// Distinct explicit UUIDs let the user identify genuinely separate same-price fills.
export function ledgerImportIdentity(kind:LedgerImportKind,row:Record<string,unknown>){
 const fields=kind==='positions'?['symbol','direction','entry','quantity','leverage','entryFees','openedAt']:['symbol','direction','entry','exit','quantity','fees','createdAt'];
 return JSON.stringify(fields.map(field=>row[field]??(field==='leverage'?1:['entryFees','fees'].includes(field)?0:null)));
}
const decimal=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const recordId=z.string().uuid();
function number(text:string,field:string,line:number,minimum:number,inclusive=false,fallback?:number){
 if(!text&&fallback!==undefined)return fallback;
 const value=Number(text);
 if(!decimal.test(text)||!Number.isFinite(value)||(inclusive?value<minimum:value<=minimum))throw new Error(`第 ${line} 条数据 ${field} 必须为${inclusive?'不小于':'大于'} ${minimum} 的数字，不能含千分位分隔符`);
 return value;
}
function timestamp(text:string,field:string,line:number,now:number){
 let seconds:number;
 if(/^\d+$/.test(text))seconds=Number(text);
 else{
  const iso=text.match(/^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/i);
  const date=iso&&new Date(Date.UTC(Number(iso[1]),Number(iso[2])-1,Number(iso[3])));
  if(!iso||!date||date.getUTCFullYear()!==Number(iso[1])||date.getUTCMonth()!==Number(iso[2])-1||date.getUTCDate()!==Number(iso[3])||/^[+-]14:(?!00)/.test(iso[4]))throw new Error(`第 ${line} 条数据 ${field} 请使用带时区的 ISO 时间或 Unix 秒，例如 2026-10-01T09:30:00+08:00`);
  seconds=Date.parse(text)/1000;
 }
 if(!Number.isSafeInteger(seconds)||seconds<=0||seconds>now+60)throw new Error(`第 ${line} 条数据 ${field} 无效或在未来；Unix 时间使用秒，ISO 时间精确到整秒`);
 return seconds;
}
export function parseLedgerCsv(text:string,kind:LedgerImportKind,now=Math.floor(Date.now()/1000)):LedgerImportRow[]{
 const parsed=Papa.parse<Record<string,string>>(text,{header:true,skipEmptyLines:'greedy',transformHeader:field=>field.trim(),transform:(value,field)=>field==='notes'?value:value.trim()});
 if(parsed.errors.length)throw new Error(`CSV 格式错误：${parsed.errors[0].message}`);
 if(Object.keys(parsed.meta.renamedHeaders??{}).length)throw new Error('CSV 包含重复列名，请保留唯一的列名');
 const unknown=parsed.meta.fields?.filter(field=>!columns.has(field));if(unknown?.length)throw new Error(`不支持的 CSV 列：${unknown.join('、')}，请参照模板填写`);
 const required=['symbol','direction','entry','quantity',...(kind==='journal'?['exit','closedAt']:[])];
 const missing=required.filter(field=>!parsed.meta.fields?.includes(field));if(missing.length)throw new Error(`CSV 缺少列：${missing.join('、')}`);
 if(!parsed.data.length||parsed.data.length>200)throw new Error('每次请导入 1–200 条记录');
 const ids=new Set<string>(),facts=new Map<string,{line:number;hasId:boolean}>();
 return parsed.data.map((raw,index)=>{
  const line=index+1;
  if(raw.planId||raw.positionId||raw.source==='position-close'||raw.source==='linked'||raw.status==='reversed'||raw.reversedAt)throw new Error(`第 ${line} 条数据为关联或已撤销记录，只能导出核对；CSV 导入仅追加独立手动记录`);
  const fieldIssue=ledgerImportFieldIssue(kind,raw);if(fieldIssue)throw new Error(`第 ${line} 条数据${fieldIssue}`);
  if(raw.id&&!recordId.safeParse(raw.id).success)throw new Error(`第 ${line} 条数据记录 ID 必须为有效的 UUID；新增记录可留空，由系统分配`);
  if(raw.id&&ids.has(raw.id))throw new Error(`第 ${line} 条数据记录 ID 重复`);if(raw.id)ids.add(raw.id);
  const symbol=raw.symbol.toUpperCase().replace(/[-/]/g,'');if(!symbols.includes(symbol))throw new Error(`第 ${line} 条数据交易对不支持`);
  const direction=raw.direction.toLowerCase();if(direction!=='long'&&direction!=='short')throw new Error(`第 ${line} 条数据 direction 必须为 long 或 short`);
  const entry=number(raw.entry,'entry',line,0),quantity=number(raw.quantity,'quantity',line,0),notes=raw.notes??'';
  if(notes.length>10000||raw.id?.length>128)throw new Error(`第 ${line} 条数据备注或 ID 过长`);
  if(!Number.isFinite(entry*quantity)||entry*quantity<=0)throw new Error(`第 ${line} 条数据名义金额超出可计算范围`);
  const row:LedgerImportRow={symbol,direction,entry,quantity,notes,...(raw.id?{id:raw.id}:{})};
  if(kind==='positions'){
   row.leverage=number(raw.leverage??'','leverage',line,1,true,1);if(row.leverage>125)throw new Error(`第 ${line} 条数据杠杆不能超过 125`);
   row.entryFees=number(raw.entryFees??'','entryFees',line,0,true,0);
   if(raw.remainingEntryFees&&number(raw.remainingEntryFees,'remainingEntryFees',line,0,true)!==row.entryFees)throw new Error(`第 ${line} 条数据已有费用分摊，不能作为独立持仓重新导入`);
   if(raw.openedAt)row.openedAt=timestamp(raw.openedAt,'openedAt',line,now);
  }else{
   row.exit=number(raw.exit,'exit',line,0);row.fees=number(raw.fees??'','fees',line,0,true,0);row.createdAt=timestamp(raw.closedAt,'closedAt',line,now);
   row.tags=[...new Set((raw.tags??'').split(/[,，;；]/).map(tag=>tag.trim()).filter(Boolean))];
   if(row.tags.length>20||row.tags.some(tag=>tag.length>50))throw new Error(`第 ${line} 条数据最多 20 个标签，每个不超过 50 字`);
   const pnl=(row.exit-entry)*quantity*(direction==='short'?-1:1)-row.fees;
   if(![row.exit*quantity,pnl,pnl/(entry*quantity)*100].every(Number.isFinite))throw new Error(`第 ${line} 条数据成交金额或盈亏超出可计算范围`);
  }
  const key=ledgerImportIdentity(kind,row),previous=facts.get(key);
  if(previous&&(!raw.id||!previous.hasId))throw Error(`第 ${line} 条数据与第 ${previous.line} 条成交关键字段相同且缺少独立 ID；如确为两笔成交，请提供各自不同的 UUID`);
  facts.set(key,{line,hasId:Boolean(raw.id)});return row;
 });
}
export const ledgerCsv=(rows:object[],fields?:string[])=>'\uFEFF'+Papa.unparse(fields?{fields,data:rows}:rows,{escapeFormulae:true});
export function ledgerCsvTemplate(kind:LedgerImportKind){
 return ledgerCsv(kind==='positions'?[{symbol:'BTCUSDT',direction:'long',entry:60000,quantity:0.01,leverage:1,entryFees:0.3,openedAt:'2026-10-01T09:30:00+08:00',notes:'示例持仓，请替换为实际成交'}]:[{symbol:'BTCUSDT',direction:'long',entry:60000,exit:61000,quantity:0.01,fees:0.6,closedAt:'2026-10-01T12:00:00+08:00',tags:'趋势,复盘',notes:'示例复盘，请替换为实际成交'}]);
}
export function positionsCsv(positions:Position[],journal:JournalEntry[]){
 return ledgerCsv(positions.map(row=>({id:row.id,symbol:row.symbol,direction:row.direction,entry:row.entry,quantity:row.quantity,leverage:row.leverage,entryFees:row.entryFees??0,remainingEntryFees:row.remainingEntryFees??row.entryFees??0,openedAt:row.openedAt?new Date(row.openedAt*1000).toISOString():'',source:row.planId||journal.some(entry=>entry.settlement?.positionId===row.id)?'linked':'manual',planId:row.planId??'',notes:row.notes})),['id','symbol','direction','entry','quantity','leverage','entryFees','remainingEntryFees','openedAt','source','planId','notes']);
}
export function journalCsv(entries:JournalEntry[]){
 return ledgerCsv(entries.map(row=>({id:row.id,symbol:row.symbol,direction:row.direction,entry:row.entry,exit:row.exit,quantity:row.quantity,fees:row.fees,entryFees:row.settlement?.entryFees??'',exitFees:row.settlement?.exitFees??'',pnl:row.pnl,closedAt:new Date(row.createdAt*1000).toISOString(),source:row.settlement?'position-close':'manual',planId:row.settlement?.planId??'',positionId:row.settlement?.positionId??'',status:row.settlement?.reversedAt?'reversed':'active',reversedAt:row.settlement?.reversedAt?new Date(row.settlement.reversedAt*1000).toISOString():'',tags:(row.tags??[]).join(', '),notes:row.notes})),['id','symbol','direction','entry','exit','quantity','fees','entryFees','exitFees','pnl','closedAt','source','planId','positionId','status','reversedAt','tags','notes']);
}
