"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { interpolate } from "@/lib/i18n/interpolate";
import { inText, movedAfter, useRefusalWords } from "./settingsChange";

/** What to say once it is saved; null when nothing had to change; false when a field still needs an answer. */
export type SaveAnswer = string | null | false;

/**
 * "Are you sure?", or a few fields. While it saves, the button is busy and the dialog stays. When the
 * server refuses, it says why here and what was typed stays. Closing it gives the keyboard back.
 */
export function SettingsDialog({ title, name, about, note, ok, onSave, onClose, sayRefusal, afterRefusal, over, children }: Readonly<{
  title: string;
  /** The row it is about, by its name. */
  name?: string;
  /** What it is about, when one name does not say it. */
  about?: ReactNode;
  /** What will happen. */
  note?: ReactNode;
  ok: string;
  onSave: () => Promise<SaveAnswer>;
  onClose: () => void;
  /** Our sentence for an error of `onSave`, where the server's own is not to be shown. */
  sayRefusal?: (error: unknown) => string;
  /** What else can be done once the server refused. `clear` takes the reason away. */
  afterRefusal?: (clear: () => void) => ReactNode;
  /** What it is about is gone: see WorkDialog. */
  over?: boolean;
  children?: ReactNode;
}>) {
  const refusalWords = useRefusalWords();
  const [refused, setRefused] = useState<string | null>(null);
  const reason = useRef<HTMLParagraphElement>(null);
  // Saving switched the fields off, and the keyboard with them: it goes on from the reason.
  useEffect(() => {
    if (refused) reason.current?.focus();
  }, [refused]);
  const stays = useRef(false);
  useEffect(() => {
    stays.current = !over;
    return () => {
      stays.current = false;
    };
  }, [over]);
  async function submit(): Promise<boolean> {
    setRefused(null);
    try {
      const answer = await onSave();
      if (answer) toast.success(answer);
      return answer !== false;
    } catch (error) {
      const words = (sayRefusal ?? refusalWords)(error);
      setRefused(words);
      // The dialog closed while the server was answering, or closes now: the reason is told outside it.
      if (!stays.current) toast.error(words);
      return false;
    }
  }
  return (
    <WorkDialog
      title={title}
      about={about ?? (name && <bdi className="font-bold">{name}</bdi>)}
      note={note}
      ok={ok}
      onSubmit={submit}
      onClose={onClose}
      over={over}
    >
      {children}
      {refused && (
        <p ref={reason} role="alert" tabIndex={-1} className="font-bold text-(--show-accent-text) outline-none sm:col-span-full">
          {refused}
        </p>
      )}
      {refused && afterRefusal?.(() => setRefused(null))}
    </WorkDialog>
  );
}

/** Two names nobody could tell apart. */
export const sameName = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase();

/** Asks for a name: a new one, or another one for `name`. */
export function NameDialog({ title, name, note, label, ok, taken, refuse, onSave, onClose }: Readonly<{
  title: string;
  /** What it is called now, as the page shows it. */
  name?: string;
  note?: ReactNode;
  label: string;
  ok: string;
  /** The other names on the list, as the page shows them: two alike could not be told apart. */
  taken: readonly string[];
  /** Why this list cannot take that name, if it cannot. */
  refuse?: (name: string) => string | undefined;
  /** Saves the name, and answers what to say. Not called when the name stays as it was. */
  onSave: (name: string) => Promise<string>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  // The name the dialog opened with: a colleague may change the row's name meanwhile.
  const [opened] = useState(name ?? "");
  const [typed, setTyped] = useState(opened);
  const [problem, setProblem] = useState<string>();
  const field = useRef<HTMLDivElement>(null);
  // After the dialog has noted what opened it, which it does as it takes the keyboard.
  useEffect(() => {
    const frame = requestAnimationFrame(() => field.current?.querySelector("input")?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  function problemWith(wanted: string) {
    if (!wanted) return t("SetListNeedName");
    return taken.some((other) => sameName(other, wanted)) ? t("SetListTakenName") : refuse?.(wanted);
  }
  async function save(): Promise<SaveAnswer> {
    const wanted = typed.trim();
    // Left as it was: writing it would undo a colleague's change, or freeze a translated ready name.
    if (wanted && wanted === opened.trim()) return null;
    // Checked on the press only: once saved, the name is on the list and would look taken by itself.
    const found = problemWith(wanted);
    setProblem(found);
    if (found) return false;
    return onSave(wanted);
  }
  return (
    <SettingsDialog title={title} name={name} note={note} ok={ok} onSave={save} onClose={onClose}>
      <div ref={field} className="sm:col-span-full">
        <TextField label={label} value={typed} onChange={setTyped} error={problem} />
      </div>
    </SettingsDialog>
  );
}

/** Stands for "before all the others" among the ids a row can go after. */
const FIRST = "first";

/** Asks where a row goes among `rows`, by name: the same with a keyboard and on a phone. */
export function MoveDialog<Id extends string>({ rows, id, note, onMove, onClose }: Readonly<{
  /** The rows it can move among, in their order now, as the page shows them. */
  rows: readonly { id: Id; name: string }[];
  id: Id;
  note?: ReactNode;
  /** Saves the new order of these rows. */
  onMove: (ordered: Id[]) => Promise<unknown>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const [choice, setChoice] = useState("");
  const [tried, setTried] = useState(false);
  const at = rows.findIndex((row) => row.id === id);
  // Kept for when a colleague deletes the row meanwhile: the server then says so here.
  const [opened] = useState(rows[at]?.name ?? "");
  const name = rows[at]?.name ?? opened;
  // Where it already is, is not a choice.
  const before = rows[at - 1]?.id;
  const places = rows.filter((row) => row.id !== id && row.id !== before);
  const after = places.find((row) => row.id === choice);
  // Also when the row is gone (-1), so that the choice still reaches the server.
  const canBeFirst = at !== 0;
  const first = choice === FIRST && canBeFirst;
  async function save(): Promise<SaveAnswer> {
    setTried(true);
    if (!first && !after) return false;
    const ordered = movedAfter(rows.map((row) => row.id), id, after?.id ?? null);
    await onMove(ordered);
    return interpolate(t("SetListMoved"), { name: inText(name), place: ordered.indexOf(id) + 1, all: ordered.length });
  }
  return (
    <SettingsDialog title={t("SetListMove")} name={name} note={note} ok={t("SetListMoveOk")} onSave={save} onClose={onClose}>
      <SelectField
        wide
        label={t("SetListMoveWhere")}
        value={first || after ? choice : ""}
        onChange={setChoice}
        options={[
          ["", t("SetListMoveChoose")],
          ...(canBeFirst ? [[FIRST, t("SetListMoveFirst")] as const] : []),
          ...places.map((row) => [row.id, interpolate(t("SetListMoveAfter"), { name: inText(row.name) })] as const),
        ]}
        error={tried && !first && !after ? t("SetListMoveNeed") : undefined}
      />
    </SettingsDialog>
  );
}
