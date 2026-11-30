import type { Finding, Lang } from '../../types.js';

/**
 * Tests, fixtures and documentation. Secrets there are usually examples, so they are reported as
 * medium instead of being ignored: if one is a real key, it is just as exposed as anywhere else.
 */
const TEST_OR_DOC = [
  /(?:^|\/)(?:test|tests|__tests__|spec|specs|e2e|fixtures|__fixtures__|__mocks__|mocks?)\//,
  /\.(?:test|spec|unit)\.[^/]+$/,
  /(?:^|\/)test_[^/]+\.py$/,
  /_test\.(?:go|py|rb)$/,
  /(?:^|\/)conftest\.py$/,
  /\.(?:md|mdx|markdown)$/i,
];

export const isTestOrDoc = (path: string): boolean => TEST_OR_DOC.some((re) => re.test(path));

/** Obvious placeholders such as "sk-proj-xxxxxxxx" or "your-key-here". */
export const PLACEHOLDER = /x{4,}|your|example|placeholder|dummy|redacted|replace|<|\.\.\.|\*{3,}/i;

const NOTE: Record<Lang, string> = {
  en: 'It looks like an example, but if it is a real key, it is already exposed.',
  es: 'Parece un ejemplo, pero si es una clave real, ya está expuesta.',
};

/** Appends the "looks like an example" note, naming the test and doc files, to an explanation. */
export function withExampleNote(explain: string, findings: Finding[], lang: Lang): string {
  const files = [...new Set(findings.filter((f) => isTestOrDoc(f.file)).map((f) => f.file))];
  return files.length === 0 ? explain : `${explain}\n${files.join(', ')}: ${NOTE[lang]}`;
}
