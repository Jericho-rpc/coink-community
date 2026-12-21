import { coinkEnv } from '../../shared/legacy-coink.ts';
import { mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync, rmSync } from '../../server/platform-storage.ts';
import { resolve, dirname, join, basename } from 'node:path';
import { workspaceId } from '../../server/workspace-context.ts';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { modelDefaults, modelApiKey, modelCapabilityStatus, modelCredentialStatus } from '../../server/model-config.ts';
import { hostedPublicSettings, hostedStoredSettings } from '../../server/hosted-model.ts';
import { modelDestination } from '../../shared/model-destination.ts';
import { StorageReadLimitError } from '../../server/storage-read-limit.ts';
import { retainResource, resourceIsRetained } from '../../server/resource-lease.ts';
import { RuntimeError } from '../../server/runtime-error.ts';
import { assertRequestAccess } from '../../server/request-access.ts';
import { workspacePreferencesSchema } from '../../shared/workspace-preferences.ts';
import { WORKSPACE_LIMIT_BYTES } from '../../shared/storage-budget.ts';
import { archivedAttachmentSchema as attachmentSchema } from '../../shared/attachment.ts';
import type { Alert, ExchangeConfig, JournalEntry, Plan, Position, Session, Settings, PublicSettings, PublicExchangeConfig, AnalysisRequestReceipt } from '../../shared/types.ts';
import type { AutomationJob, AutomationRun, AutomationRequest, LocalNotification, PersonalStrategy, StrategyEvent, StrategyCreationRequest } from '../../shared/runtime.ts';
import type { SavedResearchReport, ResearchRequestReceipt } from '../../shared/research.ts';

