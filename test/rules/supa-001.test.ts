import { describe, expect, it } from 'vitest';
import { supa001 } from '../../src/rules/supabase/supa-001-service-role-client.js';
import { isClientFile } from '../../src/rules/shared/client-files.js';
import { scan } from '../../src/scanner.js';
import { runRule, source } from '../helpers/source.js';

function fakeJwt(role: string): string {
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ iss: 'supabase', ref: 'fake-test', role })}.FAKE-TEST-SIGNATURE-0000`;
}
const SERVICE_JWT = fakeJwt('service_role');
const ANON_JWT = fakeJwt('anon');
const SB_SECRET = 'sb_' + 'secret_' + 'FAKE-TEST-000000000000000000';

const findings = (files: Record<string, string>) => runRule(supa001, files).findings;

describe('SUPA-001 positives', () => {
  it('detects a hardcoded service_role JWT in browser code', () => {
    const res = findings({ 'src/lib/supabase.ts': `const key = '${SERVICE_JWT}';` });
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ file: 'src/lib/supabase.ts', line: 1 });
    expect(res[0]?.details?.kind).toBe('hardcoded');
  });

  it('detects a new-format sb_secret_ key in browser code', () => {
    expect(findings({ 'src/client.js': `createClient(url, "${SB_SECRET}")` })).toHaveLength(1);
  });

  it.each([
    ['Vite', 'src/admin.ts', 'import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY'],
    ['Next.js', 'components/Admin.tsx', 'process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY'],
    ['Create React App', 'src/App.jsx', 'process.env.REACT_APP_SERVICE_ROLE'],
    ['Expo', 'app/index.tsx', 'process.env.EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY'],
    [
      'SvelteKit',
      'src/routes/+page.svelte',
      "import { PUBLIC_SERVICE_ROLE_KEY } from '$env/static/public'",
    ],
    ['bracket access', 'src/admin.ts', "import.meta.env['VITE_SUPABASE_SERVICE_ROLE_KEY']"],
    ['optional chaining', 'src/admin.ts', 'process.env?.NEXT_PUBLIC_SERVICE_ROLE_KEY'],
    [
      'destructuring',
      'src/admin.ts',
      '{ VITE_SUPABASE_URL, VITE_SUPABASE_SERVICE_ROLE_KEY } = import.meta.env',
    ],
  ])('detects a public %s env var with the service_role key', (_fw, path, code) => {
    const res = findings({ [path]: `const k = ${code};` });
    expect(res).toHaveLength(1);
    expect(res[0]?.details?.kind).toBe('env');
  });

  it('reports a repeated env var only once per line', () => {
    const code =
      'const k = import.meta.env.VITE_SERVICE_ROLE ?? import.meta.env.VITE_SERVICE_ROLE;';
    expect(findings({ 'src/a.ts': code })).toHaveLength(1);
  });
});

describe('SUPA-001 negatives', () => {
  it('ignores the anon key, which is meant to be public', () => {
    expect(findings({ 'src/lib/supabase.ts': `const key = '${ANON_JWT}';` })).toEqual([]);
  });

  it('ignores tokens that look like JWTs but cannot be decoded', () => {
    expect(
      findings({ 'src/a.ts': 'const t = "eyJnotreallyajwt.eyJgarbagegarbage.signature00";' }),
    ).toEqual([]);
  });

  it('ignores env vars without a public prefix (server-only)', () => {
    expect(
      findings({ 'app/page.tsx': 'const k = process.env.SUPABASE_SERVICE_ROLE_KEY;' }),
    ).toEqual([]);
  });

  it.each([
    "console.error('VITE_SUPABASE_URL or VITE_SUPABASE_SERVICE_ROLE_KEY not found in .env');",
    'throw new Error(`Missing VITE_SUPABASE_SERVICE_ROLE_KEY`);',
    "const required = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_SERVICE_ROLE_KEY'];",
    "logger.warn({ msg: 'never set NEXT_PUBLIC_SERVICE_ROLE_KEY' });",
  ])('ignores a name that only appears in a string: %s', (code) => {
    expect(findings({ 'src/a.ts': code })).toEqual([]);
  });

  it('ignores names destructured from something other than the environment', () => {
    expect(findings({ 'src/a.ts': 'const { VITE_SERVICE_ROLE_KEY } = config;' })).toEqual([]);
  });

  it('ignores mentions inside comments', () => {
    expect(
      findings({ 'src/a.ts': '// never expose VITE_SUPABASE_SERVICE_ROLE_KEY to the browser' }),
    ).toEqual([]);
  });

  it.each([
    'supabase/functions/admin/index.ts',
    'netlify/functions/admin.ts',
    'server/db.ts',
    'api/admin.ts',
    'pages/api/admin.ts',
    'app/api/admin/route.ts',
    'src/lib/db.server.ts',
    'middleware.ts',
    'scripts/seed.ts',
    'vite.config.ts',
    'test/setup.ts',
    'src/admin.test.ts',
    'README.md',
    '.env.example',
  ])('ignores non-browser file %s', (path) => {
    expect(
      findings({ [path]: `const k = '${SERVICE_JWT}'; import.meta.env.VITE_SERVICE_ROLE` }),
    ).toEqual([]);
  });

  it('ignores files marked "use server"', () => {
    expect(findings({ 'app/actions.ts': `'use server';\nconst k = '${SERVICE_JWT}';` })).toEqual(
      [],
    );
  });
});

describe('isClientFile', () => {
  it('treats regular frontend files as client code', () => {
    for (const p of ['src/App.tsx', 'src/lib/supabase.ts', 'components/Nav.vue', 'app/page.tsx']) {
      expect(isClientFile(source(p, ''))).toBe(true);
    }
  });
});

describe('SUPA-001 never leaks the secret', () => {
  const [finding] = findings({ 'src/lib/supabase.ts': `const key = '${SERVICE_JWT}';` });

  it('masks the evidence', () => {
    expect(finding?.evidence).not.toContain(SERVICE_JWT);
    expect(finding?.evidence).toContain('****…');
  });

  it.each(['en', 'es'] as const)('fix and fixPrompt start with rotating the key (%s)', (lang) => {
    const text = supa001.text[lang];
    expect(text.fix([finding!])).toMatch(/^1\. (Rotate|Rota)/);
    const prompt = text.fixPrompt([finding!]);
    expect(prompt).toMatch(
      /^(Before changing any code, remind me to rotate|Antes de tocar el código, recuérdame que rote)/,
    );
    expect(prompt).toContain(finding!.details!.masked!);
    expect(prompt).toContain('src/lib/supabase.ts');
    expect(prompt).not.toContain(SERVICE_JWT);
  });

  it.each(['en', 'es'] as const)(
    'the fixPrompt forbids exposing the key through public env vars (%s)',
    (lang) => {
      const prompt = supa001.text[lang].fixPrompt([finding!]);
      expect(prompt).toMatch(
        /(never give it|no le pongas nunca) (a|el prefijo) VITE_, NEXT_PUBLIC_, REACT_APP_/,
      );
      expect(prompt).toContain('Edge Function');
    },
  );
});

describe('SUPA-001 on the fixtures', () => {
  it('finds the hardcoded key and the VITE_ env var in the vulnerable fixture', async () => {
    const res = await scan('test/fixtures/vulnerable-vite-supabase', [supa001]);
    expect(res.findings.map((f) => `${f.file}:${f.line} ${f.details?.kind}`)).toEqual([
      'src/lib/admin.ts:6 env',
      'src/lib/supabase.ts:4 hardcoded',
    ]);
  });

  it('finds nothing in the clean fixture (anon key, service_role only in an edge function)', async () => {
    const res = await scan('test/fixtures/clean-vite-supabase', [supa001]);
    expect(res.findings).toEqual([]);
  });
});
