import { TOOL_NAME, VERSION } from '../meta.js';
import type { Report } from './report.js';

export function renderJson(report: Report): string {
  const out = {
    tool: TOOL_NAME,
    version: VERSION,
    score: report.score,
    summary: report.summary,
    filesScanned: report.filesScanned,
    skippedFiles: report.skipped,
    coverage: report.coverage,
    findings: report.findings.map((f) => ({
      ruleId: f.ruleId,
      severity: f.severity,
      title: f.title,
      file: f.file,
      line: f.line,
      column: f.column,
      evidence: f.evidence,
      explain: f.explain,
      fix: f.fix,
      fixPrompt: f.fixPrompt,
    })),
  };
  return `${JSON.stringify(out, null, 2)}\n`;
}
