import { useEffect, useState, type RefObject } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";

/** What a form in a window must not lose when the window goes away: its text, its key, and that it is being sent. */
export type KeptForm<T> = Readonly<{
  draftRef: RefObject<T | undefined>;
  /** The key of a request that got no answer yet. */
  keyRef: RefObject<string | null>;
  sending: boolean;
  setSending: (sending: boolean) => void;
}>;

/** What was typed is saved now, so the next window starts empty. */
export function dropDraft<T>(draftRef: RefObject<T | undefined> | undefined) {
  if (draftRef) draftRef.current = undefined;
}

/**
 * Whether the form is being sent, and its typing copied to `kept` while the window is open. Without `kept` the window
 * looks after itself, as before.
 */
export function useKeptForm<T extends FieldValues>(form: UseFormReturn<T>, open: boolean, kept: KeptForm<T> | undefined) {
  const [own, setOwn] = useState(false);
  const draftRef = kept?.draftRef;
  useEffect(() => {
    if (!open || !draftRef) return;
    // Only a change to a field carries its name. Filling the whole form does not, and is nobody's typing.
    const typing = form.watch((_, { name }) => {
      if (name !== undefined) draftRef.current = structuredClone(form.getValues());
    });
    return () => typing.unsubscribe();
  }, [form, open, draftRef]);
  return kept ? ([kept.sending, kept.setSending] as const) : ([own, setOwn] as const);
}
