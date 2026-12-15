import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const RECOVERY_ISOLATION_MARKER = '.coink-recovery-isolated.json';

/** A recovered copy is an inspection artifact, never a runnable application instance. */
export function assertNotRecoveryCopy(dataDir: string) {
  const checkAncestors = (start: string) => {
    let current = resolve(start);
    for (;;) {
      if (existsSync(join(current, RECOVERY_ISOLATION_MARKER))) throw new Error('数据目录为隔离恢复副本，禁止启动服务；请保留隔离标记，完成删除与凭据核对及独立恢复验收');
      const parent = dirname(current); if (parent === current) break; current = parent;
    }
  };
  checkAncestors(dataDir);
  // Check the real target too, including a non-existing child of a linked parent.
  let existing = resolve(dataDir);
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing);
  if (existsSync(existing)) checkAncestors(realpathSync(existing));
}

/** OS-backed SQLite lock, separate from application data. Crashes release it automatically. */
export function acquireInstanceLock(dataDir = resolve(process.env.DATA_DIR ?? 'data')) {
  assertNotRecoveryCopy(dataDir);
  mkdirSync(dataDir, { recursive: true });
  const lock = new DatabaseSync(join(dataDir, '.instance-lock.sqlite'));
  try {
    lock.exec('PRAGMA busy_timeout=0; PRAGMA journal_mode=DELETE; BEGIN EXCLUSIVE');
  } catch (error) {
    lock.close();
    if ([5, 6].includes((error as { errcode?: number }).errcode ?? 0)) throw new Error('数据目录正在被另一个 Coink 服务使用，请关闭已有服务或设置独立 DATA_DIR');
    throw error;
  }
  let closed = false;
  return () => { if (!closed) { closed = true; lock.close(); } };
}
