/**
 * «Rumbi te escribe»: Rumbi's check-in questions.
 *
 * The service worker (public/sw.js) picks one when the reminder is due (by the
 * hour and what today looks like), shows it as a notification and, on tap,
 * opens /entreno/coach?rumbi=<key>. The app then puts the same question in the
 * conversation, so you answer it there, and the coach (with AI) reads it as
 * part of the chat. Only the key travels in the link, never text.
 *
 * The texts live here and in public/sw.js; a test keeps both equal.
 */

export const ASK_KEYS = ['sleep', 'trained', 'pending', 'rest', 'day'] as const;
export type AskKey = (typeof ASK_KEYS)[number];

export const ASKS: Record<AskKey, string> = {
  sleep: '¡Buenos días! ¿Qué tal has dormido? Cuéntame y vemos cómo enfocar el día.',
  trained: '¡Entreno hecho! ¿Cómo te has sentido? ¿Algo que te haya costado más de la cuenta?',
  pending: 'Hoy toca {label}. ¿Te animas o lo movemos a otro día?',
  rest: 'Hoy es día de descanso. ¿Qué tal el cuerpo? ¿Alguna molestia o agujetas?',
  day: '¿Cómo va el día? Si te apetece, hablamos de cómo seguir esta semana.',
};

export const isAskKey = (v: unknown): v is AskKey => typeof v === 'string' && (ASK_KEYS as readonly string[]).includes(v);

/** The question as Rumbi says it; `label` is today's session (Pierna, Torso…). */
export function askText(key: AskKey, label?: string): string {
  return ASKS[key].replace('{label}', label?.trim() || 'entrenar');
}
