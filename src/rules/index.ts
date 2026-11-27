import type { Rule } from '../types.js';
import { secret001 } from './secrets/secret-001-hardcoded-api-keys.js';

/** Every rule shipped with the scanner. Add new rules here. */
export const rules: Rule[] = [secret001];
