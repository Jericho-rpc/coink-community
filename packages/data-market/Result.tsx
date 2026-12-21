import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLanguage, useText } from '@coink/ui/language';
import { savePurchase } from './SavedPurchases';
import { chartFields, describe, fullCsv, label, pointer, readResult, tableCsv, type ReadResult } from './result-reader';
import { Metadata, ResultTable } from './ResultTable';
import { inspectReport } from './interpretation/completeness';
import { parsePayload } from './interpretation/parser';
import { loadRule } from './interpretation/registry';
import './results.css';

const Markdown = lazy(async () => {
  const [{default: Render}, {default: gfm}] = await Promise.all([import('react-markdown'), import('remark-gfm')]);
  return {default: ({text}: {text: string}) => <Render skipHtml remarkPlugins={[gfm]} components={{
    a: ({children}) => <span>{children}</span>, img: ({alt}) => <span>{alt}</span>,
  }}>{text}</Render>};
});

// Malformed provider text or an offline Markdown chunk must not hide the receipt.
class ReadableText extends Component<{text: string}> {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  render(): ReactNode {
    const fallback = <pre>{this.props.text}</pre>;
    return this.state.failed ? fallback : <Suspense fallback={fallback}><Markdown text={this.props.text}/></Suspense>;
  }
}

type Receipt = {
  row: { id: string; title: string; source: string };
  state: { submitted?: Record<string, string> };
  result: { id: string };
};

type ResultProps = {
  value: unknown;
  original?: {text: string; format: 'json'|'text'|'csv'|'markdown'};
  save: boolean;
  entry?: Receipt;
  route?: string;
  insight?: (result: ReadResult, t: ReturnType<typeof useText>) => string;
};

function Chart({result, fields}: {result: ReadResult; fields: string[]}) {
  const t = useText();
  const [selected, select] = useState(fields[0]);
  const field = fields.includes(selected) ? selected : fields[0];
  const series = result.rows.map(row => Number(row[field]));
  const lo = series.reduce((a,b) => Math.min(a,b));
  const hi = series.reduce((a,b) => Math.max(a,b));
  return <>
    <p>{t('曲线按返回顺序近似绘制，跨市场排名不代表时间走势。精确数值见表格。',
      'Approximate plot in response order. Rankings are not time series. See the table for exact values.')}</p>
    <select aria-label={t('曲线字段','Chart field')} value={field} onChange={e => select(e.target.value)}>
      {fields.map(k => <option key={k} value={k}>{label(k,t)} · {k}</option>)}
    </select> {lo} – {hi}
    <svg viewBox="0 0 600 180" role="img" aria-label={field}>
      <polyline stroke="currentColor" fill="none" points={series.map((v,i) =>
        ((i * 596) / (series.length - 1) + 2) + ',' + (175 - (v-lo) / (hi-lo || 1) * 170)).join(' ')}/>
    </svg>
  </>;
}

type Frame = {path: string[]; value: unknown; page: number; chunk: number};
type Rule = Awaited<ReturnType<typeof loadRule>>;

function AuditDetails({audit}: {audit: ReturnType<typeof inspectReport>}) {
  const t = useText();
  const {completeness: counts, coverage} = audit;
  const lists = [
    [t('含义未核实', 'Unverified meanings'),coverage.unknown],
    [t('未返回的必填字段', 'Missing required fields'),coverage.absent],
    [t('类型或枚举有变化', 'Changed types or values'),coverage.changed],
  ] as const;
  return <>
    {!counts.accessible && <strong role="alert">{t('部分内容无法在数据视图中核对，请检查原文。',
      'Some values could not be checked in the data view. Review the original response.')}</strong>}
    <details className="market-sample">
      <summary>{t('本次数据与字段解释核对', 'Response and field checks')}</summary>
      <div>{t('数据视图：', 'Data view: ')}{counts.accessible ? t('本次解析内容均可查看', 'All parsed content is accessible')
        : t('需检查原文', 'Check original')}
        {' · '}{counts.fields} {t('个对象字段','object fields')} · {counts.elements} {t('个数组元素','array elements')}
        {' · '}{counts.leaves} {t('个末级值','leaf values')}</div>
      <div>{t('解释覆盖：已核实路径 ', 'Definitions: verified paths ')}{coverage.defined}</div>
      {lists.map(([title,paths]) => <div key={title}>
        {title} · {paths.length}
        {paths.length > 0 && <pre>{paths.join('\n')}</pre>}
      </div>)}
      <small>{t('路径中的 * 代表归并后的数字下标。仅核对本次响应，不代表供应商已返回全部历史数据。',
        'An asterisk groups numeric indices. This checks the current response only, not full provider history.')}</small>
    </details>
  </>;
}

