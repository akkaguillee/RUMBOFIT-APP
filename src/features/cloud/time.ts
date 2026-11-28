/** «hace 2 min», «hace 3 h», or the date for anything older than a day. */
export function relativeTime(at: number | undefined, now = Date.now()): string {
  if (!at) return 'todavía no';
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return 'hace un momento';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return new Date(at).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
