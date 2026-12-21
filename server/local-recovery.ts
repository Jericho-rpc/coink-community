import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { backup as sqliteBackup, DatabaseSync } from 'node:sqlite';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { acquireInstanceLock, assertNotRecoveryCopy, RECOVERY_ISOLATION_MARKER } from './instance-lock.ts';
import { API_CONTRACT_VERSION } from '../shared/api-contract.ts';
import { migrationReport, type MigrationReport } from '../shared/backup-plan.ts';
import productPackage from '../package.json' with { type: 'json' };
import { parseBackgroundCursors } from './background-budget.ts';
import { workspacePreferencesSchema } from '../shared/workspace-preferences.ts';
import { modelGovernanceStateSchema, receiptHistorySchema } from './model-governance.ts';
import { modelCapabilitiesStateSchema } from './model-capabilities.ts';

// Offline Node tooling only. Never imported by the HTTP app or Cloudflare Worker.
const FORMAT = 'coink-local-offline-v1';
const MANIFEST = 'manifest.bin', MAX_MANIFEST = 4 * 1024 * 1024;
const MAX_FILES = 4096, MAX_FILE_BYTES = 8 * 1024 ** 3, MAX_TOTAL_BYTES = 64 * 1024 ** 3;
const JSON_CHECK_BYTES = 24 * 1024 * 1024;
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const dataPathPattern = new RegExp(`^(news\\.sqlite|local-models\\.json|btc-history/((history|long-short|depth-v2)\\.sqlite|(provider-quota|coins|v2-feed-venues|v2-venues)\\.json)|workspace\\.json(?:\\.preferences\\.json)?|memory\\.json|background-cursors\\.json|model-usage(?:-history-(?:[0-5][0-9]|6[0-3]))?\\.json|model-capabilities\\.json|order-flow\\.sqlite|commercial/accounts\\.sqlite|tenants/${uuid}/(workspace(?:\\.json\\.preferences)?|memory|background-cursors)\\.json)$`);
const fail = (message: string): never => { throw new Error(message); };
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const aad = (id: string, index: number, path: string) => Buffer.from(`${FORMAT}|${id}|${index}|${path}`);
const within = (base: string, candidate: string) => { const value = relative(base, candidate); return value === '' || value !== '..' && !value.startsWith(`..${sep}`) && !value.includes(':'); };

const fileSchema = z.object({ path: z.string().regex(dataPathPattern), blob: z.string().regex(/^\d{6}\.bin$/),
  size: z.number().int().min(0).max(MAX_FILE_BYTES), sha256: z.string().regex(/^[a-f0-9]{64}$/),
  nonce: z.string().regex(/^[a-f0-9]{24}$/), tag: z.string().regex(/^[a-f0-9]{32}$/),
  validation: z.enum(['sqlite-integrity-and-foreign-keys', 'json-object-and-identities', 'background-cursors-schema', 'model-usage-schema', 'model-capabilities-schema', 'raw-json-over-read-limit']) }).strict();
const manifestSchema = z.object({ format: z.literal(FORMAT), schema: z.literal(1), id: z.string().uuid(),
  createdAt: z.string().datetime(), apiContract: z.literal(API_CONTRACT_VERSION), sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  files: z.array(fileSchema).min(1).max(MAX_FILES), tenants: z.array(z.string().regex(new RegExp(`^${uuid}$`))).max(MAX_FILES),
  activation: z.enum(['forbidden-isolated-copy','local-community']), includesSecrets: z.literal(true) }).strict();
type Manifest = z.infer<typeof manifestSchema>;
type ManifestFile = Manifest['files'][number];

async function exists(path: string) { try { await lstat(path); return true; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; } }

