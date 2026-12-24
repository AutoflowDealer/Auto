/**
 * What to save from a dialog: what is stored now, with what was typed over it. A value typed back to
 * what the dialog opened with is not a change, so it does not undo what a colleague saved meanwhile.
 * `clean` gives the values as they would be saved: a space or an empty line more is no change either.
 */
export function typedOver<T extends object>(stored: T, opened: T, typed: Partial<T>, clean: (values: T) => T): T {
  const before = clean(opened);
  const now = clean({ ...opened, ...typed });
  const changes = Object.entries(now).filter(([key, value]) => value !== before[key as keyof T]);
  return { ...stored, ...Object.fromEntries(changes) };
}
