/** Parts that the journal's page and the manual entries' page share. */
import { useId, type ReactNode } from "react";
import Link from "next/link";
import { dayAndMonth, type Wording } from "@/components/dashboard/showroom/wording";
import { outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { accountingHref } from "../accountingParts";

/** A quiet button or link beside the outlined one. */
export const quietAction =
  "inline-flex min-h-11 items-center rounded-lg px-1 font-semibold underline decoration-(--show-pill-hover)/40 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-(--show-accent-text)";

/** An outlined button that stays pressed. */
export const pressable = cn(
  outlineButton,
  "px-4 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)",
);

export const field =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-(--show-page) px-3.5 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--show-accent-text) aria-invalid:border-(--show-accent-text) dark:[color-scheme:dark]";

/** Amounts and days in Latin digits in both languages. */
export const figures = (locale: Wording["locale"]) => (locale === "ar" ? "ar-u-nu-latn" : "en-US");

/** "22 December 2026", set apart from the direction of the sentence it stands in. The books keep their days in UTC. */
export const wholeDay = (locale: Wording["locale"], at: number) =>
  `\u2068${dayAndMonth(locale, at, "UTC")} ${new Date(at).getUTCFullYear()}\u2069`;

export function BackToAccounting({ orgId, said: { t, locale } }: Readonly<{ orgId: string; said: Wording }>) {
  return (
    <Link
      prefetch={false}
      href={accountingHref(orgId)}
      className="-my-2 inline-flex min-h-11 items-center gap-2 rounded-lg font-bold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
    >
      <span aria-hidden>{locale === "ar" ? "→" : "←"}</span>
      {t("BooksBack")}
    </Link>
  );
}

/** A fact and its answer, for the inside of a row or a card. */
export function Fact({ name, children, testId, className }: Readonly<{
  name: string;
  children: ReactNode;
  testId?: string;
  className?: string;
}>) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-[0.9375rem] text-muted-foreground">{name}</dt>
      <dd className="font-semibold" data-testid={testId}>{children}</dd>
    </div>
  );
}

/** What stopped a window from sending, or what the server said. It stays until the next try. */
export function Refusal({ children }: Readonly<{ children: string | null | undefined }>) {
  if (!children) return null;
  return <p role="alert" className="font-bold text-(--show-accent-text)">{children}</p>;
}

/** A name, its field, what helps to fill it, and what is wrong with it. The field is described by both. */
export function Labelled({ label, hint, error, className, children }: Readonly<{
  label: string;
  hint?: string;
  error?: string | null;
  className?: string;
  children: (field: { id: string; "aria-invalid": true | undefined; "aria-describedby": string | undefined }) => ReactNode;
}>) {
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 block font-bold">{label}</label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined,
      })}
      {hint && <p id={`${id}-hint`} className="mt-1 text-[0.9375rem] text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">{error}</p>
      )}
    </div>
  );
}
