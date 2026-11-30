import { describe, expect, it } from 'vitest';
import { secret001 } from '../../src/rules/secrets/secret-001-hardcoded-api-keys.js';
import { scan } from '../../src/scanner.js';
import { runRule } from '../helpers/source.js';

// Fake keys. The ones GitHub push protection is strict about are assembled at runtime
// so the literal never appears in the repository.
const ANTHROPIC = 'sk-ant-api03-FAKE-TEST-000000000000000000000000000000000000000000000000';
const OPENAI_PROJ = 'sk-proj-FAKE-TEST-000000000000000000000000000000000000000000000000';
const OPENAI_LEGACY = 'sk-' + 'FAKETEST000000000000' + 'T3Blbk' + 'FJ' + 'FAKETEST000000000000';
const STRIPE = 'sk_' + 'live_' + 'FAKETEST0000000000000000';
const STRIPE_RESTRICTED = 'rk_' + 'live_' + 'FAKETEST0000000000000000';
const AWS = 'AKIA' + 'FAKETEST00000000';
const GITHUB = 'ghp_' + 'FAKETEST' + '0'.repeat(28);
const GITHUB_PAT = 'github_pat_' + 'FAKETEST_' + '0'.repeat(30);

const findings = (files: Record<string, string>) => runRule(secret001, files).findings;

describe('SECRET-001 positives', () => {
  it.each([
    ['Anthropic', ANTHROPIC],
    ['OpenAI', OPENAI_PROJ],
    ['OpenAI', OPENAI_LEGACY],
    ['Stripe', STRIPE],
    ['Stripe', STRIPE_RESTRICTED],
    ['AWS', AWS],
    ['GitHub', GITHUB],
    ['GitHub', GITHUB_PAT],
  ])('detects a hardcoded %s key', (provider, key) => {
    const res = findings({ 'src/config.ts': `// config\nexport const KEY = "${key}";\n` });
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ ruleId: 'SECRET-001', file: 'src/config.ts', line: 2 });
    expect(res[0]?.details?.provider).toBe(provider);
  });

  it('detects keys in any text file, including .env.example and docs', () => {
    const res = findings({
      '.env.example': `OPENAI_API_KEY=${OPENAI_PROJ}`,
      'README.md': `Use this key: ${ANTHROPIC}`,
    });
    expect(res.map((f) => f.file).sort()).toEqual(['.env.example', 'README.md']);
  });

  it('reports every key on a line with its column', () => {
    const res = findings({ 'a.js': `const a='${ANTHROPIC}', b='${STRIPE}';` });
    expect(res).toHaveLength(2);
    expect(res[0]?.column).toBe(10);
  });

  it('does not report an Anthropic key twice (as OpenAI too)', () => {
    const res = findings({ 'a.js': `x = "${ANTHROPIC}"` });
    expect(res.map((f) => f.details?.provider)).toEqual(['Anthropic']);
  });
});

describe('SECRET-001 negatives', () => {
  it.each([
    ['env variable', 'const key = process.env.OPENAI_API_KEY;'],
    ['Vite env', 'const key = import.meta.env.VITE_ANTHROPIC_KEY;'],
    ['x placeholder', 'OPENAI_API_KEY=sk-proj-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'],
    ['your-key placeholder', 'ANTHROPIC_API_KEY=sk-ant-api03-your-key-goes-here-0000000000000000'],
    ['angle bracket placeholder', 'key: "sk_live_<YOUR_STRIPE_KEY>"'],
    ['too short to be a key', 'const id = "sk-proj-abc123";'],
    ['Stripe test key', 'const k = "sk_test_FAKETEST0000000000000000";'],
    ['Stripe publishable key', 'const k = "pk_live_FAKETEST0000000000000000";'],
    ['glued to other text', `const s = "task-proj-${'a'.repeat(40)}";`],
    ['AWS-like id inside a longer word', `id = "XAKIA${'A'.repeat(16)}"`],
    ['legacy-looking sk- without OpenAI marker', `k = "sk-${'a'.repeat(48)}"`],
  ])('ignores %s', (_name, line) => {
    expect(findings({ 'src/a.ts': line })).toEqual([]);
  });

  it('ignores lockfiles', () => {
    expect(findings({ 'package-lock.json': `"integrity": "${ANTHROPIC}"` })).toEqual([]);
  });
});

