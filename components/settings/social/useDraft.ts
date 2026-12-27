import { useState } from "react";

type Edit = Readonly<{ from: string; text: string }>;
type Edits<F extends string> = Readonly<Partial<Record<F, Edit>>>;

function without<F extends string>(edits: Edits<F>, fields: readonly F[]): Edits<F> {
  const left: Partial<Record<F, Edit>> = { ...edits };
  for (const field of fields) delete left[field];
  return left;
}

/**
 * What is typed over stored values, each remembering the stored value it began from. A field nobody
 * touched follows the server. A touched one whose stored value changed meanwhile is a clash: it may
 * not be sent until someone chose which of the two stays.
 */
export function useDraft<F extends string>(stored: Readonly<Record<F, string>>, locked: boolean) {
  const [edits, setEdits] = useState({} as Edits<F>);
  const isChanged = (field: F) => {
    const edit = edits[field];
    return edit !== undefined && edit.text !== stored[field];
  };

  return {
    stored,
    /** While it is being saved nothing can be typed: it would be forgotten once saved. */
    locked,
    value: (field: F): string => edits[field]?.text ?? stored[field],
    set: (field: F, text: string) => {
      if (locked) return;
      setEdits((now) => {
        const from = now[field]?.from ?? stored[field];
        // Typed back to what it was is not a change, and does not undo somebody else's.
        return text === from ? without(now, [field]) : { ...now, [field]: { from, text } };
      });
    },
    forget: (fields: readonly F[]) => setEdits((now) => without(now, fields)),
    isChanged,
    changed: (fields: readonly F[]) => fields.filter(isChanged),
    hasChanges: (Object.keys(edits) as F[]).some(isChanged),
    isClash: (field: F) => isChanged(field) && edits[field]?.from !== stored[field],
    /** The typed text stays, now knowing what it replaces. */
    keep: (field: F) => setEdits((now) => ({ ...now, [field]: { from: stored[field], text: now[field]?.text ?? stored[field] } })),
  };
}
export type Draft<F extends string> = ReturnType<typeof useDraft<F>>;
