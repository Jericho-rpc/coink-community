import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import rows from '../shared/finance17.json' with { type: 'json' };
import { providers, targetURL, direct, type DataCapability, type DataOffer } from '../shared/providers17.ts';
import type { SyncDatabase } from './platform-storage.ts';
export const finance = rows.filter((r) => providers.some((n) => n === r.source));
const apiNames: Record<string, string> = {
  CoinAnk: 'COINANK',
  CryptoQuant: 'CRYPTOQUANT',
  SiftingIO: 'SIFTING',
  SoSoValue: 'SOSOVALUE',
};
const has = (list: string, id: string) => (process.env['COINK_DATA_' + list] || '').split(',').includes(id);
const master = () => process.env.COINK_DATA_ENCRYPTION_KEY;
export function keys(d: SyncDatabase, who: string, source: string, change?: string) {
  if (!Object.hasOwn(apiNames, source)) return;
  d.exec(
    'CREATE TABLE IF NOT EXISTS coink_source_keys(owner TEXT,provider TEXT,sealed TEXT,PRIMARY KEY(owner,provider))',
  );
  if (change === '') {
    d.prepare('DELETE FROM coink_source_keys WHERE owner=? AND provider=?').run(who, source);
    return;
  }
  const data = d.prepare('SELECT sealed FROM coink_source_keys WHERE owner=? AND provider=?').get(who, source) as
    { sealed: string } | undefined;
  if (!data && !change) return;
  const secret = master();
  if (!secret || secret.length < 32) throw Error('Storage unavailable');
  const key = createHash('sha256').update(secret).digest(),
    aad = Buffer.from(who + ':' + source);
  if (change) {
    const iv = randomBytes(12),
      c = createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(aad);
    const content = Buffer.concat([c.update(Buffer.from(change, 'utf8')), c.final()]);
    d.prepare('INSERT OR REPLACE INTO coink_source_keys VALUES(?,?,?)').run(
      who,
      source,
      Buffer.concat([iv, c.getAuthTag(), content]).toString('base64'),
    );
    return;
  }
  const blob = Buffer.from(data!.sealed, 'base64'),
    c = createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12));
  c.setAAD(aad);
  c.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([c.update(blob.subarray(28)), c.final()]).toString();
}
export function controls(d: SyncDatabase) {
  d.exec(
    'CREATE TABLE IF NOT EXISTS coink_source_policy(provider TEXT PRIMARY KEY,enabled INTEGER,allow_ai INTEGER,daily INTEGER,plan TEXT)',
  );
  const policies = d.prepare('SELECT provider,enabled,allow_ai,daily,plan FROM coink_source_policy').all();
  return providers.map((source) => {
    const r = policies.find((p) => p.provider === source);
    return {
      source,
      enabled: r ? !!r.enabled : true,
      allowAI: r ? !!r.allow_ai : true,
      daily: Number(r?.daily || 0),
      plan: String(r?.plan || ''),
    };
  });
}
export function config(d: SyncDatabase, who: string) {
  return controls(d).map((p) => {
    let personal=false, platform=false, storageError=false;
    try {
      personal=!!keys(d,who,p.source);
      platform=!!keys(d,'platform',p.source) || !!process.env['COINK_DATA_'+apiNames[p.source]+'_KEY'];
    } catch {storageError=true}
    return {
    ...p,
    personal,platform,storageError,
    writable: !storageError && Object.hasOwn(apiNames, p.source) && (master()?.length || 0) >= 32,
  }});
}
export function offer(a: DataCapability, settings: ReturnType<typeof config>, allowed: boolean, community=false): DataOffer {
  const key = settings.find((s) => s.source === a.source),
    enabled = displayEnabled(a.id),
    api = a.method === 'api' && Object.hasOwn(apiNames, a.source),
    platform = key?.platform && has('DISPLAY', a.id);
  return {
    ...a,
    reason: !allowed
      ? 'permission'
      : !key?.enabled
        ? 'maintenance'
        : api && !key.writable && !platform && !key.personal
          ? 'configuration'
          : undefined,
    status:
      !allowed || !key?.enabled
        ? 'paused'
        : direct.includes(a.id)
          ? 'quote'
          : !api
            ? 'pending'
            : key?.personal || platform
              ? 'ready'
              : 'key',
    save: enabled && has('SAVE', a.id),
    ai: !!key?.allowAI && enabled && ((community && a.source !== 'SoSoValue' && process.env.COINK_DATA_AI===undefined && (direct.includes(a.id) || (api && process.env.COINK_DATA_PERSONAL_AI===undefined))) || has('AI', a.id) || (!!key?.personal && api && has('PERSONAL_AI', a.id))),
  };
}
const eligible = new Set(finance.map((row) => row.id));
export const displayEnabled = (id: string) => eligible.has(id);
export function apiTarget(a: DataOffer, params: Record<string, string>, personal?: string) {
  const source = a.source,
    token = personal || process.env['COINK_DATA_' + apiNames[source] + '_KEY'];
  if (a.status !== 'ready' || !token || !a.path.startsWith('/')) throw Error();
  const hosts: Record<string, string> = {
    CoinAnk: 'https://open-api.coinank.com',
    SiftingIO: 'https://api.sifting.io',
    SoSoValue: 'https://openapi.sosovalue.com/openapi/v1',
    CryptoQuant:
      a.version === '情绪'
        ? 'https://consensus.cryptoquant.com/api/v1'
        : 'https://api.cryptoquant.com/' + (a.version === 'V2' ? 'v2' : 'v1'),
  };
  const url = targetURL(a, hosts[source], params);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (source === 'SoSoValue') headers['x-soso-api-key'] = token;
  else headers[source === 'CoinAnk' ? 'apikey' : source === 'SiftingIO' ? 'X-API-Key' : 'Authorization'] = [
    'CoinAnk',
    'SiftingIO',
  ].includes(source)
    ? token
    : 'Bearer ' + token;
  return { url, headers };
}
