import { useRef, useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { toast } from "@/components/ui/sonner";
import { GENERIC_ERROR_MESSAGE, getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";

/** A stored name inside a sentence of plain text: it keeps its own direction (Unicode isolates). */
export const inText = (name: string) => `\u2068${name}\u2069`;

/** Not saved, for a reason the page itself knows: its message is the whole sentence to show. */
export class Refusal extends Error {}

/** Why something was not saved, in words. */
export function useRefusalWords() {
  const { t } = useLanguage();
  return (error: unknown): string => {
    if (error instanceof Refusal) return error.message;
    const reason = getLocalizedErrorMessage(error, t);
    return reason === GENERIC_ERROR_MESSAGE ? t("WorkSaveFailed") : interpolate(t("SetListNotSaved"), { reason });
  };
}

/** A change made straight from a button, without a dialog. While it is being saved a second press does nothing. */
export function useDirectChange() {
  const refusalWords = useRefusalWords();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  async function run(change: () => Promise<unknown>, said: string): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await change();
      toast.success(said);
      return true;
    } catch (error) {
      toast.error(refusalWords(error));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, run };
}

/** The whole list once some of its rows took a new order among themselves: the rest keep their places. */
export function withGroupReordered<Id extends string>(all: readonly Id[], group: readonly Id[]): Id[] {
  const moving = new Set(group);
  const next = group.filter((id) => all.includes(id)).values();
  return all.map((id) => (moving.has(id) ? (next.next().value ?? id) : id));
}

/** `id` right after `after`, or first when `after` is null. */
export function movedAfter<Id extends string>(ids: readonly Id[], id: Id, after: Id | null): Id[] {
  const others = ids.filter((one) => one !== id);
  const place = after === null ? 0 : others.indexOf(after) + 1;
  return [...others.slice(0, place), id, ...others.slice(place)];
}