describe('SECRET-001 in tests and docs', () => {
  const line = `const key = "${OPENAI_PROJ}";`;

  it.each([
    'src/lib/ai.test.ts',
    'src/lib/ai.spec.js',
    'scripts/maintenance/maintenance.unit.mjs',
    'src/__tests__/ai.ts',
    'test/setup.ts',
    'tests/e2e.py',
    'test/fixtures/keys.json',
    'fixtures/api.js',
    'docs/archive/SETUP.md',
    'README.md',
  ])('reports %s as medium instead of ignoring it', (path) => {
    const res = findings({ [path]: line });
    expect(res).toHaveLength(1);
    expect(res[0]?.severity).toBe('medium');
  });

  it('keeps regular files at the rule severity', () => {
    expect(findings({ 'src/lib/ai.ts': line })[0]?.severity).toBeUndefined();
  });

  it('still drops obvious placeholders in tests and docs', () => {
    expect(
      findings({
        'README.md': 'OPENAI_API_KEY=sk-proj-your-key-goes-here-000000000000000000000000',
        'src/ai.test.ts': 'const key = "sk-proj-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";',
      }),
    ).toEqual([]);
  });

  it('a medium finding in a test file uses the server fix', () => {
    expect(findings({ 'src/lib/ai.unit.ts': line })[0]?.details?.runsIn).toBe('server');
  });

  it.each(['en', 'es'] as const)('the explanation names the test and doc files (%s)', (lang) => {
    const fs = findings({ 'README.md': line, 'src/lib/ai.ts': line });
    const explain = secret001.text[lang].explain;
    const text = typeof explain === 'function' ? explain(fs) : explain;
    expect(text).toContain(
      lang === 'en'
        ? '\nREADME.md: It looks like an example, but if it is a real key, it is already exposed.'
        : '\nREADME.md: Parece un ejemplo, pero si es una clave real, ya está expuesta.',
    );
    const plain = secret001.text[lang].explain;
    const onlyCode = findings({ 'src/lib/ai.ts': line });
    expect(typeof plain === 'function' && plain(onlyCode)).not.toMatch(/README|ejemplo|example/);
  });
});

describe('SECRET-001 never leaks the secret', () => {
  const [finding] = findings({ 'src/lib/claude.ts': `  'x-api-key': '${ANTHROPIC}',` });

  it('masks the evidence', () => {
    expect(finding?.evidence).toBe(`'x-api-key': 'sk-ant-****…0000',`);
    expect(JSON.stringify(finding)).not.toContain(ANTHROPIC);
  });

  it.each(['en', 'es'] as const)('fix and fixPrompt start with revoking the key (%s)', (lang) => {
    const text = secret001.text[lang];
    expect(text.fix([finding!])).toMatch(/^1\. (Revoke|Revoca)/);
    const prompt = text.fixPrompt([finding!]);
    expect(prompt).toMatch(
      /^(Before changing any code, remind me to revoke|Antes de tocar el código, recuérdame que revoque)/,
    );
    expect(prompt).toContain('sk-ant-****…0000');
    expect(prompt).toContain('src/lib/claude.ts');
    expect(prompt).not.toContain(ANTHROPIC);
  });
});

