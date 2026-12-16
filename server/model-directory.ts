import {responseText} from './http.ts';
import {RuntimeError} from './runtime-error.ts';
import {assertModelDestination} from './model-config.ts';

// Only expose model IDs. This is not an inference call or a proof of tool support.
export async function modelDirectory(root:string,apiKey:string,hosted=false){
  // Commercial callers validate the URL against the exact service catalogue, including when changing providers.
  if(!hosted)assertModelDestination(root,false);
  const signal=AbortSignal.timeout(12000);
  try{
    const response=await fetch(root.replace(/\/+$/,'')+'/models',{method:'GET',redirect:'manual',signal,
      headers:{Accept:'application/json',...(apiKey?{Authorization:'Bearer '+apiKey}:{})}});
    if(response.status>=300&&response.status<400){await response.body?.cancel().catch(()=>{});throw new RuntimeError(502,'model_list_redirect','模型目录地址发生跳转，请检查服务地址。')}
    if(!response.ok){
      await response.body?.cancel().catch(()=>{});
      const reasons:Record<number,string>={401:'请检查此服务的 API Key',403:'没有读取模型列表的权限',404:'此端点不提供模型列表，可手动输入模型名称',429:'服务商限流，请稍后重试'};
      throw new RuntimeError(502,'model_list_http','读取模型列表失败（HTTP '+response.status+'）：'+(reasons[response.status]??'请检查服务地址或稍后重试'));
    }
    let json;
    try{json=JSON.parse(await responseText(response,4_000_000))}catch{throw new RuntimeError(502,'model_list_response','模型目录返回了无效 JSON 或超出大小限制。')}
    const rows:unknown[]=Array.isArray(json)?json:json?.data??json?.models;
    if(!Array.isArray(rows))throw new RuntimeError(502,'model_list_format','该服务未返回可识别的模型列表，可手动输入模型名称。');
    const ids=new Set<string>();
    for(const row of rows){
      const id=typeof row==='string'?row:(row as {id?:unknown}|null)?.id;
      if(typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:@+\/-]{0,149}$/.test(id))ids.add(id);
    }
    return {models:[...ids].sort()};
  }catch(e){
    if(e instanceof RuntimeError)throw e;
    throw new RuntimeError(502,'model_list_error',signal.aborted?'获取模型列表超时，请稍后重试。':'无法读取模型列表，请核对服务地址及返回格式。');
  }
}
