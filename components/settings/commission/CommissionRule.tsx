"use client";
import { useState } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { Info } from "lucide-react";
import { PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { effectiveCommissionMode } from "@/lib/commissionRule";
import { cn } from "@/lib/utils";
import { MethodDialog } from "./MethodDialog";
import { PeopleRates } from "./PeopleRates";
import { RuleExample } from "./RuleExample";
import { StepsList } from "./StepsList";

/** How a salesperson's commission comes about: by one rule, by each person's rate, or by hand. */
export function CommissionRule({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const settings = useOrgSettings();
  const upsert = useMutation(api.orgSettings.upsert);
  const [isChanging, setIsChanging] = useState(false);
  // Undefined while loading: no method is shown then. A dealership with no settings yet works by hand.
  const method = settings === undefined ? undefined : effectiveCommissionMode(settings);
  const steps = settings?.commissionTiers ?? [];
  const currency = settings?.currency ?? "JOD";
  return (
    <>
      <PageHead
        title={t("SetComTitle")}
        note={t("SetComNote")}
        action={
          method && (
            <button type="button" onClick={() => setIsChanging(true)} className={outlineButton}>
              {t("SetComChange")}
            </button>
          )
        }
      />
      {!method && <RuleBones />}
      {method === "AUTO_TIERS" && <RuleExample steps={steps} currency={currency} />}
      {method === "AUTO_MEMBER" && <PeopleRates orgId={orgId} currency={currency} />}
      {method === "MANUAL" && (
        <StatusPanel id="commission-by-hand" sentence={t("SetComManualHero")}>
          <p className="text-muted-foreground">{t("SetComManualNote")}</p>
          <Link href={`/${orgId}/commissions`} className={cn(outlineButton, "mt-4 w-fit")}>
            {t("SetComOpenCommissions")}
          </Link>
        </StatusPanel>
      )}
      {/* In every method: once the steps run without one, a completed sale whose car has a recorded cost keeps 0. */}
      {method && (
        <StepsList
          steps={steps}
          isUsed={method === "AUTO_TIERS"}
          currency={currency}
          onSend={(commissionTiers) => upsert({ orgId, commissionTiers })}
        />
      )}
      {/* SCRUM-390 (OR-17): what the profit is on a financed deal. It stays in view whatever the method. */}
      <Alert className="rounded-[18px] text-base">
        <Info className="size-4" />
        <AlertTitle className="font-bold leading-snug">{t("CommissionMarginNoticeTitle")}</AlertTitle>
        <AlertDescription className="text-[0.9375rem] text-muted-foreground">{t("CommissionMarginNoticeDesc")}</AlertDescription>
      </Alert>
      {method && isChanging && (
        <MethodDialog orgId={orgId} method={method} steps={steps} currency={currency} onClose={() => setIsChanging(false)} />
      )}
    </>
  );
}

function RuleBones() {
  const { t } = useLanguage();
  return (
    <div>
      <p role="status" className="sr-only">
        {t("SetComLoading")}
      </p>
      <div aria-hidden className={cn(panel, "space-y-5 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <div className={cn(skeletonBar, "h-8 w-4/5")} />
        <div className={cn(skeletonBar, "h-4 w-full")} />
        <div className={cn(skeletonBar, "h-11 w-2/5")} />
      </div>
    </div>
  );
}
