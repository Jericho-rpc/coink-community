import test from 'node:test';
import assert from 'node:assert/strict';
import { chartFields, describe, formatValue, fullCsv, label, pointer, readResult, tableCsv } from '../result-reader.ts';

const zh = (text: string) => text;
const en = (_: string, text: string) => text;

test('radar separates market records and metadata without mutating the receipt', () => {
  const response = { data: { asOf: 1700000000, universeSize: 30, items: [
    { market: { symbol: 'A' }, bias: 'bullish', directionScore: 4, factorDirections: { a: 'neutral' } },
    { market: { symbol: 'B' }, bias: 'bearish' },
    { market: { symbol: 'C' }, bias: 'neutral' },
    { market: { symbol: 'D' }, bias: 'unknown' },
  ] } };
  const original = structuredClone(response);
  const result = readResult(response, 'v17-0');
  assert.deepEqual(result.rows, response.data.items);
  assert.equal(result.keys.includes('items'), false);
  assert.deepEqual(result.metadata, [['asOf',1700000000],['universeSize',30]]);
  assert.match(describe(result, zh), /偏多 1，偏空 1，中性 1，其他或未标明 1/);
  assert.equal(readResult(response).radar, true);
  assert.deepEqual(response, original);
});

test('preserve unrecognized fields, precision, units and explicit times', () => {
  const result = readResult({ result: { list: [{ price:'0.00001000', unit:'EUR', newKey:'raw' }] } });
  assert.equal(result.rows[0].unit, 'EUR');
  assert.equal(formatValue('price',result.rows[0].price,en), '0.00001000');
  assert.equal(formatValue('rankBy','OI',zh), '持仓量 (OI)');
  assert.deepEqual(readResult({columns:['time','price'], rows:[[1,2]]}).rows, [{time:1,price:2}]);
  assert.deepEqual(readResult([[1,2]]).rows,[{'#1':1,'#2':2}]);
  assert.equal(label('newKey', zh), 'newKey');
  assert.equal(label('open_interest', zh), '持仓量');
  assert.equal(formatValue('asOf', 1700000000, zh), '2023-11-14 22:13:20 UTC');
  assert.equal(formatValue('id', 1700000000000, zh), '1700000000000');
  assert.equal(formatValue('fundingRate', 0.00013, zh), '0.00013');
  assert.equal(formatValue('bias', 'unclassified', zh), 'unclassified');
  assert.equal(formatValue('factorDirections','bearish',zh), '偏空');
});

test('empty, primitive and partial results cannot imply full sample counts', () => {
  assert.equal(readResult({ data:{ items:[] } }).total, 0);
  assert.deepEqual(readResult('provider message').rows, [{value:'provider message'}]);
  const result = readResult({ items: Array.from({ length:251 }, (_,i) => ({bias:i===250?'bearish':'neutral'})) },'v17-0');
  assert.match(describe(result, zh), /共 251 条记录：偏多 0，偏空 1，中性 250/);
});

test('promote only a unique provider record list, not annotations or arbitrary groups', () => {
  const candles = [{ close: 10 }, { close: 12 }];
  const response = { data: { candles, page_size: 2, metadata: [{ id: 1 }] } };
  assert.deepEqual(readResult(response).rows, candles);
  assert.deepEqual(readResult({ positions: candles }).rows, candles);
  const single = { symbol: 'TEST', price: 1, tags: [{ name: 'example' }], metadata: [{ name: 'field' }] };
  assert.deepEqual(readResult(single).rows, [single]);
  for (const value of [{ positions: [] }, { candles, positions: candles }, { items: candles, rows: [] }]) {
    const result = readResult(value);
    assert.deepEqual(result.rows, [value]);
    assert.match(describe(result, en), /Grouped data/);
  }
});

test('radar change history distinguishes prior and subsequent directions without guessing', () => {
  const record = { from_bias: 'BEARISH', to_bias: 'neutral', event_time: 1700000000 };
  const history = readResult({ changes: [record] }, 'v17-2');
  assert.doesNotMatch(describe(history, zh), /首条|→/);
  assert.equal(formatValue('from_bias', record.from_bias, zh), '偏空');
  assert.equal(formatValue('to_bias', record.to_bias, zh), '中性');
  assert.doesNotMatch(describe(readResult([record]), zh), /→/);
  assert.doesNotMatch(describe(readResult([{from:1, to:2}], 'v17-2'), zh), /→/);
  assert.equal(label('long_liquidation', zh), '多头强平');
  assert.equal(label('page_size', en), 'Page size');
  assert.equal(formatValue('event_time', record.event_time, en), '2023-11-14 22:13:20 UTC');
  assert.equal(formatValue('position_side', 'short', zh), '空头');
});

test('unbounded receipts preserve late columns, all groups and metadata paths', () => {
  const attrs = Object.fromEntries(Array.from({length: 25}, (_,i) => ['k'+i, i]));
  const items = Array.from({length: 502}, (_,i) => i === 501 ? {...attrs, late:'99999999999999.9000'} : attrs);
  const value = {...attrs, data: {k24:'inner',items}};
  const result = readResult(value);
  assert.equal(result.columns, 26);
  assert.equal(result.metadata.length, 26);
  assert.deepEqual(result.metadataPaths.at(-1), ['data','k24']);
  assert.deepEqual(result.fieldPath(501,'late'), ['data','items','501','late']);
  assert.equal(result.rows[501].late, '99999999999999.9000');
  const csv = tableCsv(result);
  assert.equal(csv.split('\r\n').length, 503);
  assert.match(csv, /"99999999999999.9000"$/);
  const all = fullCsv(value);
  assert.match(all, /"\/data\/items\/501\/late",string,"99999999999999.9000"/);
  assert.match(all, /"\/data\/k24",string,"inner"/);
});

test('each field uses exact provider path through matrices, heterogeneous arrays and group navigation', () => {
  const base = ['positions','2'];
  const data = readResult({columns:['qty','id'], rows:[[0,false],[],{qty:null},'']}, undefined, base);
  assert.deepEqual(data.fieldPath(0,'qty'), [...base,'rows','0','0']);
  assert.deepEqual(data.fieldPath(2,'qty'), [...base,'rows','2','qty']);
  assert.deepEqual(data.fieldPath(3,'value'), [...base,'rows','3']);
  assert.deepEqual(data.rows, [{qty:0,id:false},{},{qty:null},{value:''}]);
  assert.equal(pointer(['a/b','~','']), '/a~1b/~0/');
  assert.deepEqual(chartFields(data), []);
  assert.deepEqual(chartFields(readResult([{v:'0.00000',x:'00:00'}, {v:'-1.00e-9',x:'20:00'}])), ['v']);
});

test('CSV distinguishes null, empty containers, raw strings and escaped cells without dropping sibling arrays', () => {
  const value = {trades:[{qty:null},{qty:''}], info:{empty:[], flags:[true,false], unknown:{}},
    'a/b': '"A"\nB', '=test': ' +FORMULA()'};
  const csv = fullCsv(value);
  assert.ok(csv.includes('"/trades/0/qty",null,"null"'));
  assert.ok(csv.includes('"/trades/1/qty",string,""'));
  assert.ok(csv.includes('"/info/empty",array,'));
  assert.ok(csv.includes('"/info/unknown",object,'));
  assert.ok(csv.includes('"/info/flags/1",boolean,"false"'));
  assert.ok(csv.includes('"/a~1b",string,"""A""\nB"'));
  assert.ok(tableCsv(readResult([value])).includes('"\'=test"'));
  assert.ok(csv.includes('"\' +FORMULA()"'));
});
