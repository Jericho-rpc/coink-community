import { RuntimeError } from './runtime-error.ts';

/** Loader protection, separate from an editable workspace or memory quota. */
export class StorageReadLimitError extends RuntimeError {
  constructor(readonly usedBytes: number, readonly limitBytes: number) {
    super(503, 'storage_read_limit', `资料文件超过云端单次安全读取上限（${limitBytes / 1024 / 1024}MiB），已暂停载入并保留原资料。当前页面无法直接导出此文件，需由站点维护者从原始持久文件分块恢复后再整理。`);
  }
}
