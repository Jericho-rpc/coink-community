import {useState} from 'react';
import {useText} from '../language';
import './ModelPicker.css';
export function ModelPicker({found,added,primary,onChange,busy=false}:{found?:string[];added:string[];primary:string;onChange:(models:string[],primary:string)=>void;busy?:boolean}){
 const t=useText(),[query,search]=useState('');
 const ids=[...new Set([...added,...(found??[])])];
 const rows=ids.filter(id=>id.toLowerCase().includes(query.toLowerCase().trim()));
 const toggle=(id:string)=>{
   const next=added.includes(id)?added.filter(v=>v!==id):[...added,id];
   onChange(next,next.includes(primary)?primary:next[0]??'');
 };
 return <div className="model-picker">
  <div className="mp-title"><b>{t('我的模型','My models')} · {added.length}</b><span role="status">{found!==undefined&&(found.length?t('已获取 '+found.length+' 个模型',found.length+' models returned'):t('目录为空，可手动输入模型','Empty list · enter an ID manually'))}</span></div>
  {ids.length>6&&<input type="search" disabled={busy} aria-label={t('搜索模型','Find model')} placeholder={t('搜索模型','Find model')} value={query} onChange={e=>search(e.target.value)}/>}
  <div className="mp-rows">{rows.map(id=>{
    const checked=added.includes(id),current=primary===id;
    return <div key={id} className="mp-row"><label><input type="checkbox" checked={checked} disabled={busy||(!checked&&added.length>=64)} onChange={()=>toggle(id)}/><span>{id}{found&&!found.includes(id)&&<small> · {t('本次未返回','Not listed')}</small>}</span></label>
    <button type="button" aria-pressed={current} aria-label={t('默认模型：','Default: ')+id} disabled={busy||(!checked&&added.length>=64)} onClick={()=>onChange(checked?added:[...added,id],id)}>{current?t('✓ 默认','✓ Default'):t('设为默认','Set default')}</button></div>
  })}{query&&!rows.length&&<small>{t('没有匹配的模型','No matches')}</small>}</div>
 </div>
}
