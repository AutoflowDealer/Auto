"use client";
import { useLayoutEffect, type ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";

/** What the server says now: null once the thing is gone, undefined while there is no good read of it. */
export type Now<Row> = Row | null | undefined;

/**
 * A window reads again what it is about, and sends nothing without a good read. This is the place in the window for
 * the component that reads: when the read fails it says so and offers another try, and what was typed stays.
 */
export function ReadNow({ children }: Readonly<{ children: ReactNode }>) {
  const { t } = useLanguage();
  return <LoadBoundary failed={t("JourUnchecked")}>{children}</LoadBoundary>;
}

/**
 * Hands the answer to the window. A read that fails takes its component off the page, and the answer is taken back with
 * it, in the same commit, so that no press can come in between.
 */
export function useReport<Row>(now: Now<Row>, onRead: (now: Now<Row>) => void) {
  useLayoutEffect(() => {
    onRead(now);
    return () => onRead(undefined);
  }, [now, onRead]);
}
