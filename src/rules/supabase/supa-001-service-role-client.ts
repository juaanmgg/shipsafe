import { maskLine, maskSecret } from '../../mask.js';
import type { Finding, Rule, SourceFile } from '../../types.js';
import { isBrowserFile, isNodeScript, PUBLIC_ENV_PREFIX } from '../shared/client-files.js';
import { at, bullets, detail as d } from '../shared/prompt.js';

const ID = 'SUPA-001';
const DASHBOARD = 'https://supabase.com/dashboard/project/_/settings/api-keys';

const JWT = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;
const SECRET_KEY = /(?<![A-Za-z0-9_-])sb_secret_[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g;
/** Env var names with a prefix that the bundler ships to the browser. */
const PUBLIC_NAME = String.raw`${PUBLIC_ENV_PREFIX}[A-Z0-9_]*SERVICE_ROLE[A-Z0-9_]*\b`;
const ENV_OBJECT = String.raw`(?:\bimport\.meta\.env|\bprocess\.env)`;
/** Real reads only: import.meta.env.X, process.env?.X, import.meta.env['X']. */
const ENV_ACCESS = new RegExp(
  String.raw`${ENV_OBJECT}\s*(?:\?\.|\.)\s*(${PUBLIC_NAME})|${ENV_OBJECT}\s*(?:\?\.)?\[\s*['"\`](${PUBLIC_NAME})['"\`]\s*\]`,
  'g',
);
/** const { X } = import.meta.env;  import { X } from '$env/static/public' (SvelteKit). */
const ENV_BINDING = new RegExp(
  String.raw`\{([^{}]*)\}\s*(?:=\s*${ENV_OBJECT}\b|from\s*['"]\$env\/(?:static|dynamic)\/public['"])`,
  'g',
);
const NAME_IN_BINDING = new RegExp(PUBLIC_NAME, 'g');

/**
 * Public env vars with the service_role key that the code really reads. A name that only appears
 * in a string (an error message, a log) is not a read and does not ship the key.
 */
function envReads(line: string): { name: string; index: number }[] {
  const reads: { name: string; index: number }[] = [];
  for (const m of line.matchAll(ENV_ACCESS)) {
    const name = (m[1] ?? m[2])!;
    reads.push({ name, index: (m.index ?? 0) + m[0].lastIndexOf(name) });
  }
  for (const m of line.matchAll(ENV_BINDING)) {
    const start = (m.index ?? 0) + 1;
    for (const n of m[1]!.matchAll(NAME_IN_BINDING)) {
      reads.push({ name: n[0], index: start + (n.index ?? 0) });
    }
  }
  return reads.sort((a, b) => a.index - b.index);
}
const PLACEHOLDER = /x{4,}|your|example|placeholder|<|\.\.\./i;

function isServiceRoleJwt(payload: string): boolean {
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown;
    return (
      typeof claims === 'object' &&
      claims !== null &&
      (claims as Record<string, unknown>).role === 'service_role'
    );
  } catch {
    return false;
  }
}

