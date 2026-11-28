import { maskLine, maskSecret } from '../../mask.js';
import type { Finding, Rule, SourceFile } from '../../types.js';
import { at, bullets, detail as d, uniqueBy } from '../shared/prompt.js';

interface Provider {
  name: string;
  pattern: RegExp;
  dashboard: string;
  envVar: string;
}

// Boundaries: a key must not be glued to other key-like characters.
const B = '(?<![A-Za-z0-9_-])';
const E = '(?![A-Za-z0-9_-])';

const PROVIDERS: Provider[] = [
  {
    name: 'Anthropic',
    pattern: new RegExp(`${B}sk-ant-[A-Za-z0-9_-]{32,}${E}`, 'g'),
    dashboard: 'https://console.anthropic.com/settings/keys',
    envVar: 'ANTHROPIC_API_KEY',
  },
  {
    name: 'OpenAI',
    // Project/service-account/admin keys, plus legacy keys (which contain "T3BlbkFJ").
    pattern: new RegExp(
      `${B}(?:sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{32,}|sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20})${E}`,
      'g',
    ),
    dashboard: 'https://platform.openai.com/api-keys',
    envVar: 'OPENAI_API_KEY',
  },
  {
    name: 'Stripe',
    pattern: new RegExp(`${B}(?:sk|rk)_live_[A-Za-z0-9]{20,}${E}`, 'g'),
    dashboard: 'https://dashboard.stripe.com/apikeys',
    envVar: 'STRIPE_SECRET_KEY',
  },
  {
    name: 'AWS',
    pattern: /(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])/g,
    dashboard: 'https://console.aws.amazon.com/iam/home#/security_credentials',
    envVar: 'AWS_ACCESS_KEY_ID',
  },
  {
    name: 'GitHub',
    pattern: new RegExp(`${B}(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})${E}`, 'g'),
    dashboard: 'https://github.com/settings/tokens',
    envVar: 'GITHUB_TOKEN',
  },
];

/** Obvious placeholders such as "sk-proj-xxxxxxxx" or "sk-ant-your-key-here". */
const PLACEHOLDER = /x{4,}|your|example|placeholder|dummy|redacted|replace|<|\.\.\.|\*{3,}/i;

const LOCKFILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
]);

function appliesTo(file: SourceFile): boolean {
  const name = file.path.split('/').pop() ?? '';
  return !LOCKFILES.has(name);
}

function check(file: SourceFile): Finding[] {
  const findings: Finding[] = [];
  file.lines.forEach((line, i) => {
    for (const p of PROVIDERS) {
      for (const m of line.matchAll(p.pattern)) {
        const secret = m[0];
        if (PLACEHOLDER.test(secret)) continue;
        findings.push({
          ruleId: 'SECRET-001',
          file: file.path,
          line: i + 1,
          column: (m.index ?? 0) + 1,
          evidence: maskLine(line, [secret]),
          details: {
            provider: p.name,
            masked: maskSecret(secret),
            dashboard: p.dashboard,
            envVar: p.envVar,
          },
        });
      }
    }
  });
  return findings;
}

export const secret001: Rule = {
  id: 'SECRET-001',
  severity: 'critical',
  category: 'secrets',
  appliesTo,
  check: ({ files }) => ({ findings: files.flatMap(check) }),
  text: {
    en: {
      title: 'API key written directly in the code',
      explain:
        'A secret API key is pasted straight into a file. Anyone who can see your code (a public repo, ' +
        'a teammate, or the browser if this file ends up in your website) can copy it and use your ' +
        'account: spend your credits, read your data or rack up charges in your name. Deleting the line ' +
        'is not enough, because the key stays in your git history and in any copy already made.',
      fix:
        '1. Revoke (delete) this key now in the provider dashboard and create a new one. ' +
        '2. Put the new key in a .env file that is listed in .gitignore, and read it from an ' +
        'environment variable on the server only. ' +
        '3. If this code runs in the browser, move the call to a server function (API route or ' +
        'Supabase Edge Function) so the key never reaches visitors.',
      fixPrompt: (fs) =>
        `Before changing any code, remind me to revoke these exposed API keys in each provider's ` +
        `dashboard and create new ones: they have been exposed, so removing them from the code is not enough.\n` +
        bullets(
          uniqueBy(fs, 'masked').map(
            (f) => `${d(f, 'provider')} key starting with ${d(f, 'masked')}: ${d(f, 'dashboard')}`,
          ),
        ) +
        `\nThen fix the code. The keys are hardcoded in:\n` +
        bullets(fs.map((f) => `${at(f)} (${d(f, 'provider')})`)) +
        `\nPlease, for each one:\n` +
        `1. Remove the hardcoded key and read it from an environment variable (${[...new Set(fs.map((f) => d(f, 'envVar')))].join(', ')}).\n` +
        `2. If the file runs in the browser, move the call to a server-side function ` +
        `(an API route or a Supabase Edge Function) and call that function from the frontend. ` +
        `Never use a VITE_, NEXT_PUBLIC_ or REACT_APP_ prefix for these variables.\n` +
        `3. Make sure .env is in .gitignore and add each variable (without a value) to .env.example.\n` +
        `Do not write any real or made-up key values in the code.`,
    },
    es: {
      title: 'Clave de API escrita directamente en el código',
      explain:
        'Hay una clave secreta de API pegada tal cual en un fichero. Cualquiera que vea tu código (un ' +
        'repositorio público, otra persona del equipo o el navegador, si este fichero acaba en tu web) ' +
        'puede copiarla y usar tu cuenta: gastar tus créditos, leer tus datos o generarte cargos. ' +
        'Borrar la línea no basta, porque la clave sigue en el historial de git y en cualquier copia ya hecha.',
      fix:
        '1. Revoca (borra) ahora esta clave en el panel del proveedor y crea una nueva. ' +
        '2. Guarda la nueva clave en un fichero .env que esté en .gitignore y léela desde una variable ' +
        'de entorno solo en el servidor. ' +
        '3. Si este código se ejecuta en el navegador, mueve la llamada a una función de servidor (ruta ' +
        'de API o Supabase Edge Function) para que la clave nunca llegue a los visitantes.',
      fixPrompt: (fs) =>
        `Antes de tocar el código, recuérdame que revoque estas claves de API expuestas en el panel ` +
        `de cada proveedor y cree otras nuevas: ya han estado expuestas, así que quitarlas del código no es suficiente.\n` +
        bullets(
          uniqueBy(fs, 'masked').map(
            (f) =>
              `Clave de ${d(f, 'provider')} que empieza por ${d(f, 'masked')}: ${d(f, 'dashboard')}`,
          ),
        ) +
        `\nDespués arregla el código. Las claves están escritas en:\n` +
        bullets(fs.map((f) => `${at(f)} (${d(f, 'provider')})`)) +
        `\nPor favor, en cada uno:\n` +
        `1. Elimina la clave del código y léela de una variable de entorno (${[...new Set(fs.map((f) => d(f, 'envVar')))].join(', ')}).\n` +
        `2. Si el fichero se ejecuta en el navegador, mueve la llamada a una función de servidor ` +
        `(una ruta de API o una Supabase Edge Function) y llama a esa función desde el frontend. ` +
        `No uses nunca el prefijo VITE_, NEXT_PUBLIC_ ni REACT_APP_ para estas variables.\n` +
        `3. Asegúrate de que .env está en .gitignore y añade cada variable (sin valor) a .env.example.\n` +
        `No escribas en el código ninguna clave, ni real ni inventada.`,
    },
  },
};
