import dns from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { AsyncLocalStorage } from 'node:async_hooks';

export type PublicTextReader = (value: string, timeoutMs: number) => Promise<{ url: URL; text: string; contentType: string }>;
const platformReader = new AsyncLocalStorage<PublicTextReader>();
export const withPublicTextReader = <T>(reader: PublicTextReader, action: () => T): T => platformReader.run(reader, action);

const sensitiveQuery = /(?:api[_-]?key|access[_-]?token|auth|authorization|credential|password|secret|signature)/i;
const textType = /^(?:text\/[\w.+-]+|application\/(?:json|xml|xhtml\+xml))(?:\s*;|$)/i;

export function publicUrl(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || [...url.searchParams.keys()].some(key => sensitiveQuery.test(key))) throw new Error('链接必须是无凭据的公开 HTTP(S) 地址，且不能携带敏感查询参数');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new Error('不允许访问本机或局域网地址');
  if(isIP(host)&&!isPublicAddress(host))throw new Error('不允许访问本机、局域网或保留地址');
  url.hash = '';
  return url;
}

export function isPublicAddress(value: string) {
  try {
    let address = ipaddr.parse(value);
    if (address.kind() === 'ipv6') {
      const ipv6 = address as ipaddr.IPv6;
      if (ipv6.zoneId) return false;
      if (ipv6.isIPv4MappedAddress()) address = ipv6.toIPv4Address();
      // Only globally routed IPv6 unicast; exclude transition and special ranges.
      else if (!ipv6.match(ipaddr.parse('2000::') as ipaddr.IPv6, 3)) return false;
    }
    return address.range() === 'unicast';
  } catch { return false; }
}

export function decodePublicText(bytes:Uint8Array,contentType:string){
 const charset=contentType.match(/charset\s*=\s*["']?([^\s;"']+)/i)?.[1]?.toLowerCase();
 if(charset&&!['utf-8','utf8','us-ascii'].includes(charset))throw new Error('页面编码不支持，请提供UTF-8正文或粘贴转换后的内容');
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new Error('页面不是有效的UTF-8文本，未将损坏字符当成已读取材料');}
}

/** Resolve once, then pin the socket lookup to those validated addresses. */
export async function readPublicText(value: string, timeoutMs = 12000) {
  const url = publicUrl(value);
  const reader = platformReader.getStore();
  if (reader) return reader(url.href, timeoutMs);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = controller.signal;
  let agent: http.Agent | https.Agent | undefined;
  try {
    const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await new Promise<LookupAddress[]>((resolve, reject) => {
      const aborted = () => reject(new Error('页面读取超时'));
      signal.addEventListener('abort', aborted, { once: true });
      dns.lookup(host, { all: true, verbatim: true }).then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted));
    });
    signal.throwIfAborted();
    if (!addresses.length || addresses.some(row => !isPublicAddress(row.address))) throw new Error('不允许访问本机、局域网或保留地址');
    // A dedicated agent deliberately ignores environment proxies: a proxy could resolve
    // the hostname again and bypass the pinned destination. Host and TLS SNI stay intact.
    const secure = url.protocol === 'https:';
    agent = secure ? new https.Agent({ keepAlive: false, maxSockets: 1 }) : new http.Agent({ keepAlive: false, maxSockets: 1 });
    return await new Promise<{ url: URL; text: string; contentType: string }>((resolve, reject) => {
      const request = (secure ? https : http).request(url, {
        agent, signal,
        lookup: ((_hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
          if (options.all) callback(null, addresses);
          else callback(null, addresses[0].address, addresses[0].family);
        }) as typeof import('node:dns').lookup,
        headers: { Accept: 'text/html,text/plain,text/markdown,application/json;q=0.9', 'Accept-Encoding': 'identity' },
      }, response => {
        const fail = (message: string) => { response.destroy(); reject(new Error(message)); };
        const status = response.statusCode ?? 0, contentType = response.headers['content-type'] ?? '';
        if (status >= 300 && status < 400) { fail('链接跳转未读取，请直接提供最终公开地址'); return; }
        if (status < 200 || status >= 300) { fail(`页面读取失败（HTTP ${status}）`); return; }
        if (contentType && !textType.test(contentType)) { fail('链接内容类型不支持，只接受文本或 HTML'); return; }
        if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') { fail('页面未提供未压缩文本，请粘贴策略内容'); return; }
        if (Number(response.headers['content-length']) > 1_000_000) { fail('页面超过 1 MB 限制'); return; }
        const chunks: Buffer[] = []; let bytes = 0;
        response.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 1_000_000) { fail('页面超过 1 MB 限制'); return; }
          chunks.push(chunk);
        });
        response.on('end', () => {try{resolve({ url, text:decodePublicText(Buffer.concat(chunks),contentType), contentType });}catch(error){reject(error);}});
        response.on('error', reject);
      });
      request.on('error', reject);
      request.end();
    });
  } catch (error) {
    if (signal.aborted) throw new Error('页面读取超时，请稍后重试或粘贴策略内容');
    if (error instanceof Error && /^(链接|页面|不允许)/.test(error.message)) throw error;
    throw new Error('公开页面无法直接连接，请检查链接或粘贴策略内容');
  } finally { clearTimeout(timer); agent?.destroy(); }
}
