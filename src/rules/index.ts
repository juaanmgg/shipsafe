import type { Rule } from '../types.js';
import { secret001 } from './secrets/secret-001-hardcoded-api-keys.js';
import { supa001 } from './supabase/supa-001-service-role-client.js';

/** Every rule shipped with the scanner. Add new rules here. */
export const rules: Rule[] = [secret001, supa001];
