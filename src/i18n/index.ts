import type { Lang } from '../types.js';
import { en, type Messages } from './en.js';
import { es } from './es.js';

const MESSAGES: Record<Lang, Messages> = { en, es };

export function messages(lang: Lang): Messages {
  return MESSAGES[lang];
}

export type { Messages };
