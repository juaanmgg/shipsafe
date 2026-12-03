import type { SourceFile } from '../../types.js';
import { blankComments } from './rls-loops.js';
import { IDENT, QUALIFIED, inRanges, parseQualified, prepareSql } from './sql.js';

/**
 * Event triggers that turn RLS on for every new table, such as the one Supabase offers to create:
 *
 *   create function rls_auto_enable() returns event_trigger as $$ ... enable row level security ... $$;
 *   create event trigger ensure_rls on ddl_command_end execute function rls_auto_enable();
 */
const FUNCTION = new RegExp(
  String.raw`\bcreate\s+(?:or\s+replace\s+)?function\s+(${QUALIFIED})\s*\(`,
  'gi',
);
const EVENT_TRIGGER = new RegExp(
  String.raw`\b(create|alter|drop)\s+event\s+trigger\s+(?:if\s+exists\s+)?(${IDENT})([^;]*)`,
  'gi',
);
const ON_DDL_END = /^\s+on\s+"?ddl_command_end\b/i;
const EXECUTES = new RegExp(
  String.raw`\bexecute\s+(?:function|procedure)\s+(${QUALIFIED})\s*\(`,
  'i',
);
const ENABLES_RLS = /\benable\s+row\s+level\s+security\b/i;

const keyOf = (raw: string) => {
  const { schema, table: name } = parseQualified(raw);
  return `${schema}.${name}`;
};

/** True when, after running every file in path order, such a trigger exists and is enabled. */
export function hasRlsEventTrigger(files: SourceFile[]): boolean {
  /** Whether each function enables RLS. */
  const functions = new Map<string, boolean>();
  const triggers = new Map<string, { fn: string; active: boolean }>();

  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    if (!/\bevent[\s_]+trigger\b/i.test(file.content)) continue;
    const { text: prepared, dollarRanges } = prepareSql(file.content);
    // prepareSql keeps the dollar-quoted bodies as written, comments included.
    let text = prepared;
    for (const [s, e] of dollarRanges) {
      text = text.slice(0, s) + blankComments(text.slice(s, e)) + text.slice(e);
    }

    for (const m of text.matchAll(FUNCTION)) {
      if (inRanges(m.index, dollarRanges)) continue;
      const body = dollarRanges.find(([s]) => s > m.index);
      // The body must belong to this statement, not to a later one.
      if (!body || text.slice(m.index, body[0]).includes(';')) continue;
      functions.set(keyOf(m[1]!), ENABLES_RLS.test(text.slice(...body)));
    }
    for (const m of text.matchAll(EVENT_TRIGGER)) {
      const action = m[1]!.toLowerCase();
      const name = parseQualified(m[2]!).table;
      const rest = m[3]!;
      if (action === 'drop') triggers.delete(name);
      else if (action === 'create') {
        const fn = EXECUTES.exec(rest)?.[1];
        if (fn && ON_DDL_END.test(rest)) triggers.set(name, { fn: keyOf(fn), active: true });
      } else {
        const t = triggers.get(name);
        const state = /^\s+(enable|disable)\b/i.exec(rest)?.[1];
        if (t && state) t.active = state.toLowerCase() === 'enable';
      }
    }
  }
  return [...triggers.values()].some((t) => t.active && functions.get(t.fn) === true);
}
