import { z } from 'zod';

// A local, non-authoritative receipt. No paths, credentials, addresses or research content.
export const migrationReport = z.object({
  kind: z.literal('coink-community-backup-report-v1'),
  checkedAt: z.string().datetime(),
  version: z.string().max(50),
  apiContract: z.string().max(80),
  backupId: z.string().uuid().nullable(),
  createdAt: z.string().datetime().nullable(),
  stage: z.enum(['inventory', 'created', 'verified', 'migrated', 'isolated']),
  files: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  issues: z.array(z.enum(['isolated', 'workspace', 'large-json', 'file-size', 'total-size'])),
  oversizedMiB: z.number().nonnegative(),
  coverage: z.object({
    workspace: z.boolean(), memory: z.boolean(), orders: z.boolean(), models: z.boolean(),
    history: z.boolean(), depth: z.boolean(), ratios: z.boolean(), recorderSettings: z.number().int().min(0).max(4),
  }).strict(),
}).strict();
export type MigrationReport = z.infer<typeof migrationReport>;