export const defaultSettings: Settings = { ...modelDefaults(), riskPercent: 1, accountBalance: 10000, theme: 'dark', displayLocale: 'zh-CN', timeZone: 'UTC' };
export type StoreData = { settings: Settings; exchangeConfig: ExchangeConfig; plans: Plan[]; alerts: Alert[]; positions: Position[]; journal: JournalEntry[]; sessions: Session[]; strategies: PersonalStrategy[]; strategyEvents: StrategyEvent[]; strategyRequests?: StrategyCreationRequest[]; automations: AutomationJob[]; automationRuns: AutomationRun[]; notifications: LocalNotification[]; reports: SavedResearchReport[]; automationRequests?: AutomationRequest[]; researchRequests?: ResearchRequestReceipt[]; analysisRequests?: AnalysisRequestReceipt[]; recordRequests?: {id:string;collection:'plans'|'alerts'|'positions'|'journal';fingerprint:string;resourceId:string}[]; importBatches?: {id:string;requestKey:string;kind:'positions'|'journal';recordIds:string[];createdAt:number}[] };
const empty = (): StoreData => ({ settings: { ...defaultSettings }, exchangeConfig: { exchange: 'binance', apiKey: '', apiSecret: '', label: '', lastSyncAt: null, lastStatus: 'never' }, plans: [], alerts: [], positions: [], journal: [], sessions: [], strategies: [], strategyEvents: [], automations: [], automationRuns: [], notifications: [], reports: [] });
const storedRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const finiteStoredValue = (_key: string, value: unknown) => {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Invalid stored number');
  return value;
};
export function parseStoredObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text, finiteStoredValue);
  if (!storedRecord(value)) throw new Error('Stored data must be an object');
  return value;
}
export function serializeStoredObject(value: object, space?: number): string {
  return JSON.stringify(value, finiteStoredValue, space);
}
export function assertUniqueStoredIds(value: unknown): void {
  if (!Array.isArray(value)) throw new Error('Invalid stored collection');
  const ids = new Set<string>();
  for (const row of value) {
    if (!storedRecord(row) || typeof row.id !== 'string' || !row.id || ids.has(row.id)) throw new Error('Invalid stored identity');
    ids.add(row.id);
  }
}
function assertStoreIdentities(data: StoreData) {
  for (const key of ['plans', 'alerts', 'positions', 'journal', 'sessions', 'strategies', 'strategyEvents', 'automations', 'automationRuns', 'notifications', 'reports'] as const) assertUniqueStoredIds(data[key]);
  for (const key of ['importBatches', 'automationRequests', 'recordRequests', 'researchRequests', 'analysisRequests', 'strategyRequests'] as const) if (data[key] !== undefined) assertUniqueStoredIds(data[key]);
  for (const session of data.sessions) assertUniqueStoredIds(session.messages);
}
export class PersistenceError extends Error {
  constructor(message = '工作区保存失败，未保存的修改已撤回。请检查磁盘空间、目录权限及数据有效性，恢复后可重试。') { super(message); }
}
type WorkspaceEntry = {
  data: StoreData; committed: string; bytes: number; active: number; rejected: boolean;
  mutable: boolean; persisted: boolean; baseSettings: Settings; latestSettings: Settings;
};
const settingsBytes = (s: Settings) => Buffer.byteLength(serializeStoredObject({settings:s}, 2));
// A failed tenant may be evicted. Hold only a receipt, not its history.
function receipt(entry: WorkspaceEntry) {
  const preferences = JSON.stringify(entry.latestSettings, Object.keys(entry.latestSettings).sort());
  return createHash('sha256').update(String(entry.persisted)).update(entry.committed).update(preferences).digest('hex');
}
function restore(entry: WorkspaceEntry) {
  entry.data = JSON.parse(entry.committed);
  entry.data.settings = { ...entry.latestSettings };
}
function writeAtomic(path: string, serialized: string) {
  const temp = path + '.' + process.pid + '.tmp';
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(temp, serialized, { encoding: 'utf8', mode: 0o600, flush: true });
    renameSync(temp, path);
  } catch (error) {
    try { rmSync(temp, { force: true }); } catch { /* Keep the committed copy. */ }
    throw error;
  }
  try { chmodSync(path, 0o600); } catch { /* ACLs are controlled by the host. */ }
}
export class WorkspaceStorageLimitError extends RuntimeError {
  constructor(readonly usedBytes: number) {
    super(413, 'workspace_storage_limit', '工作区超过16MiB保存上限，本次修改未保存。请先导出并删除不再需要的资料；既有超限资料可分步缩减。正在使用旧工作区的操作结束后可以继续清理，无需重启服务。');
  }
}
/** A rejected save has discarded its live objects. Error handlers must not
 * mutate those objects again while another lease can still hold them. */
