import { useState } from "react";

type Edit<Value> = { base: Value; value: Value };
type EditsOf<Stored> = { [Key in keyof Stored]?: Edit<Stored[Key]> };
/** `sent` is on its way to the server: empty when no save is. */
type State<Stored> = { edits: EditsOf<Stored>; sent: Partial<Stored> };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Two stored values with the same content. A key that is missing counts as undefined. */
export function sameValue(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (!isRecord(one) || !isRecord(other) || Array.isArray(one) !== Array.isArray(other)) return false;
  return [...new Set([...Object.keys(one), ...Object.keys(other)])].every((key) => sameValue(one[key], other[key]));
}

function without<Stored>(edits: EditsOf<Stored>, key: keyof Stored): EditsOf<Stored> {
  const rest = { ...edits };
  delete rest[key];
  return rest;
}

/**
 * What the owner changed, kept apart from what is stored. The page always shows the newest stored
 * values with the changes on top, so a save can hold the changes alone, and a value that somebody
 * else changed meanwhile is noticed instead of being written over. While a save is on its way, the
 * stored value is about to be the one that was sent: typing the old one again is then a change.
 */
export function useEdits<Stored extends object>(stored: Stored) {
  const [{ edits, sent }, setState] = useState<State<Stored>>({ edits: {}, sent: {} });
  const setEdits = (next: (now: EditsOf<Stored>) => EditsOf<Stored>) =>
    setState((now) => ({ ...now, edits: next(now.edits) }));
  /** It is stored, and no other value is on its way to take its place. */
  const isStored = (key: keyof Stored, value: unknown, onItsWay: Partial<Stored>) =>
    sameValue(value, stored[key]) && (!Object.hasOwn(onItsWay, key) || sameValue(value, onItsWay[key]));

  const values = { ...stored };
  const changed: Partial<Stored> = {};
  const clashes: (keyof Stored)[] = [];
  for (const key of Object.keys(edits) as (keyof Stored)[]) {
    const edit = edits[key];
    if (!edit) continue;
    if (isStored(key, edit.value, sent)) {
      // Typed back to where it started, and the save in between was refused: no change is left. Decided
      // while drawing, because only here is `stored` sure to be the newest.
      // https://react.dev/reference/react/useState#storing-information-from-previous-renders
      if (sameValue(edit.value, edit.base)) setEdits((now) => without(now, key));
      continue;
    }
    values[key] = edit.value;
    changed[key] = edit.value;
    if (!sameValue(edit.base, stored[key])) clashes.push(key);
  }

  return {
    /** What to show: the stored values, with the owner's changes on top. */
    values,
    /** The changes alone. */
    changed,
    dirty: Object.keys(changed).length > 0,
    /** Changed by the owner here, and by somebody else since. */
    clashes,
    change<Key extends keyof Stored>(key: Key, value: Stored[Key]) {
      setState((now) => {
        if (isStored(key, value, now.sent)) return { ...now, edits: without(now.edits, key) };
        // Not `?? stored[key]`: a base of undefined or null says that nothing was stored at the time.
        const edit = now.edits[key];
        return { ...now, edits: { ...now.edits, [key]: { base: edit ? edit.base : stored[key], value } } };
      });
    },
    /** The owner saw the newest stored value, and wants `value` in its place. */
    keepMine<Key extends keyof Stored>(key: Key, value: Stored[Key]) {
      setEdits((now) => ({ ...now, [key]: { base: stored[key], value } }));
    },
    drop(key: keyof Stored) {
      setEdits((now) => without(now, key));
    },
    dropAll() {
      setEdits(() => ({}));
    },
    /** `changed` goes to the server now. Ends with `settle` or `refused`. */
    sending() {
      setState((now) => ({ ...now, sent: changed }));
    },
    /** What was sent is stored now. What was changed after it was sent stays a change. */
    settle() {
      setState((now) => {
        let next = now.edits;
        for (const key of Object.keys(now.sent) as (keyof Stored)[]) {
          const edit = next[key];
          if (!edit) continue;
          next = sameValue(edit.value, now.sent[key])
            ? without(next, key)
            : { ...next, [key]: { base: now.sent[key] as Stored[typeof key], value: edit.value } };
        }
        return { edits: next, sent: {} };
      });
    },
    /** What was sent was not stored. Every change stays, over whatever is stored by now. */
    refused() {
      setState((now) => ({ ...now, sent: {} }));
    },
  };
}
