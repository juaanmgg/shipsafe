import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { secret001 } from '../../src/rules/secrets/secret-001-hardcoded-api-keys.js';
import { secret002 } from '../../src/rules/secrets/secret-002-weak-app-secrets.js';
import { supa001 } from '../../src/rules/supabase/supa-001-service-role-client.js';
import { scan } from '../../src/scanner.js';
import type { Rule } from '../../src/types.js';
import { runRule } from '../helpers/source.js';
import { makeProject } from '../helpers/tmp-project.js';

function fakeJwt(role: string): string {
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ iss: 'supabase', ref: 'fake-test', role })}.FAKE-TEST-SIGNATURE-0000`;
}
const SERVICE_JWT = fakeJwt('service_role');
const OPENAI = 'sk-proj-FAKE-TEST-000000000000000000000000000000000000000000000000';

const CASES: [string, Rule, string][] = [
  ['SUPA-001', supa001, `SUPABASE_SERVICE_ROLE_KEY=${SERVICE_JWT}`],
  ['SECRET-001', secret001, `OPENAI_API_KEY=${OPENAI}`],
  ['SECRET-002', secret002, 'JWT_SECRET=secret'],
];

const explain = (rule: Rule, lang: 'en' | 'es', tracked?: boolean, content = '') => {
  const files = { '.env': content };
  const res = runRule(rule, files, {}, tracked === undefined ? {} : { '.env': tracked });
  const text = rule.text[lang].explain;
  return { findings: res.findings, text: typeof text === 'function' ? text(res.findings) : text };
};

describe.each(CASES)('%s in .env files tracked or not by git', (_id, rule, content) => {
  it('says the secret is already exposed and must be rotated when the .env is versioned', () => {
    const en = explain(rule, 'en', true, content);
    expect(en.findings.map((f) => f.details?.git)).toEqual(['tracked']);
    expect(en.text).toMatch(/\.env: this \.env file is versioned in git/);
    expect(en.text).toContain('already exposed in the repository');
    expect(en.text).toContain('Rotating it is mandatory');
    const es = explain(rule, 'es', true, content).text;
    expect(es).toMatch(/\.env: este fichero \.env está versionado en git/);
    expect(es).toMatch(/ya está expuest[ao] en el repositorio/);
    expect(es).toMatch(/Rotarl[ao] es obligatorio/);
  });

  it('says it only exists locally when git does not track the .env', () => {
    const en = explain(rule, 'en', false, content);
    expect(en.findings.map((f) => f.details?.git)).toEqual(['untracked']);
    expect(en.text).toContain('only exists on your computer');
    expect(en.text).toContain('add it to .gitignore now');
    expect(en.text).not.toContain('versioned in git');
    const es = explain(rule, 'es', false, content).text;
    expect(es).toContain('solo existe en tu ordenador');
    expect(es).not.toContain('obligatorio');
  });

  it('says nothing about git when it is unknown (no git repository)', () => {
    const { findings, text } = explain(rule, 'en', undefined, content);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.details?.git).toBeUndefined();
    expect(text).not.toMatch(/versioned in git|only exists on your computer/);
  });
});

describe('git status in other files', () => {
  it('is only reported for .env files', () => {
    const res = runRule(
      secret001,
      { 'server/ai.ts': `const k = '${OPENAI}';` },
      {},
      {
        'server/ai.ts': true,
      },
    );
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.details?.git).toBeUndefined();
  });

  it('SUPA-001: gitignored .env files get the public-prefix note, not the git one', () => {
    const res = runRule(supa001, {}, { '.env': `VITE_SUPABASE_SERVICE_ROLE_KEY=${SERVICE_JWT}` });
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.details).toMatchObject({ gitignored: 'true', runsIn: 'public-env' });
    expect(res.findings[0]?.details?.git).toBeUndefined();
  });

  it('SUPA-001: the fix only asks for git rm --cached when the .env is in git', () => {
    const fix = (tracked: boolean) => {
      const res = runRule(
        supa001,
        { '.env': `SUPABASE_SERVICE_ROLE_KEY=${SERVICE_JWT}` },
        {},
        {
          '.env': tracked,
        },
      );
      return supa001.text.en.fix(res.findings);
    };
    expect(fix(true)).toContain('git rm --cached');
    expect(fix(false)).not.toContain('git rm --cached');
    expect(fix(false)).toContain('add it to .gitignore before your next commit');
  });
});

describe('scanning a git repository', () => {
  it('reports a gitignored .env that was committed anyway as versioned', async () => {
    const p = makeProject({
      '.gitignore': '.env\n',
      '.env': `SUPABASE_SERVICE_ROLE_KEY=${SERVICE_JWT}`,
    });
    try {
      execFileSync('git', ['init', '-q'], { cwd: p.root, stdio: 'ignore' });
      execFileSync('git', ['add', '-f', '.env'], { cwd: p.root, stdio: 'ignore' });
      const res = await scan(p.root, [supa001]);
      expect(res.findings.map((f) => [f.file, f.severity, f.details?.git])).toEqual([
        ['.env', 'critical', 'tracked'],
      ]);
    } finally {
      p.cleanup();
    }
  });
});
