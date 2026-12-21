// Only pass reviewed numeric fields to a study. A bounded sample never establishes full time coverage.
const allowed = /^(time|timestamp|date|t|open|high|low|close|volume|price|amount|value|usd|long|short|longUsd|shortUsd|longLiquidation|shortLiquidation|fundingRate|openInterest|inflow|outflow|netInflow|aum|total)$/i;
const timeField = /^(time|timestamp|date|t)$/i;
const wrapper = /^(data|rows|list|items|result)$/i;
const aliases: Record<string,string> = { open_interest:'openInterest', funding_rate:'fundingRate', net_inflow:'netInflow' };
export function projectMarketData(raw:unknown) {
  const rows: Record<string,number>[]=[];
  let truncated=false, omitted=false, nodes=0, chars=2;
  function visit(data:unknown,depth:number) {
    if(depth>4 || ++nodes>1000 || rows.length>=200){truncated=true;return;}
    if(!data || typeof data!=='object'){omitted=true;return;}
    if(Array.isArray(data)){
      for(const item of data){if(nodes>=1000||rows.length>=200){truncated=true;break} visit(item,depth+1)}
      return;
    }
    const row:Record<string,number>={};
    const entries=Object.entries(data), nested=entries.some(([k])=>wrapper.test(k));
    for(const [key,v] of entries){
      if(wrapper.test(key)){visit(v,depth+1);continue;}
      if(nested && /^(total|count|code|status|message|success|requestId|timestamp|ok|id)$/i.test(key))continue;
      const k=Object.hasOwn(aliases,key)?aliases[key]:key;
      if(!allowed.test(k) || !(typeof v==='number'||(typeof v==='string'&&/^-?\d{1,20}(?:\.\d{1,18})?$/.test(v))) || !Number.isFinite(Number(v)) || k in row){omitted=true;continue;}
      row[k]=Number(v);
    }
    if(!Object.keys(row).some(k=>!timeField.test(k)))return;
    chars+=JSON.stringify(row).length+1;
    if(chars>=23000||rows.length>=200){truncated=true;return;}
    rows.push(row);
  }
  visit(raw,0);
  const times=rows.flatMap(row=>{
    const value=Object.entries(row).find(([key])=>timeField.test(key))?.[1];
    if(!value)return [];
    const ms=value<1e11?value*1000:value;
    return ms>=946684800000 && ms<=4102444800000?[ms]:[];
  });
  const coverage={rows:rows.length,truncated,omitted,fields:[...new Set(rows.flatMap(r=>Object.keys(r)))],
    fromMs:times.length?Math.min(...times):null,toMs:times.length?Math.max(...times):null,
    timedRows:times.length,windowComplete:'unknown' as const};
  return {data:rows.length?JSON.stringify(rows):'',coverage};
}
export type Coverage=ReturnType<typeof projectMarketData>['coverage'];
