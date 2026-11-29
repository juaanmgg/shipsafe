import type { Severity } from './types.js';
import { SEVERITIES } from './types.js';

/** Points removed once per distinct rule with findings (not per finding). */
export const PENALTY: Record<Severity, number> = { critical: 30, high: 15, medium: 5, low: 2 };
/** With any critical finding the score can never be higher than this. */
export const CRITICAL_CAP = 40;

interface Scored {
  ruleId: string;
  severity: Severity;
}

export function summarize(findings: Scored[]): Record<Severity, number> {
  const summary = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  for (const f of findings) summary[f.severity]++;
  return summary;
}

export function computeScore(findings: Scored[]): number {
  // Each rule is penalized once, by its most severe finding.
  const ruleSeverity = new Map<string, Severity>();
  for (const f of findings) {
    const current = ruleSeverity.get(f.ruleId);
    if (!current || SEVERITIES.indexOf(f.severity) < SEVERITIES.indexOf(current)) {
      ruleSeverity.set(f.ruleId, f.severity);
    }
  }

  let score = 100;
  for (const severity of ruleSeverity.values()) score -= PENALTY[severity];
  if (findings.some((f) => f.severity === 'critical')) score = Math.min(score, CRITICAL_CAP);
  return Math.max(0, score);
}

/** Findings that should fail a CI run. */
export function hasBlockingFindings(findings: Scored[]): boolean {
  return findings.some((f) => f.severity === 'critical' || f.severity === 'high');
}
