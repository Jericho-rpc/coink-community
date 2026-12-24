import { reserveSoso, checkSoso, SosoError } from './sosovalue.ts';
import {checkBase} from './reconcile-base.ts';
import {choice, selectReading, type Reading} from './selection.ts';
import type { OriginalPayload } from './interpretation/types.ts';
import { history, historyQuery } from './history.ts';
import { acknowledgeDelivery } from './recovery.ts';
import { projectMarketData, type Coverage } from './coverage.ts';
import {localOwner,prepareRecovery,reserveOrder,blocked,providerHold,resultLocation,processing,usable,type Context} from './recovery.ts';
import type { Application, Request } from 'express';
import { randomUUID, createHash, randomBytes } from 'node:crypto';
import { join, dirname } from 'node:path';
import { z } from 'zod';
import {
  decodePaymentRequiredHeader,
  decodePaymentResponseHeader,
  encodePaymentSignatureHeader,
} from '@x402/core/http';
import { databaseTransaction, openDatabase, mkdirSync, type SyncDatabase } from '../../server/platform-storage.ts';
import { assertRequestAccess } from '../../server/request-access.ts';
import {
  chain,
  check402,
  usdc,
  facilitator,
  permit2,
  proxy402,
  type Route402,
  type Quote402,
} from '../../shared/data-market.ts';
import { finance, offer, config, controls, keys, apiTarget, displayEnabled } from '../../server/providers17.ts';
import { direct, quoteTarget, providers } from '../../shared/providers17.ts';
function sendProviderError(res: import('express').Response, e: SosoError) {
  if (e.wait) res.set('Retry-After', String(e.wait));
  res.status(e.status === 429 || e.status === 502 ? e.status : 422)
    .json({error: e.message, providerStatus: e.status});
}
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const address = /^0x[a-fA-F0-9]{40}$/;
const input = z
  .object({ path: z.string().max(150), params: z.record(z.string().max(50), z.string().max(32000)) })
  .strict();
const signature = z.string().regex(/^0x[\da-fA-F]{130}$/),
  addr = z.string().regex(address),
  units = z.string().regex(/^\d{1,12}$/),
  uint = z
    .string()
    .regex(/^(0|[1-9]\d{0,77})$/)
    .refine((v) => BigInt(v) < 2n ** 256n);
