/** Public cursors are content/scope bound, not authorization credentials. */
export const MARKET_CATALOG_CURSOR = /^v1\.([a-f0-9]{64})\.([a-f0-9]{64})\.([1-9]\d{0,5})$/;
export function readMarketCatalogCursor(value: string) {
  const match = MARKET_CATALOG_CURSOR.exec(value);
  if (!match) throw new Error('市场目录游标无效，请重新加载目录。');
  const offset = Number(match[3]);
  if (!Number.isSafeInteger(offset) || offset > 100_000) throw new Error('市场目录游标超出范围，请重新加载目录。');
  return { revision: match[1], scope: match[2], offset };
}
export function marketCatalogCursor(revision: string, scope: string, offset: number) {
  const value = `v1.${revision}.${scope}.${offset}`;
  readMarketCatalogCursor(value);
  return value;
}
