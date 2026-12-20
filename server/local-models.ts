import type {Application} from 'express';
import type {Store} from './store.ts';
import {readFileSync,existsSync,writeFileSync,renameSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {modelDirectory} from './model-directory.ts';
import {bindLocalModels} from './study-models.ts';
import {modelEndpointScope} from '../shared/model-endpoint.ts';

// One local process has one active workspace. A catalogue entry is never a credential or a new destination.
const name=z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:@+\/-]{0,149}$/);
const schema=z.array(z.object({id:z.string().uuid(),model:name,baseUrl:z.string().url()}).strict()).max(24);
export function mountLocalModels(app:Application,store:Store){
  const file=join(dirname(store.path),'local-models.json');
  const read=()=>existsSync(file)?schema.parse(JSON.parse(readFileSync(file,'utf8'))):[];
  function active(){
    const s=store.data.settings;
    const baseUrl=s.baseUrl?.replace(/\/+$/,'');
    if(s.provider==='local'||!baseUrl||!modelEndpointScope(baseUrl))return;
    const inherited=modelEndpointScope(process.env.COINK_MODEL_BASE_URL??'')===modelEndpointScope(baseUrl);
    return {baseUrl,apiKey:s.apiKey||(inherited?process.env.COINK_MODEL_API_KEY:'')||''};
  }
  bindLocalModels(()=>{
    const service=active();
    if(!service)return [];
    try{return read().filter(r=>r.baseUrl===service.baseUrl).map(row=>({...row,apiKey:service.apiKey}));}catch{return []}
  });
  app.post('/api/settings/catalog',async(req,res)=>{
    const input=z.discriminatedUnion('action',[
      z.object({action:z.literal('list')}),z.object({action:z.literal('discover')}),
      z.object({action:z.literal('add'),model:name}),z.object({action:z.literal('remove'),id:z.string().uuid()})
    ]).parse(req.body);
    const service=active();
    if(!service||!service.apiKey)return void res.status(409).json({error:'请先保存模型服务和密钥 / Save the model connection first'});
    if(input.action==='discover')return void res.json(await modelDirectory(service.baseUrl,service.apiKey));
    const rows=read();
    if(input.action==='add'&&!rows.some(x=>x.baseUrl===service.baseUrl&&x.model===input.model)){
      if(rows.length>=24)return void res.status(409).json({error:'模型目录已满 / Model limit reached'});
      rows.push({id:randomUUID(),baseUrl:service.baseUrl,model:input.model});
    }
    if(input.action==='remove'||input.action==='add'){
      const next=input.action==='remove'?rows.filter(r=>r.id!==input.id):rows;
      const tmp=file+'.'+randomUUID();
      writeFileSync(tmp,JSON.stringify(schema.parse(next)),{mode:0o600,flag:'wx',flush:true});
      renameSync(tmp,file);
    }
    res.json({items:read().map(({id,model,baseUrl})=>({id,model,current:baseUrl===service.baseUrl,origin:new URL(baseUrl).origin}))});
  });
}
