import type { ScanResult, ScanFinding } from '../scanner.js';
import { computeScore, summarize } from '../score.js';
import type { Lang, Rule, Severity } from '../types.js';

/** Scan result with every text resolved in one language. Shared by all reporters. */
export interface Report {
  root: string;
  filesScanned: number;
  skipped: number;
  score: number;
  summary: Record<Severity, number>;
  coverage: { ruleId: string; key: string; message: string }[];
  findings: (ScanFinding & { title: string; explain: string; fix: string; fixPrompt: string })[];
}

export function buildReport(result: ScanResult, lang: Lang): Report {
  const byId = new Map<string, Rule>(result.rules.map((r) => [r.id, r]));
  return {
    root: result.root,
    filesScanned: result.filesScanned,
    skipped: result.skipped.length,
    score: computeScore(result.findings),
    summary: summarize(result.findings),
    coverage: result.coverage.map((c) => ({
      ...c,
      message: byId.get(c.ruleId)?.coverageText?.[lang][c.key] ?? c.key,
    })),
    findings: result.findings.map((f) => {
      const text = byId.get(f.ruleId)!.text[lang];
      return {
        ...f,
        title: text.title,
        explain: text.explain,
        fix: text.fix,
        fixPrompt: text.fixPrompt(f),
      };
    }),
  };
}
