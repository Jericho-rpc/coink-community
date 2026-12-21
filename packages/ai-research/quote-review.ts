type Source = {tool:string; payload?:unknown};
type Difference = {id:string; price:number; original:string; index:number; expected:string};

// Only certify a literal last price with a directly linked, same-market quote.
// Other interpretation, forecasts and prose are not validated by this check.
export function reviewQuotes(answer:string, market:string, lookup:(id:string)=>Source|undefined) {
  const issues = new Set<string>();
  const differences:Difference[] = [];
  let matched = false;
  for(const [,id] of answer.matchAll(/\[(e\d+)\]/gi)) {
    if(!lookup(id)) issues.add('未知引用 / Unknown citation: '+id);
  }
  const prices = /(?:现价|最新成交价|当前价格|当前价|最新价|last price|current price|spot price)[\s*`]*(?:为|是|is|[：:])?[\s*`]*(?:约为?|about|around)?[\s*`]*(\$)?(\d[\d,]*(?:\.\d+)?)[\s*`]*([a-z]{2,10}|美元|美金|%|％)?[\s*`]*(?:\[(e\d+)\])?/gi;
  for(const m of answer.matchAll(prices)) {
    const [,prefix,value,unit,id] = m;
    const ev = id ? lookup(id) : undefined;
    const quote = ev?.payload as {price?:number;unit?:string;market?:string}|undefined;
    const currency = unit==='美元'||unit==='美金'?'USD':unit?.toUpperCase()??(prefix?'USD':undefined);
    if(ev?.tool!=='get_quote'||quote?.market!==market||!currency||quote.unit!==currency||
       typeof quote.price!=='number'||!Number.isFinite(quote.price)||
       !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value)) {
      issues.add('现价缺少本轮同市场、同单位的报价依据 / Missing matching price source'+(id?' ['+id+']':''));
      continue;
    }
    const scale = 10**(value.split('.')[1]?.length??0);
    if(Math.abs(Number(value.replaceAll(',',''))-quote.price)*scale>0.500001) {
      const expected=quote.price+' '+quote.unit;
      issues.add('报价差异 / Quote mismatch ['+id+']: '+expected);
      differences.push({id,expected,original:value,index:m.index!+m[0].indexOf(value),price:quote.price});
    } else matched = true;
  }
  return {issues:[...issues],differences,matched};
}
