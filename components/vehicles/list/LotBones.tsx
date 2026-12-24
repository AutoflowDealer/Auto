"use client";
import { PageFrame } from "@/components/page-kit/PageFrame";
import { skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { StatusBones } from "./LotStatus";

/** Rows that are still on their way. */
export function RowBones() {
  return (
    <div aria-hidden>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-center gap-5 border-b py-4">
          <div className={cn(skeletonBar, "h-10 w-16 rounded-lg")} />
          <div className="flex-1 space-y-2">
            <div className={cn(skeletonBar, "h-5 w-1/2")} />
            <div className={cn(skeletonBar, "h-4 w-1/3")} />
          </div>
          <div className={cn(skeletonBar, "h-5 w-24")} />
        </div>
      ))}
    </div>
  );
}

/** The list's shape while the page itself loads. */
export function LotBones() {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-7">
      <div aria-hidden className="space-y-2">
        <div className={cn(skeletonBar, "h-8 w-44")} />
        <div className={cn(skeletonBar, "h-5 w-64 max-w-full")} />
      </div>
      <StatusBones label={t("LotLoading")} />
      <RowBones />
    </PageFrame>
  );
}