export function Result({value, original, save, entry, route}: ResultProps) {
  const t = useText(), lang = useLanguage();
  const id = entry?.row.id ?? route;
  const [mode, setMode] = useState(0);
  const [status, setStatus] = useState('');
  const [loaded, setLoaded] = useState<{id?: string; lang: string; rule: Rule}>();
  useEffect(() => {
    let current = true;
    loadRule(id,lang).catch(() => undefined).then((rule: Rule) => {
      if (current) setLoaded({id,lang,rule});
    });
    return () => { current = false; };
  }, [id,lang]);
  const ready = loaded && loaded.id === id && loaded.lang === lang;
  const rule = ready ? loaded.rule : undefined;
  const source = useMemo(() => {
    try { return {value:parsePayload(value,original), failed:false}; }
    catch { return {value:original?.text ?? value, failed:true}; }
  },[value,original?.text,original?.format]);
  const audit = useMemo(() => {
    if (source.failed) return null;
    try { return inspectReport(source.value,rule); }
    catch { return null; }
  }, [source,rule]);
  const initial = useMemo<Frame[]>(() => [{path: [], value:source.value, page:0, chunk:0}], [source,id]);
  const [view, setView] = useState({initial, frames:initial});
  const frames = view.initial === initial ? view.frames : initial;
  const active = frames.at(-1)!;
  const result = useMemo(() => readResult(active.value,id,active.path), [active.value, active.path, id]);
  const fields = useMemo(() => chartFields(result), [result]);
  const target = useRef<HTMLDivElement>(null);
  function navigate(next: Frame[]) {
    setView({initial,frames:next});
    setMode(0);
    target.current?.focus({preventScroll:true});
    target.current?.scrollIntoView({block:'nearest'});
  }
  const open = (path: string[], child: unknown) => navigate([...frames,{path,value:child,page:0,chunk:0}]);
  const raw = () => original?.text ?? (typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? '');
  const format = original?.format ?? (typeof value === 'string' ? 'text' : 'json');
  const markdown = format === 'markdown';
  const download = (name: string, content: () => string, csv = false) => {
    try {
      const a = document.createElement('a');
      const blob = new Blob([csv ? '\uFEFF' : '', content()], {type:'text/plain;charset=utf-8'});
      a.download = name;
      const url = URL.createObjectURL(blob);
      a.href = url;
      setTimeout(() => URL.revokeObjectURL(url),60000);
      a.click();
    } catch { setStatus(t('导出失败，请重试。','Export failed. Try again.')); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(raw()); setStatus(t('已复制','Copied')); }
    catch { setStatus(t('复制失败','Copy failed')); }
  };
  function store() {
    if (!entry || !save) return;
    try {
      const payload = {value,original,route:entry.row.id,title:entry.row.title,params:entry.state.submitted};
      savePurchase(entry.result.id,payload);
      setStatus(t('已保存 24 小时', 'Saved for 24 hours'));
    } catch {
      setStatus(t('本机保存失败，请下载原文或清理本机副本。','Save failed. Download the original or remove saved copies.'));
    }
  }
  const description = rule?.description.startsWith(rule.title + '：') || rule?.description.startsWith(rule.title + ':')
    ? rule.description.slice(rule.title.length + 1).trimStart() : rule?.description;
  return <div className="dm-result">
    <div className="result-summary">
      {!entry && rule?.title && <strong>{rule.title}</strong>}
      {description && <div className="result-text">{description}</div>}
      <small>{t('字段解释：','Field definitions: ')}{!ready ? t('加载中…','Loading…') : rule?.status || t('暂无专用说明','No specific definitions')}
        {rule?.url && /^https:\/\//i.test(rule.url) && <> · <a href={rule.url} target="_blank" rel="noreferrer">{t('供应商文档','Provider docs')}</a></>}
        {rule?.evidence?.refs.map((href,i)=>href.startsWith('https://') && <span key={href}> · <a href={href} target="_blank" rel="noreferrer">{t('参考资料','Reference')} {i+1}</a></span>)}
        {' · '}{t('点击字段名查看说明。含义未核实的字段或枚举保留原值。',
          'Select a field for details. Unrecognized fields and values retain the original data.')}</small>
      <small>{t('数据范围：仅本次返回。翻页和展开都在本机完成。向供应商另查后续页可能需付费或消耗配额。',
        'Scope: this response only. Paging and expanding are local. Requesting additional pages from the provider may cost money or quota.')}</small>
      {source.failed && <strong>{t('格式无法解析，已保留原始内容。','Unsupported format. Original content retained.')}</strong>}
      {!source.failed && ready && (audit ? <AuditDetails audit={audit}/> :
        <strong role="alert">{t('本次核对未完成，请检查原文。','Checks unavailable. Review the original response.')}</strong>)}
    </div>
    <div className="dm-inline">
      {[markdown ? 'Markdown' : t('数据','Data'), t('原文','Original') + ' · ' + format.toUpperCase(), t('曲线','Chart')].map((name,i) =>
        <button type="button" key={i} disabled={i === 2 && !fields.length} aria-pressed={mode === i} onClick={() => setMode(i)}>{name}</button>)}
      {save && <>
        <button type="button" onClick={copy}>{t('复制原文','Copy original')}</button>
        {entry && <button type="button" onClick={store}>{t('保存到本机','Save locally')}</button>}
        <button type="button" onClick={() => download('coink.' + ({json:'json',text:'txt',csv:'csv',markdown:'md'})[format], raw)}>
          {t('下载原文','Download original')}</button>
        <button type="button" onClick={() => download('coink-fields.csv',() => fullCsv(source.value),true)}>
          {t('全部字段 CSV','All fields CSV')}</button>
        {!!result.keys.length && Array.isArray(result.data) &&
          <button type="button" onClick={() => download('coink-table.csv',() => tableCsv(result),true)}>
            {t('本组全表 CSV','Entire group CSV')}</button>}
      </>}
      <span role="status">{status}</span>
    </div>
    {mode === 1 ? <pre>{raw()}</pre> : markdown ? <div className="result-markdown">
      <ReadableText text={raw()}/>
    </div> : <div tabIndex={-1} ref={target}>
      <div className="result-summary">
        {frames.length > 1 && <div className="dm-inline">
          <button type="button" onClick={() => navigate(initial)}>{t('全部数据','All data')}</button>
          <button type="button" onClick={() => navigate(frames.slice(0,-1))}>{t('返回上一级','Back')}</button>
        </div>}
        {result.path.length > 0 && <code>{pointer(result.path)}</code>}
        <strong>{describe(result,t)}</strong>
        {result.radar && !result.ambiguous && result.rows.length > 0 && <small>{t(
          '方向分数是供应商的指标，不代表涨跌概率。持仓量排名按未平仓合约规模计算。',
          'Direction scores are provider indicators, not probabilities. OI rank compares outstanding contracts.')}</small>}
        <Metadata result={result} rule={rule} open={open}/>
      </div>
      {mode === 2 && fields.length ? <Chart key={pointer(result.path)} result={result} fields={fields}/> :
        <ResultTable key={pointer(result.path)} result={result} rule={rule} open={open} at={active}
          change={paging => setView({initial,frames:[...frames.slice(0,-1), {...active,...paging}]})}/>}
    </div>}
  </div>;
}
