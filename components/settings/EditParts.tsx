"use client";
import { useId, useState, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { outlineButton } from "@/components/page-kit/styles";
import { withValues } from "@/components/page-kit/StatusPanel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { NoteField, TextField } from "@/components/tasks/TaskFields";
import { cn } from "@/lib/utils";
import { sameValue } from "./useEdits";

export type Clash = {
  key: string;
  /** The field's name on the page. */
  field: string;
  /** What is stored now, as the page shows it. */
  now: string;
  keepMine: () => void;
  takeTheirs: () => void;
};

/** Values changed here and somewhere else at once: the owner says which one stays. */
export function ClashNotices({ clashes }: Readonly<{ clashes: readonly Clash[] }>) {
  if (clashes.length === 0) return null;
  return (
    // `data-clashes`: a save that has to wait for the choice puts the keyboard here.
    <div data-clashes tabIndex={-1} className="space-y-3 outline-none">
      {clashes.map(({ key, ...clash }) => (
        <ClashNotice key={key} {...clash} />
      ))}
    </div>
  );
}

function ClashNotice({ field, now, keepMine, takeTheirs }: Readonly<Omit<Clash, "key">>) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <div className="rounded-[18px] border border-(--show-accent-text) px-[18px] py-4 [overflow-wrap:anywhere]">
      <p id={id} role="alert" className="font-bold">
        {withValues(t("EditClash"), { field, now: now || t("EditClashNow_empty") })}
      </p>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <button type="button" aria-describedby={id} onClick={keepMine} className={outlineButton}>
          {t("EditKeepMine")}
        </button>
        <button type="button" aria-describedby={id} onClick={takeTheirs} className={outlineButton}>
          {t("EditTakeTheirs")}
        </button>
      </div>
    </div>
  );
}

/** Something the owner should know before going on. */
export function Warning({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <p className="flex items-start gap-2.5 font-bold text-(--show-amber-text)">
      <TriangleAlert aria-hidden className="mt-1 size-[18px] shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** A quiet line of help under a field or a title. */
export function Hint({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <p className={cn("text-[0.9375rem] text-muted-foreground", className)}>{children}</p>;
}

/**
 * What was typed, for as long as it means the value. The value is clean (no spaces at its ends, a
 * list without doubles), and writing it back into the field would move the text under the fingers.
 */
function useTyped<Value>(value: Value, text: string, read: (typed: string) => Value) {
  const [typed, setTyped] = useState(text);
  return [sameValue(read(typed), value) ? typed : text, setTyped] as const;
}

/** One line of text. It stays undefined while nothing was ever stored and nothing is written. */
export function EditText({ value, onChange, ...field }: Readonly<{
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  /** Nothing is stored for it. */
  unset: boolean;
  placeholder?: string;
  optional?: boolean;
  error?: string;
}>) {
  const { unset, ...rest } = field;
  const read = (typed: string) => typed.trim() || (unset ? undefined : "");
  const [shown, setTyped] = useTyped(value, value ?? "", read);
  return (
    <TextField
      {...rest}
      wide
      value={shown}
      onChange={(typed) => {
        setTyped(typed);
        onChange(read(typed));
      }}
    />
  );
}

/** New lines and commas, English and Arabic, separate. */
export const readList = (typed: string): string[] => [
  ...new Set(typed.split(/[\n,،]/).map((item) => item.trim()).filter(Boolean)),
];

/** A list of names, one on each line. */
export function EditList({ value, onChange, ...field }: Readonly<{
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  error?: string;
}>) {
  const [shown, setTyped] = useTyped(value, value.join("\n"), readList);
  return (
    <NoteField
      {...field}
      value={shown}
      onChange={(typed) => {
        setTyped(typed);
        onChange(readList(typed));
      }}
    />
  );
}
