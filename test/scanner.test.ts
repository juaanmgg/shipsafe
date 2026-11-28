import { afterEach, describe, expect, it } from 'vitest';
import { scan } from '../src/scanner.js';
import type { Rule } from '../src/types.js';
import { makeProject } from './helpers/tmp-project.js';

let cleanup = () => {};
afterEach(() => cleanup());

const text = {
  title: 'Test',
  explain: 'e',
  fix: () => 'f',
  fixPrompt: () => 'p',
};

function fakeRule(id: string, severity: Rule['severity'], ext: string): Rule {
  return {
    id,
    severity,
    category: 'code',
    appliesTo: (f) => f.path.endsWith(ext),
    check: ({ files }) => ({
      findings: files.map((f) => ({ ruleId: id, file: f.path, line: 1 })),
      coverage: files.length === 0 ? [{ ruleId: id, key: 'nothing' }] : [],
    }),
    text: { en: text, es: text },
  };
}

describe('scan', () => {
  it('runs each rule on the files it applies to and sorts by severity', async () => {
    const p = makeProject({ 'a.ts': 'x', 'b.sql': 'x', 'node_modules/c.ts': 'x' });
    cleanup = p.cleanup;
    const res = await scan(p.root, [
      fakeRule('LOW-1', 'low', '.ts'),
      fakeRule('CRIT-1', 'critical', '.sql'),
      fakeRule('MED-1', 'medium', '.py'),
    ]);
    expect(res.filesScanned).toBe(2);
    expect(res.findings.map((f) => [f.ruleId, f.severity, f.file])).toEqual([
      ['CRIT-1', 'critical', 'b.sql'],
      ['LOW-1', 'low', 'a.ts'],
    ]);
    expect(res.coverage).toEqual([{ ruleId: 'MED-1', key: 'nothing' }]);
  });
});
