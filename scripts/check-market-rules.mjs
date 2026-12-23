import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const parse = name => JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
const base = '../packages/data-market/interpretation/';
const manifest = parse(base+'manifest.json');
const catalog = parse('../shared/finance17.json');
const sources = {SoSoValue:'sosovalue',Vergex:'vergex',NOFXOS:'nofxos',CoinAnk:'coinank',CryptoQuant:'cryptoquant',SiftingIO:'sifting','x402 Financial Data':'financial-data'};
assert.equal(new Set(catalog.map(r=>r.id)).size,catalog.length);
assert.equal(Object.keys(manifest).length,catalog.length);
const records=new Map();
for (const source of Object.values(sources)) {
  for (const [id,doc] of Object.entries(parse(base+'providers/'+source+'.json'))) {
    assert(!records.has(id) && manifest[id]?.[0]===source,id);
    assert(doc.name && doc.url.startsWith('https://') && doc.definition && doc.fields && doc.params,id);
    records.set(id,doc);
  }
}
for (const row of catalog) {
  assert.deepEqual(manifest[row.id],[sources[row.source],row.path,row.method,row.version],row.id);
  const doc=records.get(row.id);
  assert(doc,row.id+' must have its own evidence or explicit gaps');
  for(const name of row.fields) assert(Object.hasOwn(doc.params,name),row.id+':'+name);
}
console.log('Market registry:',records.size,'routes;',catalog.filter(r=>r.method==='x402').length,'x402');
