import type { Finding, Rule, SourceFile } from '../../types.js';
import { usesSupabaseInBrowser } from '../shared/client-files.js';
import { at, bullets } from '../shared/prompt.js';
import { IDENT, QUALIFIED, inRanges, lineAt, parseQualified, prepareSql } from './sql.js';

const ID = 'SUPA-002';

/** Supabase migrations and declarative schema: supabase/migrations/, supabase/schema.sql, supabase/schemas/. */
const SUPABASE_SQL = /(?:^|\/)supabase\/(?:migrations\/|schemas?\/|schema\.sql$)/;
/** SQL that never runs as a migration: rollback scripts and database tests. */
const NOT_A_MIGRATION = /(?:^|\/)(?:rollbacks?|tests?|__tests__)\//;

/** Other tools' migrations (prisma/migrations, db/migrations...) belong to other databases. */
export const isMigration = (path: string) =>
  path.endsWith('.sql') && SUPABASE_SQL.test(path) && !NOT_A_MIGRATION.test(path);

type Event =
  | { kind: 'create'; key: string; name: string; file: string; line: number; index: number }
  | { kind: 'rls'; key: string; enabled: boolean; index: number }
  | { kind: 'drop'; key: string; index: number }
  | { kind: 'rename'; key: string; to: string; index: number };

const CREATE = new RegExp(
  String.raw`\bcreate\s+(?:(?:global\s+|local\s+)?(temp|temporary)\s+|unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?(${QUALIFIED})`,
  'gi',
);
const ALTER_RLS = new RegExp(
  String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(${QUALIFIED})\s[^;]*?\b(enable|disable)\s+row\s+level\s+security`,
  'gi',
);
const RENAME = new RegExp(
  String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(${QUALIFIED})\s+rename\s+to\s+(${IDENT})`,
  'gi',
);
const DROP = new RegExp(String.raw`\bdrop\s+table\s+(?:if\s+exists\s+)?([^;]+)`, 'gi');

function keyOf(raw: string): { key: string; schema: string; table: string } {
  const { schema, table } = parseQualified(raw);
  return { key: `${schema}.${table}`, schema, table };
}

function eventsOf(file: SourceFile): Event[] {
  const { text, dollarRanges } = prepareSql(file.content);
  const events: Event[] = [];

  for (const m of text.matchAll(CREATE)) {
    // Ignore temp tables and "create table" inside function bodies.
    if (m[1] || inRanges(m.index, dollarRanges)) continue;
    const { key } = keyOf(m[2]!);
    events.push({
      kind: 'create',
      key,
      name: key,
      file: file.path,
      line: lineAt(text, m.index),
      index: m.index,
    });
  }
  for (const m of text.matchAll(ALTER_RLS)) {
    events.push({
      kind: 'rls',
      key: keyOf(m[1]!).key,
      enabled: m[2]!.toLowerCase() === 'enable',
      index: m.index,
    });
  }
  for (const m of text.matchAll(RENAME)) {
    const from = keyOf(m[1]!);
    events.push({
      kind: 'rename',
      key: from.key,
      to: `${from.schema}.${parseQualified(m[2]!).table}`,
      index: m.index,
    });
  }
  for (const m of text.matchAll(DROP)) {
    const list = m[1]!.replace(/\b(?:cascade|restrict)\b/gi, '');
    for (const name of list.match(new RegExp(QUALIFIED, 'g')) ?? []) {
      events.push({ kind: 'drop', key: keyOf(name).key, index: m.index });
    }
  }
  return events.sort((a, b) => a.index - b.index);
}

interface TableState {
  name: string;
  file: string;
  line: number;
  rls: boolean;
}

function check(files: SourceFile[]): Finding[] {
  const tables = new Map<string, TableState>();
  // Migrations run in file-name order (they are prefixed with a timestamp).
  const ordered = [...files].sort((a, b) => a.path.localeCompare(b.path));

  for (const file of ordered) {
    for (const e of eventsOf(file)) {
      const t = tables.get(e.key);
      if (e.kind === 'create') {
        tables.set(e.key, { name: e.name, file: e.file, line: e.line, rls: false });
      } else if (e.kind === 'rls' && t) {
        t.rls = e.enabled;
      } else if (e.kind === 'drop') {
        tables.delete(e.key);
      } else if (e.kind === 'rename' && t) {
        tables.delete(e.key);
        tables.set(e.to, { ...t, name: e.to });
      }
    }
  }

  return [...tables.values()]
    .filter((t) => !t.rls && t.name.startsWith('public.'))
    .map((t) => ({
      ruleId: ID,
      file: t.file,
      line: t.line,
      evidence: `create table ${t.name}`,
      details: { table: t.name },
    }));
}

