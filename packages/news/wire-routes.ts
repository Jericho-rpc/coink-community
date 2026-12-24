import type { Application, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { databaseTransaction, mkdirSync, openDatabase, type SyncDatabase } from '../../server/platform-storage.ts';
import { assertRequestAccess } from '../../server/request-access.ts';
import { citedKeys, wireKey, type EventDetail, type WireResult } from '../../shared/wire.ts';
import { WireService, WireUnavailable } from '../../server/wire.ts';
import { mountX } from './x-routes.ts';
import { DeskWindow } from './desk-window.ts';

export interface WireConfig {
  COINK_1MS_API_KEY?: string;
  COINK_TURNSTILE_SITE_KEY?: string;
  COINK_TURNSTILE_SECRET?: string;
}
const eventKey = z.string().regex(wireKey), articleId = z.string().uuid();
const article = z.object({title:z.string().trim().min(1).max(180), text:z.string().trim().min(1).max(40000)}).strict();
const adminRoot = '/api/news/admin';

// A site database, independent of any visitor's workspace. Open only when needed.
function siteData<T>(path:string, action:(db:SyncDatabase)=>T) {
  mkdirSync(dirname(path),{recursive:true});
  const db = openDatabase(path);
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS wire_annotations (key TEXT PRIMARY KEY, body TEXT NOT NULL, summary TEXT NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS wire_articles (id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS wire_refs (article TEXT NOT NULL, key TEXT NOT NULL, title TEXT NOT NULL, snapshot TEXT NOT NULL, checked INTEGER NOT NULL, PRIMARY KEY(article,key));
      CREATE INDEX IF NOT EXISTS wire_by_key ON wire_refs(key,checked DESC);`);
    return action(db);
  } finally { db.close(); }
}
async function respond<T>(res: Response, action:()=>Promise<T>) {
  try { res.json(await action()); }
  catch (e) {
    if (!(e instanceof WireUnavailable)) throw e;
    if (e.retry) res.set('Retry-After',String(e.retry));
    res.status(e.status).json({error:'资讯暂不可用',retryAfter:e.retry,reason:e.reason});
  }
}
export function mountWire(app:Application, workspace:string, config:WireConfig, canManage:(req:Request)=>boolean,
  service = new WireService(config.COINK_1MS_API_KEY)) {
  const path = join(dirname(workspace),'news.sqlite');
  const read = <T>(fn:(db:SyncDatabase)=>T)=>siteData(path,fn);
  const detail = async (key:string):Promise<WireResult<EventDetail>>=>{
    try { return await service.detail(key); }
    catch (e) {
      if (!(e instanceof WireUnavailable)) throw e;
      const saved = read(db=>db.prepare('SELECT snapshot,checked FROM wire_refs WHERE key=? ORDER BY checked DESC LIMIT 1').get(key));
      if (!saved) throw e;
      return {data:JSON.parse(String(saved.snapshot)),checked:Number(saved.checked),stale:true,archived:true};
    }
  };
  mountX(app);
  const desk=[new DeskWindow('latest'),new DeskWindow('equation')];
  app.get('/api/news',(req,res)=>{
    const feed = z.enum(['latest','important','equation']).default('latest').parse(req.query.feed);
    const sort = z.enum(['importance','time']).default('importance').parse(req.query.sort);
    const query = z.string().trim().max(80).optional().parse(req.query.q);
    // Existing callers still receive the original 24-item response shape.
    if (req.query.history === '1') {
      const before = z.string().trim().min(1).max(540).optional().parse(req.query.before);
      if (!query) return respond(res,()=>service.page(feed,sort,before));
      if (before && feed !== 'equation') return void res.status(400).json({error:'Cursor unavailable'});
      return respond(res,()=>service.search(feed,query,sort,before));
    }
    return respond(res,()=>service.list(feed,query || undefined,sort));
  });
  app.get('/api/news/desk',(_req,res)=>respond(res,async()=>{
    const sources=await Promise.all(desk.map(source=>source.read()));
    // One source down still leaves a usable desk; its gap is reported, not hidden.
    if(sources.every(s=>s.failed&&!s.data.length))throw new WireUnavailable();
    return {sources};
  }));
  app.get('/api/news/events/:key',(req,res)=>respond(res,()=>detail(eventKey.parse(req.params.key))));
  app.get('/api/news/notes/:key',(req,res)=>{
    const key = eventKey.parse(req.params.key);
    res.json(read(db=>db.prepare('SELECT body,updated FROM wire_annotations WHERE key=?').get(key))??{body:''});
  });
  const siteKey = config.COINK_TURNSTILE_SITE_KEY?.trim(), secret = config.COINK_TURNSTILE_SECRET?.trim();
  app.get('/api/news/articles',(_req,res)=>{
    res.json({siteKey,items:read(db=>db.prepare('SELECT id,title,updated FROM wire_articles ORDER BY updated DESC LIMIT 100').all())});
  });
  app.post('/api/news/articles/:id/read',async(req,res)=>{
    const id = articleId.parse(req.params.id);
    if (siteKey || secret) {
      if (!secret || !siteKey) { res.status(503).json({error:'文章验证未配置完整'}); return; }
      const token = z.string().min(1).max(2048).parse(req.body?.token);
      const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
        method:'POST',body:new URLSearchParams({secret,response:token}),redirect:'error',signal:AbortSignal.timeout(8000)
      }).then(r=>r.ok?r.json():null).catch(()=>null);
      if (!z.object({success:z.literal(true),hostname:z.literal(req.hostname),action:z.literal('article')}).safeParse(check).success) {
        res.status(403).json({error:'请重新完成文章验证'});return;
      }
    }
    const result = read(db=>{
      const record = db.prepare('SELECT id,title,body AS text,updated FROM wire_articles WHERE id=?').get(id);
      return record && {...record,references:db.prepare('SELECT key,title FROM wire_refs WHERE article=?').all(id)};
    });
    if (!result) { res.status(404).json({error:'文章不存在'});return; }
    res.json(result);
  });

  // Register only after the edition session & expected-workspace guards.
  return function mountEditor() {
    app.get(`${adminRoot}/access`,(req,res)=>{ res.json({allowed:canManage(req)}); });
    app.use(adminRoot,(req,res,next)=>{
      if (!canManage(req)) { res.status(403).json({error:'仅管理员可编辑资讯'});return; }
      next();
    });
    const write = <T>(req:Request, action:(db:SyncDatabase)=>T)=>{
      assertRequestAccess();
      if (!canManage(req)) throw new WireUnavailable(0,403);
      return read(db=>databaseTransaction(db,()=>action(db)));
    };
    app.get(`${adminRoot}/search`,(req,res)=>respond(res,()=>service.list('latest',z.string().trim().min(1).max(80).parse(req.query.q))));
    app.get(`${adminRoot}/notes`,(_req,res)=>{
      const notes = read(db=>db.prepare('SELECT key,summary,updated FROM wire_annotations ORDER BY updated DESC LIMIT 200').all());
      res.json(notes.map(n=>({...JSON.parse(String(n.summary)),key:n.key,updated:n.updated})));
    });
    app.put(`${adminRoot}/notes/:key`,(req,res)=>respond(res, async()=>{
      const key = eventKey.parse(req.params.key), body = z.string().trim().min(1).max(5000).parse(req.body?.body);
      let summary:string|undefined;
      try { summary=JSON.stringify((await detail(key)).data.reports[0]); }
      catch(e){ if(!(e instanceof WireUnavailable))throw e; }
      write(req,db=>{
        // Editing a saved note remains possible if its upstream story disappeared.
        // Never accept a client-supplied summary or create an orphan note.
        const snapshot=summary??db.prepare('SELECT summary FROM wire_annotations WHERE key=?').get(key)?.summary;
        if(typeof snapshot!=='string')throw new WireUnavailable();
        db.prepare('INSERT OR REPLACE INTO wire_annotations(key,body,summary,updated) VALUES(?,?,?,?)').run(key,body,snapshot,Date.now());
      });
      return {body};
    }));
    app.delete(`${adminRoot}/notes/:key`,(req,res)=>respond(res,async()=>{
      const key = eventKey.parse(req.params.key);
      write(req,db=>db.prepare('DELETE FROM wire_annotations WHERE key=?').run(key));
      return {body:''};
    }));
    app.post(`${adminRoot}/articles`,(req,res)=>respond(res,async()=>{
      const {title,text} = article.parse(req.body), keys = citedKeys(text), id = randomUUID();
      if (keys.length>10 || text.replace(/\[\[(event|report|eq)-[1-9]\d{0,15}\]\]/g,'').includes('[[')) throw new WireUnavailable(0,400);
      // Neither the article body nor the browser supplies a trusted snapshot.
      const refs = await Promise.all(keys.map(detail));
      write(req,db=>{
        db.prepare('INSERT INTO wire_articles(id,title,body,updated) VALUES(?,?,?,?)').run(id,title,text,Date.now());
        const add = db.prepare('INSERT INTO wire_refs(article,key,title,snapshot,checked) VALUES(?,?,?,?,?)');
        for (const ref of refs) add.run(id,ref.data.key,ref.data.title,JSON.stringify(ref.data),ref.checked);
      });
      return {id};
    }));
  };
}
