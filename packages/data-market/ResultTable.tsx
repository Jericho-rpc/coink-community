import { useId, useMemo, useState } from 'react';
import { useLanguage, useText } from '@coink/ui/language';
import { describeField, type loadRule } from './interpretation/registry';
import { formatValue, isRow, pointer, type ReadResult } from './result-reader';

type Rule = Awaited<ReturnType<typeof loadRule>>;
type Field = {path: string[]; value: unknown; name: string; rule: Rule};
export type Navigate = (path: string[], value: unknown) => void;

type Paging = {page: number; chunk: number};
type PageProps = {at: Paging; change: (paging: Paging) => void};
const rowSize = 50, colSize = 16;

type ColumnDisclosure = {panel: string; active: boolean; toggle: () => void};
function Definition({rule, path, value, name, column}: Field & {column?: ColumnDisclosure}) {
  const t = useText();
  const info = describeField(rule, path, value, useLanguage());
  const key = name || '""';
  const title = <>{info.label || key}{info.unit && ' · ' + info.unit}</>;
  if (column) return <details className="result-definition" open={column.active}>
    <summary aria-controls={column.panel} aria-expanded={column.active} title={key}
      onClick={e => {e.preventDefault(); column.toggle();}}>
      {title}{!info.verified && <sup aria-label={t('含义未核实','Unverified')}> ?</sup>}
    </summary>
    {info.label !== key && <span hidden>{key}</span>}
  </details>;
  return <details className="result-definition">
    <summary title={key}>{title}</summary>
    {info.label !== key && <code>{key}</code>}
    {!info.verified && <small>{t('含义未核实', 'Unverified')}</small>}
    <div>{info.description || t('暂无字段说明，保留供应商原名。', 'No verified definition. The provider name is retained.')}</div>
    <code>{pointer(path)}</code>
  </details>;
}

function ColumnNote({rule, path, value, name}: Field) {
  const t = useText();
  const info = describeField(rule, path, value, useLanguage());
  return <div className="result-note">
    <strong>{info.label || name}</strong>
    {info.label !== name && <code>{name}</code>}
    <code>{pointer(path)}</code>
    {!info.verified && <small>{t('含义未核实', 'Unverified')}</small>}
    <span>{info.description}</span>
  </div>;
}

function Cell({rule, path, value, name, open}: Field & {open: Navigate}) {
  const t = useText(), lang = useLanguage();
  if (isRow(value) || Array.isArray(value)) {
    const array = Array.isArray(value);
    const size = array ? value.length : Object.keys(value).length;
    const summary = array ? size + t(' 项', ' items') : size + t(' 个字段', ' fields');
    if (!size) return <span>{summary} · {array ? '[]' : '{}'}</span>;
    const symbol = !array && typeof value.symbol === 'string' ? value.symbol : '';
    return <button type="button" className="result-group" onClick={() => open(path,value)}>
      {symbol && <span title={symbol}>{symbol}</span>}{symbol && ' · '}{summary} →
    </button>;
  }
  if (value === null) return <small>{t('空值', 'Null')} · null</small>;
  if (value === undefined) return <small>{t('未返回', 'Not supplied')}</small>;
  if (value === '') return <small>{t('空字符串', 'Empty string')} · ""</small>;
  const raw = String(value);
  const info = describeField(rule, path, value, lang);
  const field = path.at(-2) === 'factorDirections' || path.at(-2) === 'factor_directions' ? 'factorDirections' : name;
  // Time conversion belongs to the endpoint rule: a digit count is not a unit.
  const direction = /^(?:side|position_?side|factorDirections)$|(?:bias|direction)$/i.test(field);
  const translated = info.verified && (direction || /^rank_?by$/i.test(field) || typeof value === 'boolean');
  const display = info.display ?? (translated ? formatValue(field,value,t) : raw);
  const text = <span className="result-text" data-bias={direction && info.verified ? raw.toLowerCase() : undefined}>
    {display}{info.unit && ' ' + info.unit}
    {display !== raw && <code>{raw}</code>}</span>;
  return raw.length > 240 || raw.includes('\n')
    ? <details className="result-long"><summary>{t('展开全文', 'Read full text')} · {raw.length}</summary>{text}</details>
    : text;
}

