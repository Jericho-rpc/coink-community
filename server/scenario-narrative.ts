import type { Analysis } from '../shared/types.ts';
import { formatPrice } from '../shared/price-format.ts';

const scope=/(?:条件情景|条件观察|观察分支|参考位观察|(?:向上|向下|上行|下行)情景|\bscenario(?:s)?\b|\bconditional\s+observation)/i;
const denied=/(?:不(?:会|应|能|要|得|是|代表)|没有|尚未|未(?:曾|经|被|检查|跟踪|确认)|无法|未知|若|如果|假如|一旦)[^。！？!?；;，,\n]{0,24}$|\b(?:no|not|never|cannot|unknown|unverified|if|when|unless)\b[^.;!?,\n]{0,40}$/i;
const negated=/(?:不(?:会|应|能|要|得|是|代表)|没有|尚未|未(?:曾|经|被|检查|跟踪|确认)|无法|未知)[^。！？!?；;，,\n]{0,24}$|\b(?:no|not|never|cannot|unknown|unverified)\b[^.;!?,\n]{0,40}$/i;
const stateClaim=/(?:已(?:经)?(?:触发|启动|验证|退出|失效|检查|核验)|(?:条件(?:情景)?|(?:触发|退出|失效|后续)?状态)\s*已(?:经)?(?:满足|检查|核验|确认)|(?:持续)?实时有效|(?:现在|目前|当前|仍(?:然)?)有效|\b(?:already\s+(?:triggered|exited|invalidated|checked|verified)|(?:invalidation|exit|trigger|condition|status)\s+(?:(?:has|have)\s+been\s+|is\s+)?(?:confirmed|checked|verified|satisfied)|currently\s+active|still\s+valid|live\s+and\s+valid)\b)/ig;
const priceClaim=/(?:支撑|阻力|阈值|触发(?:价)?|失效(?:价)?|退出(?:价)?|突破|跌破|(?:收盘(?:价)?(?:严格)?)?(?:高于|低于|不低于|不高于|大于等于|小于等于|[≥≤])|收于|\b(?:support|resistance|threshold|invalidation|break\s+above|break\s+below|close(?:s)?\s+(?:strictly\s+)?(?:above|below))\b)[^\d。！？!?；;\n，,]{0,18}?(\d[\d,]*(?:\.\d+)?)/ig;
const branchLabel=/(向上|上行|向下|下行)(?:的)?(?:参考位观察|观察分支|情景|分支)|\b(up(?:ward)?|bullish|down(?:ward)?|bearish)\s+(?:scenario|branch|observation)\b/ig;
function branchAt(block:string,index:number):'up'|'down'|undefined {
  let branch:'up'|'down'|undefined;
  for(const match of block.slice(0,index).matchAll(branchLabel))branch=/向上|上行|up|bullish/i.test(match[0])?'up':'down';
  return branch;
}
function onlyBranch(text:string):'up'|'down'|undefined {
  const branches=new Set([...text.matchAll(branchLabel)].map(m=>/向上|上行|up|bullish/i.test(m[0])?'up' as const:'down' as const));
  return branches.size===1?[...branches][0]:undefined;
}

/** Bounded contradiction guard for explicit scenario claims, not a semantic proof. */
export function scenarioNarrativeIssues(text:string,analysis:Analysis,{focused=false}:{focused?:boolean}={}):string[] {
  const context=analysis.scenarioContext;if(!context||focused||analysis.intent==='position')return [];
  const levels=Object.values(context.references).flatMap(ref=>ref?[ref.price]:[]);
  for(const block of text.replace(/[*_`]/g,'').split(/\n\s*\n|(?=^#{1,6}\s)/m)){
    if(!scope.test(block))continue;
    let offset=0;
    // A comma can separate a predicate from its branch subject. Keep both in
    // the same sentence; a unique later label also binds the earlier predicate.
    for(const clause of block.split(/[。！？!?；;]|但(?:是)?|不过|然而|\bbut\b/i)){
      const clauseAt=block.indexOf(clause,offset);offset=clauseAt+clause.length;
      for(const match of clause.matchAll(stateClaim)){
        const claimAt=match.index!+Math.max(0,match[0].indexOf('已'));
        if(!denied.test(clause.slice(0,claimAt)))return ['本轮情景尚未跟踪后续行情，不能声称已经触发、退出、失效、检查完成或持续实时有效。'];
      }
      for(const match of clause.matchAll(priceClaim)){
        const branch=onlyBranch(clause)??branchAt(block,clauseAt+match.index!),definesBranch=branch&&/触发|退出|失效|\b(?:trigger|exit|invalidat)/i.test(clause);
        if((definesBranch?negated:denied).test(clause.slice(0,match.index))||/假设|用户指定|示例|例如|\b(?:hypothetical|example|assume)\b/i.test(clause))continue;
        const after=clause.slice(match.index!+match[0].length);
        if(/^\s*(?:分钟|小时|天|周|月|根|%|％|倍|R\b|[mhdw]\b|bars?\b|hours?\b|minutes?\b)/i.test(after))continue;
        const token=match[1].replaceAll(',',''),value=Number(token);
        const action=/触发|退出|失效|阈值|突破|跌破|高于|低于|\b(?:trigger|exit|invalidation|threshold|above|below)\b/i.test(match[0]);
        const kind=action&&branch?(branch==='up'?'resistance':'support'):/支撑|\bsupport\b/i.test(match[0])?'support':/阻力|\bresistance\b/i.test(match[0])?'resistance':undefined;
        const expectedLevels=kind?(context.references[kind]?[context.references[kind]!.price]:[]):levels;
        const exact=expectedLevels.some(p=>p===value||Number(formatPrice(p).replaceAll(',',''))===value);
        const approximate=/约|大约|附近|\b(?:about|around|approx)/i.test(match[0])&&expectedLevels.some(p=>Math.abs(p-value)<=.5*10**-(token.split('.')[1]?.length??0));
        if(!exact&&!approximate)return ['情景触发或退出价必须引用本轮冻结的通用参考位；不能补造支撑、阻力或失效数值。'];
      }
      // Only explicit one-action directional clauses are checked here. Ambiguous
      // natural-language comparisons remain outside this bounded guard.
      const branch=branchAt(block,clauseAt+clause.length),trigger=/触发|\btrigger/i.test(clause),exit=/退出|失效|\b(?:exit|invalidat)/i.test(clause);
      if(branch&&trigger!==exit&&!negated.test(clause.slice(0,clause.search(/收盘|高于|低于|等于|突破|跌破|\bclose/i)))&&!/假设|用户指定|示例|例如|\b(?:hypothetical|example|assume)\b/i.test(clause)){
        const above=/高于|突破|\b(?:above|break\s+above)\b/i.test(clause),below=/低于|跌破|\b(?:below|break\s+below)\b/i.test(clause);
        const inclusive=/不低于|不高于|(?:^|[^不])等于|[≥≤]|>=|<=|\b(?:at\s+least|at\s+most|equal\s+to)\b/i.test(clause);
        const expectedAbove=trigger?branch==='up':branch==='down';
        if(inclusive||(above!==below&&above!==expectedAbove))return ['向上分支须后续收盘严格高于原阻力才符合观察，严格低于原阻力才退出；向下分支关系相反，等值不计触发或退出。'];
      }
    }
  }
  return [];
}
