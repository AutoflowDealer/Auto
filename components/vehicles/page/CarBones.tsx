"use client";
import type { ReactNode } from "react";
import { PageFrame } from "@/components/page-kit/PageFrame";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { RowBones } from "@/components/vehicles/list/LotBones";
import { StatusBones } from "@/components/vehicles/list/LotStatus";
import { cn } from "@/lib/utils";
import type { PartRead } from "./useCarReads";

/** The page's shape while the car is on its way. */
export function CarBones() {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-7">
      <div aria-hidden className="space-y-2">
        <div className={cn(skeletonBar, "h-5 w-20")} />
        <div className={cn(skeletonBar, "h-8 w-64 max-w-full")} />
      </div>
      <StatusBones label={t("CarLoading")} />
      <RowBones />
    </PageFrame>
  );
}

/** One part of the page: its outline until the answer is in, a way to ask again when it failed. */
export function Part<T>({ read, children }: Readonly<{ read: PartRead<T>; children: (data: T) => ReactNode }>) {
  const { t } = useLanguage();
  if (read.state === "refused") return null;
  if (read.state === "ready") return children(read.data);
  if (read.state === "failed") return <PartFailed onRetry={read.retry} />;
  return (
    <div role="status">
      <span className="sr-only">{t("CarChecking")}</span>
      <div aria-hidden className={cn(skeletonBar, "h-5 w-1/2")} />
    </div>
  );
}

function PartFailed({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="font-bold text-(--show-amber-text)">{t("CarPartFailed")}</p>
      <button type="button" onClick={onRetry} className={cn(outlineButton, "px-4")}>
        {t("WorkRetry")}
      </button>
    </div>
  );
}
