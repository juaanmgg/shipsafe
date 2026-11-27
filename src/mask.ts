const SUFFIX_LEN = 4;
const MAX_PREFIX_LEN = 8;

/**
 * Masks a secret so it can be shown safely: "sk-ant-api03-abcd...a1b2" -> "sk-ant-****…a1b2".
 * Keeps a recognizable prefix (up to the last "-" or "_" in the first chars) and the last 4 chars,
 * and never reveals more than 40% of the secret.
 */
export function maskSecret(secret: string): string {
  const maxVisible = Math.floor(secret.length * 0.4);
  if (maxVisible < SUFFIX_LEN + 1) {
    return '****';
  }
  const head = secret.slice(0, MAX_PREFIX_LEN);
  const sep = Math.max(head.lastIndexOf('-'), head.lastIndexOf('_'));
  let prefixLen = sep >= 0 ? sep + 1 : SUFFIX_LEN;
  prefixLen = Math.min(prefixLen, maxVisible - SUFFIX_LEN);
  return `${secret.slice(0, prefixLen)}****…${secret.slice(-SUFFIX_LEN)}`;
}

const MAX_EVIDENCE_LEN = 120;

/** Returns the line with every given secret masked, trimmed and shortened for display. */
export function maskLine(line: string, secrets: string[]): string {
  let out = line;
  for (const secret of secrets) {
    out = out.split(secret).join(maskSecret(secret));
  }
  out = out.trim();
  return out.length > MAX_EVIDENCE_LEN ? `${out.slice(0, MAX_EVIDENCE_LEN - 1)}…` : out;
}