const table = (f: Finding) => f.details?.table ?? '';
const tableList = (fs: Finding[]) => bullets(fs.map((f) => `${table(f)} (created in ${at(f)})`));
const tableListEs = (fs: Finding[]) => bullets(fs.map((f) => `${table(f)} (creada en ${at(f)})`));
const enableSql = (fs: Finding[]) =>
  fs.map((f) => `alter table ${table(f)} enable row level security;`).join(' ');

export const supa002: Rule = {
  id: ID,
  severity: 'high',
  category: 'supabase',
  appliesTo: (file) => isMigration(file.path),
  check: ({ files, allFiles }) => {
    // RLS only matters when the browser talks to the database directly through the Supabase SDK.
    // Plain Postgres projects (Knex, Diesel, Prisma...) or server-only Supabase are not affected.
    if (!usesSupabaseInBrowser(allFiles)) return { findings: [] };
    if (files.length === 0) {
      return { findings: [], coverage: [{ ruleId: ID, key: 'no-sql-migrations' }] };
    }
    return { findings: check(files) };
  },
  text: {
    en: {
      title: 'Database table without Row Level Security',
      explain:
        'With Supabase, your website talks to the database directly using a public key that anyone ' +
        'can see. Row Level Security (RLS) is what decides who can see or change each row. This table ' +
        'is created without RLS, so anyone who visits your site can read, change or delete all of its ' +
        'data, not just their own.',
      fix: () =>
        '1. Add a new migration that runs: alter table <table> enable row level security; ' +
        '2. Add policies that say who can read and write, usually "each user only sees their own rows" ' +
        '(auth.uid() = user_id). ' +
        '3. Test the app while logged in as two different users to check that each one only sees their data.',
      fixPrompt: (fs) =>
        `In my Supabase project, these tables do not have Row Level Security enabled, so anyone with ` +
        `the public anon key can read and modify all of their rows:\n${tableList(fs)}\nPlease:\n` +
        `1. Create a NEW migration in supabase/migrations (do not edit the old ones) that runs: ` +
        `${enableSql(fs)}\n` +
        `2. In the same migration, add policies to each table so each signed-in user can only select, insert, update ` +
        `and delete their own rows, using auth.uid() and the column that stores the owner (for example user_id). ` +
        `If a table has no owner column or should be readable by everyone, ask me who should be ` +
        `allowed to read and write it before writing the policies, and never use "using (true)" for ` +
        `insert, update or delete.\n` +
        `3. Check the frontend code that uses these tables still works with these policies.`,
    },
    es: {
      title: 'Tabla de la base de datos sin Row Level Security',
      explain:
        'Con Supabase, tu web habla directamente con la base de datos usando una clave pública que ' +
        'cualquiera puede ver. Row Level Security (RLS) es lo que decide quién puede ver o cambiar ' +
        'cada fila. Esta tabla se crea sin RLS, así que cualquiera que visite tu web puede leer, ' +
        'cambiar o borrar todos sus datos, no solo los suyos.',
      fix: () =>
        '1. Añade una migración nueva que ejecute: alter table <tabla> enable row level security; ' +
        '2. Añade políticas que digan quién puede leer y escribir, normalmente "cada usuario solo ve ' +
        'sus filas" (auth.uid() = user_id). ' +
        '3. Prueba la app con dos usuarios distintos para comprobar que cada uno solo ve sus datos.',
      fixPrompt: (fs) =>
        `En mi proyecto de Supabase, estas tablas no tienen Row Level Security activado, así que ` +
        `cualquiera con la clave pública anon puede leer y modificar todas sus filas:\n${tableListEs(fs)}\nPor favor:\n` +
        `1. Crea una migración NUEVA en supabase/migrations (no edites las antiguas) que ejecute: ` +
        `${enableSql(fs)}\n` +
        `2. En la misma migración, añade políticas a cada tabla para que cada usuario autenticado solo pueda hacer ` +
        `select, insert, update y delete de sus propias filas, usando auth.uid() y la columna que guarda ` +
        `el propietario (por ejemplo user_id). Si alguna tabla no tiene columna de propietario o debe poder ` +
        `leerla todo el mundo, pregúntame quién debe poder leer y escribir antes de crear las políticas, ` +
        `y no uses nunca "using (true)" para insert, update o delete.\n` +
        `3. Comprueba que el código del frontend que usa estas tablas sigue funcionando con estas políticas.`,
    },
  },
  coverageText: {
    en: {
      'no-sql-migrations':
        'RLS not verified: no SQL migrations found in supabase/migrations, check the Supabase dashboard',
    },
    es: {
      'no-sql-migrations':
        'RLS sin verificar: no se han encontrado migraciones SQL en supabase/migrations, revisa el panel de Supabase',
    },
  },
};
