/**
 * What to save from a dialog: what is stored now, with what was typed over it. A value typed back to
 * what the dialog opened with is not a change, so it does not undo what a colleague saved meanwhile.
 */
export function typedOver<T extends object>(stored: T, opened: T, typed: Partial<T>): T {
  const changes = Object.entries(typed).filter(([key, value]) => value !== opened[key as keyof T]);
  return { ...stored, ...Object.fromEntries(changes) };
}
