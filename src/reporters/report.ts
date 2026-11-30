import type { ScanResult, ScanFinding } from '../scanner.js';
import { computeScore, summarize } from '../score.js';
import type { Lang, Rule, Severity } from '../types.js';
import { SEVERITIES } from '../types.js';

/** Every finding of one rule, with its texts and a single fix prompt for all locations. */
export interface Issue {
  ruleId: string;
  severity: Severity;
  title: string;
  explain: string;
  fix: string;
  fixPrompt: string;
  findings: ScanFinding[];
}

/** Scan result with every text resolved in one language. Shared by all reporters. */
export interface Report {
  root: string;
  filesScanned: number;
  skipped: number;
  score: number;
  summary: Record<Severity, number>;
  coverage: { ruleId: string; key: string; details?: Record<string, string>; message: string }[];
  /** One entry per rule with findings, most severe first. */
  issues: Issue[];
}

export function buildReport(result: ScanResult, lang: Lang): Report {
  const byId = new Map<string, Rule>(result.rules.map((r) => [r.id, r]));

  // Findings are already sorted by severity, so insertion order keeps issues sorted too.
  const grouped = new Map<string, ScanFinding[]>();
  for (const f of result.findings) grouped.set(f.ruleId, [...(grouped.get(f.ruleId) ?? []), f]);

  const issues: Issue[] = [...grouped].map(([ruleId, findings]) => {
    const rule = byId.get(ruleId)!;
    const text = rule.text[lang];
    // The issue is as severe as its most severe finding.
    const severity =
      SEVERITIES.find((s) => findings.some((f) => f.severity === s)) ?? rule.severity;
    return {
      ruleId,
      severity,
      title: text.title,
      explain: typeof text.explain === 'function' ? text.explain(findings) : text.explain,
      fix: text.fix(findings),
      fixPrompt: text.fixPrompt(findings),
      findings,
    };
  });

  return {
    root: result.root,
    filesScanned: result.filesScanned,
    skipped: result.skipped.length,
    score: computeScore(result.findings),
    summary: summarize(result.findings),
    coverage: result.coverage.map((c) => {
      const text = byId.get(c.ruleId)?.coverageText?.[lang][c.key];
      return { ...c, message: typeof text === 'function' ? text(c) : (text ?? c.key) };
    }),
    issues,
  };
}
