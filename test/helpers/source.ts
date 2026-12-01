import type { Rule, RuleResult, SourceFile } from '../../src/types.js';

export function source(path: string, content: string): SourceFile {
  return { path, content, lines: content.split(/\r?\n/) };
}

/** Runs a rule over in-memory files, applying its `appliesTo` filter like the scanner does. */
export function runRule(
  rule: Rule,
  files: Record<string, string>,
  ignoredEnv: Record<string, string> = {},
  /** Git status of each path (true = tracked); paths left out are unknown, as outside a repo. */
  tracked: Record<string, boolean> = {},
): RuleResult {
  const all = Object.entries(files).map(([p, c]) => {
    const file = source(p, c);
    if (p in tracked) file.tracked = tracked[p];
    return file;
  });
  return rule.check({
    root: '/project',
    files: all.filter(rule.appliesTo),
    allFiles: all,
    ignoredEnvFiles: Object.entries(ignoredEnv).map(([p, c]) => source(p, c)),
  });
}
