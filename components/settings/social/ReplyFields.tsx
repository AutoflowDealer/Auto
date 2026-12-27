"use client";
import { useId, useState, type ReactNode } from "react";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { LANGUAGES, REPLY_WORDS, wordsNotFilled, type ReplyLanguage, type ReplyText } from "./socialFacts";
import type { Draft } from "./useDraft";
import type { Example } from "./useExamples";
import type { SmartGroup } from "./useReplies";

/** A word in braces stands apart from the direction of the sentence it is in. */
const inBraces = (word: string) => `\u2066${word}\u2069`;

/** Somebody else changed this field meanwhile: what it says now, and which of the two stays. */
export function ClashNote<F extends string>({ draft, field, says }: Readonly<{
  draft: Draft<F>;
  field: F;
  /** What is stored now, as the page shows it. */
  says: string;
}>) {
  const { t } = useLanguage();
  if (!draft.isClash(field)) return null;
  return (
    <div role="alert" className="mt-2 rounded-[14px] bg-(--show-panel) px-4 py-3">
      <p className="font-bold text-(--show-accent-text)">{t("SetSocChanged")}</p>
      <p dir="auto" className="whitespace-pre-wrap">
        {says || t("SetSocChangedEmpty")}
      </p>
      <div className="mt-2 flex flex-wrap gap-2.5">
        <button type="button" onClick={() => draft.keep(field)} className={outlineButton}>
          {t("SetSocKeepMine")}
        </button>
        <button type="button" onClick={() => draft.forget([field])} className={outlineButton}>
          {t("SetSocTakeTheirs")}
        </button>
      </div>
    </div>
  );
}

/** Choices that are saved with a button. While the group is being saved they cannot be changed, and look it. */
export function Choices({ locked, children }: Readonly<{ locked: boolean; children: ReactNode }>) {
  return (
    // Only for its `disabled`, which reaches every field inside: it is not a group of its own to a screen reader.
    <fieldset role="presentation" disabled={locked} className="min-w-0 space-y-4 disabled:opacity-70">
      {children}
    </fieldset>
  );
}

/** A text a customer will read, written in its own direction. */
export function TextArea({ label, dir, value, locked, invalid, onChange, describedBy }: Readonly<{
  label: string;
  dir: "rtl" | "ltr" | "auto";
  value: string;
  locked: boolean;
  invalid?: boolean;
  onChange: (text: string) => void;
  /** The ids of what is said about it, under it. */
  describedBy?: string;
}>) {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="mb-1.5 block font-bold">
        {label}
      </label>
      <textarea
        id={id}
        dir={dir}
        rows={2}
        value={value}
        // Not `disabled`, which would take the keyboard away from someone about to go on writing.
        readOnly={locked}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
        className="field-sizing-content min-h-20 w-full min-w-0 resize-none rounded-xl border border-input bg-(--show-page) px-3.5 py-2 font-medium read-only:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--show-accent-text) aria-invalid:border-(--show-accent-text) dark:[color-scheme:dark]"
      />
    </>
  );
}

function InOneLanguage({ reply, language, draft, example }: Readonly<{
  reply: ReplyText;
  language: ReplyLanguage;
  draft: SmartGroup["draft"];
  example: Example;
}>) {
  const { t } = useLanguage();
  const id = useId();
  const field = `${language}.${reply}` as const;
  const text = draft.value(field);
  const left = wordsNotFilled(reply, text);
  const reads = example(reply, language);
  const readsHead = text.trim() ? "SetSocReads" : "SetSocReadsBuiltIn";
  return (
    <div className="min-w-0">
      <TextArea
        label={t(language === "ar" ? "SetSocArabic" : "SetSocEnglish")}
        dir={language === "ar" ? "rtl" : "ltr"}
        value={text}
        locked={draft.locked}
        onChange={(next) => draft.set(field, next)}
        describedBy={`${id}-left ${id}-reads`}
      />
      <p id={`${id}-left`} className="font-bold text-(--show-accent-text) empty:hidden">
        {left.length > 0 && interpolate(t("SetSocNotFilled"), { words: left.map(inBraces).join(" ") })}
      </p>
      {reads && (
        <div id={`${id}-reads`} className="mt-2 text-[0.9375rem]">
          <p className="text-muted-foreground">{t(reads.noAddress ? "SetSocReadsNoAddress" : readsHead)}</p>
          <p dir={language === "ar" ? "rtl" : "ltr"} className="whitespace-pre-wrap rounded-[14px] bg-(--show-panel) px-3.5 py-2">
            {reads.text}
          </p>
        </div>
      )}
      <ClashNote draft={draft} field={field} says={draft.stored[field]} />
    </div>
  );
}

/** One thing a customer asks, and the answer in both languages. */
export function Question({ reply, draft, example }: Readonly<{ reply: ReplyText; draft: SmartGroup["draft"]; example: Example }>) {
  const { t } = useLanguage();
  const words = REPLY_WORDS[reply].map((word) => `${inBraces(`{${word}}`)} ${t(`SetSocWord_${word}`)}`);
  return (
    <fieldset className="min-w-0 border-t pt-4 first:border-t-0 first:pt-0">
      <legend className="float-start mb-1 w-full text-[1.0625rem] font-extrabold">{t(`SetSocAsk_${reply}`)}</legend>
      <p className="clear-both mb-3 text-[0.9375rem] text-muted-foreground">
        {words.length > 0 ? interpolate(t("SetSocFills"), { words: words.join(" · ") }) : t("SetSocFillsNone")}
      </p>
      <div className="grid gap-4 @min-[640px]:grid-cols-2">
        {LANGUAGES.map((language) => (
          <InOneLanguage key={language} reply={reply} language={language} draft={draft} example={example} />
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The save button of one row, and why it did not save. Something changed elsewhere stops it until
 * someone chose. The server is asked only when something is different.
 */
export function SaveRow<F extends string>({ name, draft, fields, problem, onSave }: Readonly<{
  /** The row's own name, for a list of buttons read out of its place. */
  name: string;
  draft: Draft<F>;
  /** What this row can change. */
  fields: readonly F[];
  /** Why it cannot be saved, after a press that found it. */
  problem?: ReactNode;
  onSave: () => void;
}>) {
  const { t } = useLanguage();
  /** The last press asked the server for nothing. */
  const [stopped, setStopped] = useState(false);
  const changed = draft.changed(fields).length > 0;
  const clash = fields.some(draft.isClash);
  function press() {
    if (draft.locked) return;
    const goes = changed && !clash;
    setStopped(!goes);
    if (goes) onSave();
  }
  const why = clash ? stopped && t("SetSocChangedBlock") : problem;
  return (
    <div className="space-y-2.5">
      {why && (
        <p role="alert" className="font-bold text-(--show-accent-text)">
          {why}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          aria-label={interpolate(t("SetSocSaveNamed"), { name })}
          aria-disabled={draft.locked || undefined}
          onClick={press}
          className={cn(changed ? mainButton : outlineButton, "aria-disabled:opacity-70")}
        >
          {draft.locked && changed ? t("WorkSaving") : t("SetSocSave")}
        </button>
        <p role="status" className="text-muted-foreground">
          {changed ? t("SetSocUnsaved") : stopped && t("SetSocNothingToSave")}
        </p>
      </div>
    </div>
  );
}
