"use client";
import { useEffect, useId, useState, type ComponentProps, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { WallTime } from "./taskDays";

/** How a control looks, for a control that <Field> below holds in another file. */
export const control =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-(--show-page) px-3.5 py-2 font-medium placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--show-accent-text) aria-invalid:border-(--show-accent-text) dark:[color-scheme:dark]";

type FieldProps = Readonly<{
  label: string;
  /** Nothing breaks without it, and its label says so. */
  optional?: boolean;
  error?: string;
  /** A quiet line under it. */
  hint?: string;
  wide?: boolean;
}>;
const describedBy = (id: string, hint?: string, error?: string) =>
  [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
type Wired = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };

export function Field({ label, optional, error, hint, wide, children }: FieldProps & { children: (wired: Wired) => ReactNode }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-full")}>
      <label htmlFor={id} className="mb-1.5 block font-bold">
        {label}
        {optional && <span className="font-medium text-muted-foreground"> {t("WorkOptional")}</span>}
      </label>
      {children({ id, "aria-describedby": describedBy(id, hint, error), ...(error ? { "aria-invalid": true } : {}) })}
      {hint && <p id={`${id}-hint`} className="mt-1 text-[0.9375rem] text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextField({ value, onChange, placeholder, inputMode, ...field }: FieldProps & Readonly<{
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputMode?: "decimal" | "numeric" | "email";
}>) {
  return (
    <Field {...field}>
      {(wired) => (
        <input
          {...wired}
          type="text"
          inputMode={inputMode}
          dir="auto"
          required={!field.optional}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          className={control}
        />
      )}
    </Field>
  );
}

export function NoteField({ value, onChange, ...field }: FieldProps & Readonly<{
  value: string;
  onChange: (value: string) => void;
}>) {
  return (
    <Field {...field} wide>
      {(wired) => (
        <textarea
          {...wired}
          dir="auto"
          rows={3}
          required={!field.optional}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(control, "field-sizing-content min-h-24")}
        />
      )}
    </Field>
  );
}

export function SelectField({ value, onChange, options, ...field }: FieldProps & Readonly<{
  value: string;
  onChange: (value: string) => void;
  options: readonly (readonly [value: string, label: string])[];
}>) {
  return (
    <Field {...field}>
      {(wired) => (
        <NativeSelect {...wired} required={!field.optional} value={value} onChange={onChange} options={options} className={control} />
      )}
    </Field>
  );
}

