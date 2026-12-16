import {useState,type ReactNode} from 'react';
import {useText} from '../language';
const sections={display:['外观与时间','Display & time'],model:['AI 模型','AI models'],usage:['用量与费用','Usage & costs'],risk:['研究偏好','Research'],account:['账户与安全','Account & security'],data:['隐私与数据','Privacy & data'],admin:['站长管理','Administration']} as const;
export type Category=keyof typeof sections;
export function SettingsCenter({page,select,available,children,locked}:{page:Category;select:(p:Category)=>void;available:Category[];children:ReactNode;locked?:boolean}){
 const t=useText(),[filter,search]=useState(''),[list,showList]=useState(false);
 const results=available.filter(id=>(sections[id].join(' ')+(id==='model'?' API Key 密钥':id==='display'?' 语言 主题 时区 language theme timezone':'')).toLowerCase().includes(filter.trim().toLowerCase()));
 return <div className="settings-hub" data-list={list}>
  <nav aria-label={t('设置分类','Categories')}><input aria-label={t('搜索设置','Search settings')} onKeyDown={e=>{if(e.key==='Enter'&&results[0]&&!locked){e.preventDefault();select(results[0]);showList(false)}if(e.key==='Escape'&&filter){e.stopPropagation();search('')}}} type="search" placeholder={t('搜索设置','Search settings')} value={filter} onChange={e=>search(e.target.value)}/>
   {results.map(id=><button type="button" disabled={locked} key={id} aria-current={page===id?'page':undefined} onClick={()=>{select(id);showList(false)}}>{t(sections[id][0],sections[id][1])}</button>)}
   {!results.length&&<small>{t('未找到分类','No categories')}</small>}
  </nav><div className="settings-page" key="settings"><header><button type="button" onClick={()=>showList(true)}>‹ {t('分类','Categories')}</button><h3>{t(sections[page][0],sections[page][1])}</h3></header>{children}</div>
 </div>;
}
