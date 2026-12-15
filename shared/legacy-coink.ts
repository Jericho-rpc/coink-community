export const LEGACY_PRODUCT_NAME = 'CoEvo';
const LEGACY_PRODUCT = 'coevo';
export const LEGACY_EVIDENCE_METHOD = 'coevo-evidence-v1';
export type LegacyMethod<Method> = Method extends `coink-${infer Name}` ? `${typeof LEGACY_PRODUCT}-${Name}` : never;

export function legacyProductKey(value: string) {
  return value.replace(/coink/gi, match => match === 'COINK' ? LEGACY_PRODUCT.toUpperCase() : match === 'Coink' ? LEGACY_PRODUCT_NAME : LEGACY_PRODUCT);
}

export function matchesCoinkKey(value: string, current: string) {
  return value === current || value === legacyProductKey(current);
}

export function coinkEnv(environment: object, key: string): string | undefined {
  const values = environment as Readonly<Record<string, unknown>>;
  const value = values[key] ?? (values.COINK_IGNORE_LEGACY_ENV === '1' ? undefined : values[legacyProductKey(key)]);
  return typeof value === 'string' ? value : undefined;
}

export function currentStorageKey(key: string) {
  return key.replace(/^coevo:/, 'coink:').replace(/^(coink:(?:commercial%3A[^:]+|signed-out):)coevo:/, '$1coink:');
}

export function legacyStorageKeys(key: string) {
  const account = /^(coink:(?:commercial%3A[^:]+|signed-out):)(.*)$/.exec(key);
  if (!account) return key.startsWith('coink:') ? [key.replace(/^coink:/, `${LEGACY_PRODUCT}:`)] : [];
  const [, scope, name] = account;
  const oldScope = scope.replace(/^coink:/, `${LEGACY_PRODUCT}:`);
  const oldName = name.replace(/^coink:/, `${LEGACY_PRODUCT}:`);
  return oldName === name ? [oldScope + name] : [oldScope + name, oldScope + oldName, scope + oldName];
}
