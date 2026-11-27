import { relative } from 'node:path';
import { createColors } from 'picocolors';
import { messages } from '../i18n/index.js';
import { TOOL_NAME, VERSION } from '../meta.js';
import type { Lang, Severity } from '../types.js';
import { SEVERITIES } from '../types.js';
import type { Report } from './report.js';

export interface PrettyOptions {
  lang: Lang;
  color: boolean;
  width?: number;
  cwd?: string;
}

/**
 * Word-wraps `text` to `width` columns, prefixing every line with `indent`.
 * Paragraphs that start with "1. " get a hanging indent so steps stay readable.
 */
export function wrap(text: string, width: number, indent = ''): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    const step = /^\d+\.\s/.exec(paragraph)?.[0];
    const rest = indent + (step ? ' '.repeat(step.length) : '');
    const max = Math.max(20, width - indent.length);
    let line = '';
    let current = indent;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && current.length + line.length + 1 + word.length > max + indent.length) {
        out.push(current + line);
        current = rest;
        line = word;
      } else {
        line = line ? `${line} ${word}` : word;
      }
    }
    out.push(current + line);
  }
  return out;
}

/** "1. Do this. 2. Do that." -> one step per line. */
const splitSteps = (text: string) => text.replace(/\s+(?=\d+\.\s)/g, '\n');

export function renderPretty(report: Report, opts: PrettyOptions): string {
  const c = createColors(opts.color);
  const m = messages(opts.lang);
  const width = Math.min(opts.width ?? 80, 100);
  const sevColor: Record<Severity, (s: string) => string> = {
    critical: (s) => c.bold(c.bgRed(c.white(s))),
    high: (s) => c.bold(c.red(s)),
    medium: (s) => c.yellow(s),
    low: (s) => c.dim(s),
  };
  const lines: string[] = [];
  const push = (...l: string[]) => lines.push(...l);

  // Header
  const shownPath = relative(opts.cwd ?? process.cwd(), report.root) || '.';
  let header = `${c.bold(TOOL_NAME)} v${VERSION} · ${m.scanned(report.filesScanned, shownPath)}`;
  if (report.skipped > 0) header += c.dim(` · ${m.skipped(report.skipped)}`);
  push('', header, '');

  // Score + summary, with what could not be verified right next to it
  const scoreColor = report.score >= 80 ? c.green : report.score >= 50 ? c.yellow : c.red;
  const summary = SEVERITIES.map((s) => {
    const label = `${report.summary[s]} ${m.severity[s]}`;
    return report.summary[s] > 0 ? sevColor[s](label) : c.dim(label);
  }).join(c.dim(' · '));
  push(`  ${m.score} ${c.bold(scoreColor(`${report.score}/100`))}   ${summary}`);
  if (report.coverage.length > 0) {
    push('', `  ${c.yellow(`⚠ ${m.notVerified}`)}`);
    for (const note of report.coverage) {
      push(
        ...wrap(`${note.ruleId}  ${note.message}`, width, '    • ').map((l, i) =>
          i === 0 ? l : l.replace('    • ', '      '),
        ),
      );
    }
  }

  if (report.findings.length === 0) {
    push('', `  ${c.green('✔')} ${m.noFindings}`, '', c.dim(`  ${m.footerOk}`), '');
    return lines.join('\n');
  }

  // Findings grouped by rule, most severe first (findings are already sorted)
  const groups = new Map<string, Report['findings']>();
  for (const f of report.findings) groups.set(f.ruleId, [...(groups.get(f.ruleId) ?? []), f]);

  for (const [ruleId, findings] of groups) {
    const first = findings[0]!;
    push('', c.dim('─'.repeat(width)), '');
    push(
      ` ${sevColor[first.severity](` ${m.severity[first.severity].toUpperCase()} `)}  ${c.bold(ruleId)}  ${c.bold(first.title)}  ${c.dim(`(${m.locations(findings.length)})`)}`,
      '',
    );
    for (const f of findings) {
      push(`   ${c.cyan(`${f.file}:${f.line}`)}`);
      if (f.evidence) push(`     ${c.dim(f.evidence)}`);
    }
    push('', `   ${c.bold(m.whatsWrong)}`, ...wrap(first.explain, width, '     '));
    push('', `   ${c.bold(m.howToFix)}`, ...wrap(splitSteps(first.fix), width, '     '));
    for (const f of findings) {
      push(
        '',
        `   ${c.bold(m.fixPrompt)}${findings.length > 1 ? c.dim(`  ${f.file}:${f.line}`) : ''}`,
      );
      // Plain indentation only: no box characters, so the prompt can be copied as-is.
      push(...wrap(f.fixPrompt, width, '     ').map((l) => c.magenta(l)));
    }
  }

  push('', c.dim('─'.repeat(width)), '');
  const blocking = report.summary.critical + report.summary.high > 0;
  push(c.dim(`  ${blocking ? m.footerBlocking : m.footerOk}`), '');
  return lines.join('\n');
}
