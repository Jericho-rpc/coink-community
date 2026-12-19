import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {useMemo,type ReactNode} from 'react';
import type {Element,ElementContent,Root} from 'hast';
import type {ChartState} from '../../shared/chart';
import type {StudyHighlight} from '../../shared/market-study';
import {useText} from '../language';
import './Markdown.css';

function safeLink(value?: string) {
  if (!value) return undefined;
  if (/^#[\w-]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

// A signed measurement has a direction even if the model supplied plain
// Markdown. Require a unit; don't guess sentiment from words, dates or ranges.
const signedReading=/(?<![a-z\d_.,:/+−-])([+−-])[$¥￥]?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?[ \u00a0]*(?:(?:[万亿千百kmb][ \u00a0]*)?(?:美元|美金|元|张|枚|手|笔|BTC|ETH|USD[TC]?)(?:\/(?:秒|s))?|[%％]|基点|bps?)(?![a-z\d])/gi;
const riskLabel=/^(?:风险(?:提示)?|数据缺口|缺口|局限(?:性)?|反证|risks?|limitations?|data gaps?|counterevidence)[:：]/i;
const pairedAmounts=/^(\d[\d,.]*(?:\s*(?:[万亿千百kmb]|美元|USD[TC]?|BTC|ETH)){0,2})(\s*\/\s*)(\d[\d,.]*(?:\s*(?:[万亿千百kmb]|美元|USD[TC]?|BTC|ETH)){0,2})$/i;

// Only a table's own explicit column header defines the order of unsigned
// amounts. A free-form ratio such as 9/10 must not acquire a trading signal.
function buySellCells(table:Element){
  const children=(node:Element|undefined,tag:string)=>node?.children.filter((c):c is Element=>c.type==='element'&&c.tagName===tag)??[];
  const headers=children(children(children(table,'thead')[0],'tr')[0],'th');
  const pairs=new Set<Element>();
  for(const [i,header] of headers.entries()){
    const label=header.children.length===1&&header.children[0].type==='text'?header.children[0].value:'';
    if(!/^(?:(?:主动)?买(?:入)?\s*\/\s*(?:主动)?卖(?:出)?|(?:taker )?buy\s*\/\s*sell)$/i.test(label))continue;
    for(const row of children(children(table,'tbody')[0],'tr')){
      const cell=children(row,'td')[i];if(cell?.children.length===1)pairs.add(cell);
    }
  }
  return pairs;
}

// Decorate plain text nodes only. A phrase crossing Markdown boundaries or
// inside a link/code sample must not move to a different place in the answer.
function accentPhrases(source:string,highlights:StudyHighlight[]=[],citations?:ReadonlySet<string>){
  const ranges=highlights.map(({phrase,tone})=>({start:source.indexOf(phrase),phrase,tone})).sort((a,b)=>a.start-b.start);
  return ()=>(root:Root)=>{
    function paint(node:Element,pairs?:Set<Element>):void{
      if(['pre','code','a','kbd'].includes(node.tagName))return;
      if(node.tagName==='table')pairs=buySellCells(node);
      node.children=node.children.flatMap((child):ElementContent[]=>{
        if(child.type==='element'){paint(child,pairs);return [child];}
        const offset=child.position?.start.offset;
        if(child.type!=='text'||offset==null)return [child];
        const result:ElementContent[]=[];
        const insert=(value:string,tone:StudyHighlight['tone'],amount=false)=>result.push({type:'element',tagName:'span',properties:{className:['sd-ink',`sd-${tone}`,...(amount&&value.length<=20?['sd-amount']:[])]},children:[{type:'text',value}]});
        const plain=(value:string)=>{
          const pair=pairs?.has(node)&&value===child.value&&pairedAmounts.exec(value);
          if(pair){
            insert(pair[1],'up',true);result.push({type:'text',value:pair[2]});insert(pair[3],'down',true);return;
          }
          let last=0;
          const label=child===node.children[0]&&child.value.startsWith(value)&&riskLabel.exec(value);
          if(label){insert(label[0],'risk');last=label[0].length;}
          for(const match of value.matchAll(signedReading)){
            if(!/[1-9]/.test(match[2]+(match[3]??'')))continue;
            if(match.index>last)result.push({type:'text',value:value.slice(last,match.index)});
            insert(match[0],match[1]==='+'?'up':'down',true);
            last=match.index+match[0].length;
          }
          if(last<value.length)result.push({type:'text',value:value.slice(last)});
        };
        let cursor=0;
        for(const {start,phrase,tone} of ranges){
          const i=start-offset;
          if(i<cursor||!child.value.startsWith(phrase,i))continue;
          if(i>cursor)plain(child.value.slice(cursor,i));
          insert(phrase,tone);
          cursor=i+phrase.length;
        }
        if(cursor<child.value.length)plain(child.value.slice(cursor));
        if(!citations)return result;
        return result.flatMap((part):ElementContent[]=>{
          if(part.type!=='text')return [part];
          return part.value.split(/(\[e\d+\])/g).filter(Boolean).map(value=>{
            const id=value.slice(1,-1);
            return value==='['+id+']'&&citations.has(id)?{type:'element',tagName:'a',properties:{href:'#coink-'+id},children:[{type:'text',value}]}:{type:'text',value};
          });
        });
      });
    }
    for(const child of root.children)if(child.type==='element')paint(child);
  };
}

export default function Markdown({ children, chart, sourceLinksOnly=false, highlights,citations,onCitation }: { citations?:ReadonlySet<string>;onCitation?:(id:string)=>void; children: string; chart?: ChartState; sourceLinksOnly?: boolean; highlights?:StudyHighlight[] }) {
  const t=useText();
  const highlightsPlugin=useMemo(()=>sourceLinksOnly?[accentPhrases(children,highlights,citations)]:[],[children,highlights,sourceLinksOnly,citations]);
  // Only fold an exact receipt from the saved drawing. Never abbreviate the
  // user's text, analysis, reasoning or identifiers in copied/exported answers.
  const paragraph=useMemo(()=>{
    if(!chart?.selectionReceipts?.length)return undefined;
    const receipts=new Map(chart.selectionReceipts.filter(r=>r.selectedIds.length).map(r=>['选择结构：'+r.selectedIds.join('、')+'。',r.selectedIds]));
    return function DrawingParagraph({children}: {children?:ReactNode}) {
      const ids=typeof children==='string'&&receipts.get(children);
      if(!ids)return <p>{children}</p>;
      return <details className="drawing-receipt"><summary>{t('结构编号','Structure IDs')} · {ids.length}</summary>
        {ids.map(id=><div key={id}><span>{chart.objects.find(o=>o.structureId===id)?.label}</span><code>{id}</code></div>)}
      </details>;
    };
  },[chart,t]);
  return <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={highlightsPlugin} skipHtml components={{
    ...(paragraph?{p:paragraph}:{}),
    strong: ({ children }) => <strong className={sourceLinksOnly&&typeof children==='string'&&children.length<=18?'sd-label':undefined}>{children}</strong>,
    a: ({ href, children }) => {
      const id=href?.startsWith('#coink-')?href.slice(7):undefined;
      if(id&&citations?.has(id)&&onCitation)return <button type="button" className="agent-citation" onClick={()=>onCitation(id)}>[{[...citations].indexOf(id)+1}]</button>;
      const target = sourceLinksOnly?undefined:safeLink(href);
      return target ? <a href={target} target={target.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">{children}</a> : <span>{children}</span>;
    },
    // Model output must not silently load remote tracking images.
    img: ({ src, alt }) => {
      const target = !sourceLinksOnly&&typeof src === 'string' ? safeLink(src) : undefined;
      return target ? <a href={target} target="_blank" rel="noopener noreferrer">{alt || '查看图片'}</a> : <span>{alt || '图片地址不可用'}</span>;
    },
    table: ({ children }) => <div className="markdown-table" role="region" aria-label={t('分析表格','Analysis table')} tabIndex={0}><table>{children}</table></div>,
  }}>{children}</ReactMarkdown>;
}
