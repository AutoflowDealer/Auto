"use client";
import { PageFrame } from "@/components/page-kit/PageFrame";
import { skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { RowBones } from "@/components/vehicles/list/LotBones";
import { StatusBones } from "@/components/vehicles/list/LotStatus";
import { cn } from "@/lib/utils";

/** The outline of the page while the customer is being read. */
export function CustomerBones() {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-7">
      <div aria-hidden className="space-y-2">
        <div className={cn(skeletonBar, "h-5 w-20")} />
        <div className={cn(skeletonBar, "h-8 w-64 max-w-full")} />
      </div>
      <StatusBones label={t("OneFolkLoading")} />
      <RowBones />
    </PageFrame>
  );
}
