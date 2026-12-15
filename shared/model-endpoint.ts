export function modelEndpointScope(value: string): string | null {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    return url.toString().replace(/\/+$/, '').replace(/\/(?:chat\/completions|responses)$/, '');
  } catch { return null; }
}

export function sameModelEndpoint(left: string, right: string): boolean {
  const scope = modelEndpointScope(left);
  return scope !== null && scope === modelEndpointScope(right);
}