describe('SECRET-001 fix depends on where the key runs', () => {
  const key = `const KEY = "${OPENAI_PROJ}";`;
  const browser = findings({ 'src/lib/ai.ts': key });
  const server = findings({ 'supabase/functions/summarize/index.ts': key });

  it('classifies files with the same browser/server split as SUPA-001', () => {
    expect(browser[0]?.details?.runsIn).toBe('browser');
    expect(server[0]?.details?.runsIn).toBe('server');
    expect(findings({ 'server/ai.ts': key })[0]?.details?.runsIn).toBe('server');
    expect(findings({ 'app/api/chat/route.ts': key })[0]?.details?.runsIn).toBe('server');
  });

  it('treats root-level Node scripts as server code, unless a page loads them', () => {
    expect(findings({ 'generate-images.mjs': key })[0]?.details?.runsIn).toBe('server');
    expect(
      findings({ 'app.js': key, 'index.html': '<script src="app.js"></script>' })[0]?.details
        ?.runsIn,
    ).toBe('browser');
  });

  it('treats a key assigned to a public env var as browser code, even in .env files', () => {
    expect(findings({ '.env.example': `VITE_OPENAI_KEY=${OPENAI_PROJ}` })[0]?.details?.runsIn).toBe(
      'browser',
    );
    expect(findings({ '.env.example': `OPENAI_API_KEY=${OPENAI_PROJ}` })[0]?.details?.runsIn).toBe(
      'server',
    );
  });

  describe.each([
    [
      'en',
      /read it from the environment variable/,
      /These files run in the browser/,
      /never give it a VITE_, NEXT_PUBLIC_, REACT_APP_ or EXPO_PUBLIC_ prefix/,
    ],
    [
      'es',
      /léela de la variable de entorno/,
      /Estos ficheros se ejecutan en el navegador/,
      /no le pongas nunca el prefijo VITE_, NEXT_PUBLIC_, REACT_APP_ ni EXPO_PUBLIC_/,
    ],
  ] as const)('%s texts', (lang, envVarFix, browserSection, prefixBan) => {
    const text = secret001.text[lang];

    it('browser code: move the call to a backend, never "just use an env var"', () => {
      const prompt = text.fixPrompt(browser);
      expect(prompt).toMatch(browserSection);
      expect(prompt).toContain('Edge Function');
      expect(prompt).toContain('supabase.functions.invoke');
      expect(prompt).toMatch(prefixBan);
      expect(prompt).not.toMatch(envVarFix);
      const fix = text.fix(browser);
      expect(fix).toContain('Edge Function');
      expect(fix).toMatch(/VITE_, NEXT_PUBLIC_ (or|o) REACT_APP_/);
      expect(fix).not.toMatch(/\.env/);
    });

    it('server code: keep the environment variable fix', () => {
      const prompt = text.fixPrompt(server);
      expect(prompt).toMatch(envVarFix);
      expect(prompt).toContain('OPENAI_API_KEY');
      expect(prompt).not.toMatch(browserSection);
      expect(text.fix(server)).toContain('.env');
      expect(text.fix(server)).not.toContain('Edge Function');
    });

    it('mixed: one prompt with both sections, each listing its own files', () => {
      const mixed = [...browser, ...server];
      const prompt = text.fixPrompt(mixed);
      expect(prompt).toMatch(browserSection);
      expect(prompt).toMatch(envVarFix);
      expect(prompt).toContain('src/lib/ai.ts:1');
      expect(prompt).toContain('supabase/functions/summarize/index.ts:1');
      const fix = text.fix(mixed);
      expect(fix).toContain('src/lib/ai.ts:1');
      expect(fix).toContain('supabase/functions/summarize/index.ts:1');
    });
  });
});

describe('SECRET-001 on the fixtures', () => {
  it('finds exactly the two fake AI keys in the vulnerable fixture', async () => {
    const res = await scan('test/fixtures/vulnerable-vite-supabase', [secret001]);
    expect(res.findings.map((f) => `${f.file}:${f.line} ${f.details?.provider}`)).toEqual([
      'src/lib/ai.ts:1 OpenAI',
      'src/lib/claude.ts:2 Anthropic',
    ]);
  });

  it('finds nothing in the clean fixture', async () => {
    const res = await scan('test/fixtures/clean-vite-supabase', [secret001]);
    expect(res.findings).toEqual([]);
  });
});