/** Reject junctions, links, device files and hidden path traversal before any writes. */
async function safePath(path: string, kind: 'directory' | 'file' | 'new') {
  const absolute = resolve(path);
  if (absolute.startsWith('\\\\')) fail('离线工具仅支持本机磁盘路径，不支持UNC或扩展命名空间路径');
  let current = absolute;
  for (;;) {
    if (await exists(current)) {
      const info = await lstat(current);
      if (info.isSymbolicLink() || !info.isDirectory() && !info.isFile()) fail('路径包含链接或非普通文件，操作已拒绝');
      if (current === absolute && (kind === 'new' || kind === 'file' && !info.isFile() || kind === 'directory' && !info.isDirectory())) fail('路径类型不符或目标已经存在');
    } else if (current === absolute && kind !== 'new') fail('指定路径不存在');
    const parent = dirname(current); if (parent === current) break; current = parent;
  }
  if (kind === 'new' && !(await stat(dirname(absolute))).isDirectory()) fail('目标父目录必须已存在');
  return absolute;
}

async function loadKey(path: string) {
  const keyPath = await safePath(path, 'file');
  if ((await stat(keyPath)).size > 128) fail('密钥文件格式无效');
  const text = (await readFile(keyPath, 'utf8')).trim();
  if (!/^[a-f0-9]{64}$/i.test(text)) fail('密钥文件必须为独立生成的32字节十六进制密钥');
  return { key: Buffer.from(text, 'hex'), keyPath };
}

export async function generateRecoveryKey(path: string) {
  const keyPath = await safePath(path, 'new');
  await writeFile(keyPath, randomBytes(32).toString('hex') + '\n', { flag: 'wx', mode: 0o600, flush: true });
  return { keyCreated: true, storedSeparately: 'Keep outside data and backup directories; never commit or print.' };
}

async function fingerprint() {
  const paths: string[] = [];
  const walk = async (directory: string) => {
    for (const entry of await readdir(join(sourceRoot, directory), { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const path = `${directory}/${entry.name}`;
      if (entry.isSymbolicLink()) fail('源码兼容性校验拒绝链接');
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && path.endsWith('.ts')) paths.push(path);
    }
  };
  await walk('server'); await walk('shared'); await walk('packages');
  if (await exists(join(sourceRoot, 'commercial/server'))) await walk('commercial/server');
  const digest = createHash('sha256');
  for (const path of paths.sort()) digest.update(path + '\0' + hash((await readFile(join(sourceRoot, path),'utf8')).replace(/\r\n/g,'\n')) + '\n');
  return digest.digest('hex');
}

async function listData(root: string) {
  const paths: string[] = [], tenants: string[] = [];
  const walk = async (directory = '') => {
    for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
      const path = directory ? `${directory}/${entry.name}` : entry.name;
      const info = await lstat(join(root, path));
      if (info.isSymbolicLink() || !info.isDirectory() && !info.isFile()) fail('数据目录包含链接或非普通文件');
      if (info.isDirectory()) {
        if (!['commercial', 'tenants','btc-history'].includes(path) && !new RegExp(`^tenants/${uuid}$`).test(path)) fail('数据目录包含不支持的目录，未静默省略');
        if (path.startsWith('tenants/')) tenants.push(entry.name);
        await walk(path); continue;
      }
      if (['.instance-lock.sqlite', '.instance-lock.sqlite-journal'].includes(path)) continue;
      if (/^(news\.sqlite|btc-history\/(history|long-short|depth-v2)\.sqlite|order-flow\.sqlite|commercial\/accounts\.sqlite)-(wal|shm|journal)$/.test(path)) {
        if (!(await exists(join(root, path.replace(/-(wal|shm|journal)$/, ''))))) fail('SQLite附属文件缺少主库');
        continue; // SQLite backup API incorporates the committed WAL, never raw-copy sidecars.
      }
      if (!dataPathPattern.test(path)) fail('数据目录包含不支持的文件，未静默省略');
      paths.push(path);
    }
  };
  await walk();
  if (!paths.length || paths.length > MAX_FILES) fail('备份文件数量无效');
  return { paths: paths.sort(), tenants: tenants.sort() };
}

