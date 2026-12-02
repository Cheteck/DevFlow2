/** Petites aides clavier pures, testables sans DOM. */
export function isEscapeKey(event: { key: string }): boolean {
  return event.key === 'Escape';
}
