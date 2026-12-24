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
  const equation = [
    {...item,id:'19',key:'eq-19',time:now-60000,title:'Older Equation item'},
    {...item,id:'20',key:'eq-20',title:'Newest Equation item'},
  ];
  const important = [
    {...item,id:'21',key:'important-21',time:now-60000,title:'Older important item'},
    {...item,id:'22',key:'important-22',title:'Newest important item'},
  ];
  const order={id:'00000000-0000-4000-8000-000000000001',created:now,route:'v17-0',state:'confirmed',amount:'2000',params:'{}',cachedUntil:now+600000};
  const radar={data:{asOf:1700000000000,items:[
    {market:{symbol:'AAA'},bias:'bullish',directionScore:4,markPrice:'145.4700',rank:1,oiRank:4,
      bullishCount:4,bearishCount:0,neutralCount:1,
      factorDirections:{cgo:'bullish',lfa:'bullish',skw:'neutral',vap:'bullish',wp:'bullish'}},
    {market:{symbol:'BBB'},bias:'neutral',directionScore:0,rank:2,oiRank:1},
  ]}};
  const raw=JSON.stringify(radar).replace('"145.4700"','145.4700');
  let listed=true;
  await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==base)return r.abort();
    if(u.pathname==='/api/data-market/history')return r.fulfill({json:{orders:[order],queries:[],page:1}});
    if(u.pathname==='/api/data-market/recover')return r.fulfill({json:{state:'confirmed',json:JSON.parse(raw),original:{format:'json',text:raw},
      coverage:{rows:0,fields:[],omitted:true,truncated:false}}});
    if(u.pathname==='/api/news/desk')return r.fulfill({json:{sources:[
      {feed:'latest',data:[{...item,importance:3}],checked:now,complete:true,from:now-86400000,failed:false},
      {feed:'equation',data:equation,checked:now,complete:false,from:now-3600000,failed:false}]}});
    if(u.pathname.startsWith('/api/news')){
      if(!listed && u.pathname.endsWith('/events/report-17'))return r.fulfill({status:503,json:{error:'unavailable'}});
      const result=u.pathname.endsWith('/events/report-17')?{key:item.key,title:item.title,first:now,firstSource:item.source,reports:[item]}:
        u.searchParams.get('feed')==='equation'?equation:
        u.searchParams.get('feed')==='important'?(u.searchParams.get('sort')==='time'?[...important].reverse():important):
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
  await page.locator('.app17').evaluate(app=>{
    const probe=document.createElement('span');
    probe.id='font-check';
    probe.textContent='BTC/USDC 订单簿';
    app.append(probe);
    probe.getBoundingClientRect();
    return document.fonts.ready.then(()=>{});
  });
  const fontSession=await page.context().newCDPSession(page);
  await fontSession.send('DOM.enable');
  await fontSession.send('CSS.enable');
  const {root:fontRoot}=await fontSession.send('DOM.getDocument');
  const {nodeId:fontNode}=await fontSession.send('DOM.querySelector',{nodeId:fontRoot.nodeId,selector:'#font-check'});
  const {fonts}=await fontSession.send('CSS.getPlatformFontsForNode',{nodeId:fontNode});
  assert(fonts.some(font=>font.isCustomFont&&font.familyName==='Geist'));
  assert(fonts.some(font=>font.isCustomFont&&font.familyName==='CoinK CJK'&&font.glyphCount===3));
  await fontSession.detach();
  await page.locator('#font-check').evaluate(node=>node.remove());
  await go('/ai');
  await text(/^模型设置$|^Model settings$/).click();
  await text(/管理模型目录|Manage model catalog/).waitFor();
  await text(/隐私与数据|Privacy (and|&) data/i).click();
  await text(/备份与迁机|Backup and migration/).waitFor();
  await go('/data');
  const marketNav=page.locator('.marketNav171');
  const modes=page.locator('.dm-billing');
  const count=async n=>page.locator('.listing2 footer span').filter({hasText:new RegExp('/ *'+n+'$')}).first().waitFor();
  await count(235);
  await modes.getByText(/免费体验|Free tier/).click();
  await count(67);
  await page.locator('.market2 nav button').filter({hasText:'CryptoQuant'}).click();
  await count(58);
  await modes.getByText(/按套餐付费|API plans/).click();
  await count(336);
  await page.locator('.dm-plan-help select').selectOption('Basic');
  await count(58);
  await page.locator('.dm-plan-help button').click();
  await page.locator('.desk-keys .dm-plan-guide').filter({hasText:'Basic'}).waitFor();
  await marketNav.getByText(/^目录$|^Catalog$/).click();
  await modes.getByText(/按次付费|Pay per call/).click();
  await count(235);
  await page.setViewportSize({width:320,height:740});
  assert(await modes.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1));
  await page.setViewportSize({width:1440,height:900});
  await marketNav.getByText(/^数据源设置$|^Data sources$/).click();
  await text(/configure-storage.mjs/).waitFor();
  await marketNav.getByText(/^我的查询$|^History$/).click();
  await page.locator('h2').filter({hasText:/我的查询|My history/}).waitFor();
  const receipt=page.locator('.market-order').first();
  await receipt.locator('summary').first().click();
  await receipt.getByText(/查看或补取结果|Retrieve result/).click();
  await receipt.getByText(/共 2 条记录|2 records/).first().waitFor();
  assert.equal(await receipt.locator('tbody tr').count(),2);
  await receipt.getByText('145.4700',{exact:true}).waitFor();
  await receipt.getByText(/供应商文档|Provider docs/).first().waitFor();
  await receipt.locator('th .result-definition').filter({hasText:'directionScore'}).locator('summary').click();
  await receipt.getByText(/非涨跌概率|not a probability/).first().waitFor();
  await receipt.locator('tbody tr').first().locator('.result-group').last().click();
  await receipt.locator('.result-list').getByText('skw',{exact:true}).waitFor();
  await receipt.getByText(/返回上一级|^Back$/).click();
  assert.equal(await receipt.getByText(/保存到本机|Save locally/).count(),0);
  await receipt.getByText(/原文 · JSON|Original · JSON/).click();
  assert.equal(await receipt.locator('.dm-result > pre').textContent(),raw);
  await receipt.getByText(/^(数据|Data)$/).click();
  await page.setViewportSize({width:320,height:740});
  assert(await receipt.locator('.result-scroll').evaluate(el=>el.clientWidth>0 && el.scrollWidth>el.clientWidth &&
    el.getBoundingClientRect().right<=innerWidth+1));
  await page.setViewportSize({width:1440,height:900});
  await go('/news');
  // The key-news desk is the default view; every column check below runs after switching to the feeds.
  const desk=page.locator('.desk18');
  await desk.getByText(/近 24 小时 1 条要点|1 key in 24 hours/).waitFor();
  await desk.getByText(/只覆盖到|covers back to/).waitFor();
  const lead=desk.locator('.desk18-row').filter({hasText:'Saved BTC headline'});
  await lead.click();
  assert.equal(await lead.getAttribute('aria-expanded'),'true');
  await desk.getByText(/行情读取失败|Price unavailable/).waitFor();
  await desk.getByRole('button',{name:/标记已看|Mark as seen/}).click();
  await page.reload();
  await desk.getByText(/上次查看后 0 条要点|0 key since you last looked/).waitFor();
  await page.getByRole('button',{name:/^(分栏快讯|Feeds)$/}).click();
  const story=page.locator('article[data-story="report-17"]');
  await story.getByText(/^(利多|Bullish)$/).waitFor();
  await story.getByText('Macro').waitFor();
  const news = page.locator('.d17-news');
  await news.getByRole('button', {name:/浮窗看盘|Float on chart/}).click();
  await page.waitForURL('**/chart');
  const expanded = await news.boundingBox();
  const tabs = news.locator('.n17tabs');
  const compactTitle = news.locator('header > strong');
  const summary = news.locator('.d17-news-summary');
  const minimize = () => news.getByTitle(/最小化为一行摘要|Minimize to one line/).click();
  const restore = () => news.getByTitle(/还原浮窗|Restore window/).click();
  await tabs.getByRole('button', {name:/方程式新闻|Equation News/}).click();
  await minimize();
  await summary.filter({hasText:'Newest Equation item'}).waitFor();
  assert.match(await compactTitle.innerText(), /方程式新闻|Equation News/);
  await restore();
  assert.equal(await tabs.getByRole('button', {name:/方程式新闻|Equation News/}).getAttribute('aria-pressed'), 'true');
  await tabs.getByRole('button', {name:/重要快讯|Important/}).click();
  const timeSorted = page.waitForRequest(req => /feed=important&sort=time/.test(req.url()));
  await minimize();
  await timeSorted;
  await summary.filter({hasText:'Newest important item'}).waitFor();
  assert.match(await compactTitle.innerText(), /重要快讯|Important/);
  await restore();
  await tabs.getByRole('button', {name:/推特监控|X Monitor/}).click();
  await minimize();
  await summary.filter({hasText:/等待本频道更新|Waiting for an update/}).waitFor();
  assert.match(await compactTitle.innerText(), /推特监控|X Monitor/);
  await restore();
  await tabs.getByRole('button', {name:/实时快讯|Latest/}).click();
  await news.getByTitle(/最小化为一行摘要|Minimize to one line/).click();
  await news.locator('.d17-news-summary').filter({hasText:'Saved BTC headline'}).waitFor();
  assert.equal(await story.isVisible(), false);
  const compact = await news.boundingBox();
  assert(compact.height < expanded.height);
  // Drag the title past the old left edge clamp while leaving the controls on screen.
  await page.mouse.move(compact.x + 120, compact.y + 18);
  await page.mouse.down();
  await page.mouse.move(60, compact.y + 18, {steps:6});
  await page.mouse.up();
  assert((await news.boundingBox()).x < 0);
  await news.getByTitle(/还原浮窗|Restore window/).click();
  await story.getByText('Macro').waitFor();
  assert((await news.boundingBox()).x < 0);
  assert.equal((await news.boundingBox()).height, expanded.height);
  const restored = await news.boundingBox();
  await page.mouse.move(restored.x + 150, restored.y + 18);
  await page.mouse.down();
  await page.mouse.move(restored.x + 120, restored.y + 18, {steps:6});
  await page.mouse.up();
  assert((await news.boundingBox()).x < restored.x - 20);
  await news.getByTitle(/最大化到独立页面|Maximize to full page/).click();
  await page.waitForURL('**/news');
  await page.locator('.d17-news.full').waitFor();
  await story.getByTitle(/^(定位图表|Locate)$/).click();
  await page.locator('iframe[name="coink-map:community"]').waitFor();
  assert.equal(await text(/当前市场的实时 K 线尚未就绪|Live candles unavailable/).count(), 0);
  // Exchange traffic is blocked for this suite. Drive the actual chart message bridge with its current market key.
  const marker = page.frameLocator('iframe[name="coink-map:community"]').locator('.coink-news-pin');
  const pinNews = () => page.evaluate(() => new Promise((resolve, reject) => {
    const frame = document.querySelector('iframe[name="coink-map:community"]');
    const channel = 'coink:terminal:v1';
    const timeout = setTimeout(() => { removeEventListener('message', receive); reject(Error('No chart frame')); }, 8000);
    function receive(e) {
      if (e.source !== frame?.contentWindow || e.origin !== location.origin || e.data?.channel !== channel || e.data.action !== 'frame') return;
      const {id, interval, replay} = e.data.frame;
      if (!id || !interval || replay) return;
      removeEventListener('message', receive); clearTimeout(timeout);
      const to = Date.now();
      frame.contentWindow.postMessage({channel, action:'news-focus', key:id+'|'+interval, focus:{market:id, interval, from:to-60000, to}}, location.origin);
      resolve();
    }
    addEventListener('message', receive);
  }));
  await pinNews();
  await marker.waitFor({state:'visible'});
  await marker.click();
  await marker.waitFor({state:'hidden'});
  await pinNews();
  await marker.waitFor({state:'visible'});
  await page.locator('body').press('Escape');
  await marker.waitFor({state:'hidden'});
  await go('/news');
  await story.getByTitle(/^(收藏|Save)$/).click();
  await story.locator('[aria-pressed="true"]').waitFor();
  listed=false;
  await page.reload();
  await page.locator('.n17 > .line17:not(.n17tabs)').getByRole('button',{name:/^(收藏|Saved)$/}).click();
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