/** The browser's own list, with an arrow that keeps its distance from the edge in both directions. */
export function NativeSelect({ options, onChange, className, ...select }: Readonly<{
  options: readonly (readonly [value: string, label: string])[];
  onChange: (value: string) => void;
}> &
  Omit<ComponentProps<"select">, "onChange" | "children">) {
  return (
    <span className="relative block min-w-0">
      <select {...select} onChange={(event) => onChange(event.target.value)} className={cn(className, "appearance-none pe-10")}>
        {options.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute end-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}

/** One of a few short answers, all in view. */
export function ChoiceField<T extends string>({ label, value, onChange, options, wide, error, hint }: Readonly<{
  label: string;
  /** Null while nothing is chosen: an answer that matters is not chosen for anyone. */
  value: T | null;
  onChange: (value: T) => void;
  options: readonly (readonly [value: T, label: string])[];
  wide?: boolean;
  error?: string;
  hint?: string;
}>) {
  const name = useId();
  return (
    <fieldset aria-describedby={describedBy(name, hint, error)}
      // A plain group cannot be called invalid; a group of radio buttons can.
      {...(error ? { role: "radiogroup", "aria-invalid": true, tabIndex: -1 } : {})}
      className={cn("min-w-0 outline-none", wide && "sm:col-span-full")}
    >
      <legend className="mb-1.5 font-bold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([id, text]) => (
          <label
            key={id}
            // Never narrower than its longest word: the next answer moves to a new line instead.
            className="flex min-h-11 min-w-min flex-[1_1_5rem] cursor-pointer [overflow-wrap:break-word] items-center justify-center rounded-xl border border-input px-3 py-2 text-center font-semibold transition-colors hover:border-foreground has-checked:border-foreground has-checked:bg-foreground has-checked:text-(--show-page) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--show-accent-text)"
          >
            <input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} className="sr-only" />
            {text}
          </label>
        ))}
      </div>
      {hint && <p id={`${name}-hint`} className="mt-1 text-[0.9375rem] text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${name}-error`} role="alert" className="mt-1.5 text-[0.9375rem] font-bold text-(--show-accent-text)">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** The day and the time on the dealership's clock. A task always has both. */
export function WhenFields({ value, onChange, error }: Readonly<{
  value: WallTime;
  onChange: (value: WallTime) => void;
  error?: string;
}>) {
  const { t } = useLanguage();
  return (
    <>
      <Field label={t("WorkWhichDay")} error={error}>
        {(wired) => (
          <input
            {...wired}
            type="date"
            required
            value={value.date}
            onChange={(event) => onChange({ ...value, date: event.target.value })}
            className={control}
          />
        )}
      </Field>
      <Field label={t("WorkWhatTime")}>
        {(wired) => (
          <input
            {...wired}
            type="time"
            required
            value={value.time}
            onChange={(event) => onChange({ ...value, time: event.target.value })}
            className={control}
          />
        )}
      </Field>
    </>
  );
}

export type Match = { id: string; name: string; detail?: string };
/** Shown at once. The rest are found by typing more, never by scrolling a list inside the dialog. */
const SHOWN_MATCHES = 5;
const TYPING_PAUSE_MS = 250;

/** Finds one record by name: what is typed is looked up by the server, and the choice stays in view. */
export function FindField({ label, required, error, wide, placeholder, chosen, onChoose, asked, onAsk, found }: Readonly<{
  label: string;
  required?: boolean;
  error?: string;
  wide?: boolean;
  placeholder: string;
  chosen: Match | null;
  onChoose: (match: Match | null) => void;
  /** The words being looked up, and what the server found for them: undefined while it is looking. */
  asked: string;
  onAsk: (words: string) => void;
  found: readonly Match[] | undefined;
}>) {
  const { t } = useLanguage();
  const [typed, setTyped] = useState("");
  const wanted = chosen ? "" : typed.trim();
  useEffect(() => {
    const timer = setTimeout(() => onAsk(wanted), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [wanted, onAsk]);
  const matches = asked === wanted ? found : undefined;

  if (chosen)
    return (
      <div className={cn("min-w-0", wide && "sm:col-span-full")}>
        <p className="mb-1.5 font-bold">{label}</p>
        <div className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-(--show-panel) ps-3.5">
          <bdi className="min-w-0">{chosen.name}</bdi>
          <button
            type="button"
            aria-label={interpolate(t("WorkRemoveChoice"), { name: chosen.name })}
            onClick={() => {
              setTyped("");
              onChoose(null);
            }}
            className="grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
          >
            <X aria-hidden className="size-[18px]" />
          </button>
        </div>
      </div>
    );
  return (
    <Field label={label} optional={!required} error={error} wide={wide}>
      {(wired) => (
        <>
          <input
            {...wired}
            type="search"
            // "auto" reads an empty field as left to right and puts the Arabic hint on the wrong side.
            dir={typed ? "auto" : undefined}
            autoComplete="off"
            value={typed}
            placeholder={placeholder}
            onChange={(event) => setTyped(event.target.value)}
            // Enter would send the whole form while a name is being looked for.
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            className={control}
          />
          {wanted && (
            <div className="mt-1.5">
              <p role="status" className="text-[0.9375rem] text-muted-foreground">
                {!matches && t("WorkLooking")}
                {matches?.length === 0 && t("WorkNoMatch")}
              </p>
              <ul className="grid gap-1">
                {matches?.slice(0, SHOWN_MATCHES).map((match) => (
                  <li key={match.id}>
                    <button
                      type="button"
                      data-match={match.id}
                      onClick={() => onChoose(match)}
                      className="min-h-11 w-full rounded-xl bg-(--show-panel) px-3.5 py-1.5 text-start leading-snug hover:bg-accent focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
                    >
                      <b className="block"><bdi>{match.name}</bdi></b>
                      {match.detail && <span className="block text-sm text-muted-foreground"><bdi>{match.detail}</bdi></span>}
                    </button>
                  </li>
                ))}
              </ul>
              {matches && matches.length > SHOWN_MATCHES && (
                <p className="mt-1 text-sm text-muted-foreground">{t("WorkMoreMatches")}</p>
              )}
            </div>
          )}
        </>
      )}
    </Field>
  );
}
