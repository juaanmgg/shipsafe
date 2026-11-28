import type { SourceFile } from '../../types.js';

const CODE_EXTENSIONS = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/;

/** Paths that run on a server, at build time or only in tests, never in the browser. */
const NON_CLIENT_PATHS = [
  /(?:^|\/)supabase\/functions\//,
  /(?:^|\/)netlify\/functions\//,
  /(?:^|\/)functions\//,
  /(?:^|\/)server\//,
  /(?:^|\/)api\//,
  /(?:^|\/)scripts\//,
  /(?:^|\/)app\/(?:.*\/)?route\.[cm]?[jt]sx?$/,
  /(?:^|\/)middleware\.[cm]?[jt]s$/,
  /\.server\.[cm]?[jt]sx?$/,
  /(?:^|\/)[^/]+\.config\.[cm]?[jt]s$/,
  /(?:^|\/)(?:test|tests|__tests__)\//,
  /\.(?:test|spec)\.[cm]?[jt]sx?$/,
];

const USE_SERVER = /^\s*['"]use server['"]/m;

/**
 * Best-effort guess of whether a file ends up in the browser bundle.
 * Errs on the side of "not client" to keep false positives low.
 */
export function isClientFile(file: SourceFile): boolean {
  if (!CODE_EXTENSIONS.test(file.path)) return false;
  if (NON_CLIENT_PATHS.some((re) => re.test(file.path))) return false;
  const head = file.lines.slice(0, 5).join('\n');
  return !USE_SERVER.test(head);
}

/** Env var prefixes that bundlers (Vite, Next.js, CRA, Expo, SvelteKit/Astro) copy into the website. */
export const PUBLIC_ENV_PREFIX = String.raw`\b(?:VITE|NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC|PUBLIC)_`;

/**
 * Imports of the Supabase browser SDKs: `from '@supabase/supabase-js'`, `require("@supabase/ssr")`,
 * `import('@supabase/supabase-js')`, also with npm:/jsr: specifiers, versions or CDN URLs.
 */
const SUPABASE_SDK_IMPORT =
  /(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s*\(\s*|\bimport\s+)['"`](?:npm:|jsr:|https?:\/\/[^'"`]*?\/)?@supabase\/(?:supabase-js|ssr)(?:@[^'"`/]*)?(?:\/[^'"`]*)?['"`]/;
/** <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"> in a plain HTML page. */
const SUPABASE_SDK_SCRIPT = /<script[^>]+src=['"][^'"]*@supabase\/supabase-js/i;

/**
 * True when some browser file talks to Supabase through its SDK. Only then is the database reachable
 * from the website with the public key, which is what makes Row Level Security essential.
 * Supabase used only on the server, or plain Postgres (Prisma, Drizzle, Knex, Diesel...), returns false.
 */
export function usesSupabaseInBrowser(files: SourceFile[]): boolean {
  return files.some(
    (f) =>
      (isClientFile(f) && SUPABASE_SDK_IMPORT.test(f.content)) ||
      (f.path.endsWith('.html') && SUPABASE_SDK_SCRIPT.test(f.content)),
  );
}
