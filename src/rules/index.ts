import type { Rule } from '../types.js';
import { secret001 } from './secrets/secret-001-hardcoded-api-keys.js';
import { secret002 } from './secrets/secret-002-weak-app-secrets.js';
import { secret003 } from './secrets/secret-003-database-urls.js';
import { secret004 } from './secrets/secret-004-private-keys.js';
import { supa001 } from './supabase/supa-001-service-role-client.js';
import { supa002 } from './supabase/supa-002-tables-without-rls.js';

/** Every rule shipped with the scanner. Add new rules here. */
export const rules: Rule[] = [secret001, secret002, secret003, secret004, supa001, supa002];
