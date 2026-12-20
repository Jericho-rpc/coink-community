import {useEffect,useState} from 'react';
import {send} from '../../src/api';
import {useText} from '../../src/language';
import {restoreBrowserResearch} from '../../src/browser-research-export';

type Option={id:string;model:string;origin:string;current:boolean};
export function ModelCatalogue({locked}:{locked:boolean}) {
  const t=useText();
  const [items,setItems]=useState<Option[]>([]),[names,setNames]=useState<string[]>([]),[name,setName]=useState('');
  const [note,message]=useState(''),[busy,setBusy]=useState(false);
  async function act(action:string,id?:string) {
    if(busy)return;
    setBusy(true);message('');
    try {
      const response=await send('/settings/catalog',{action,id,model:name.trim()});
      if(action==='discover')setNames(response.models);
      else setItems(response.items);
      if(action==='add'||action==='remove'){
        window.dispatchEvent(new Event('coink:ai-config'));setName('');
        message(t('已更新，模型可在对话输入栏选择。','Updated. Select a model in the composer.'));
      }
    }catch(e){message((e as Error).message)}finally{setBusy(false)}
  }
  useEffect(()=>{void act('list')},[]);
  return <details style={{gridColumn:'1 / -1'}}><summary>{t('管理模型目录','Manage model catalog')} · {items.length}</summary>
    <p>{t('使用已保存的服务和凭据。仅获取模型名称，不发起推理。','Uses the saved service. Fetching names does not run inference.')}</p>
    <fieldset disabled={busy||locked}>
      <button className="button" type="button" onClick={()=>void act('discover')}>{t('获取模型列表','Discover models')}</button>
      <input aria-label={t('新模型 ID','New model ID')} list="local-model-list" value={name} maxLength={150} placeholder="Model ID" onChange={e=>setName(e.target.value)}/>
      <datalist id="local-model-list">{names.map(m=><option key={m} value={m}/>)}</datalist>
      <button type="button" className="button" disabled={!name.trim()} onClick={()=>void act('add')}>{t('添加模型','Add model')}</button>
      {items.map(i=><p key={i.id}>{i.model} · {i.origin} {!i.current&&t('其他服务','Other service')} <button type="button" className="button" onClick={()=>{if(confirm(t('从目录中移除 ','Remove ')+i.model+'?'))void act('remove',i.id)}}>{t('移除','Remove')}</button></p>)}
    </fieldset><p role="status">{locked?t('请先保存当前更改。','Save changes first.'):note}</p>
  </details>;
}
export function Migration() {
  const t=useText(), [note,message]=useState('');
  return <section className="preference-section"><h3>{t('备份与迁机','Backup and migration')}</h3>
    <ol><li>{t('下方导出浏览器资料：画线、布局、收藏和提醒。','Export browser drawings, layouts, favorites and alerts below.')}</li>
    <li>{t('停机后备份 data 目录：研究、模型、数据源和订单。另存 .env。','Stop the server. Back up data for research, models, credentials and orders. Keep .env separately.')}</li>
    <li>{t('恢复到新目录，启动后导入浏览器文件。','Restore to a new directory, start, then import the browser file.')}</li></ol>
    <a href="/guide.html#backup" target="_blank" rel="noreferrer">{t('查看迁移命令与完整清单','Migration commands and checklist')}</a>
    <p><label>{t('恢复浏览器资料','Restore browser data')} <input type="file" accept=".json" onChange={async e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file)return;
      try{if(file.size>32*1024*1024)throw Error();const count=await restoreBrowserResearch(await file.text(),n=>confirm(t(`将恢复 ${n} 项并重新加载。请先导出旧资料并关闭其他标签，确定继续？`,`Restore ${n} items and reload? Export first and close other tabs.`)));if(count)location.reload()}
      catch{message(t('文件校验或写入失败。检查文件和浏览器空间。','Check backup integrity and available browser storage.'))}
    }}/></label></p><p role="status">{note}</p></section>;
}
