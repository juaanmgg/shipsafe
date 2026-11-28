import type { Finding } from '../../types.js';

/** "src/lib/ai.ts:1" */
export const at = (f: Finding): string => `${f.file}:${f.line}`;

/** Markdown-style bullet list, one item per line. */
export const bullets = (items: string[]): string => items.map((i) => `- ${i}`).join('\n');

/** Reads a finding detail, or '' if missing. */
export const detail = (f: Finding, key: string): string => f.details?.[key] ?? '';

/** Keeps the first finding for each distinct value of `key` (e.g. one entry per leaked key). */
export function uniqueBy(findings: Finding[], key: string): Finding[] {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const k = detail(f, key);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
