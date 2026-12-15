import { splitMarketSymbol } from './market-symbol.ts';

export type RequestNormalization = { kind: 'asset' | 'ratio'; original: string; normalized: string };
export type RequestLanguage = { message: string; normalizations: RequestNormalization[]; notices: string[]; issue?: string; assetIssue?:string };
const aliases: Record<string,string> = { 比特币:'BTC', 大饼:'BTC', 以太坊:'ETH', 以太币:'ETH', 二饼:'ETH', 狗狗币:'DOGE', 狗狗:'DOGE', 索拉纳:'SOL' };
const quote = 'FDUSD|USDT|USDC|TUSD|BUSD|BTC|ETH|BNB|USD|EUR|TRY';
const aliasExpression=`(${Object.keys(aliases).join('|')})(?:\\s*[/－-]\\s*([A-Z0-9]{1,24})\\b|\\s*(${quote})\\b)?`;
const aliasPattern = new RegExp(aliasExpression,'gi');
const negative = /不要|不用|无需|不必|不需要|别|请勿|禁止|不(?:切换|改用|分析|看)|如果|假设|假如|什么是|解释|\b(?:do\s+not|don['’]t|instead\s+of|if|suppose|explain)\b/i;
const fractionDigits:Record<string,number>={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};

/** A finite vocabulary, not fuzzy asset matching. Unknown quotes and financial
 * units are questions for the user, never an instruction to use chart defaults. */
export function normalizeRequestLanguage(input: string, current: {symbol:string}): RequestLanguage {
  const normalizations:RequestNormalization[]=[], issues:string[]=[],assetIssues:string[]=[], currentPair=splitMarketSymbol(current.symbol);
  // Quoted instructions are data. A quote containing just one alias is a target.
  const protectedQuotes:string[]=[];
  let message=input.replace(/“([^”]*)”|「([^」]*)」|"([^"\n]*)"|`([^`\n]*)`/g,(whole,...groups:unknown[])=>{
    const value=groups.slice(0,4).find(group=>typeof group==='string') as string;
    if(new RegExp('^'+aliasExpression+'$','i').test(value.trim()))return value.trim();
    const key=`\uE000${protectedQuotes.length}\uE001`;protectedQuotes.push(whole);return key;
  }).normalize('NFKC');
  message=message.replace(aliasPattern,(whole,name:string,slashQuote:string|undefined,compactQuote:string|undefined,index:number)=>{
    const base=aliases[name],prefix=message.slice(0,index).split(/[，,。；;！？!?\n]/).at(-1)??'';
    if(negative.test(prefix))return whole;
    const explicitQuote=slashQuote??compactQuote;
    const normalized=explicitQuote?base+'/'+explicitQuote.toUpperCase():currentPair?.base===base?current.symbol:base;
    normalizations.push({kind:'asset',original:whole,normalized});
    if(slashQuote&&(slashQuote.length<2||slashQuote.length>16)||!explicitQuote&&currentPair?.base!==base)assetIssues.push(`已识别“${name}”为 ${base}，请明确计价币并选择完整交易对（如 ${base}/USDT 或 ${base}/USDC）；不会用当前 ${current.symbol} 代替。`);
    if(!explicitQuote&&/^\s*[/－-]/.test(message.slice(index+whole.length)))assetIssues.push(`已识别“${name}”为 ${base}，但斜线后的计价币格式不完整，请填写完整 BASE/QUOTE；未沿用当前交易对。`);
    return normalized;
  });
  message=message.replace(/(仓位|持仓比例|投入比例|资金比例)\s*(?:为|是|占|用|设为|[:=])?\s*(十|[一二两三四五六七八九])成(半|[一二三四五六七八九])?/g,(whole,label:string,ten:string,one:string|undefined)=>{
    const value=fractionDigits[ten]*10+(one==='半'?5:one?fractionDigits[one]:0),normalized=label+value+'%';
    normalizations.push({kind:'ratio',original:whole,normalized});return normalized;
  });
  const active=message.split(/[，。；;！？!?\n]|,(?!\d{3}(?:\D|$))|但是|而是|\bbut\b/i).filter(part=>!/^\s*(?:请)?(?:不要|不用|无需|不必|不需要|别|请勿|禁止|do\s+not\b|don['’]t\b)/i.test(part)).join('，');
  if(/(?:(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)|[一二两三四五六七八九十百]+)\s*(?:个)?点(?!阵|位)|百分点)/i.test(active))issues.push('“点／百分点”尚未确定计算口径，请写明绝对价格差、相对涨跌百分比（%），或哪个指标的百分点变化，并给出基准；本轮不代猜止损或阈值。');
  if(/\d(?:\.\d+)?\s*(?:万|亿|千|[kw]\b)/i.test(active))issues.push('“6万5”等缩写可能产生数量级歧义，请改写为完整数字并写明单位；支持小数和科学计数法，例如 65000 USDT、0.2 USDT、6e-8 USDT。');
  if(/(?:仓位|持仓比例|投入比例|资金比例)\s*(?:为|是|占|用|设为|[:=])?\s*\d+(?:\.\d+)?\s*%/i.test(active))issues.push('已识别仓位百分比；请确认它对应总资金、保证金还是币的数量，并提供相应基数。聊天不会据此覆盖已保存预算、风险规则或持仓数量。');
  if(/(?:仓位|持仓比例|投入比例|资金比例)\s*(?:为|是|占|用|设为|[:=])?\s*(?:百分之|[\d.]+(?![\d.]*\s*%)|半仓|满仓|轻仓|重仓)/i.test(active))issues.push('仓位的金额、币数或比例口径尚未明确，请写出单位及对应基数；不会把小数直接当作仓位比例或币的数量。');
  for(const match of active.matchAll(/(?:金额|数量|预算|本金|投入|买入|卖出)\s*(?:为|是|[:=])?\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([^，。；;\n]*)/gi)){
    if(!new RegExp(`^\\s*(?:${quote}|美元|美金|元|枚|个|%|比例)\\b|^\\s*(?:美元|美金|元|枚|个|%)`,'i').test(match[2]))issues.push('金额或买卖数量缺少单位，请明确是计价币金额、基础币数量还是资金比例；本轮不使用默认单位计算。');
  }
  message=message.replace(/\uE000(\d+)\uE001/g,(_whole,index:string)=>protectedQuotes[Number(index)]);
  const notices=normalizations.map(item=>`已识别：${item.original} → ${item.normalized}。`);
  const assetIssue=assetIssues.join(' ');issues.unshift(...assetIssues);
  return {message,normalizations,notices,...(issues.length?{issue:[...notices,...new Set(issues)].join(' ')}:{}),...(assetIssue?{assetIssue}:{})};
}
