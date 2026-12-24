// Offline compatibility and restart checks. Synthetic data, no signatures or real providers.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempDisposableSync,mkdirSync,cpSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../server/app.ts';
import {Store} from '../server/store.ts';
import {mountLocalModels} from '../server/local-models.ts';
import {keys,finance} from '../server/providers17.ts';
import {quoteTarget} from '../shared/providers17.ts';
import {reconcile,reserveOrder,prepareRecovery,blocked,resultLocation} from '../packages/data-market/recovery.ts';
import {generateRecoveryKey,createLocalBackup,verifyLocalBackup,restoreLocalBackup} from '../server/local-recovery.ts';
import {API_CONTRACT_HEADER,API_CONTRACT_VERSION} from '../shared/api-contract.ts';
for(const key of Object.keys(process.env))if(key.startsWith('COINK_'))delete process.env[key];
using temp=mkdtempDisposableSync(join(tmpdir(),'community-'));
const paths=name=>join(temp.path,name);
const old=paths('old'), moved=paths('moved'), targetDir=paths('restored'),backupDir=paths('archive'),keyFile=paths('key');
process.env.DATA_DIR=old;
process.env.COINK_DATA_ENCRYPTION_KEY=randomBytes(40).toString('hex');
const hash=text=>createHash('sha256').update(text).digest('hex');
const original=new Store(); original.save();
const owner=hash(original.path), db=new DatabaseSync(join(old,'news.sqlite'));
db.exec('CREATE TABLE coink_orders(id TEXT PRIMARY KEY,owner TEXT,fingerprint TEXT,state TEXT,amount TEXT,created INTEGER,tx TEXT,nonce TEXT UNIQUE)');
const sampleKey=randomUUID();keys(db,owner,'CoinAnk',sampleKey);
const now=Date.now(), route=finance.find(r=>r.method==='x402'&&!r.required.length&&!r.path.includes('{')).id;
const url=quoteTarget(route,{}).url, id=randomUUID(),fingerprint=hash(url);
db.prepare('INSERT INTO coink_orders VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),owner,'legacy','confirmed','1234',now,null,'prior');
db.close();cpSync(old,moved,{recursive:true});
const realFetch=globalThis.fetch;
async function withMarket(dataDir,run){
  process.env.DATA_DIR=dataDir;
  const store=new Store(),app=createApp(store,{},undefined,undefined,process.env,undefined,undefined,app=>mountLocalModels(app,store));
  const server=createServer(app).listen(0,'127.0.0.1');await once(server,'listening');
  const api=async(path,body,status=200)=>{
    const origin=`http://127.0.0.1:${server.address().port}`;
    const res=await realFetch(origin+'/api/'+path,{method:body?'POST':'GET',headers:{origin,'Content-Type':'application/json',[API_CONTRACT_HEADER]:API_CONTRACT_VERSION},body:body&&JSON.stringify(body)});
    assert.equal(res.status,status,path+' '+res.status);return res.json();
  };
  try{await run(api,store)}finally{server.close();await once(server,'close')}
}
await withMarket(moved,async(api,store)=>{
  assert.equal((await api('data-market/history')).orders.length,1);
  const cat=await api('data-market/catalog');assert.equal(cat.routes.length,735);
  assert(cat.routes.every(r=>r.ai===(r.source!=='SoSoValue')));
  const coin=()=>api('data-market/providers').then(r=>r.credentials.find(x=>x.source==='CoinAnk'));
  assert.equal((await coin()).personal,true); assert.equal((await coin()).consent,false);
  await api('data-market/consent',{source:'CoinAnk',enabled:true});
  assert.equal((await coin()).consent,true);
  store.data.settings={...store.data.settings,provider:'openai-compatible',model:'example',baseUrl:'https://example.invalid/v1',apiKey:sampleKey};store.save();
  globalThis.fetch=async()=>Response.json({success:true,data:[{volume:12}]});
  try{
    await api('data-market/verify',{source:'CoinAnk'});
    const history=await api('data-market/history');
    assert.equal(JSON.parse(history.queries[0].params).symbol,'BTCUSDT');
    assert(!JSON.stringify(history).includes(sampleKey));
    const raw='{"success":true,"data":[{"price":0.0000123400,"volume":0,"id":9007199254740993}]}';
    globalThis.fetch=async()=>new Response(raw,{headers:{'content-type':'application/json'}});
    const result=await api('data-market/query',{path:'v17-144',params:{symbol:'ETHUSDT',exchange:'Binance',productType:'SWAP'}});
    assert.equal(result.original.text,raw);assert(result.readable);
    const selected=await api('data-market/selection',{id:result.id,fields:['volume'],from:1,to:1,question:'example'});
    assert.deepEqual(Object.keys(selected),['id']);
    for (const [source,endpoint] of [['CryptoQuant','/v1/btc/market-data/price-ohlcv'],['SiftingIO','/v1/symbols']]){
      const calls=[];
      globalThis.fetch=async input=>{calls.push(new URL(input));return Response.json({data:[{symbol:'demo'}]})};
      await api('data-market/providers',{source,value:sampleKey});
      await api('data-market/consent',{source,enabled:true});
      await api('data-market/providers',{source,value:sampleKey+'2'});
      const config=(await api('data-market/providers')).credentials.find(x=>x.source===source);
      assert(config.personal && !config.consent);assert(!JSON.stringify(config).includes(sampleKey));
      assert.equal(calls.length,0);
      await api('data-market/verify',{source});
      assert.equal(calls.length,1);assert.equal(calls[0].pathname,endpoint);
      assert.equal(calls[0].searchParams.get('limit'),'1');
      if(source==='CryptoQuant')assert.equal(calls[0].searchParams.get('window'),'day');
      await api('data-market/providers',{source,value:''});
      assert(!(await api('data-market/providers')).credentials.find(x=>x.source===source).personal);
    }
    await api('data-market/selection',{id:result.id,fields:['id']},409);
    await api('data-market/selection',{id:selected.id},409);
  }finally{globalThis.fetch=realFetch}
  const catalog=await api('settings/catalog',{action:'add',model:'example-two'});
  assert.equal(catalog.items.length,1);assert(!JSON.stringify(catalog).includes(sampleKey));
  assert((await api('study/models')).models.some(m=>m.model==='example-two'));
  const d=new DatabaseSync(join(moved,'news.sqlite'));prepareRecovery(d);
  const entry={id,route,params:'{}',payer:'',authorization:'',expires:0,nonce:'sample',amount:'10000'};
  assert(reserveOrder(d,owner,fingerprint,now,entry));assert(blocked(d,owner,fingerprint,now+86400000));
  d.prepare("UPDATE coink_orders SET state='paid_no_data' WHERE id=?").run(id);
  assert(!reserveOrder(d,owner,fingerprint,now+86400000,{...entry,id:randomUUID(),nonce:'other'}));
  assert.equal(resultLocation(route,'{}','https://example.invalid/result'),undefined);
  d.prepare('UPDATE coink_order_context SET resultUrl=? WHERE id=?').run(resultLocation(route,'{}','/orders/result'),id);d.close();
  await api('data-market/quote',{path:route,params:{}},409);
});
// Offline JSON-RPC replay: time alone is not proof of nonpayment.
let finalized=99,used=false;
const pending={payer:'0x'+'1'.repeat(40),authorization:'0x'+'2'.repeat(64),expires:100};
globalThis.fetch=async (_url,init)=>{
  const req=JSON.parse(init.body);
  const result=req.method==='eth_chainId'?'0x2105':req.method==='eth_getBlockByNumber'?
    {number:'0x45',timestamp:'0x'+finalized.toString(16),transactions:[]}:
    req.method==='eth_call'?'0x'+(used?'1':'0').padStart(64,'0'):undefined;
  assert.notEqual(result,undefined);
  if(req.method==='eth_call')assert.equal(req.params[1],'0x45');
  return Response.json({jsonrpc:'2.0',id:req.id,result});
};
try{
  assert.equal(await reconcile(pending),undefined);
  finalized=101;used=true;assert.equal(await reconcile(pending),undefined);
  used=false;assert.equal(await reconcile(pending),'expired');
}finally{globalThis.fetch=realFetch}
const recorder=join(moved,'btc-history');mkdirSync(recorder);
for(const name of ['history','depth-v2','long-short']){const d=new DatabaseSync(join(recorder,name+'.sqlite'));d.exec('CREATE TABLE events(id INTEGER)');d.close()}
await generateRecoveryKey(keyFile);await createLocalBackup({communityMigration:true,dataDir:moved,outputDir:backupDir,keyFile});
await verifyLocalBackup({backupDir,keyFile});
const inspection=paths('inspection');
await createLocalBackup({dataDir:moved,outputDir:inspection,keyFile});
await assert.rejects(()=>restoreLocalBackup({backupDir:inspection,keyFile,targetDir,communityMigration:true}),/独立社区/);
await restoreLocalBackup({backupDir,keyFile,targetDir,communityMigration:true});
await assert.rejects(()=>restoreLocalBackup({backupDir,keyFile,targetDir,communityMigration:true}));
assert(existsSync(join(targetDir,'btc-history','depth-v2.sqlite')));
let attempts=0;
const returned='{"data":[{"volume":2,"price":0.0000123400,"id":9007199254740993}]}';
globalThis.fetch=async (href,options)=>{
  assert.equal(href,new URL('/orders/result',url).href);assert.equal(options.method,'GET');
  assert(!new Headers(options.headers).has('payment-signature'));attempts++;
  return attempts===1?new Response('',{status:402}):new Response(returned,{headers:{'content-type':'application/json'}});
};
try{
  await withMarket(targetDir,async api=>{
    const rows=(await api('data-market/history')).orders;assert.equal(rows.length,2);assert.equal(rows[0].id,id);
    assert((await api('data-market/providers')).credentials.find(x=>x.source==='CoinAnk').consent);
    await api('data-market/recover',{id},503);
    const result=await api('data-market/recover',{id});assert.equal(result.json.data[0].volume,2);
    assert.equal(result.original.text,returned);
    const again=await api('data-market/recover',{id});
    assert.equal(again.state,'confirmed');assert.equal(again.original.text,returned);assert.equal(attempts,2);
  });
}finally{globalThis.fetch=realFetch}
console.log('PASS: legacy migration, scoped access, local catalog, backup/restore and non-paying recovery');