function inLineComment(line: string, index: number): boolean {
  const before = line.slice(0, index);
  return before.includes('//') || /^\s*(?:\*|\/\*|#)/.test(line);
}

/**
 * Browser code: hardcoded keys and public env vars. Node scripts (root folder, scripts/): only
 * hardcoded keys, since reading the key from the environment is the right thing to do there.
 */
function check(file: SourceFile, runsIn: 'browser' | 'script'): Finding[] {
  const findings: Finding[] = [];
  file.lines.forEach((line, i) => {
    const base = { ruleId: ID, file: file.path, line: i + 1 };

    for (const m of line.matchAll(JWT)) {
      if (!isServiceRoleJwt(m[1] ?? '')) continue;
      findings.push({
        ...base,
        column: (m.index ?? 0) + 1,
        evidence: maskLine(line, [m[0]]),
        details: { kind: 'hardcoded', masked: maskSecret(m[0]), runsIn },
      });
    }

    for (const m of line.matchAll(SECRET_KEY)) {
      if (PLACEHOLDER.test(m[0])) continue;
      findings.push({
        ...base,
        column: (m.index ?? 0) + 1,
        evidence: maskLine(line, [m[0]]),
        details: { kind: 'hardcoded', masked: maskSecret(m[0]), runsIn },
      });
    }

    if (runsIn === 'script') return;
    const seen = new Set<string>();
    for (const { name, index } of envReads(line)) {
      if (seen.has(name) || inLineComment(line, index)) continue;
      seen.add(name);
      findings.push({
        ...base,
        column: index + 1,
        evidence: maskLine(line, []),
        details: { kind: 'env', envVar: name, runsIn },
      });
    }
  });
  return findings;
}

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/;

const split = (fs: Finding[]) => ({
  browser: fs.filter((f) => d(f, 'runsIn') !== 'script'),
  scripts: fs.filter((f) => d(f, 'runsIn') === 'script'),
});
const where = (fs: Finding[]) => [...new Set(fs.map((f) => f.file))].join(', ');
const numbered = (steps: string[]) => steps.map((s, i) => `${i + 1}. ${s}`).join(' ');

// ---------------------------------------------------------------- English

const EXPLAIN_KEY_EN =
  'The service_role key is the master key of your Supabase project: it ignores every security ' +
  'rule (Row Level Security). ';
const EXPLAIN_BROWSER_EN =
  'This file runs in the browser, so the key is sent to every visitor. Anyone can open the ' +
  'developer tools, copy it, and read, change or delete all the data in your database, including ' +
  'every user account.';
const EXPLAIN_SCRIPT_EN =
  'runs on your computer or server, not in the browser, but the key is written inside it: anyone ' +
  'who can see the repository (a public GitHub repo, a collaborator, a copy of the project) can copy ' +
  'it and read, change or delete all the data in your database. Deleting the line is not enough, ' +
  'because the key stays in the git history.';

function explainEn(fs: Finding[]): string {
  const { browser, scripts } = split(fs);
  if (browser.length === 0) return `${EXPLAIN_KEY_EN}This script ${EXPLAIN_SCRIPT_EN}`;
  if (scripts.length === 0) return EXPLAIN_KEY_EN + EXPLAIN_BROWSER_EN;
  return `${EXPLAIN_KEY_EN}${EXPLAIN_BROWSER_EN}\n${where(scripts)}: this Node script ${EXPLAIN_SCRIPT_EN}`;
}

const ROTATE_EN =
  'Rotate the key now in the Supabase dashboard (Project Settings → API Keys): create a new ' +
  'secret key and disable the exposed one (for the old JWT service_role key, disable the legacy ' +
  'keys or rotate the JWT secret).';

function fixEn(fs: Finding[]): string {
  const { browser, scripts } = split(fs);
  const steps = [ROTATE_EN];
  const both = browser.length > 0 && scripts.length > 0;
  if (browser.length > 0) {
    steps.push(
      (both ? `In the browser code (${where(browser)}), use ` : 'In browser code, use ') +
        'only the anon/publishable key and protect your tables with Row Level Security.',
      'Move anything that really needs admin rights to a Supabase Edge Function that reads ' +
        'SUPABASE_SERVICE_ROLE_KEY from the server environment (no VITE_/NEXT_PUBLIC_ prefix).',
      'Delete any VITE_/NEXT_PUBLIC_ service_role variable from your .env and your hosting settings.',
    );
  }
  if (scripts.length > 0) {
    steps.push(
      `In ${both ? 'the scripts' : 'the script'} (${where(scripts)}), delete the key from the code ` +
        'and read it from an environment variable without a public prefix ' +
        '(process.env.SUPABASE_SERVICE_ROLE_KEY), kept in a .env file that is listed in .gitignore.',
    );
  }
  return numbered(steps);
}

function fixPromptEn(fs: Finding[]): string {
  const { browser, scripts } = split(fs);
  const why =
    browser.length > 0
      ? 'It has been shipped to the browser, so removing it from the code is not enough.'
      : 'It is written in the code, so anyone who can see the repository may already have it; ' +
        'removing it from the code is not enough, because it stays in the git history.';
  const parts = [
    `Before changing any code, remind me to rotate my Supabase service_role key in the Supabase ` +
      `dashboard (${DASHBOARD}): create a new secret key and disable the exposed one ` +
      `(for the legacy JWT key, disable legacy keys or rotate the JWT secret). ${why}`,
    'Then fix the code.',
  ];
  if (browser.length > 0) {
    parts.push(
      `These files run in the browser and use the service_role key:\n` +
        bullets(
          browser.map((f) =>
            d(f, 'kind') === 'env'
              ? `${at(f)}: through the public environment variable ${d(f, 'envVar')}`
              : `${at(f)}: hardcoded in the file (it starts with ${d(f, 'masked')})`,
          ),
        ) +
        `\nPlease:\n` +
        `1. Make the browser Supabase client use only the anon/publishable key ` +
        `(import.meta.env.VITE_SUPABASE_ANON_KEY or the NEXT_PUBLIC_ equivalent).\n` +
        `2. Find every operation that needed admin rights and move it to a Supabase Edge Function that ` +
        `reads SUPABASE_SERVICE_ROLE_KEY with Deno.env.get, checks that the caller is allowed, and is ` +
        `called from the frontend with supabase.functions.invoke.\n` +
        `3. Check that the tables used from the browser have Row Level Security enabled with policies ` +
        `based on auth.uid().\n` +
        `4. Never read the service_role key in frontend code, not even through an environment variable, and never give it a VITE_, NEXT_PUBLIC_, REACT_APP_ or EXPO_PUBLIC_ prefix: those variables are published in the website. Remove any such variable from .env and .env.example.`,
    );
  }
  if (scripts.length > 0) {
    parts.push(
      `These Node scripts do not run in the browser, but the service_role key is written in them:\n` +
        bullets(scripts.map((f) => `${at(f)} (it starts with ${d(f, 'masked')})`)) +
        `\nFor them:\n` +
        `1. Delete the key from the code and read it with process.env.SUPABASE_SERVICE_ROLE_KEY ` +
        `(no VITE_, NEXT_PUBLIC_, REACT_APP_ or EXPO_PUBLIC_ prefix). If it is missing, stop with a ` +
        `clear error; do not fall back to a value written in the code.\n` +
        `2. Make sure .env is in .gitignore, add SUPABASE_SERVICE_ROLE_KEY (without a value) to ` +
        `.env.example, and tell me how to run the scripts with it (for example node --env-file=.env).`,
    );
  }
  parts.push('Do not write any real or made-up key values in the code.');
  return parts.join('\n');
}

// ---------------------------------------------------------------- Spanish

const EXPLAIN_KEY_ES =
  'La clave service_role es la llave maestra de tu proyecto de Supabase: se salta todas las ' +
  'reglas de seguridad (Row Level Security). ';
const EXPLAIN_BROWSER_ES =
  'Este fichero se ejecuta en el navegador, así que la clave se envía a cada visitante. Cualquiera ' +
  'puede abrir las herramientas de desarrollo, copiarla y leer, cambiar o borrar todos los datos de ' +
  'tu base de datos, incluidas las cuentas de todos los usuarios.';
const EXPLAIN_SCRIPT_ES =
  'se ejecuta en tu ordenador o en un servidor, no en el navegador, pero la clave está escrita ' +
  'dentro: cualquiera que pueda ver el repositorio (un repo público de GitHub, otra persona del ' +
  'equipo, una copia del proyecto) puede copiarla y leer, cambiar o borrar todos los datos de tu ' +
  'base de datos. Borrar la línea no basta, porque la clave sigue en el historial de git.';

function explainEs(fs: Finding[]): string {
  const { browser, scripts } = split(fs);
  if (browser.length === 0) return `${EXPLAIN_KEY_ES}Este script ${EXPLAIN_SCRIPT_ES}`;
  if (scripts.length === 0) return EXPLAIN_KEY_ES + EXPLAIN_BROWSER_ES;
  return `${EXPLAIN_KEY_ES}${EXPLAIN_BROWSER_ES}\n${where(scripts)}: este script de Node ${EXPLAIN_SCRIPT_ES}`;
}

const ROTATE_ES =
  'Rota la clave ahora en el panel de Supabase (Project Settings → API Keys): crea una clave ' +
  'secreta nueva y desactiva la expuesta (si es la clave service_role antigua tipo JWT, desactiva ' +
  'las claves legacy o rota el JWT secret).';

function fixEs(fs: Finding[]): string {
  const { browser, scripts } = split(fs);
  const steps = [ROTATE_ES];
  const both = browser.length > 0 && scripts.length > 0;
  if (browser.length > 0) {
    steps.push(
      (both
        ? `En el código del navegador (${where(browser)}), usa `
        : 'En el código del navegador usa ') +
        'solo la clave anon/publishable y protege tus tablas con Row Level Security.',
      'Lo que de verdad necesite permisos de administrador, muévelo a una Supabase Edge Function ' +
        'que lea SUPABASE_SERVICE_ROLE_KEY del entorno del servidor (sin prefijo VITE_/NEXT_PUBLIC_).',
      'Borra cualquier variable service_role con prefijo VITE_/NEXT_PUBLIC_ de tu .env y de la ' +
        'configuración de tu hosting.',
    );
  }
  if (scripts.length > 0) {
    steps.push(
      `En ${both ? 'los scripts' : 'el script'} (${where(scripts)}), borra la clave del código y ` +
        'léela de una variable de entorno sin prefijo público (process.env.SUPABASE_SERVICE_ROLE_KEY), ' +
        'guardada en un fichero .env que esté en .gitignore.',
    );
  }
  return numbered(steps);
}

function fixPromptEs(fs: Finding[]): string {
  const { browser, scripts } = split(fs);
  const why =
    browser.length > 0
      ? 'Se ha enviado al navegador, así que quitarla del código no es suficiente.'
      : 'Está escrita en el código, así que cualquiera que pueda ver el repositorio puede tenerla ya; ' +
        'quitarla del código no es suficiente, porque sigue en el historial de git.';
  const parts = [
    `Antes de tocar el código, recuérdame que rote la clave service_role de Supabase en el panel ` +
      `de Supabase (${DASHBOARD}): crear una clave secreta nueva y desactivar la expuesta ` +
      `(si es la clave legacy tipo JWT, desactivar las claves legacy o rotar el JWT secret). ${why}`,
    'Después arregla el código.',
  ];
  if (browser.length > 0) {
    parts.push(
      `Estos ficheros se ejecutan en el navegador y usan la clave service_role:\n` +
        bullets(
          browser.map((f) =>
            d(f, 'kind') === 'env'
              ? `${at(f)}: a través de la variable de entorno pública ${d(f, 'envVar')}`
              : `${at(f)}: escrita en el propio fichero (empieza por ${d(f, 'masked')})`,
          ),
        ) +
        `\nPor favor:\n` +
        `1. Haz que el cliente de Supabase del navegador use solo la clave anon/publishable ` +
        `(import.meta.env.VITE_SUPABASE_ANON_KEY o su equivalente NEXT_PUBLIC_).\n` +
        `2. Busca cada operación que necesitaba permisos de administrador y muévela a una Supabase Edge ` +
        `Function que lea SUPABASE_SERVICE_ROLE_KEY con Deno.env.get, compruebe que quien la llama ` +
        `tiene permiso y se invoque desde el frontend con supabase.functions.invoke.\n` +
        `3. Comprueba que las tablas que se usan desde el navegador tienen Row Level Security activado ` +
        `con políticas basadas en auth.uid().\n` +
        `4. No leas nunca la clave service_role en el código del frontend, ni siquiera mediante una variable de entorno, y no le pongas nunca el prefijo VITE_, NEXT_PUBLIC_, REACT_APP_ ni EXPO_PUBLIC_: esas variables se publican en la web. Elimina cualquier variable así de .env y .env.example.`,
    );
  }
  if (scripts.length > 0) {
    parts.push(
      `Estos scripts de Node no se ejecutan en el navegador, pero tienen la clave service_role escrita dentro:\n` +
        bullets(scripts.map((f) => `${at(f)} (empieza por ${d(f, 'masked')})`)) +
        `\nPara ellos:\n` +
        `1. Borra la clave del código y léela con process.env.SUPABASE_SERVICE_ROLE_KEY (sin prefijo ` +
        `VITE_, NEXT_PUBLIC_, REACT_APP_ ni EXPO_PUBLIC_). Si falta, para con un error claro; no uses ` +
        `como respaldo un valor escrito en el código.\n` +
        `2. Asegúrate de que .env está en .gitignore, añade SUPABASE_SERVICE_ROLE_KEY (sin valor) a ` +
        `.env.example y dime cómo ejecutar los scripts con ella (por ejemplo node --env-file=.env).`,
    );
  }
  parts.push('No escribas en el código ninguna clave, ni real ni inventada.');
  return parts.join('\n');
}

export const supa001: Rule = {
  id: ID,
  severity: 'critical',
  category: 'supabase',
  appliesTo: (file) => CODE.test(file.path),
  check: ({ files, allFiles }) => ({
    findings: files.flatMap((f) =>
      isNodeScript(f, allFiles)
        ? check(f, 'script')
        : isBrowserFile(f, allFiles)
          ? check(f, 'browser')
          : [],
    ),
  }),
  text: {
    en: {
      title: 'Supabase admin key (service_role) exposed',
      explain: explainEn,
      fix: fixEn,
      fixPrompt: fixPromptEn,
    },
    es: {
      title: 'Clave de administrador de Supabase (service_role) expuesta',
      explain: explainEs,
      fix: fixEs,
      fixPrompt: fixPromptEs,
    },
  },
};
