"use client";
import { mainButton } from "@/components/page-kit/styles";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatLocalized } from "@/lib/dateLocale";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import {
  biggerPlans, isStopped, isUnlimited, PLAN_EMAIL, planName, planSentence, roomOf, type Plan, type Subscription, type Usage,
} from "./planFacts";

/** The plan the dealer has, and how much of it is used. */
export function PlanNow({ subscription, usage, plans, onAsk }: Readonly<{
  subscription: Subscription;
  usage: Usage;
  plans: readonly Plan[];
  /** Asks for one of these plans. */
  onAsk: (choices: Plan[]) => void;
}>) {
  const { t, locale } = useLanguage();
  const { sentence, values } = planSentence({ t, locale }, subscription, usage);
  const stopped = isStopped(subscription);
  const cars = roomOf(usage.vehicleCount, usage.maxVehicles);
  const people = roomOf(usage.memberCount, usage.maxUsers);
  const bigger = biggerPlans(plans, subscription.plan);
  const { currentPeriodEnd } = subscription;
  return (
    <StatusPanel id="plan-now" sentence={sentence} values={values}>
      {stopped && <p className="-mt-1 mb-5 max-w-[38rem] text-pretty">{t("BillStoppedNote")}</p>}
      {/* A free plan has no end, even where an old date was left on it. */}
      {!stopped && subscription.plan !== "free" && currentPeriodEnd !== null && (
        <p className="-mt-1 mb-5 max-w-[38rem] text-pretty">
          {interpolate(t("BillRunsUntil"), {
            plan: planName(t, subscription.plan),
            date: formatLocalized(currentPeriodEnd, "d MMM yyyy", locale),
          })}
        </p>
      )}
      {stopped && (
        <a href={`mailto:${PLAN_EMAIL}`} className={cn(mainButton, "mb-2")}>
          {t("BillWrite")}
        </a>
      )}
      {!stopped && bigger.length > 0 && (cars !== "free" || people !== "free") && (
        <button type="button" onClick={() => onAsk(bigger)} className={cn(mainButton, "mb-2")}>
          {t("BillAskBigger")}
        </button>
      )}
      <ul className="divide-y">
        <Lane used={usage.vehicleCount} max={usage.maxVehicles} label={t("BillCarsLabel")} refused={t("BillCarsRefused")} />
        <Lane used={usage.memberCount} max={usage.maxUsers} label={t("BillPeopleLabel")} refused={t("BillPeopleRefused")} />
      </ul>
    </StatusPanel>
  );
}

/** One count against its limit. The bar only repeats the figure beside it. */
function Lane({ used, max, label, refused }: Readonly<{
  used: number;
  max: number;
  label: string;
  /** What the server refuses once nothing is left. */
  refused: string;
}>) {
  const { t } = useLanguage();
  const room = roomOf(used, max);
  return (
    <li className="grid items-center gap-x-6 gap-y-2 py-4 last:pb-0 @min-[640px]:grid-cols-[11.5rem_minmax(0,1fr)]">
      <p className="flex flex-wrap items-baseline gap-x-2 @min-[640px]:block">
        <span className="text-xl font-extrabold @min-[640px]:block">
          {isUnlimited(max) ? used : interpolate(t("BillUsed"), { used, max })}
        </span>{" "}
        <span className="text-[0.9375rem] text-muted-foreground">{label}</span>
      </p>
      {isUnlimited(max) ? (
        <p>{t("BillNoLimit")}</p>
      ) : (
        <div className="min-w-0">
          <div aria-hidden className="flex h-3.5 gap-1">
            {used > 0 && (
              <span
                className={cn("min-w-1.5 rounded", room === "free" ? "bg-foreground" : "bg-(--show-accent)")}
                style={{ flex: used }}
              />
            )}
            {used < max && <span className="rounded bg-(--show-idle)" style={{ flex: max - used }} />}
          </div>
          {(room === "full" || room === "over") && <p className="mt-2 text-[0.9375rem]">{refused}</p>}
        </div>
      )}
    </li>
  );
}