type GroupProps = {result: ReadResult; rule: Rule; open: Navigate};
export function Metadata({result, rule, open}: GroupProps) {
  return <div className="result-meta">
    {result.groups.map(({path,value}) => <Definition key={pointer(path)} rule={rule} path={path} name={path.at(-1)!} value={value}/>)}
    {result.metadata.map(([name, value], i) => {
      const path = result.metadataPaths[i];
      const field = {name, path, value, rule};
      return <div key={pointer(path)}>
        <Definition {...field}/>
        <Cell {...field} open={open}/>
      </div>;
    })}
  </div>;
}

function Pager({start, size, count, select, title}: {
  start: number; size: number; count: number; select: (n: number) => void; title: string;
}) {
  const t = useText();
  if (count <= size) return null;
  const end = Math.ceil(count / size) - 1;
  return <div className="dm-inline" role="group" aria-label={title}>
    <span>{title} · {start * size + 1}–{Math.min(count, (start + 1) * size)} / {count}</span>
    <button type="button" disabled={!start} onClick={() => select(0)}>{t('首页','First')}</button>
    <button type="button" disabled={!start} onClick={() => select(start - 1)}>{t('上一页','Previous')}</button>
    <button type="button" disabled={start === end} onClick={() => select(start + 1)}>{t('下一页','Next')}</button>
    <button type="button" disabled={start === end} onClick={() => select(end)}>{t('末页','Last')}</button>
  </div>;
}

export function ResultTable({result, rule, open, at, change}: GroupProps & PageProps) {
  const t = useText();
  const panel = useId();
  const [column, show] = useState<string>();
  const {rows, keys, fieldPath, data} = result;
  const {page, chunk} = at;
  const offset = page * rowSize;
  const visible = rows.slice(offset, offset + rowSize);
  const columns = keys.slice(chunk * colSize, (chunk + 1) * colSize);
  const array = Array.isArray(data);
  const title = t('本地行', 'Local rows');
  const headers = useMemo(() => columns.map(name => {
    const local = visible.findIndex(row => Object.hasOwn(row, name));
    const i = local < 0 ? rows.findIndex(row => Object.hasOwn(row, name)) : offset + local;
    // The header describes the whole column. Only individual cells point to a row.
    const path = fieldPath(i,name);
    if (array) path[result.path.length] = '*';
    return {name, value:rows[i][name], path, rule};
  }), [result, page, chunk, rule]);
  const visibleNote = headers.find(field => field.name === column);
  if (!array && !isRow(data)) {
    return <div className="result-text">{data == null || data === ''
      ? <Cell rule={rule} name="value" path={result.path} value={data} open={open}/>
      : String(data)}</div>;
  }
  if (!rows.length) return <code>[]</code>;
  return <>
    <Pager title={t('本地字段','Local fields')} start={chunk} count={keys.length} size={colSize}
      select={n => { show(undefined); change({...at, chunk:n}); }}/>
    {!array ? <div className="result-list">
      {!headers.length && <code>{'{}'}</code>}
      {headers.map(field => <div key={field.name}>
        <Definition {...field}/><Cell {...field} open={open}/>
      </div>)}
    </div> : <>
      <Pager title={title} start={page} count={rows.length} size={rowSize} select={n => change({...at, page:n})}/>
      <div id={panel} role="status">{visibleNote && <ColumnNote {...visibleNote}/>}</div>
      <div className="result-scroll" key={page + ':' + chunk} tabIndex={0} role="region" aria-label={t('数据表格','Results table')}>
        <table>
          <thead><tr><th scope="col">#</th>{headers.map(field => <th scope="col" key={field.name}>
            <Definition {...field} column={{panel, active:column === field.name,
              toggle:() => show(column === field.name ? undefined : field.name)}}/>
          </th>)}</tr></thead>
          <tbody>{visible.map((row, i) => {
            const index = offset + i;
            const empty = !Object.keys(row).length;
            return <tr key={index}>
              <td>{index + 1}{empty && (Array.isArray(data[index]) ? ' · []' : ' · {}')}</td>
              {columns.map(name => <td key={name}>
                {Object.hasOwn(row,name)
                  ? <Cell rule={rule} path={fieldPath(index,name)} name={name} value={row[name]} open={open}/>
                  : <small>{t('未返回', 'Not supplied')}</small>}
              </td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
    </>}
  </>;
}
