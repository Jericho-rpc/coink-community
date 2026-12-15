import {useState} from 'react';
import {ApiError,download,type Item} from '../api';

export function useRecordSubmission(kind:string,initial:Item,onSave:(body:Item)=>Promise<void>){
 const [requestId]=useState(()=>crypto.randomUUID());
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[pending,setPending]=useState<Item|null>(null);
 const request=(payload:Item)=>({...payload,...(initial.id?{expectedRevision:initial.revision??0}:{requestId})});
 const submit=async(payload:Item)=>{
  if(busy||conflict)return;
  const body=pending??request(payload);setBusy(true);setError('');
  try{await onSave(body);setPending(null)}
  catch(cause){
   setError((cause as Error).message);
   if(cause instanceof ApiError&&(cause.status===409||cause.status===404)){setConflict(true);setPending(null)}
   else if(!(cause instanceof ApiError)||cause.status>=500||cause.status===408)setPending(body);
   else setPending(null);
  }finally{setBusy(false)}
 };
 const exportDraft=(payload:Item)=>download(`Coink-${kind}-draft.json`,JSON.stringify({product:'Coink',kind,recordId:initial.id??null,payload:pending??request(payload)},null,2),'application/json');
 return{busy,error,setError,conflict,pending,locked:busy||conflict||!!pending,submit,exportDraft};
}
