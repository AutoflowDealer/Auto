"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";

/** The page around its reads: a failed list keeps the title, says so and offers another try. */
export function TeamFrame({ title, failed, narrow, back, children }: Readonly<{
  title: string;
  failed: string;
  /** For the page of one person. */
  narrow?: boolean;
  back?: ReactNode;
  children: ReactNode;
}>) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  return (
    <PageFrame className={cn("pb-10", narrow && "max-w-[1040px]")}>
      {back}
      <MoneySurfaceErrorBoundary
        key={attempt}
        fallback={
          <div className="space-y-6">
            <PageHead title={title} />
            <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
              <p className="text-lg font-bold">{failed}</p>
              <button type="button" onClick={() => setAttempt(attempt + 1)} className={cn(outlineButton, "mt-4")}>
                {t("WorkRetry")}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-7 [overflow-wrap:anywhere]">{children}</div>
      </MoneySurfaceErrorBoundary>
    </PageFrame>
  );
}

export function BackToTeam({ orgId }: Readonly<{ orgId: string }>) {
  const { t, locale } = useLanguage();
  return (
    <Link
      href={`/${orgId}/team`}
      className="-my-2 inline-flex min-h-11 items-center gap-2 rounded-lg font-bold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
    >
      <span aria-hidden>{locale === "ar" ? "→" : "←"}</span>
      {t("CrewTitle")}
    </Link>
  );
}

/** A person as the first letter of the name. The name itself is always written beside it. */
export function Face({ name, className }: Readonly<{ name: string; className?: string }>) {
  const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name.trim());
  const first = letters[Symbol.iterator]().next().value?.segment ?? "";
  return (
    <span
      aria-hidden
      className={cn("grid size-11 shrink-0 place-items-center rounded-full bg-(--show-idle) font-extrabold text-foreground", className)}
    >
      {first.toLocaleUpperCase()}
    </span>
  );
}

const MINUTE = 60_000;
/** The server keeps this time to within a few minutes, so nothing nearer is told apart. */
const JUST_NOW = 5 * MINUTE;
/** From the longest down: the first that fits is the one to say. */
const STEPS = [
  ["year", 365 * 24 * 60 * MINUTE],
  ["month", 30 * 24 * 60 * MINUTE],
  ["day", 24 * 60 * MINUTE],
  ["hour", 60 * MINUTE],
  ["minute", MINUTE],
] as const;
const clocks = {
  ar: new Intl.RelativeTimeFormat("ar-JO-u-nu-latn", { numeric: "always" }),
  en: new Intl.RelativeTimeFormat("en", { numeric: "always" }),
};

/** When the workspace was last opened or come back to, in words. Never "online": the time does not prove it. */
export function useLastUse(now: number) {
  const { t, locale } = useLanguage();
  /** `text` stands alone; `when` stands under a title that already says what it is. */
  return (at: number | undefined): { text: string; when: string; recent: boolean } => {
    if (!at) return { text: t("CrewNeverUsed"), when: t("CrewNeverUsed"), recent: false };
    const ago = Math.max(0, now - at);
    const recent = ago < JUST_NOW;
    const [unit, size] = STEPS.find(([, length]) => ago >= length) ?? STEPS[STEPS.length - 1];
    const when = recent ? t("CrewUsedNow") : clocks[locale === "ar" ? "ar" : "en"].format(-Math.floor(ago / size), unit);
    return { text: interpolate(t("CrewUsed"), { when }), when, recent };
  };
}

/** The list, or one person, before the first answer. */
export function TeamBones({ rows = 4 }: Readonly<{ rows?: number }>) {
  const { t } = useLanguage();
  return (
    <div role="status">
      <span className="sr-only">{t("Loading")}</span>
      <div className={cn(panel, "h-28 animate-pulse motion-reduce:animate-none")} />
      <div className="mt-7 border-t">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="flex min-h-[72px] items-center gap-4 border-b">
            <span className={cn(skeletonBar, "size-11")} />
            <span className={cn(skeletonBar, "h-4 w-40")} />
          </div>
        ))}
      </div>
    </div>
  );
}
