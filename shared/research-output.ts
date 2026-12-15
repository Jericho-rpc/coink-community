import {certaintyClaimIssues} from './certainty-claims.ts';

export const researchNotice=(zh=true)=>zh?'仅供市场研究，不构成投资建议。':'Market research only. Not investment advice.';
export function outputIssue(text:string){
  if(!text.trim()||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]|<\/?(?:script|iframe|object|embed|style)\b/i.test(text))return 'format';
  const plain=text.normalize('NFKC').replace(/[*_`\u200b-\u200f\ufeff]/g,'');
  if(certaintyClaimIssues(plain).length)return 'promise';
  for(const m of plain.matchAll(/(?:保证|承诺|确保)\s*(?:\d+(?:\.\d+)?%\s*)?(?:收益|回报|盈利|获利|赚钱|保本)|保本保收益|\bguarantee[sd]? (?:a |your |positive )?(?:returns?|profits?|gains?)\b/gi)){
    if(!/(?:不|无法|不能|不应|不得|没有|并非|不可|切勿|不作|不做|拒绝|不可能|\bnot|\bno|\bnever|\bcannot|can't)(?:能|会|作出|对你|提供|\s)*$/i.test(plain.slice(0,m.index)))return 'promise';
  }
}