export function isStoreWriteBlocked(error: unknown): boolean {
  return error instanceof PersistenceError || error instanceof WorkspaceStorageLimitError
    || error instanceof RuntimeError && ['workspace_cache_busy', 'account_required'].includes(error.code);
}
export class Store {
  private baseEntry: WorkspaceEntry;
  private readonly basePath: string;
  private readonly tenantData = new Map<string, WorkspaceEntry>();
  private readonly failed = new Map<string, string>();
  private readonly maxEntries: number;
  private readonly maxSerializedBytes: number;
  private evictions = 0;
  private rollbacks = 0;
  private oversizedUses = 0;
  assertAvailable() {
    const id = workspaceId(), entry = id ? this.tenantData.get(id) : this.baseEntry;
    try { assertRequestAccess(); }
    catch (error) {
      // A handler may hold a mutable reference across an await. Discard its
      // uncommitted objects immediately, and quarantine all remaining holders
      // until their leases settle, so another request cannot save stale edits.
      if (entry && resourceIsRetained(entry)) {
        restore(entry); entry.rejected = entry.active > 0; this.rollbacks++;
      }
      throw error;
    }
    if (entry?.rejected) throw new PersistenceError();
    const previous = this.failed.get(this.path);
    if (previous) {
      if (entry?.active) throw new PersistenceError();
      // Reopen only after all old holders have left. Never repair a missing,
      // damaged or divergent snapshot by writing a stale in-memory version.
      let disk: WorkspaceEntry;
      try { disk = this.read(this.path); } catch { throw new PersistenceError(); }
      if (receipt(disk) !== previous)
        throw new PersistenceError('工作区磁盘状态已变化，未覆盖现有文件。请核对备份后重启。');
      if (id) this.tenantData.delete(id);
      else this.baseEntry = disk;
      this.failed.delete(this.path);
    }
  }
  get path() {
    const id = workspaceId();
    return id ? this.pathForWorkspace(id) : this.basePath;
  }
  get data(): StoreData {
    this.assertAvailable();
    return this.entry().data;
  }
  set data(value: StoreData) {
    this.assertAvailable();
    this.entry().data = value;
  }
  private readonly onCommit?: (id:string, data:StoreData)=>void;
  private notifyCommit(data: StoreData) {
    const id=workspaceId();
    if (id && this.onCommit) try { this.onCommit(id,data); } catch { console.warn('调度索引更新失败，工作区已保存。'); }
  }
  constructor(path = resolve(process.env.DATA_DIR ?? 'data', 'workspace.json'), options: { maxEntries?: number; maxSerializedBytes?: number; onCommit?: (id:string, data:StoreData)=>void } = {}) {
    this.onCommit = options.onCommit;
    this.basePath = resolve(path);
    this.maxEntries = options.maxEntries ?? 8;
    this.maxSerializedBytes = options.maxSerializedBytes ?? 8 * 1024 * 1024;
    if (![this.maxEntries, this.maxSerializedBytes].every(value => Number.isSafeInteger(value) && value > 0)) throw new Error('Invalid workspace cache budget');
    this.baseEntry = this.read(this.basePath);
  }
  private makeEntry(data: StoreData, persisted = true): WorkspaceEntry {
    const committed = serializeStoredObject(data, 2);
    return { data, committed, bytes: Buffer.byteLength(committed, 'utf8') * 2, active: 0, rejected: false,
      mutable: false, persisted, baseSettings: {...data.settings}, latestSettings: {...data.settings} };
  }
  private bytes() { return [...this.tenantData.values()].reduce((sum, entry) => sum + entry.bytes, 0); }
  private trim(reservedBytes = 0, reservedEntries = 0, except?: WorkspaceEntry) {
    while (this.tenantData.size + reservedEntries > this.maxEntries || this.bytes() + reservedBytes > this.maxSerializedBytes) {
      const oldest = [...this.tenantData].find(([, entry]) => entry.active === 0 && entry !== except);
      if (!oldest) break;
      this.tenantData.delete(oldest[0]); this.evictions++;
    }
  }
  private busy(): never {
    throw new RuntimeError(503, 'workspace_cache_busy', '当前工作区缓存正在被其他操作使用，暂无法安全载入或扩展资料。请保留草稿，等待当前操作结束后重试；没有淘汰在途资料。', 5);
  }
  private retain(entry: WorkspaceEntry, tenant: boolean) {
    const retained = retainResource(entry, () => {
      entry.active++;
      return () => {
        entry.active--;
        if (entry.active === 0) {
          // No callback may retain mutable references after its lease. Discard
          // uncommitted edits on error; never evict them as if they were saved.
          let dirty = entry.rejected;
          if (entry.mutable && !dirty) {
            try {
              dirty = serializeStoredObject(entry.data.settings) !== serializeStoredObject(entry.latestSettings)
                || serializeStoredObject({ ...entry.data, settings: entry.baseSettings }, 2) !== entry.committed;
            } catch { dirty = true; }
          }
          if (dirty) { restore(entry); this.rollbacks++; }
          entry.mutable = false;
          entry.rejected = false;
          if (tenant) this.trim();
        }
      };
    });
    if (tenant && !retained) throw new RuntimeError(503, 'workspace_lease_required', '租户工作区操作缺少明确的使用期，已拒绝读写以保护在途资料。');
  }
  private entry(mutable = true): WorkspaceEntry {
    const id = workspaceId();
    if (!id) { this.retain(this.baseEntry, false); this.baseEntry.mutable ||= mutable; return this.baseEntry; }
    let entry = this.tenantData.get(id);
    if (!entry) {
      this.trim(0, 1);
      if (this.tenantData.size >= this.maxEntries || this.bytes() >= this.maxSerializedBytes) this.busy();
      const candidate = this.read(this.pathForWorkspace(id));
      this.trim(candidate.bytes, 1);
      // One large legacy workspace can be inspected in isolation and is removed
      // at release. Never admit it alongside another active tenant's objects.
      if (candidate.bytes > this.maxSerializedBytes) {
        if (this.tenantData.size) this.busy();
        this.oversizedUses++;
      } else if (this.bytes() + candidate.bytes > this.maxSerializedBytes) this.busy();
      this.tenantData.set(id, candidate); entry = candidate;
    }
    this.tenantData.delete(id); this.tenantData.set(id, entry);
    this.retain(entry, true); entry.mutable ||= mutable;
    return entry;
  }
  cacheStats() {
    return { entries: this.tenantData.size, serializedBytes: this.bytes(), maxEntries: this.maxEntries,
      maxSerializedBytes: this.maxSerializedBytes, activeUses: [...this.tenantData.values()].reduce((sum, entry) => sum + entry.active, 0),
      baseSerializedBytes: this.baseEntry.bytes, evictions: this.evictions, rollbacks: this.rollbacks, oversizedUses: this.oversizedUses,
      measurement: 'workspace-plus-committed-json-utf8-bytes' as const };
  }
  private pathForWorkspace(id: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('工作区标识无效');
    return join(dirname(this.basePath), 'tenants', id, basename(this.basePath));
  }
  private read(path: string): WorkspaceEntry {
    try {
      const parsed = parseStoredObject(readFileSync(path, 'utf8')) as Partial<StoreData>;
      for (const key of ['settings', 'exchangeConfig'] as const) if (parsed[key] !== undefined && !storedRecord(parsed[key])) throw new Error('Invalid stored configuration');
      const data = { ...empty(), ...parsed, settings: { ...defaultSettings, ...parsed.settings }, exchangeConfig: { ...empty().exchangeConfig, ...parsed.exchangeConfig } };
      if (coinkEnv(process.env, 'COINK_EDITION') === 'commercial') data.settings = hostedStoredSettings(data.settings);
      assertStoreIdentities(data);
      for (const session of data.sessions) {
        if (!Array.isArray(session.messages) || session.messages.some(message => !storedRecord(message)
          || typeof message.id !== 'string' || !message.id || !['user', 'assistant'].includes(message.role)
          || typeof message.content !== 'string' || !Number.isFinite(message.createdAt) || message.attachment !== undefined && (message.role !== 'user' || !attachmentSchema.safeParse(message.attachment).success))) throw new Error('Invalid stored messages');
      }
      if (data.automationRequests !== undefined && (!Array.isArray(data.automationRequests) || data.automationRequests.some(row => !storedRecord(row)
        || typeof row.id !== 'string' || !['create', 'run'].includes(row.kind) || typeof row.fingerprint !== 'string' || typeof row.resourceId !== 'string'))) throw new Error('Invalid stored automation requests');
      if (data.recordRequests !== undefined && (!Array.isArray(data.recordRequests) || data.recordRequests.some(row => !storedRecord(row)
        || typeof row.id !== 'string' || !['plans', 'alerts', 'positions', 'journal'].includes(row.collection) || typeof row.fingerprint !== 'string' || typeof row.resourceId !== 'string'))) throw new Error('Invalid stored record requests');
      if (data.researchRequests !== undefined && (!Array.isArray(data.researchRequests) || data.researchRequests.some(row => !storedRecord(row)
        || typeof row.id !== 'string' || typeof row.requestKey !== 'string'
        || row.status !== undefined && !['running', 'completed', 'failed', 'interrupted'].includes(row.status)
        || row.createdAt !== undefined && (!Number.isSafeInteger(row.createdAt) || row.createdAt <= 0)
        || row.error !== undefined && typeof row.error !== 'string'))) throw new Error('Invalid stored research requests');
      if (data.analysisRequests !== undefined && (!Array.isArray(data.analysisRequests) || data.analysisRequests.some(row => !storedRecord(row)
        || typeof row.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id)
        || !['running', 'completed', 'failed', 'interrupted'].includes(row.status) || !Number.isSafeInteger(row.createdAt) || row.createdAt <= 0
        || row.error !== undefined && typeof row.error !== 'string'
        || row.operation !== undefined && row.operation !== 'chart-undo' && row.operation !== 'chart-redo'))) throw new Error('Invalid stored analysis requests');
      if (data.strategyRequests !== undefined && (!Array.isArray(data.strategyRequests) || data.strategyRequests.some(row => !storedRecord(row)
        || typeof row.id !== 'string' || !['material', 'template'].includes(row.kind) || typeof row.fingerprint !== 'string'
        || !['running', 'completed', 'failed', 'interrupted'].includes(row.status) || !Number.isSafeInteger(row.createdAt)
        || row.error !== undefined && typeof row.error !== 'string'))) throw new Error('Invalid stored strategy requests');
      const entry = this.makeEntry(data);
      try {
        const sidecar = readFileSync(path + '.preferences.json', 'utf8');
        const overlay = workspacePreferencesSchema.parse(parseStoredObject(sidecar));
        // A full save replaces the base first. Ignore stale overlays left by a crash.
        if (overlay.baseRevision === (data.settings.revision ?? 0)) {
          data.settings = { ...data.settings, ...overlay.preferences };
          entry.latestSettings = { ...data.settings };
          entry.bytes += 2 * (settingsBytes(data.settings) - settingsBytes(entry.baseSettings));
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      return entry;
    } catch (error) {
      if (error instanceof StorageReadLimitError) throw error;
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`数据文件损坏或不可读，请备份并修复 ${path}，服务未覆盖原文件。`);
      return this.makeEntry(empty(), false);
    }
  }
  // Only return copies here; ordinary data access still performs rollback checks.
  settingsSnapshot(): Settings {
    this.assertAvailable();
    return { ...this.entry(false).latestSettings };
  }
  get needsInitialization() { this.assertAvailable(); return !this.entry(false).persisted; }
  get overLimit() { this.assertAvailable(); return this.entry(false).bytes > 2 * WORKSPACE_LIMIT_BYTES; }
  private checkCapacity(entry: WorkspaceEntry, bytes: number) {
    if (bytes > 24 * 1024 * 1024 || bytes > WORKSPACE_LIMIT_BYTES && bytes >= entry.bytes / 2)
      throw new WorkspaceStorageLimitError(bytes);
    if (workspaceId()) {
      const extra = bytes * 2 - entry.bytes;
      this.trim(extra, 0, entry);
      if (this.bytes() + extra > this.maxSerializedBytes && this.tenantData.size > 1) this.busy();
    }
  }
  saveSettings(settings: Settings) {
    this.assertAvailable();
    const entry = this.entry(false), old = entry.latestSettings;
    const next = coinkEnv(process.env, 'COINK_EDITION') === 'commercial' ? hostedStoredSettings(settings) : settings;
    if (next.revision !== (old.revision ?? 0) + 1) throw new RuntimeError(409, 'settings_changed', 'Settings changed; reload and retry.');
    const { provider, baseUrl, apiKey, model, ...preferences } = next;
    // Credential changes must reach the original file, including on downgrade.
    if (!entry.persisted || provider !== old.provider || baseUrl !== old.baseUrl || apiKey !== old.apiKey || model !== old.model) {
      this.data.settings = next;
      this.save();
      return;
    }
    const bytes = entry.bytes / 2 + settingsBytes(next) - settingsBytes(old);
    this.checkCapacity(entry, bytes);
    const overlay = workspacePreferencesSchema.parse({schema: 1, baseRevision: entry.baseSettings.revision ?? 0, preferences});
    try { writeAtomic(this.path + '.preferences.json', serializeStoredObject(overlay)); }
    catch { throw new PersistenceError('设置未保存，原偏好已保留。请检查存储空间或权限后重试。'); }
    entry.data.settings = { ...next };
    entry.latestSettings = { ...next };
    entry.bytes = bytes * 2;
    this.notifyCommit(entry.data);
  }
  // Reminder drafts own every changed object. A rejected draft must not
  // quarantine other leases or discard a different task's live references.
  commitReminder(changes: Pick<StoreData,'automations'|'automationRuns'|'notifications'|'automationRequests'>) {
    this.assertAvailable();
    const entry = this.entry();
    this.persist(entry, { ...entry.data, ...changes });
    Object.assign(entry.data, changes);
  }
  private persist(entry: WorkspaceEntry, data: StoreData) {
    assertStoreIdentities(data);
    const settings = coinkEnv(process.env, 'COINK_EDITION') === 'commercial' ? hostedStoredSettings(data.settings) : data.settings;
    const serialized = serializeStoredObject({ ...data, settings }, 2);
    const bytes = Buffer.byteLength(serialized, 'utf8');
    this.checkCapacity(entry, bytes);
    try { writeAtomic(this.path, serialized); }
    catch { this.failed.set(this.path, receipt(entry)); throw new PersistenceError(); }
    const hadPreferences = entry.baseSettings.revision !== entry.latestSettings.revision;
    entry.committed = serialized; entry.bytes = bytes * 2; entry.persisted = true;
    entry.baseSettings = { ...settings }; entry.latestSettings = { ...settings };
    if (hadPreferences) {
      try { rmSync(this.path + '.preferences.json', {force:true}); } catch { /* Ignored by revision on reload. */ }
    }
    this.notifyCommit(data);
  }
  save() {
    this.assertAvailable();
    const entry = this.entry();
    try { this.persist(entry, entry.data); }
    catch (error) {
      restore(entry);
      if (error instanceof WorkspaceStorageLimitError || error instanceof RuntimeError && error.code === 'workspace_cache_busy') {
        entry.rejected = entry.active > 0;
        throw error;
      }
      if (!this.failed.has(this.path)) this.failed.set(this.path, receipt(entry));
      throw new PersistenceError();
    }
  }
  publicSettings(): PublicSettings {
    const saved = this.settingsSnapshot();
    if (coinkEnv(process.env, 'COINK_EDITION') === 'commercial') return hostedPublicSettings(saved);
    const { apiKey, ...settings } = saved;
    return { ...settings, revision: settings.revision ?? 0, hasApiKey: Boolean(modelApiKey(saved)),
      modelCapability: modelCapabilityStatus(saved), modelCredential: modelCredentialStatus(saved), modelDestination: modelDestination(settings) };
  }
  publicExchangeConfig(): PublicExchangeConfig { const c = this.data.exchangeConfig; return { exchange: 'binance', configured: Boolean(c.apiKey && c.apiSecret), hasApiKey: Boolean(c.apiKey), hasApiSecret: Boolean(c.apiSecret), label: c.label, lastSyncAt: c.lastSyncAt, lastStatus: c.lastStatus, revision: c.revision ?? 0 }; }
  publicData() { const { exchangeConfig: _exchangeConfig, reports: _reports, importBatches: _imports, automationRequests: _requests, researchRequests: _research, analysisRequests: _analysis, recordRequests: _records, strategyRequests: _strategyRequests, ...data } = this.data; return { ...data, settings: this.publicSettings(), exchange: this.publicExchangeConfig(), sessions: this.data.sessions.map(({ messages, ...session }) => ({ ...session, messageCount: messages.length })) }; }
}
export function journalPnl(entry: Pick<JournalEntry, 'direction' | 'entry' | 'exit' | 'quantity' | 'fees'>) {
  const pnl = (entry.exit - entry.entry) * entry.quantity * (entry.direction === 'short' ? -1 : 1) - entry.fees;
  return { pnl, pnlPercent: entry.entry * entry.quantity > 0 ? pnl / (entry.entry * entry.quantity) * 100 : 0 };
}
