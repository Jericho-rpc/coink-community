import type {AnalystRole} from '../shared/desk-review.ts';
import {studyTextLimit,type StudyDelta} from '../shared/market-study.ts';
import {ModelResponseError,type ModelProtocol} from './model-protocol.ts';

export class IncompleteStudy extends ModelResponseError {
  constructor(readonly issue:'length'|'interrupted') { super('上游未返回完整研究结果'); }
}

// Incremental JSON string lexer. Preview only public prose, never fields inside
// a query, mark or citation. Fragments can split an escape or even a field name.
function explanationReader(append:(text:string)=>void){
  const path:string[]=[];
  let quoted=false,readingKey=false,show=false,key='',token='',escape='',parts=0,failed=false;
  return (part:string)=>{
    if(failed)return;
    let out='';
    for(const c of part){
      if(!quoted){
        if(c==='{'||c==='['){path.push(key);key='';readingKey=c==='{';}
        else if(c==='}'||c===']'){path.pop();key='';readingKey=false;}
        else if(c===','){key='';readingKey=true;}
        else if(c==='"'){
          quoted=true;token='';
          show=!readingKey&&(path.length===1||path.length===3&&['blocks','claims'].includes(path[1]))&&['text','explanation','answer'].includes(key);
          if(show&&parts++)out+='\n';
        }
        continue;
      }
      let decoded=c;
      if(escape){
        escape+=c;
        if(escape[1]==='u'&&escape.length<6)continue;
        try{decoded=JSON.parse('"'+escape+'"');}catch{failed=true;return;}
        escape='';
      }else if(c==='\\'){escape=c;continue;}
      else if(c==='"'){
        key=readingKey?token:'';quoted=false;readingKey=false;continue;
      }
      if(readingKey)token+=decoded;
      else if(show)out+=decoded;
    }
    if(out)append(out);
  };
}

// A study is text-only. Keep the same final payload validation, accounting and
// citation checks as non-streaming replies. Never put the provider's intermediate
// reasoning in the reconstructed completion or pass it to another role.
export async function readStudyStream(response:Response,protocol:ModelProtocol,role:AnalystRole,send:(d:StudyDelta)=>void,native=false){
  if(!response.body)throw new IncompleteStudy('interrupted');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let pending='',bytes=0,thinking=0,content='',model:string|undefined,usage:unknown,finish:string|undefined;
  let event:string[]=[];
  const emit=(channel:StudyDelta['channel'],text:string)=>{
    if(typeof text!=='string')throw new IncompleteStudy('interrupted');
    if(channel!=='answer'&&(thinking+=text.length)>512_000)throw new IncompleteStudy('length');
    for(let i=0;i<text.length;i+=16384)send({role,channel,text:text.slice(i,i+16384)});
  };
  let reasoning='';
  const calls=new Map<number,{id:string,type:'function',function:{name:string;arguments:string}}>();
  const explanation=explanationReader(text=>emit('answer',text));
  const add=(text:string)=>{
    if(typeof text!=='string'||finish)throw new IncompleteStudy('interrupted');
    content+=text;
    if(content.length>studyTextLimit)throw new IncompleteStudy('length');
    if(native)emit('answer',text);else explanation(text);
  };
  const complete=()=>{
    if(!finish)throw new IncompleteStudy('interrupted');
    return {model,usage,choices:[{finish_reason:finish,message:{role:'assistant',content,...(native?{reasoning_content:reasoning,tool_calls:[...calls].sort(([a],[b])=>a-b).map(([,v])=>v)}:{})}}]};
  };
  const handle=(raw:string)=>{
    if(raw==='[DONE]')return complete();
    const packet=JSON.parse(raw);
    if(!packet||packet.error)throw new IncompleteStudy('interrupted');
    if(protocol==='responses'){
      if(packet.type==='response.output_text.delta')add(packet.delta);
      if(packet.type==='response.reasoning_summary_text.delta')emit('summary',packet.delta);
      if(packet.type==='response.completed' || packet.type==='response.incomplete'){
        if(!packet.response)throw new IncompleteStudy('interrupted');
        return packet.response;
      }
      if(native&&packet.type==='response.function_call_arguments.delta')return;
      if(['error','response.failed','response.refusal.delta','response.function_call_arguments.delta'].includes(packet.type))throw new IncompleteStudy('interrupted');
      return;
    }
    if(packet.model)model=packet.model;
    if(packet.usage)usage=packet.usage;
    const choice=packet.choices?.[0];if(!choice)return;
    if(choice.index!=null&&choice.index!==0||packet.choices.length!==1)throw new IncompleteStudy('interrupted');
    const part=choice.delta??{};
    if(native){
      if(part.reasoning_content)reasoning+=part.reasoning_content;
      const pieces=part.tool_calls??(part.function_call?[{index:0,function:part.function_call}]:[]);
      for(const piece of pieces){
        const index=piece.index??0;
        if(!Number.isInteger(index)||index<0||index>63||finish)throw new IncompleteStudy('interrupted');
        const call=calls.get(index)??{id:'',type:'function',function:{name:'',arguments:''}};
        call.id+=piece.id??'';call.function.name+=piece.function?.name??'';call.function.arguments+=piece.function?.arguments??'';
        calls.set(index,call);
      }
    }
    if(part.refusal||!native&&(part.function_call||part.tool_calls?.length))throw new IncompleteStudy('interrupted');
    if(part.reasoning_content)emit('thinking',part.reasoning_content);
    if(part.content)add(part.content);
    if(choice.finish_reason){if(finish)throw new IncompleteStudy('interrupted');finish=choice.finish_reason;}
  };
  try{
    for(;;){
      const {done,value}=await reader.read();
      bytes+=value?.byteLength??0;if(bytes>16_000_000)throw new IncompleteStudy('length');
      pending+=decoder.decode(value,{stream:!done});
      const lines=pending.split(/\r?\n/);pending=lines.pop()!;
      if(done)lines.push(pending,'');
      for(const line of lines){
        if(line.startsWith('data:'))event.push(line.slice(5).trimStart());
        if(line!==''||!event.length)continue;
        const raw=event.join('\n');event=[];
        if(raw.trim()){const result=handle(raw.trim());if(result)return result;}
      }
      if(done)return complete(); // Some compatible gateways omit [DONE] after a definitive finish.
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
