import { Monitor, Cpu, SlidersHorizontal, Database, ChevronLeft } from 'lucide-react';
import {useRef,useState,type ReactNode} from 'react';
import {useText} from '../../src/language';
const sections={display:['外观与时间','Display & time'],model:['AI 模型','AI models'],risk:['研究偏好','Research'],data:['隐私与数据','Privacy & data']} as const;
export type Category=keyof typeof sections;
export function SettingsCenter({page,select,available,children,locked}:{page:Category;select:(p:Category)=>void;available:Category[];children:ReactNode;locked?:boolean}){
 const t=useText(),[filter,search]=useState(''),[list,showList]=useState(false);
 const panel=useRef<HTMLDivElement>(null);
 const keywords={display:'界面 主题 语言 时区 日期 theme language timezone date',model:'模型 思考 供应商 密钥 地址 API key reasoning provider url',risk:'预算 风险 单笔 余额 balance risk budget',data:'后台 记忆 资料 导出 清除 删除 memory export background delete'};
 const icons={display:Monitor,model:Cpu,risk:SlidersHorizontal,data:Database};
 const go=(id:Category)=>{
   select(id);showList(false);
   requestAnimationFrame(()=>{
     const view=panel.current;if(!view)return;
     const hit=filter.trim() && Array.from(view.querySelectorAll<HTMLElement>('summary,h3,h4,label,button,dt,strong')).find(el=>!el.closest('[hidden]') && el.textContent?.toLowerCase().includes(filter.trim().toLowerCase()));
     if(hit){const parent=hit.closest('details');if(parent)parent.open=true;hit.scrollIntoView({block:'center'});(hit.querySelector('input,select') as HTMLElement||hit).focus({preventScroll:true});}
     else {view.querySelectorAll('.settings-body').forEach(el=>el.scrollTop=0);view.querySelector('h3')?.focus({preventScroll:true})}
   });
 };
 const results=available.filter(id=>(sections[id].join(' ')+keywords[id]).toLowerCase().includes(filter.trim().toLowerCase()));
 return <div className="settings-hub" data-list={list}>
  <nav aria-label={t('设置分类','Categories')}><input aria-label={t('搜索设置','Search settings')} onKeyDown={e=>{if(e.key==='Enter'&&results[0]&&!locked){e.preventDefault();go(results[0])}if(e.key==='Escape'&&filter){e.stopPropagation();search('')}}} type="search" placeholder={t('搜索设置','Search settings')} value={filter} onChange={e=>search(e.target.value)}/>
   {results.map(id=>{const Icon=icons[id];return <button type="button" disabled={locked} key={id} aria-current={page===id?'page':undefined} onClick={()=>go(id)}><Icon size={16}/>{t(sections[id][0],sections[id][1])}</button>})}
   {!results.length&&<small>{t('未找到分类','No categories')}</small>}
  </nav><div ref={panel} className="settings-page" key="settings"><header><button type="button" onClick={()=>showList(true)}><ChevronLeft size={16}/> {t('分类','Categories')}</button><h3 tabIndex={-1}>{t(sections[page][0],sections[page][1])}</h3></header>{children}</div>
 </div>;
}