function openReadDatabase(path: string) {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try { db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;'); return db; } catch (error) { db.close(); throw error; }
}

async function validateFile(path: string, relativePath: string): Promise<ManifestFile['validation']> {
  if (relativePath.endsWith('.sqlite')) {
    const db = openReadDatabase(path);
    try {
      const rows = db.prepare('PRAGMA integrity_check(10)').all();
      if (rows.length !== 1 || Object.values(rows[0])[0] !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) fail('SQLite完整性或外键校验失败');
      if (relativePath === 'commercial/accounts.sqlite' && !db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='users'").get()) fail('账户库缺少用户表');
    } finally { db.close(); }
    return 'sqlite-integrity-and-foreign-keys';
  }
  if ((await stat(path)).size > JSON_CHECK_BYTES) return 'raw-json-over-read-limit';
  const value: unknown = JSON.parse(await readFile(path, 'utf8'), (_key, data: unknown) => {
    if (typeof data === 'number' && !Number.isFinite(data)) fail('JSON包含非有限数值'); return data;
  });
  if(relativePath==='local-models.json' && Array.isArray(value))return 'json-object-and-identities';
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('JSON资料必须为对象');
  const object = value as Record<string, unknown>;
  if (relativePath.endsWith('background-cursors.json')) { parseBackgroundCursors(object); return 'background-cursors-schema'; }
  if (relativePath.endsWith('workspace.json.preferences.json')) { workspacePreferencesSchema.parse(object); return 'json-object-and-identities'; }
  if (relativePath.startsWith('model-usage-history-')) { receiptHistorySchema.parse(object); return 'model-usage-schema'; }
  if (relativePath === 'model-usage.json') { modelGovernanceStateSchema.parse(object); return 'model-usage-schema'; }
  if (relativePath === 'model-capabilities.json') { modelCapabilitiesStateSchema.parse(object); return 'model-capabilities-schema'; }
  for (const name of ['plans', 'alerts', 'positions', 'journal', 'sessions', 'strategies', 'strategyEvents', 'automations', 'automationRuns', 'notifications', 'reports', 'entries', 'entryRequests', 'analysisRequests', 'researchRequests', 'strategyRequests', 'recordRequests', 'automationRequests', 'importBatches']) {
    if (object[name] === undefined) continue;
    const rows = object[name]; if (!Array.isArray(rows)) fail('JSON集合格式不符');
    const ids = new Set<string>();
    for (const row of rows as unknown[]) {
      if (!row || typeof row !== 'object' || typeof (row as { id?: unknown }).id !== 'string' || !(row as { id: string }).id || ids.has((row as { id: string }).id)) fail('JSON集合编号无效或重复');
      ids.add((row as { id: string }).id);
    }
  }
  return 'json-object-and-identities';
}

async function validateTenants(root: string, tenants: string[]) {
  const path = join(root, 'commercial/accounts.sqlite');
  if (!(await exists(path))) { if (tenants.length) fail('存在租户资料但缺少账户库'); return; }
  const db = openReadDatabase(path);
  try { for (const id of tenants) if (!db.prepare('SELECT 1 FROM users WHERE id=?').get(id)) fail('租户资料没有对应账户'); }
  finally { db.close(); }
}

async function syncFile(path: string) { const handle = await open(path, 'r+'); try { await handle.sync(); } finally { await handle.close(); } }
async function encryptFile(source: string, target: string, key: Buffer, additionalData: Buffer) {
  const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, nonce); cipher.setAAD(additionalData);
  const digest = createHash('sha256'); let size = 0;
  const meter = new Transform({ transform(chunk: Buffer, _encoding, done) { size += chunk.length; if (size > MAX_FILE_BYTES) { done(new Error('单文件超过离线备份限制')); return; } digest.update(chunk); done(null, chunk); } });
  await pipeline(createReadStream(source), meter, cipher, createWriteStream(target, { flags: 'wx', mode: 0o600 }));
  await syncFile(target);
  return { nonce: nonce.toString('hex'), tag: cipher.getAuthTag().toString('hex'), sha256: digest.digest('hex'), size };
}

function encryptManifest(value: Manifest, key: Buffer) {
  const plain = Buffer.from(JSON.stringify(value)); if (plain.length + 28 > MAX_MANIFEST) fail('备份清单过大');
  const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, nonce); cipher.setAAD(Buffer.from(FORMAT));
  return Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

async function readManifest(root: string, key: Buffer) {
  const path = await safePath(join(root, MANIFEST), 'file');
  const size = (await stat(path)).size;
  if (size < 28 || size > MAX_MANIFEST) fail('备份清单长度无效');
  const data = await readFile(path), decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(FORMAT)); decipher.setAuthTag(data.subarray(-16));
  const raw = JSON.parse(Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString('utf8'));
  if (raw?.apiContract !== API_CONTRACT_VERSION) throw new RecoveryNotice('备份接口版本不匹配，请使用备份时的源码校验并迁出。');
  const manifest = manifestSchema.parse(raw);
  if (manifest.sourceFingerprint !== await fingerprint()) throw new RecoveryNotice('源码与备份不匹配。请在生成档案的原始源码中校验并迁出，再将完整副本交给新版。');
  const paths = manifest.files.map(file => file.path), blobs = manifest.files.map(file => file.blob);
  if (new Set(paths).size !== paths.length || new Set(blobs).size !== blobs.length || new Set(manifest.tenants).size !== manifest.tenants.length
    || manifest.files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) fail('备份清单重复或总量无效');
  const tenantPaths = new Set(paths.filter(path => path.startsWith('tenants/')).map(path => path.split('/')[1]));
  if ([...tenantPaths].some(id => !manifest.tenants.includes(id))) fail('备份租户清单不匹配');
  const expected = new Set([MANIFEST, ...blobs]), entries = await readdir(root);
  if (entries.length !== expected.size || entries.some(name => !expected.has(name))) fail('备份存在缺失文件或额外文件');
  for (const file of manifest.files) {
    const blob = await safePath(join(root, file.blob), 'file');
    if ((await stat(blob)).size !== file.size) fail('备份文件长度不匹配');
  }
  return manifest;
}

