"use client";
import { PageFrame } from "@/components/page-kit/PageFrame";
import { panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/** The shape of both lead pages while they load: a title, what is needed, then rows. */
export function LeadBones() {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-7">
      <p role="status" className="sr-only">
        {t("ProspectLoading")}
      </p>
      <div aria-hidden className="space-y-2">
        <div className={cn(skeletonBar, "h-8 w-44")} />
        <div className={cn(skeletonBar, "h-5 w-64 max-w-full")} />
      </div>
      <div aria-hidden className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <div className={cn(skeletonBar, "h-5 w-1/3")} />
        <div className={cn(skeletonBar, "h-9 w-4/5")} />
        <div className={cn(skeletonBar, "h-11 w-40")} />
      </div>
      <div aria-hidden>
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-center gap-6 border-t py-4">
            <div className="flex-1 space-y-2">
              <div className={cn(skeletonBar, "h-5 w-1/2")} />
              <div className={cn(skeletonBar, "h-4 w-1/3")} />
            </div>
            <div className={cn(skeletonBar, "h-5 w-24")} />
          </div>
        ))}
      </div>
    </PageFrame>
  );
}
