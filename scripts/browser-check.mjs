// Run against a production build with a separate test-only Playwright installation.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
const {chromium}=createRequire(resolve(process.env.COINK_BROWSER_DEPS,'package.json'))('playwright');
using data=mkdtempDisposableSync(join(tmpdir(),'coink-browser-'));
const probe=createServer().listen(0,'127.0.0.1');
await once(probe,'listening');
const port=probe.address().port, base=`http://127.0.0.1:${port}`;
probe.close();await once(probe,'close');
const proc=spawn(process.execPath,['--import','tsx','server/index.ts','--production'],{
  env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,DATA_DIR:data.path,PORT:String(port)},stdio:'inherit'
});
const closed=once(proc,'close');
let browser;
try{
  for(let i=0;i<120;i++){
    if(proc.exitCode!==null)throw Error('Production startup failed');
    if(await fetch(base+'/api/health/live').then(r=>r.ok).catch(()=>false))break;
    await delay(250);
  }
  assert.equal((await (await fetch(base+'/api/health/live')).json()).ok,true);
  browser=await chromium.launch(process.env.COINK_BROWSER_CHANNEL==='chrome'?{channel:'chrome'}:{});
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:900}});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const now=Date.now();
  const item={id:'17',key:'report-17',time:now,title:'Saved BTC headline',source:'Example',summary:'Archived body',sentiment:'up',category:'Macro',original:'Archived body',symbols:['BTC'],sources:1,url:''};
  let listed=true;
  await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==base)return r.abort();
    if(u.pathname.startsWith('/api/news')){
      if(!listed && u.pathname.endsWith('/events/report-17'))return r.fulfill({status:503,json:{error:'unavailable'}});
      const result=u.pathname.endsWith('/events/report-17')?{key:item.key,title:item.title,first:now,firstSource:item.source,reports:[item]}:
        listed&&u.searchParams.get('feed')==='latest'?[item]:[];
      return r.fulfill({json:{data:result,checked:now,stale:false}});
    }
    return r.continue();
  });
  const go=path=>page.goto(base+path,{waitUntil:'domcontentloaded'});
  const text=re=>page.getByText(re).filter({visible:true}).first();
  await go('/chart');
  await text(/知道了|Dismiss/).click();
  await page.locator('iframe[name="coink-map:community"]').waitFor();
  await go('/ai');
  await text(/^模型设置$|^Model settings$/).click();
  await text(/管理模型目录|Manage model catalog/).waitFor();
  await text(/隐私与数据|Privacy (and|&) data/i).click();
  await text(/备份与迁机|Backup and migration/).waitFor();
  await go('/data');
  const marketNav=page.locator('.marketNav171');
  await marketNav.getByText(/^数据源设置$|^Data sources$/).click();
  await text(/configure-storage.mjs/).waitFor();
  await marketNav.getByText(/^我的查询$|^History$/).click();
  await page.locator('h2').filter({hasText:/我的查询|My history/}).waitFor();
  await go('/news');
  const story=page.locator('article[data-story="report-17"]');
  await story.getByText(/^(利多|Bullish)$/).waitFor();
  await story.getByText('Macro').waitFor();
  await story.getByTitle(/^(定位图表|Locate)$/).click();
  await page.locator('iframe[name="coink-map:community"]').waitFor();
  assert.equal(await text(/当前市场的实时 K 线尚未就绪|Live candles unavailable/).count(), 0);
  await go('/news');
  await story.getByTitle(/^(收藏|Save)$/).click();
  await story.locator('[aria-pressed="true"]').waitFor();
  listed=false;
  await page.reload();
  await page.locator('.n17 > .line17:not(.n17tabs) button[aria-pressed]').click();
  await story.getByText('Saved BTC headline').first().waitFor();
  await story.getByText(/^(详情|Details)$/).click();
  await page.locator('.wire-story h1').waitFor();
  await text(/正在阅读本地收藏|Saved copy/).waitFor();
  listed=true;
  await page.setViewportSize({width:390,height:844});
  await go('/?view=news&event=report-17');
  await page.locator('.wire-story').getByText(/Archived body/).first().waitFor();
  await page.locator('.wire-back').click();
  await page.locator('.n17 input[type=search]').waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS: production startup, chart, model, migration, keys, orders, saved story and mobile deep link');
}finally{
  await browser?.close();
  if(proc.exitCode===null)proc.kill('SIGTERM');
  await closed;
}