class RecoveryNotice extends Error {}
type Inventory = Pick<Manifest, 'activation' | 'tenants'> & { files: Array<Pick<ManifestFile, 'path'|'size'> & Partial<Pick<ManifestFile,'validation'>>> };

function plan(inventory: Inventory, stage: MigrationReport['stage'], archive?: Manifest) {
  const { files, activation, tenants } = inventory;
  const paths = new Set(files.map(file => file.path));
  const issues: MigrationReport['issues'] = [];
  const bytes = files.reduce((sum, file) => sum + file.size, 0);
  const oversized = files.filter(f => f.validation === 'raw-json-over-read-limit' || (f.path.endsWith('.json') && f.size > JSON_CHECK_BYTES));
  if (activation !== 'local-community' || tenants.length || files.some(f => /^(commercial|tenants)\//.test(f.path))) issues.push('isolated');
  if (!paths.has('workspace.json')) issues.push('workspace');
  if (oversized.length) issues.push('large-json');
  if (files.some(f => f.size > MAX_FILE_BYTES)) issues.push('file-size');
  if (bytes > MAX_TOTAL_BYTES) issues.push('total-size');
  return migrationReport.parse({
    kind: 'coink-community-backup-report-v1', version: productPackage.version, apiContract: API_CONTRACT_VERSION,
    checkedAt: new Date().toISOString(), createdAt: archive?.createdAt ?? null, backupId: archive?.id ?? null,
    stage, files: files.length, bytes, issues,
    oversizedMiB: Math.ceil(Math.max(0, ...oversized.map(f => f.size)) / (1024 * 1024)),
    coverage: {
      workspace: paths.has('workspace.json'), memory: paths.has('memory.json'), orders: paths.has('news.sqlite'),
      models: paths.has('local-models.json'), history: paths.has('btc-history/history.sqlite'),
      depth: paths.has('btc-history/depth-v2.sqlite'), ratios: paths.has('btc-history/long-short.sqlite'),
      recorderSettings: files.filter(f => f.path.startsWith('btc-history/') && f.path.endsWith('.json')).length,
    },
  });
}

// Metadata only: do not open the workspace database, take a write lock or read credentials.
export async function inspectCommunity(dataDir: string) {
  const root = await safePath(dataDir, 'directory');
  assertNotRecoveryCopy(root);
  const { paths, tenants } = await listData(root);
  const files: Inventory['files'] = [];
  for (const path of paths) {
    const { size } = await stat(join(root, path));
    files.push({ path, size });
  }
  return { report: plan({ activation: 'local-community', tenants, files }, 'inventory'), verified: false };
}

function summary(manifest: Manifest, stage: MigrationReport['stage']) {
  const report = plan(manifest, stage, manifest);
  return { format: FORMAT, backupId: manifest.id, files: manifest.files.length, tenants: manifest.tenants.length,
    bytes: manifest.files.reduce((sum, file) => sum + file.size, 0),
    rawOnlyFiles: manifest.files.filter(file => file.validation === 'raw-json-over-read-limit').length,
    sourceCompatibility: 'exact-source-fingerprint', migrationAvailable: !report.issues.length, report,
    isolated: true, productionApproved: false,
    scope: 'Local Node data only; no Cloudflare SQL/KV/alarm, browser data, environment or independent retention automation.' };
}

export async function createLocalBackup(options: { dataDir: string; outputDir: string; keyFile: string; communityMigration?:boolean }) {
  const root = await safePath(options.dataDir, 'directory'), output = await safePath(options.outputDir, 'new');
  const { key, keyPath } = await loadKey(options.keyFile);
  if (within(root, output) || within(output, root) || within(root, keyPath) || within(output, keyPath)) { key.fill(0); fail('备份和密钥必须与资料目录分开，不能互相嵌套'); }
  assertNotRecoveryCopy(root);
  const release = acquireInstanceLock(root), staging = join(dirname(output), `.coink-backup-${randomUUID()}.partial`);
  try {
    await mkdir(staging, { mode: 0o700 });
    const scratch = join(staging, '.plaintext'); await mkdir(scratch, { mode: 0o700 });
    const { paths, tenants } = await listData(root);
    await validateTenants(root, tenants);
    if(options.communityMigration && (tenants.length || paths.some(path=>/^(commercial|tenants)\//.test(path)) || !paths.includes('workspace.json')))fail('请选择独立社区工作区');
    const manifest: Manifest = { format: FORMAT, schema: 1, id: randomUUID(), createdAt: new Date().toISOString(),
      apiContract: API_CONTRACT_VERSION, sourceFingerprint: await fingerprint(), files: [], tenants, activation: options.communityMigration?'local-community':'forbidden-isolated-copy', includesSecrets: true };
    for (const [index, path] of paths.entries()) {
      let source = join(root, path);
      if (path.endsWith('.sqlite')) {
        const copy = join(scratch, `${index}.sqlite`), db = openReadDatabase(source);
        try { await sqliteBackup(db, copy); } finally { db.close(); }
        source = copy;
      }
      const validation = await validateFile(source, path), blob = `${String(index).padStart(6, '0')}.bin`;
      const encrypted = await encryptFile(source, join(staging, blob), key, aad(manifest.id, index, path));
      manifest.files.push({ path, blob, ...encrypted, validation });
      if (manifest.files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) fail('备份总量超过离线限制');
      if (path.endsWith('.sqlite')) await rm(source);
    }
    await rm(scratch, { recursive: true });
    await writeFile(join(staging, MANIFEST), encryptManifest(manifest, key), { flag: 'wx', mode: 0o600, flush: true });
    if (await exists(output)) fail('备份目标已存在，未覆盖');
    await rename(staging, output);
    return summary(manifest, 'created');
  } finally { key.fill(0); release(); await rm(staging, { recursive: true, force: true }); }
}

async function unpack(root: string, target: string, key: Buffer, manifest: Manifest, communityMigration=false) {
  if(!communityMigration)await writeFile(join(target, RECOVERY_ISOLATION_MARKER), JSON.stringify({ format: FORMAT, backupId: manifest.id, restoredAt: new Date().toISOString(),
    activation: 'forbidden', reason: 'Old sessions, keys, invites and deleted data may exist. No authoritative deletion/revocation reconciliation or activation tool is provided.' }), { flag: 'wx', mode: 0o600, flush: true });
  for (const id of manifest.tenants) await mkdir(join(target, 'tenants', id), { recursive: true, mode: 0o700 });
  for (const [index, file] of manifest.files.entries()) {
    const output = join(target, file.path); await mkdir(dirname(output), { recursive: true, mode: 0o700 });
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(file.nonce, 'hex'));
    decipher.setAAD(aad(manifest.id, index, file.path)); decipher.setAuthTag(Buffer.from(file.tag, 'hex'));
    const digest = createHash('sha256'); let size = 0;
    const meter = new Transform({ transform(chunk: Buffer, _encoding, done) { size += chunk.length; if (size > file.size) { done(new Error('解密长度超过清单')); return; } digest.update(chunk); done(null, chunk); } });
    await pipeline(createReadStream(join(root, file.blob)), decipher, meter, createWriteStream(output, { flags: 'wx', mode: 0o600 }));
    await syncFile(output);
    if (size !== file.size || digest.digest('hex') !== file.sha256 || await validateFile(output, file.path) !== file.validation) fail('恢复内容摘要或结构验证失败');
  }
  await validateTenants(target, manifest.tenants);
}

export async function verifyLocalBackup(options: { backupDir: string; keyFile: string }) {
  const root = await safePath(options.backupDir, 'directory'), { key, keyPath } = await loadKey(options.keyFile);
  if (within(root, keyPath)) { key.fill(0); fail('密钥不可放在备份内'); }
  let temp: string | undefined;
  try {
    const manifest = await readManifest(root, key);
    temp = await mkdtemp(join(tmpdir(), 'coink-backup-verify-'));
    await unpack(root, temp, key, manifest);
    return { ...summary(manifest, 'verified'), verified: true };
  } finally { key.fill(0); if (temp) await rm(temp, { recursive: true, force: true }); }
}

export async function restoreLocalBackup(options: { backupDir: string; targetDir: string; keyFile: string; communityMigration?:boolean }) {
  const root = await safePath(options.backupDir, 'directory'), target = await safePath(options.targetDir, 'new');
  const { key, keyPath } = await loadKey(options.keyFile);
  if (within(root, target) || within(target, root) || within(target, keyPath) || within(root, keyPath)) { key.fill(0); fail('恢复目标、备份与密钥不能互相嵌套'); }
  assertNotRecoveryCopy(dirname(target));
  const staging = join(dirname(target), `.coink-restore-${randomUUID()}.partial`);
  try {
    const manifest = await readManifest(root, key);
    await mkdir(staging, { mode: 0o700 });
    if(options.communityMigration){
      // Explicit local-only import. Never activate the general quarantine restore or a tenant backup.
      const {issues} = plan(manifest, 'verified');
      if (issues.includes('large-json')) throw new RecoveryNotice('JSON 文件超过 24 MiB，仅能隔离还原。请保留原目录，停机后完整复制独立社区数据目录到新的空目录。');
      if (issues.length) throw new RecoveryNotice('该档案仅供隔离检查。请使用 backup-community 备份独立社区工作区。');
    }
    await unpack(root,staging,key,manifest,options.communityMigration);
    if (await exists(target)) fail('恢复目标已存在，未覆盖');
    await rename(staging, target);
    return { ...summary(manifest, options.communityMigration ? 'migrated' : 'isolated'), restored: true, isolated:!options.communityMigration, activationAvailable: !!options.communityMigration };
  } finally { key.fill(0); await rm(staging, { recursive: true, force: true }); }
}

async function cli() {
  const [command, ...args] = process.argv.slice(2);
  if (command === '--help' && !args.length) {
    process.stdout.write('Local offline Node recovery; never changes Cloudflare. Stop the instance first.\ninspect-community --data-dir PATH [--report-file NEW_FILE]\nkeygen --key-file PATH\nbackup-community --data-dir PATH --output-dir NEW_PATH --key-file PATH\nbackup --data-dir PATH --output-dir NEW_PATH --key-file PATH\nverify --backup-dir PATH --key-file PATH [--report-file NEW_FILE]\nrestore --backup-dir PATH --target-dir NEW_PATH --key-file PATH\nrestore: inspection only. migrate-community: import a verified community workspace into a new directory (same arguments as restore).\n'); return;
  }
  const fields: Record<string, string> = {};
  for (let index = 0; index < args.length; index += 2) {
    if (!args[index]?.startsWith('--') || !args[index + 1] || args[index + 1].startsWith('--') || fields[args[index]]) fail('命令参数无效');
    fields[args[index]] = args[index + 1];
  }
  let reportPath: string | undefined;
  if ((command === 'inspect-community' || command === 'verify') && fields['--report-file']) {
    reportPath = await safePath(fields['--report-file'], 'new');
    delete fields['--report-file'];
    const parent = resolve(fields['--data-dir'] || fields['--backup-dir'] || '.');
    if (within(parent, reportPath) || !reportPath.endsWith('.json')) throw new RecoveryNotice('请选择资料目录和档案之外的新 .json 文件保存报告。');
  }
  const expected: Record<string, string[]> = { 'inspect-community':['--data-dir'], keygen: ['--key-file'], 'backup-community':['--data-dir','--output-dir','--key-file'], backup: ['--data-dir', '--output-dir', '--key-file'], verify: ['--backup-dir', '--key-file'], 'migrate-community':['--backup-dir','--target-dir','--key-file'], restore: ['--backup-dir', '--target-dir', '--key-file'] };
  if (!expected[command] || Object.keys(fields).length !== expected[command].length || expected[command].some(name => !fields[name])) fail('使用 --help 查看严格参数；不读取.env或默认生产目录');
  let result: unknown;
  if (command === 'inspect-community') result = await inspectCommunity(fields['--data-dir']);
  if (command === 'keygen') result = await generateRecoveryKey(fields['--key-file']);
  if (command === 'backup'||command==='backup-community') result = await createLocalBackup({ communityMigration:command==='backup-community', dataDir: fields['--data-dir'], outputDir: fields['--output-dir'], keyFile: fields['--key-file'] });
  if (command === 'verify') result = await verifyLocalBackup({ backupDir: fields['--backup-dir'], keyFile: fields['--key-file'] });
  if (command === 'restore'||command==='migrate-community') result = await restoreLocalBackup({ communityMigration:command==='migrate-community', backupDir: fields['--backup-dir'], targetDir: fields['--target-dir'], keyFile: fields['--key-file'] });
  const report = (result as { report?: MigrationReport }).report;
  if (report && reportPath) await writeFile(reportPath, JSON.stringify(report, null, 2), { flag: 'wx', mode: 0o600, flush: true });
  if (report?.issues.includes('large-json')) process.stderr.write(`JSON 文件超过 24 MiB（最大约 ${report.oversizedMiB} MiB）。仅可隔离还原，不能直接迁入；请保留原目录，在停机后完整复制社区数据。\n`);
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) cli().catch((error: unknown) => {
  // Underlying SQLite/JSON/crypto errors may contain private paths or saved content.
  process.stderr.write(error instanceof RecoveryNotice ? error.message+'\n' : '离线恢复操作失败；原数据未被覆盖。请核对停机锁、独立路径、密钥、版本、清单及文件完整性。\n'); process.exitCode = 1;
});