const base = { id: z.string().uuid(), signature };
const signedOrder = z.union([
  z
    .object({
      ...base,
      authorization: z
        .object({
          from: addr,
          to: addr,
          value: units,
          nonce: z.string().regex(/^0x[\da-fA-F]{64}$/),
          validAfter: units,
          validBefore: units,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...base,
      permit2Authorization: z
        .object({
          from: addr,
          permitted: z.object({ token: addr, amount: units }).strict(),
          spender: addr,
          nonce: uint,
          deadline: units,
          witness: z.object({ to: addr, facilitator: addr, validAfter: z.literal('0') }).strict(),
        })
        .strict(),
      extensions: z
        .object({
          eip2612GasSponsoring: z
            .object({
              info: z
                .object({
                  from: addr,
                  asset: addr,
                  spender: addr,
                  amount: units,
                  nonce: uint,
                  deadline: units,
                  signature,
                  version: z.literal('1'),
                })
                .strict(),
            })
            .strict(),
        })
        .strict()
        .optional(),
    })
    .strict(),
]);
export function payment402(q: Quote402, raw: unknown, now: number) {
  const r = q.requirements,
    p = signedOrder.parse(raw);
  if (!q.enabled || q.id !== p.id || !check402(r)) return;
  const valid = (end: string) => Number(end) * 1000 > now && Number(end) * 1000 <= q.expires;
  if ('authorization' in p) {
    const a = p.authorization;
    if (
      r.scheme !== 'exact' ||
      a.to.toLowerCase() !== r.payTo.toLowerCase() ||
      a.value !== r.amount ||
      Number(a.validAfter) * 1000 > now ||
      !valid(a.validBefore)
    )
      return;
    return { from: a.from, nonce: a.nonce.toLowerCase(), payload: { signature: p.signature, authorization: a } };
  }
  const a = p.permit2Authorization,
    ext = p.extensions?.eip2612GasSponsoring.info;
  if (
    r.scheme !== 'upto' ||
    a.permitted.token.toLowerCase() !== usdc ||
    a.permitted.amount !== r.amount ||
    a.spender.toLowerCase() !== proxy402 ||
    !valid(a.deadline) ||
    a.witness.to.toLowerCase() !== r.payTo.toLowerCase() ||
    a.witness.facilitator.toLowerCase() !== facilitator
  )
    return;
  if (
    ext &&
    (!q.sponsor ||
      ext.from.toLowerCase() !== a.from.toLowerCase() ||
      ext.asset.toLowerCase() !== usdc ||
      ext.spender.toLowerCase() !== permit2 ||
      ext.amount !== r.amount ||
      ext.deadline !== a.deadline)
  )
    return;
  return {
    from: a.from,
    nonce: 'permit2:' + a.nonce,
    payload: { signature: p.signature, permit2Authorization: a },
    extensions: p.extensions,
  };
}
const fail = (error: string) => {
  throw Error(error);
};
// Only bounded, public market fields can leave the result viewer for research.
class IncompleteResult extends Error {
  constructor(){super('未完整接收供应商结果，请核对原单 / Incomplete provider response')}
}
const originals = new WeakMap<object, OriginalPayload>();
function bindOriginal(json: any, original: OriginalPayload) {
  if(json && typeof json === 'object') originals.set(json,original);
  return json;
}
// JSON-only legacy rows remain valid. Store text formats as a JSON string: old
// successful deliveries could only be arrays or objects, never strings.
function restored(text:string){
  const json = JSON.parse(text);
  if(typeof json==='string') {
    const original:OriginalPayload=JSON.parse(json);
    return bindOriginal({content:original.text},original);
  }
  return bindOriginal(json,{format:'json',text});
}
export async function readJson(r: Response, limit = 2000000, allowDocument=false) {
  const reader = r.body?.getReader();
  if (!reader) throw Error();
  let text = '',
    n = 0;
  const decoder = new TextDecoder('utf-8',{fatal:true});
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      n += part.value.length;
      if (n > limit) throw new IncompleteResult();
      text += decoder.decode(part.value, { stream: true });
    }
    text+=decoder.decode();
    const type=r.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    // A proxy's plain-text failure is not proof of delivery. Plain documents
    // must be explicitly identified as files by the upstream.
    const documentType=type==='text/csv' || type==='text/markdown' ||
      (type==='text/plain' && /filename\*?=[^;]*\.txt(?:[";]|$)/i.test(r.headers.get('content-disposition')??''));
    if(allowDocument && documentType && text.trim() && !/^\s*[{[]/.test(text)) {
      if(/^\s*(?:<!doctype|<html|error\b|unauthorized\b|forbidden\b)/i.test(text)) throw new IncompleteResult();
      return bindOriginal({content:text},{text,format:type==='text/csv'?'csv':type==='text/markdown'?'markdown':'text'});
    }
    return bindOriginal(JSON.parse(text),{text,format:'json'});
  } catch {throw new IncompleteResult()} finally {
    await reader.cancel().catch(() => {});
  }
}
async function query<T>(url: string, read: (r: Response) => Promise<T>, proof?: string, body?: string) {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), proof && body ? 180000 : 12000);
  try {
    const r = await globalThis.fetch(url, {
      method: body ? 'POST' : 'GET',
      body,
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(proof ? { 'PAYMENT-SIGNATURE': proof } : {}),
      },
    });
    return await read(r);
  } finally {
    clearTimeout(timer);
  }
}
export type ConfigureMarket = (services: {
  app: Application; admin: (req: Request) => boolean;
  db: <T>(fn: (db: SyncDatabase) => T) => T;
  hash: typeof hash; stats: () => unknown;
}) => (owner: () => string) => void;
export function dataMarket(
  app: Application,
  path: string,
  admin: (req: Request) => boolean,
  buyer: (req: Request) => boolean = admin,
  allowed?: import('../../server/edition.ts').ProductEdition['allows'],
  marketFilter?: import('../../server/edition.ts').ProductEdition['marketFilter'],
  configure?: ConfigureMarket,
) {
  const filterFor = (req: Request, feature: 'payment' | 'proposal') =>
    marketFilter?.(req, feature) ?? ((path: string) => !allowed || allowed(req, feature, path));
  const dbPath = join(dirname(path), 'news.sqlite');
  const db = <T>(fn: (d: SyncDatabase) => T) => {
    mkdirSync(dirname(path), { recursive: true });
    const d = openDatabase(dbPath);
    try {
      d.exec(`CREATE TABLE IF NOT EXISTS coink_source_daily(provider TEXT,day INTEGER,total INTEGER,PRIMARY KEY(provider,day));
    CREATE TABLE IF NOT EXISTS coink_query_params(owner TEXT,route TEXT,at INTEGER,params TEXT,PRIMARY KEY(owner,route,at));
    CREATE TABLE IF NOT EXISTS coink_query_log(owner TEXT,route TEXT,at INTEGER,status TEXT,ms INTEGER);
    CREATE INDEX IF NOT EXISTS query_by_owner ON coink_query_log(owner,at);
    CREATE TABLE IF NOT EXISTS coink_source_consent(owner TEXT,provider TEXT,PRIMARY KEY(owner,provider));
    CREATE TABLE IF NOT EXISTS coink_feedback(id TEXT PRIMARY KEY,owner TEXT,proof TEXT,body TEXT,reply TEXT,created INTEGER);
    CREATE TABLE IF NOT EXISTS coink_orders(id TEXT PRIMARY KEY, owner TEXT, fingerprint TEXT, state TEXT, amount TEXT, created INTEGER, tx TEXT, nonce TEXT UNIQUE);`);
      prepareRecovery(d);
      return fn(d);
    } finally {
      d.close();
    }
  };
  const community = buyer === admin && !allowed && !configure;
  let identity: string | undefined;
  function ownerId(scope:string) {
    if (!community) return hash(scope);
    return identity ??= db(d=>localOwner(d,hash(scope)));
  }
  const capability = (req: Request, id: string, who: string) => {
    const a = finance.find((r) => r.id === id);
    if (!a) throw Error();
    return offer(
      a,
      db((d) => config(d, who)),
      !allowed || allowed(req, 'market', a.id), community,
    );
  };
  const permitted = (req: Request, id: string) =>
    buyer(req) &&
    direct.includes(id) &&
    capability(req, id, hash('')).status === 'quote' &&
    (!allowed || (allowed(req, 'payment', id) && allowed(req, 'market', id)));
  const settings = (req: Request, who: string) => {
    const info = db((d) => config(d, who)),
      check = marketFilter?.(req, 'market');
    return finance.filter(a=>!(process.env.COINK_PRIVATE_SOURCES??'').split(',').includes(a.source)||!check||check(a.id)).map((a)=>offer(a,info,!check||check(a.id),community));
  };
  const stats = () =>
    db((d) => {
      const metrics = d
        .prepare(
          "SELECT route,COUNT(*) n,SUM(CASE WHEN status='ok' THEN 1 ELSE 0 END) ok,SUM(ms) ms FROM coink_query_log WHERE at>=? GROUP BY route",
        )
        .all(Date.now() - 86400000);
      const entries = config(d, '');
      return {
        at: Date.now(),
        providers: entries.map((c) => {
          const items = finance.filter((a) => a.source === c.source),
            ids = new Set(items.map((a) => a.id)),
            m = metrics.filter((v) => ids.has(String(v.route))),
            sum = (k: string) => m.reduce((n, r) => n + Number(r[k]), 0);
          const failed = d
            .prepare("SELECT route,status,at FROM coink_query_log WHERE status!='ok' ORDER BY at DESC LIMIT 100")
            .all()
            .find((v) => ids.has(String(v.route)));
          return {
            provider: c.source,
            count: items.length,
            enabled: items.filter((r) => displayEnabled(r.id)).length,
            policy: c,
            calls: sum('n'),
            ok: sum('ok'),
            ms: sum('ms'),
            failed,
          };
        }),
      };
    });
  const mountExtension = configure?.({ app, admin, db, hash, stats });
  const running = new Set<string>();
  const readings = new Map<string, Reading>();
  const quotes = new Map<string, { q: Quote402; owner: string; key: string; route: string; params:string }>();
  const cache = new Map<
    string,
    { until: number; result: { id: string; at: number; json: unknown; readable: boolean } }
  >();
  const localOK = (req: Request) => !!allowed || admin(req);
  const directory = (req: Request, scope: string) => {
    if(!localOK(req))return [];
    const who=ownerId(scope);
    const grants=new Set(db(d=>d.prepare('SELECT provider FROM coink_source_consent WHERE owner=?').all(who).map(r=>r.provider)));
    // Discovery may propose a manual review of visible metadata. It never grants result access.
    const propose=filterFor(req,'proposal');
    const reviewable=community?new Set<string>():new Set(db(d=>config(d,who).filter(row=>row.enabled&&row.allowAI).map(row=>row.source)));
    return settings(req,who).filter(a=>a.method==='api' && (a.status==='ready'||a.status==='key') &&
      (a.ai || (reviewable.has(a.source)&&propose(a.id))))
      .map(({source,id,title,fields,required,status,ai})=>({source,id,title,fields,required,
        access:status==='key'?'configure':ai&&grants.has(source)?'authorized':'ask'}));
  };
  function hasConsent(who: string, source: string) {
    return db(
      (d) => !!d.prepare('SELECT 1 FROM coink_source_consent WHERE owner=? AND provider=?').get(who, source),
    );
  }
  async function readApi(
    req: Request,
    who: string,
    id: string,
    params: Record<string, string>,
    signal?: AbortSignal,
  ) {
    if (!localOK(req)) throw Error('仅限本机 / Local only');
    let a: ReturnType<typeof capability>, target: ReturnType<typeof apiTarget>;
    try {
      a = capability(req, id, who);
      target = apiTarget(
        a,
        params,
        db((d) => keys(d, who, a.source) || keys(d, 'platform', a.source)),
      );
    } catch {
      throw Error('检查参数、权限或套餐 / Check parameters and access');
    }
    if (signal && (!a.ai || !hasConsent(who, a.source))) throw Error('未授权 AI / AI permission required');
    const key = hash(who + id + target.url + JSON.stringify(target.headers)),
      now = Date.now();
    for (const [k, v] of cache) if (v.until <= now) cache.delete(k);
    for (const [k, v] of readings) if (v.expires <= now) readings.delete(k);
    const cached = cache.get(key);
    if (cached && a.save && (!cached.result.readable || (a.ai && readings.has(cached.result.id))))
      return cached.result;
    if (running.has(key)) throw Error('查询正在进行 / Query in progress');
    running.add(key);
    let status = 'failed';
    try {
      const timeout = AbortSignal.timeout(15000);
      signal?.throwIfAborted();
      db((d) => {
        const c = config(d, who).find((v) => v.source === a.source)!;
        if (c.personal || !c.daily) return;
        const used = d
          .prepare(
            'INSERT INTO coink_source_daily VALUES(?,?,1) ON CONFLICT(provider,day) DO UPDATE SET total=total+1 WHERE total<?',
          )
          .run(a.source, Math.floor(now / 86400000), c.daily);
        if (!used.changes) {
          status = 'quota';
          throw Error('今日数据源额度已耗尽 / Daily limit reached');
        }
      });
      const sosoId = a.source === 'SoSoValue' ? hash(target.headers['x-soso-api-key']) : undefined;
      if (sosoId) reserveSoso(sosoId, now);
      const r = await fetch(target.url, {
        headers: target.headers,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: 'error',
      });
      if (!r.ok) {
        status = 'HTTP ' + r.status;
        if (sosoId) checkSoso(sosoId, r, await readJson(r, 65536).catch(() => null));
        throw Error(
          r.status === 429
            ? '额度或频率限制 / Rate limited'
            : r.status===401?'密钥失效，请更新 / DATA_KEY':r.status===403?'请核对套餐权限 / DATA_PLAN'
              : '上游不可用 / Upstream HTTP ' + r.status,
        );
      }
      // Full XBRL bundles can exceed 5 MB after decompression. Use the same
      // bounded size as the corresponding pay-per-call response.
      const bundle=a.source==='SiftingIO' && a.path==='/v1/fnd/stocks/{ticker}/financials';
      const json = await readJson(r, bundle || sosoId ? 8000000 : 2000000, !sosoId);
      if (sosoId) checkSoso(sosoId, r, json);
      const credential=(target.headers.Authorization??target.headers.apikey??target.headers['X-API-Key']??target.headers['x-soso-api-key']??'').replace(/^Bearer /,'');
      if(credential&&(JSON.stringify(json).includes(credential)||originals.get(json)?.text.includes(credential)))throw Error('供应商响应包含敏感信息 / Sensitive provider response');
      assertRequestAccess();
      signal?.throwIfAborted();
      const current = capability(req, id, who);
      if (
        current.status !== 'ready' ||
        !json ||
        typeof json !== 'object' ||
        json.success === false ||
        json.error ||
        (!sosoId && json.data === null) ||
        !Object.keys(json).length ||
        (a.source === 'CoinAnk' && json.success !== true)
      )
        throw Error('未取得有效结果 / DATA_UPSTREAM');
      const result = randomUUID(),
        {data,coverage} = projectMarketData(json),
        at = Date.now();
      if (current.ai && data && data.length < 24000 && readings.size < 100)
        readings.set(result, { path: id, owner: who, expires: at + 600000, data, coverage });
      const out = { id: result, at, json, original:originals.get(json), coverage, readable: readings.has(result) };
      status = 'ok';
      if (!bundle && current.save && cache.size < 20) cache.set(key, { until: at + 15000, result: out });
      return out;
    } finally {
      running.delete(key);
      db(d=>databaseTransaction(d,()=>{
        d.prepare('INSERT INTO coink_query_log VALUES(?,?,?,?,?)').run(who,id,now,status,Date.now()-now);
        d.prepare('INSERT OR REPLACE INTO coink_query_params VALUES(?,?,?,?)').run(who,id,now,JSON.stringify(params));
      }));
    }
  }
  async function research(
    req: Request,
    scope: string,
    id: string,
    params: Record<string, string>,
    signal: AbortSignal,
  ) {
    const who = ownerId(scope),
      a = capability(req, id, who),
      result = await readApi(req, who, id, params, signal),
      entry = readings.get(result.id);
    if (!entry || entry.owner !== who || !hasConsent(who, a.source) || !capability(req, id, who).ai)
      throw Error('No licensed numeric results');
    return {
      source: a.source,
      metric: a.title,
      parameters: params,
      receivedAt: result.at,
      rows: JSON.parse(entry.data), coverage:entry.coverage,
    };
  }
  class ProviderHoldError extends Error {
    constructor(readonly hold:NonNullable<ReturnType<typeof providerHold>>) { super(hold.error) }
  }
  function checkProvider(who:string,route:string){
    const hold=db(d=>providerHold(d,who,route,Date.now()));
    if(hold)throw new ProviderHoldError(hold);
  }
  async function verifiedQuote(req:Request,scope:string,path:string,params:Record<string,string>){
      let issue = 'route';
      try {
        if (!permitted(req, path)) throw Error();
        const who=ownerId(scope);
        checkProvider(who,path);
        const row = capability(req, path, who),
          { url, payee } = quoteTarget(path, params);
        const body = undefined;
        const { h, required } = await query(
          url,
          async (r) => {
            issue = 'HTTP ' + r.status;
            if (r.status !== 402) throw Error();
            const h = r.headers.get('payment-required');
            return { h, required: h ? decodePaymentRequiredHeader(h) : await readJson(r) };
          },
          undefined,
          body,
        );
        issue = 'v' + Number(required.x402Version) + ' · ' + (h ? 'header' : 'body');
        if (required.x402Version !== 2 || typeof required.resource?.url !== 'string') throw Error();
        const resource = new URL(required.resource.url, url);
        if(resource.origin==='http://claw402.ai'&&url.startsWith('https://claw402.ai/api/v1/'))resource.protocol='https:';
        resource.searchParams.sort();
        const expected = new URL(url);
        expected.searchParams.sort();
        if (resource.href !== expected.href) throw Error();
        const requirements = (required.accepts as Quote402['requirements'][]).find(
          (r) => check402(r) && r.scheme === 'exact' && r.payTo.toLowerCase() === payee,
        );
        if (!requirements) {
          const base = (required.accepts as Quote402['requirements'][]).find((v) => v.network === chain);
          issue = !base
            ? 'network'
            : base.asset.toLowerCase() !== '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'
              ? 'asset'
              : base.scheme !== 'exact'
                ? 'scheme'
                : 'USDC · ' +
                  Number(base.maxTimeoutSeconds) +
                  's · ' +
                  (base.extra?.name === 'USD Coin' ? 'name' : 'domain') +
                  ' · ' +
                  (String(base.extra?.version) === '2' ? 'v2' : 'version');
          throw Error();
        }
        assertRequestAccess();
        for (const [k, v] of quotes) if (v.q.expires <= Date.now()) quotes.delete(k);
        if (quotes.size >= 200) throw Error();
        const q: Quote402 = {
          id: randomUUID(),
          url,
          requirements,
          enabled: displayEnabled(path) && permitted(req, path),
          ai: row.ai,
          save: row.save,
          expires: Date.now() + Math.min(600, requirements.maxTimeoutSeconds) * 1000,
        };
        checkProvider(who,path);
        if (q.enabled) quotes.set(q.id, { q, owner: who, route: path, key: hash(url), params:JSON.stringify(params) });
        return q;
      }catch(error){
        if(error instanceof ProviderHoldError)throw error;
        throw Error('No verified quote: '+issue);
      }
  }
  const recent = new Map<string,{until:number; json:unknown}>();
  function markWaiting(id:string){
    db(d=>d.prepare('INSERT OR IGNORE INTO coink_delivery_wait(id,checked) VALUES(?,?)').run(id,Date.now()));
  }
  function finish(who:string,id:string,json:unknown,save:boolean) {
    const original=originals.get(json as object);
    const serialized=!save?'':!original?JSON.stringify(json):original.format==='json'?original.text:JSON.stringify(JSON.stringify(original));
    // Leave headroom for the rest of the order on stores with a 2 MiB row limit.
    if(!community && Buffer.byteLength(serialized)>1500000)save=false;
    db(d=>databaseTransaction(d,()=>{
      if(!d.prepare("UPDATE coink_orders SET state='confirmed' WHERE id=? AND owner=? AND state='paid_no_data'").run(id,who).changes)throw Error('Order changed');
      d.prepare('DELETE FROM coink_delivery_wait WHERE id=?').run(id);
      if(save)d.prepare('UPDATE coink_order_context SET result=? WHERE id=?').run(serialized,id);
    }));
    for (const [key,item] of recent) if(item.until<=Date.now())recent.delete(key);
    if(!save&&recent.size<10)recent.set(id,{until:Date.now()+600000,json});
    return {saved:save,cachedUntil:recent.get(id)?.until??null};
  }
  const pendingSql = `SELECT o.id,o.owner,o.state,o.amount,o.nonce,c.route,c.params,c.payer,c.authorization,c.expires
    FROM coink_orders o JOIN coink_order_context c ON c.id=o.id LEFT JOIN coink_payment_checks p ON p.id=o.id
    WHERE o.state='pending' AND c.expires>0 AND c.expires*1000<? AND (p.retry IS NULL OR p.retry<=?)
    ORDER BY coalesce(p.retry,c.expires*1000),o.created LIMIT 1`;
  async function verifyPending(row:Context,who:string,tx?:Parameters<typeof checkBase>[1],manual=false){
    let stage='chain';
    try {
      const outcome=await checkBase(row,tx);
      stage='access';
      if(manual)assertRequestAccess();
      stage='storage';
      return db(d=>databaseTransaction(d,()=>{
        const {id}=row;
        const current=d.prepare('SELECT state FROM coink_orders WHERE id=? AND owner=?').get(id,who);
        if(current?.state!=='pending')return {state:current?.state};
        const now=Date.now();
        if(outcome.state==='pending'){
          const retry=now+(outcome.reason==='finalizing'?60000:outcome.reason==='unmatched'?300000:90000);
          d.prepare(`INSERT INTO coink_payment_checks(id,reason,checked,retry,attempts) VALUES(?,?,?,?,1)
            ON CONFLICT(id) DO UPDATE SET reason=excluded.reason,checked=excluded.checked,retry=excluded.retry,attempts=attempts+1`)
            .run(id,outcome.reason,now,retry);
        }else{
          const hash=outcome.state==='paid_no_data'?outcome.tx:null;
          if(!d.prepare("UPDATE coink_orders SET state=?,tx=? WHERE id=? AND owner=? AND state='pending'").run(outcome.state,hash,id,who).changes)throw Error('Order changed');
          d.prepare('UPDATE coink_payment_checks SET reason=NULL,checked=?,retry=NULL WHERE id=?').run(now,id);
          stage='linked';
          app.locals.onMarketOutcome?.(id,outcome.state);
          stage='commit';
        }
        return outcome;
      }));
    } catch(error) {
      if(stage==='access')throw error;
      // Only persist bounded categories, never an RPC payload or exception message.
      const category=error instanceof Error&&/SQLITE|no such|constraint/i.test(error.message)?'sqlite':
        error instanceof TypeError?'type':error instanceof RangeError?'range':'other';
      const reason='check_'+stage+'_'+category;
      console.warn('Market order check deferred',reason);
      const now=Date.now();
      db(d=>d.prepare('INSERT INTO coink_payment_checks(id,reason,checked,retry) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET reason=excluded.reason,checked=excluded.checked,retry=excluded.retry')
        .run(row.id,reason,now,now+90000));
      return {state:'pending',reason};
    }
  }
  // Background work reads only the existing authorization. Never replay the provider request.
  async function reconcileDue(){
    const now=Date.now();
    const row=db(d=>d.prepare(pendingSql).get(now,now)) as (Context&{owner:string})|undefined;
    if(!row||running.has(row.id))return;
    running.add(row.id);
    try{await verifyPending(row,row.owner)}finally{running.delete(row.id)}
  }
  app.locals.reconcileMarketOrders=reconcileDue;
  function reading(id:string, who:string, req:Request){
    const r=readings.get(id);
    if(!r || r.owner!==who || r.expires<=Date.now() || !localOK(req))return;
    for(const source of r.sources??[id]){
      const parent=readings.get(source);
      if(!parent || parent.owner!==who || parent.expires<=Date.now())return;
      const row=capability(req,parent.path,who);
      if(!row.ai || !['ready','quote'].includes(row.status))return;
    }
    return r;
  }
  function mount(owner: () => string) {
    mountExtension?.(owner);
    app.use('/api/data-market', (req, res, next) => {
      res.setHeader('Cache-Control', 'private, no-store');
      if (!localOK(req)) return void res.sendStatus(403);
      next();
    });
    app.post('/api/data-market/consent', (req, res) => {
      const { source, enabled } = z
        .object({ source: z.enum(['CoinAnk', 'CryptoQuant', 'SiftingIO', 'SoSoValue']), enabled: z.boolean() })
        .strict()
        .parse(req.body);
      db((d) =>
        d
          .prepare(
            enabled
              ? 'INSERT OR IGNORE INTO coink_source_consent VALUES(?,?)'
              : 'DELETE FROM coink_source_consent WHERE owner=? AND provider=?',
          )
          .run(ownerId(owner()), source),
      );
      res.json({ ok: true });
    });
    app.get('/api/data-market/providers', (req, res) =>
      res.json({
        providers: [...new Set(settings(req,ownerId(owner())).map(a=>a.source))],
        credentials: db((d) => config(d, ownerId(owner())))
          .filter((c) => ['CoinAnk', 'CryptoQuant', 'SiftingIO', 'SoSoValue'].includes(c.source)&&(!(process.env.COINK_PRIVATE_SOURCES??'').split(',').includes(c.source)||finance.some(r=>r.source===c.source&&(!allowed||allowed(req,'market',r.id)))))
          .map((c) => {
            const offers=settings(req,ownerId(owner())).filter(r=>r.source===c.source&&r.method==='api');
            const routes=new Set(offers.map(r=>r.id));
            const last=db(d=>d.prepare('SELECT route,status,MAX(at) AS stamp FROM coink_query_log WHERE owner=? GROUP BY route ORDER BY stamp DESC').all(ownerId(owner())).find(r=>routes.has(String(r.route))));
            return {...c,consent:hasConsent(ownerId(owner()),c.source),aiCount:offers.filter(r=>r.ai&&r.status==='ready').length,last:last?.status,lastAt:last?.stamp};
          }),
      }),
    );
    app.post('/api/data-market/verify',async(req,res)=>{
      const source=z.enum(['CoinAnk', 'CryptoQuant', 'SiftingIO', 'SoSoValue']).parse(req.body.source),who=ownerId(owner());
      if(!db(d=>config(d,who).find(x=>x.source===source)?.personal))return void res.sendStatus(400);
      const r=finance.find(x=>x.source===source&&x.method==='api'&&(source==='CoinAnk'?x.id==='v17-144':source==='CryptoQuant'?x.id==='v17-264':source==='SoSoValue'?x.id==='v17-1337':x.id==='v17-595'));
      if(!r)return void res.sendStatus(404);
      try{await readApi(req,who,r.id,source==='CoinAnk'?{symbol:'BTCUSDT',exchange:'Binance',productType:'SWAP'}:source==='CryptoQuant'?{window:'day',limit:'1'}:source==='SoSoValue'?{}:{limit:'1'});res.json({ok:true})}
      catch(e){if(e instanceof SosoError)return sendProviderError(res,e);res.status(422).json({error:'请核对密钥、套餐及验证端点权限 / Check key and plan access'})}
    });
    app.post('/api/data-market/providers', (req, res) => {
      const body = z
        .object({
          source: z.enum(['CoinAnk', 'CryptoQuant', 'SiftingIO', 'SoSoValue']),
          value: z.union([
            z.literal(''),
            z
              .string()
              .trim()
              .min(8)
              .max(1024)
              .regex(/^[!-~]+$/),
          ]),
        })
        .strict()
        .safeParse(req.body);
      if (!body.success) return void res.status(400).json({ error: 'Invalid configuration' });
      const source=body.data.source;
      if(body.data.value&&allowed&&!finance.some(r=>r.source===source&&allowed(req,'market',r.id)))return void res.sendStatus(403);
      const who = ownerId(owner());
      try {
        const {value} = body.data;
        db(d => databaseTransaction(d, () => {
          // Keep the previous credential and consent together if any step fails.
          if (value) keys(d, who, source);
          keys(d, who, source, value);
          if (keys(d, who, source) !== (value || undefined)) throw Error('Storage verification failed');
          d.prepare('DELETE FROM coink_source_consent WHERE owner=? AND provider=?').run(who, source);
        }));
        res.json({ ok: true });
      } catch {
        res.status(503).json({ code:'provider_storage_failed', error: '未能更新加密存储，原配置未变。请稍后重试 / Encrypted storage update failed. Previous settings retained. Try again later.' });
      }
    });
    app.get(['/api/data-market/catalog', '/api/data-market/offers'], (req, res) => {
      const routes = settings(req, ownerId(owner()));
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ version:'1.10.3', routes });
    });
    app.post('/api/data-market/selection',(req,res)=>{
      const parsed=choice.safeParse(req.body);
      if(!parsed.success)return void res.status(400).json({error:'请选择有效范围 / Invalid range'});
      const who=ownerId(owner());
      for(const [key,r] of readings)if(r.expires<=Date.now())readings.delete(key);
      const selected=selectReading(parsed.data,id=>reading(id,who,req));
      if(!selected)return void res.status(409).json({error:'回执或所选样本不可用 / Receipt or sample unavailable'});
      if(selected.data.length>24000)return void res.status(413).json({error:'样本过长 / Sample too large'});
      if(readings.size>=100)return void res.status(429).json({error:'回执暂存已满，请稍后再试 / Receipt limit reached'});
      const id=randomUUID();
      readings.set(id,selected);
      res.json({id});
    });
    app.post('/api/data-market/query', async (req, res) => {
      const who = ownerId(owner()),
        parsed = input.safeParse(req.body);
      if (!parsed.success) return void res.sendStatus(400);
      const { path: id, params } = parsed.data;
      try {
        res.json(await readApi(req, who, id, params));
      } catch (e) {
        if (e instanceof SosoError) return sendProviderError(res, e);
        const msg = (e as Error).message;
        res
          .status(502)
          .json({ error: /^[\u4e00-\u9fff]+.* \/ [a-zA-Z]/.test(msg) ? msg : '查询失败 / Query failed' });
      }
    });
    app.get(['/api/data-market/account', '/api/data-market/history'], (req, res) => {
      const filters=historyQuery.safeParse(req.query);
      if(!filters.success)return void res.status(400).json({error:'请检查日期或订单编号 / Invalid date or order ID'});
      const who=ownerId(owner());
      const page=db(d=>history(d,who,filters.data));
      const ids=page.orders.filter(o=>o.state==='confirmed'||o.state==='paid_no_data').map(o=>String(o.id));
      const recipients:Map<string,string>|undefined=ids.length?app.locals.marketRecipients?.(req,res,ids):undefined;
      if(res.headersSent)return;
      res.json({...page,allowed:buyer(req),admin:admin(req),orders:page.orders.map(order=>({
        ...order,recipient:recipients?.get(String(order.id)),cachedUntil:recent.get(String(order.id))?.until??null
      }))});
    });
    app.post('/api/data-market/resolve', (req,res)=>{
      if(!buyer(req))return void res.sendStatus(403);
      const {id,outcome,reference}=z.object({id:z.string().uuid(),outcome:z.enum(['received','refund_reported']),
        reference:z.string().trim().min(3).max(100).regex(/^[\p{L}\p{N}_.:# -]+$/u)}).strict().parse(req.body);
      const who=ownerId(owner());
      if(running.has(id)||!db(d=>acknowledgeDelivery(d,who,id,outcome,reference)))
        return void res.status(409).json({error:'订单已变化，请刷新 / Order changed, refresh'});
      app.locals.onMarketOutcome?.(id,outcome);
      res.json({state:outcome});
    });
    app.post('/api/data-market/recover',async(req,res)=>{
      const {id,tx,redeliver}=z.object({redeliver:z.boolean().optional(),id:z.string().uuid(),tx:z.string().regex(/^0x[0-9a-f]{64}$/i).optional()}).strict().parse(req.body);
      const who=ownerId(owner());
      const row=db(d=>d.prepare(`SELECT o.*,c.route,c.params,c.payer,c.authorization,c.expires,c.resultUrl,c.result
        FROM coink_orders o LEFT JOIN coink_order_context c ON c.id=o.id WHERE o.id=? AND owner=?`).get(id,who)) as Context|undefined;
      if(!row)return void res.sendStatus(404);
      if(!buyer(req)||row.route&&!permitted(req,row.route))return void res.sendStatus(403);
      if(running.has(id))return void res.status(409).json({error:'正在核对 / Checking'});
      running.add(id);
      try {
        if(row.state==='pending'){
          return void res.json(await verifyPending(row,who,tx as Parameters<typeof checkBase>[1],true));
        }
        const cached=recent.get(id);
        const canSave=row.route && capability(req,row.route,who).save;
        const deliver=(json:unknown)=>{
          const projection=projectMarketData(json);
          let delivered=false;
          if(redeliver)try{delivered=app.locals.afterMarketRecovery?.(req,id,projection.data,projection.coverage)===true}catch{/* buyer retains access */}
          res.json({state:'confirmed',json,original:originals.get(json as object),coverage:projection.coverage,delivered});
        };
        if(row.state==='confirmed'&&row.result&&canSave)return deliver(restored(row.result));
        if(row.state==='confirmed'&&cached&&cached.until>Date.now())return deliver(cached.json);
        const url=row.resultUrl&&resultLocation(row.route,row.params,row.resultUrl);
        if(!url || !['paid_no_data','confirmed'].includes(row.state))return void res.json({state:row.state,manual:true});
        const json=await query(url,async r=>{
          if(r.status===202)return null;
          if(r.status!==200)throw Error();
          const data=await readJson(r,8000000,true);
          if(processing(data))return null;
          if(!usable(data))throw Error();
          return data;
        });
        assertRequestAccess();
        if(!permitted(req,row.route))return void res.sendStatus(403);
        if(json===null){
          if(row.state==='paid_no_data')markWaiting(id);
          return void res.json({state:row.state,processing:true});
        }
        if(row.state==='paid_no_data'){
          finish(who,id,json,!!canSave&&capability(req,row.route,who).save);
        }
        deliver(json);
      }catch(e){res.status(503).json({error:e instanceof IncompleteResult?e.message:'核对或补取暂未成功。原订单已保留，未发起付款。 / No new payment. Try checking later.'})}
      finally{running.delete(id)}
    });
    app.post('/api/data-market/quote',async(req,res)=>{
      if(!buyer(req))return void res.sendStatus(403);
      const {path,params}=input.parse(req.body);
      if(allowed&&!allowed(req,'payment',path))return void res.sendStatus(403);
      if (permitted(req,path)) {
        let fingerprint:string;
        try { fingerprint=hash(quoteTarget(path,params).url) } catch {return void res.status(400).json({error:'请核对查询参数 / Check parameters'})}
        const existing=db(d=>blocked(d,ownerId(owner()),fingerprint,Date.now()));
        if(existing)return void res.status(409).json({code:'existing_order',orderId:existing.id,error:'已有订单，请先在我的查询中核对 / Check existing order in History'});
      }
      try{res.json(await verifiedQuote(req,owner(),path,params))}catch(error){
        if(error instanceof ProviderHoldError)return void res.status(409).json(error.hold);
        res.status(503).json({error:'未取得可核验的 Base USDC 报价，未付款 / No verified quote. No payment.'});
      }
    });
    app.post('/api/data-market/pay', async (req, res) => {
      if (!buyer(req)) return void res.sendStatus(403);
      const id = z.string().uuid().parse(req.body?.id),
        order = quotes.get(id),
        who = ownerId(owner()),
        now = Date.now();
      if (
        !order ||
        order.q.requirements.scheme !== 'exact' ||
        order.owner !== who ||
        order.q.expires <= now ||
        !order.q.enabled
      )
        return void res.status(409).json({ error: '报价失效 / Expired' });
      const { q, key } = order,
        r = q.requirements;
      if (!permitted(req, order.route) || !displayEnabled(order.route))
        return void res.status(403).json({ error: '此接口已暂停 / Endpoint paused' });
      const proofInput = req.body,
        body = undefined;
      const a = payment402(q, proofInput, now);
      if (!a) return void res.status(400).json({ error: '付款授权不匹配 / Mismatch' });
      app.locals.validateExternalPayment?.(req,id);
      quotes.delete(id);
      assertRequestAccess();
      const expires=Number(a.payload.authorization?.validBefore);
      if(!expires)return void res.sendStatus(400);
      // Another tab may have submitted a signed request since this quote was issued.
      const hold=db(d=>providerHold(d,who,order.route,now));
      if(hold){
        app.locals.onMarketOutcome?.(id,'not_sent');
        return void res.status(409).json(hold);
      }
      const accepted = db(d=>reserveOrder(d,who,key,now,{id,route:order.route,params:order.params,
        payer:a.from,authorization:a.nonce,expires,amount:r.amount,nonce:hash(a.nonce)}));
      if (!accepted) {
        app.locals.onMarketOutcome?.(id,'not_sent');
        const prior=db(d=>blocked(d,who,key,now));
        return void res.status(409).json({code:'existing_order',orderId:prior?.id,error:'请核对已有付款 / Check previous purchase'});
      }
      // No provider request can start before both durable records exist.
      try{app.locals.beforeExternalPayment?.(req,id)}catch(error){
        db(d=>d.prepare("UPDATE coink_orders SET state='failed' WHERE id=? AND owner=? AND state='pending'").run(id,who));
        app.locals.onMarketOutcome?.(id,'not_sent');
        throw error;
      }
      let recoverable=false,waiting=false;
      let issue='request_interrupted';
      running.add(id);
      let tx = '',
        amount = r.scheme === 'exact' ? r.amount : '';
      try {
        const proof = encodePaymentSignatureHeader({
          x402Version: 2,
          accepted: r,
          resource: { url: q.url, description: '', mimeType: 'application/json' },
          payload: a.payload,
          extensions: 'extensions' in a ? a.extensions : undefined,
        });
        const json = await query(
          q.url,
          async (response) => {
            issue=!response.ok?'provider_http_'+response.status:response.headers.has('payment-response')?'invalid_receipt':'missing_receipt';
            const receipt = decodePaymentResponseHeader(response.headers.get('payment-response') ?? '');
            if (
              !receipt.success ||
              receipt.network !== chain ||
              !/^0x[\da-f]{64}$/i.test(receipt.transaction) ||
              (receipt.payer && receipt.payer.toLowerCase() !== a.from.toLowerCase())
            )
              fail('unverified');
            if (receipt.amount != null) {
              if (
                !/^\d{1,12}$/.test(receipt.amount) ||
                BigInt(receipt.amount) > BigInt(r.amount) ||
                (r.scheme === 'exact' && receipt.amount !== r.amount)
              )
                fail('amount');
              amount = receipt.amount;
            }
            tx = receipt.transaction;
            if(response.ok)issue=response.status===202?'processing':'response_unusable';
            const location=resultLocation(order.route,order.params,response.headers.get('Location'));
            recoverable=!!location;
            db(d=>databaseTransaction(d,()=>{
              d.prepare("UPDATE coink_orders SET state='paid_no_data',tx=?,amount=? WHERE id=? AND owner=? AND state='pending'").run(tx,amount,id,who);
              if(location)d.prepare('UPDATE coink_order_context SET resultUrl=? WHERE id=?').run(location,id);
            }));
            if(response.status===202){waiting=true;markWaiting(id);throw Error()}
            if (!response.ok) throw Error();
            return readJson(response, body ? 16000000 : 8000000,true);
          },
          proof,
          body,
        );
        if(processing(json)){issue='processing';waiting=true;markWaiting(id);throw Error()}
        if (!usable(json)) throw Error();
        const storage=finish(who,id,json,q.save && capability(req,order.route,who).save);
        const {data,coverage}=projectMarketData(json);
        assertRequestAccess();
        if (q.ai && capability(req,order.route,who).ai) {
          for (const [k, v] of readings) if (v.expires <= Date.now()) readings.delete(k);
          if (data && data.length <= 24000 && readings.size < 100)
            readings.set(id, { owner: who, path: order.route, expires: Date.now() + 600000, data, coverage });
        }
        let delivered=false;
        try{delivered=app.locals.afterExternalPayment?.(req,id,data,coverage)===true}catch{/* optional delivery must not invalidate a settled order */}
        res.json({ id, at: Date.now(), tx, json, original: originals.get(json), coverage, delivered, storage:{...storage,recoverable}, readable: readings.has(id) });
      } catch (error) {
        if(!tx&&error instanceof Error&&['AbortError','TimeoutError'].includes(error.name))issue='provider_timeout';
        if (tx)
          db((d) =>
            d
              .prepare("UPDATE coink_orders SET state=?,tx=?,amount=? WHERE id=? AND state='pending'")
              .run('paid_no_data', tx, amount, id),
          );
        db(d=>d.prepare('INSERT INTO coink_payment_checks(id,issue) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET issue=excluded.issue').run(id,issue));
        res
          .status(502)
          .json({
            issue,code: tx?'paid_no_data':'payment_unknown', orderId:id, processing:waiting, error: tx&&error instanceof IncompleteResult?'已付款，数据未完整接收，请从原单补取，勿重复付款 / Paid; incomplete response. Retrieve the original order.':waiting?'已付款，供应商处理中，请稍后补取 / Paid. Provider processing; retrieve later.':tx
              ? '已付但无可用数据 / Paid without usable data'
              : '付款待核对，请勿重试 / Payment pending, do not retry',
          });
      } finally {running.delete(id)}
    });
  }
  return {
    mount,reconcileDue,
    externalCatalog:(req:Request,scope:string)=>settings(req,ownerId(scope)).filter(r=>r.status!=='paused'&&displayEnabled(r.id)&&(!allowed||allowed(req,'agent',r.id))),
    orderState:(scope:string,id:string)=>{const who=ownerId(scope);return db(d=>d.prepare('SELECT state FROM coink_orders WHERE owner=? AND id=?').get(who,id)?.state)},
    externalQuery:async(req:Request,scope:string,id:string,params:Record<string,string>)=>projectMarketData((await readApi(req,ownerId(scope),id,params)).json),
    externalQuote:verifiedQuote,
    activeQuote:(id:string)=>quotes.get(id)?.q,
    directory,
    research,
    available: (req:Request)=>{if(!buyer(req))return [];const canPay=filterFor(req,'payment'),propose=filterFor(req,'proposal');return settings(req,hash('')).filter(r=>r.status==='quote'&&canPay(r.id)&&propose(r.id)).map(r=>r.id)},
    offerRoute: async (req: Request, route: string): Promise<Route402 | undefined> => {
      if (!permitted(req, route) || !displayEnabled(route) || !filterFor(req, 'proposal')(route)) return;
      const a = finance.find((r) => r.id === route)!;
      return {
        path: route,
        provider: a.source,
        description: a.title,
        description_en: a.title,
        category: a.category,
        enabled: true,
        allowed_params:a.fields,
        required_params:a.required,
        fixed: true,
        method: 'GET',
        price_usdc: String(a.price),
        ai: capability(req, route, hash('')).ai,
        save: false,
      };
    },
    receipt: (id: string, scope: string, req: Request) => {
      const r=reading(id,ownerId(scope),req);
      if(!r)return;
      const routes=(r.sources??[id]).map(key=>finance.find(v=>v.id===readings.get(key)?.path)!);
      return { path:r.path,source:routes.map(a=>a.source).join(' / '),metric:routes.map(a=>a.title).join(' / '),
        data:r.data,coverage:r.coverage,question:r.question };
    },
  };
}
