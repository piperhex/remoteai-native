/** Compare immutable JSON tool results without serializing large file lists or depending on key order. */
export function sameToolSnapshot(previous: unknown, next: unknown): boolean {
  if (Object.is(previous, next)) return true;
  if (!previous || !next || typeof previous !== 'object' || typeof next !== 'object') return false;
  if (Array.isArray(previous)) {
    return Array.isArray(next) && previous.length === next.length
      && previous.every((value, index) => sameToolSnapshot(value, next[index]));
  }
  if (Array.isArray(next)) return false;
  const a = previous as Record<string, unknown>;
  const b = next as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.hasOwn(b, key) && sameToolSnapshot(a[key], b[key]));
}
