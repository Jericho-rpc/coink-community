import { createHash, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { chartTools } from './chart-assistant.ts';
import { modelProtocol, modelRequestUrl, ModelResponseError, type ModelProtocol } from './model-protocol.ts';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from './platform-storage.ts';
import type { ModelCapability } from '../shared/model-capability.ts';

// Bump the adapter version when request/replay conventions change. The schema
// digest also invalidates observations whenever the actual chart tools change.
export const MODEL_PROBE_VERSION = 'chart-protocol-roundtrip-v1';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const schemaDigest = digest(JSON.stringify({ adapter: MODEL_PROBE_VERSION, tools: chartTools }));
export type CapabilityBinding = { key: string; protocol: ModelProtocol };
export function capabilityBinding(baseUrl: string, model: string, credential: string): CapabilityBinding {
  const protocol = modelProtocol(baseUrl, model), url = modelRequestUrl(new URL(baseUrl).toString().replace(/\/+$/, ''), protocol);
  return { protocol, key: digest(JSON.stringify({ protocol, url, model, credential: digest(credential), schemaDigest })) };
}
const reason = z.enum(['verified', 'forced-tool-missing', 'invalid-tool-envelope', 'protocol-changed', 'probe-mismatch']);
type Reason = z.infer<typeof reason>;
const entrySchema = z.object({ key: z.string().regex(/^[a-f0-9]{64}$/), generation: z.number().int().positive().safe(),
  protocol: z.enum(['responses', 'chat-completions']), schemaDigest: z.string().regex(/^[a-f0-9]{64}$/),
  probeVersion: z.string().min(1).max(96), status: z.enum(['available', 'unavailable']), scope: z.enum(['tools', 'protocol']),
  evidence: z.enum(['none', 'forced-tool-observed', 'tool-roundtrip']), reason,
  checkedAt: z.number().int().nonnegative().safe(), source: z.enum(['explicit-probe', 'runtime']),
  callIds: z.array(z.string().uuid()).max(2),
}).strict();
type Entry = z.infer<typeof entrySchema>;
const stateSchema = z.object({ version: z.literal(1), entries: z.array(entrySchema).max(256), history: z.array(entrySchema).max(500) }).strict()
  .refine(row => new Set(row.entries.map(entry => entry.key)).size === row.entries.length);
export const modelCapabilitiesStateSchema = stateSchema;
const path = () => resolve(process.env.DATA_DIR ?? 'data', 'model-capabilities.json');
export class ModelCapabilityError extends ModelResponseError {
  constructor(message: string) { super(message); this.name = 'ModelCapabilityError'; }
}
const storageFailure = () => new ModelCapabilityError('模型能力记录不可读或无法保存，模型暂不可用；请维护者检查后重新测试。');
function read() {
  try { const raw = readFileSync(path(), 'utf8'); if (Buffer.byteLength(raw) > 2_000_000) throw Error(); return stateSchema.parse(JSON.parse(raw)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1 as const, entries: [], history: [] }; throw storageFailure(); }
}
function save(state: z.infer<typeof stateSchema>) {
  const target = path(), temp = `${target}.${randomUUID()}.tmp`;
  try { const text = JSON.stringify(stateSchema.parse(state)); if (Buffer.byteLength(text) > 2_000_000) throw Error();
    mkdirSync(dirname(target), { recursive: true }); writeFileSync(temp, text, { encoding: 'utf8', mode: 0o600, flush: true }); renameSync(temp, target);
  } catch { throw storageFailure(); }
}
const find = (binding: CapabilityBinding) => read().entries.find(row => row.key === binding.key);
const obsolete=(e:Entry|undefined)=>e?.status==='unavailable'&&e.source==='explicit-probe';
export type CapabilityTicket = { binding: CapabilityBinding; generation: number };
export function capabilityTicket(binding: CapabilityBinding): CapabilityTicket { return { binding, generation: find(binding)?.generation ?? 0 }; }
export function assertCapability(binding: CapabilityBinding, tools: boolean) {
  const entry = find(binding);
  if (!obsolete(entry) && entry?.status === 'unavailable' && (tools || entry.scope === 'protocol')) throw new ModelCapabilityError(
    entry.scope === 'protocol' ? '模型协议能力已变化，模型暂不可用；请重新测试模型能力后恢复。' : '模型工具能力已变化，自动画线暂不可用；请重新测试模型能力后恢复。');
}
function commit(ticket: CapabilityTicket, change: Pick<Entry, 'status' | 'scope' | 'evidence' | 'reason' | 'source'>, callIds: string[], explicit: boolean) {
  const state = read(), current = state.entries.find(row => row.key === ticket.binding.key);
  // A late, weaker failure cannot relax an established protocol-wide block.
  // Its failed provider call remains in the separate governance receipts.
  if (change.status === 'unavailable' && change.scope === 'tools' && !obsolete(current) && current?.status === 'unavailable' && current.scope === 'protocol') return;
  if (change.status === 'available') {
    if ((current?.generation ?? 0) !== ticket.generation) throw new ModelCapabilityError('模型能力记录已在本轮期间变化，未采用过期成功结果；请重新测试。');
    if (!explicit && !obsolete(current) && current?.status === 'unavailable') throw new ModelCapabilityError('模型能力暂不可用，普通回答不能解除门禁；请重新测试。');
    if (!explicit && current?.status === 'available') return;
  }
  if (!current && state.entries.length >= 256) throw storageFailure();
  const entry: Entry = { ...change, key: ticket.binding.key, protocol: ticket.binding.protocol, schemaDigest,
    probeVersion: MODEL_PROBE_VERSION, generation: (current?.generation ?? 0) + 1, checkedAt: Date.now(), callIds: callIds.slice(-2) };
  state.entries = [...state.entries.filter(row => row.key !== entry.key), entry]; state.history = [...state.history, entry].slice(-500); save(state);
}
export function observeCapability(ticket: CapabilityTicket, callId: string) {
  commit(ticket, { status: 'available', scope: 'tools', evidence: 'forced-tool-observed', reason: 'verified', source: 'runtime' }, [callId], false);
}
export function rejectCapability(ticket: CapabilityTicket, scope: 'tools' | 'protocol', issue: Reason, callId: string, explicit = false): never {
  commit(ticket, { status: 'unavailable', scope, evidence: 'none', reason: issue, source: explicit ? 'explicit-probe' : 'runtime' }, [callId], explicit);
  throw new ModelCapabilityError(scope === 'tools' ? '模型未遵守工具协议，自动画线暂不可用；未采用普通文本，请重新测试模型能力。' : '模型响应协议已不兼容，模型暂不可用；未采用该回答，请重新测试模型能力。');
}
export function confirmCapabilityProbe(ticket: CapabilityTicket, callIds: string[]) {
  commit(ticket, { status: 'available', scope: 'tools', evidence: 'tool-roundtrip', reason: 'verified', source: 'explicit-probe' }, callIds, true);
}
export function capabilitySnapshot(binding: CapabilityBinding): ModelCapability {
  try { const entry = find(binding); return entry && !obsolete(entry) ? { status: entry.status, version: entry.generation, evidence: entry.evidence, reason: entry.reason, checkedAt: entry.checkedAt }
    : { status: 'unprobed', version: 0, evidence: 'none', reason: 'not-probed' }; }
  catch { return { status: 'unavailable', version: 0, evidence: 'none', reason: 'state-unavailable' }; }
}
// One storage/config identity owns one explicit probe. Health only reads state.
const probes = new Set<string>();
export async function withCapabilityProbe<T>(binding: CapabilityBinding, action: (ticket: CapabilityTicket) => Promise<T>): Promise<T> {
  const key = path() + ':' + binding.key;
  if (probes.has(key)) throw new ModelCapabilityError('模型能力测试正在进行，请等待本次结果，未重复发送探测。');
  probes.add(key); try { return await action(capabilityTicket(binding)); } finally { probes.delete(key); }
}
