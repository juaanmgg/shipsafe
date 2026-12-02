/**
 * A deterministic string that looks random (no example words, many distinct characters), built at
 * run time so no realistic-looking secret is ever written in the repository. Only for testing that
 * a real-looking value in documentation keeps its severity.
 */
export function realisticValue(length: number, seed = 7): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let x = seed;
  let out = '';
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    out += chars[x % chars.length];
  }
  return out;
}
