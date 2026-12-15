export function isFeatureAssetError(error: unknown): boolean {
  return error instanceof Error && /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css/i.test(error.message);
}

/** Only the initial workspace import may reload automatically, before any workspace draft exists. */
export function recoverRootAssetError(error: unknown, target: {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  reload: () => void;
  now: number;
}): boolean {
  if (!isFeatureAssetError(error)) return false;
  const key = 'coink:root-asset-recovery';
  try {
    const previous = target.storage.getItem(key);
    if (previous !== null && Number.isFinite(Number(previous)) && target.now - Number(previous) < 60_000) return false;
    // Without writable session storage, retain the manual recovery UI instead of risking a reload loop.
    target.storage.setItem(key, String(target.now));
    target.reload();
    return true;
  } catch { return false; }
}
