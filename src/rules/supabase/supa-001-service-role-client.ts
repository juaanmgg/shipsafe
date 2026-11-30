import { maskLine, maskSecret } from '../../mask.js';
import type { Finding, Rule, SourceFile } from '../../types.js';
import { isClientFile, PUBLIC_ENV_PREFIX } from '../shared/client-files.js';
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

function check(file: SourceFile): Finding[] {
  const findings: Finding[] = [];
  file.lines.forEach((line, i) => {
    const base = { ruleId: ID, file: file.path, line: i + 1 };

    for (const m of line.matchAll(JWT)) {
      if (!isServiceRoleJwt(m[1] ?? '')) continue;
      findings.push({
        ...base,
        column: (m.index ?? 0) + 1,
        evidence: maskLine(line, [m[0]]),
        details: { kind: 'hardcoded', masked: maskSecret(m[0]) },
      });
    }

    for (const m of line.matchAll(SECRET_KEY)) {
      if (PLACEHOLDER.test(m[0])) continue;
      findings.push({
        ...base,
        column: (m.index ?? 0) + 1,
        evidence: maskLine(line, [m[0]]),
        details: { kind: 'hardcoded', masked: maskSecret(m[0]) },
      });
    }

    const seen = new Set<string>();
    for (const { name, index } of envReads(line)) {
      if (seen.has(name) || inLineComment(line, index)) continue;
      seen.add(name);
      findings.push({
        ...base,
        column: index + 1,
        evidence: maskLine(line, []),
        details: { kind: 'env', envVar: name },
      });
    }
  });
  return findings;
}

export const supa001: Rule = {
  id: ID,
  severity: 'critical',
  category: 'supabase',
  appliesTo: isClientFile,
  check: ({ files }) => ({ findings: files.flatMap(check) }),
  text: {
    en: {
      title: 'Supabase admin key (service_role) used in browser code',
      explain:
        'The service_role key is the master key of your Supabase project: it ignores every security ' +
        'rule (Row Level Security). This file runs in the browser, so the key is sent to every ' +
        'visitor. Anyone can open the developer tools, copy it, and read, change or delete all the ' +
        'data in your database, including every user account.',
      fix: () =>
        '1. Rotate the key now in the Supabase dashboard (Project Settings → API Keys): create a new ' +
        'secret key and disable the exposed one (for the old JWT service_role key, disable the legacy ' +
        'keys or rotate the JWT secret). ' +
        '2. In browser code, use only the anon/publishable key and protect your tables with Row Level ' +
        'Security. ' +
        '3. Move anything that really needs admin rights to a Supabase Edge Function that reads ' +
        'SUPABASE_SERVICE_ROLE_KEY from the server environment (no VITE_/NEXT_PUBLIC_ prefix). ' +
        '4. Delete any VITE_/NEXT_PUBLIC_ service_role variable from your .env and your hosting settings.',
      fixPrompt: (fs) =>
        `Before changing any code, remind me to rotate my Supabase service_role key in the Supabase ` +
        `dashboard (${DASHBOARD}): create a new secret key and disable the exposed one ` +
        `(for the legacy JWT key, disable legacy keys or rotate the JWT secret). It has been shipped ` +
        `to the browser, so removing it from the code is not enough.\n` +
        `Then fix the code. These files run in the browser and use the service_role key:\n` +
        bullets(
          fs.map((f) =>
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
        `4. Never read the service_role key in frontend code, not even through an environment variable, and never give it a VITE_, NEXT_PUBLIC_, REACT_APP_ or EXPO_PUBLIC_ prefix: those variables are published in the website. Remove any such variable from .env and .env.example.\n` +
        `Do not write any real or made-up key values in the code.`,
    },
    es: {
      title: 'Clave de administrador de Supabase (service_role) en código del navegador',
      explain:
        'La clave service_role es la llave maestra de tu proyecto de Supabase: se salta todas las ' +
        'reglas de seguridad (Row Level Security). Este fichero se ejecuta en el navegador, así que la ' +
        'clave se envía a cada visitante. Cualquiera puede abrir las herramientas de desarrollo, ' +
        'copiarla y leer, cambiar o borrar todos los datos de tu base de datos, incluidas las cuentas ' +
        'de todos los usuarios.',
      fix: () =>
        '1. Rota la clave ahora en el panel de Supabase (Project Settings → API Keys): crea una clave ' +
        'secreta nueva y desactiva la expuesta (si es la clave service_role antigua tipo JWT, desactiva ' +
        'las claves legacy o rota el JWT secret). ' +
        '2. En el código del navegador usa solo la clave anon/publishable y protege tus tablas con Row ' +
        'Level Security. ' +
        '3. Lo que de verdad necesite permisos de administrador, muévelo a una Supabase Edge Function ' +
        'que lea SUPABASE_SERVICE_ROLE_KEY del entorno del servidor (sin prefijo VITE_/NEXT_PUBLIC_). ' +
        '4. Borra cualquier variable service_role con prefijo VITE_/NEXT_PUBLIC_ de tu .env y de la ' +
        'configuración de tu hosting.',
      fixPrompt: (fs) =>
        `Antes de tocar el código, recuérdame que rote la clave service_role de Supabase en el panel ` +
        `de Supabase (${DASHBOARD}): crear una clave secreta nueva y desactivar la expuesta ` +
        `(si es la clave legacy tipo JWT, desactivar las claves legacy o rotar el JWT secret). ` +
        `Se ha enviado al navegador, así que quitarla del código no es suficiente.\n` +
        `Después arregla el código. Estos ficheros se ejecutan en el navegador y usan la clave service_role:\n` +
        bullets(
          fs.map((f) =>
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
        `4. No leas nunca la clave service_role en el código del frontend, ni siquiera mediante una variable de entorno, y no le pongas nunca el prefijo VITE_, NEXT_PUBLIC_, REACT_APP_ ni EXPO_PUBLIC_: esas variables se publican en la web. Elimina cualquier variable así de .env y .env.example.\n` +
        `No escribas en el código ninguna clave, ni real ni inventada.`,
    },
  },
};
