"use client";
import { useId } from "react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { isStopped, PLAN_EMAIL, planName, planRoom, type Plan, type Subscription } from "./planFacts";

/** Plan prices are in this currency whatever the dealership's own is: the server's fields are `priceJod`. */
const PRICE_CURRENCY = "JOD";

/** Every plan, the one that is on, and a way to ask for another: bigger or smaller. */
export function PlanList({ plans, subscription, showPricing, onAsk }: Readonly<{
  plans: readonly Plan[];
  subscription: Subscription;
  showPricing: boolean;
  onAsk: (choices: Plan[]) => void;
}>) {
  const { t, locale } = useLanguage();
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="flex flex-wrap items-baseline gap-x-3.5 border-b pb-2">
        <h2 id={id} className="text-[1.1875rem] font-extrabold">{t("BillPlans")}</h2>
        {showPricing && <p className="text-[0.9375rem] text-muted-foreground">{t("BillPlansNote")}</p>}
      </div>
      <ul>
        {plans.map((plan) => (
          <li
            key={plan.id}
            className={cn(
              "grid min-h-[4.75rem] items-center gap-x-4 gap-y-2 border-b px-1 py-3",
              showPricing
                ? "grid-cols-[auto_minmax(0,1fr)] @min-[600px]:grid-cols-[minmax(0,1fr)_9rem_10.5rem]"
                : "grid-cols-[minmax(0,1fr)_auto]",
            )}
          >
            <div className={cn("min-w-0", showPricing && "@max-[600px]:col-span-full")}>
              <h3 className="text-[1.0625rem] font-bold leading-normal">{planName(t, plan.id)}</h3>
              <p className="text-[0.9375rem] text-muted-foreground">{planRoom({ t, locale }, plan) ?? t("BillNoLimits")}</p>
            </div>
            <PlanState plan={plan} subscription={subscription} onAsk={onAsk} />
            {showPricing && <PlanPrice plan={plan} />}
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-[38rem] text-pretty text-muted-foreground">
        {t("BillHowItWorks")} <PlanEmail />
      </p>
      <ClosedRows className="mt-6">
        <ClosedRow title={t("BillIncludes")}>
          <div className="grid gap-x-8 gap-y-5 @min-[600px]:grid-cols-2">
            {plans.map((plan) => (
              <div key={plan.id}>
                <h3 className="font-bold">{planName(t, plan.id)}</h3>
                <ul className="mt-1 list-disc space-y-0.5 ps-5 text-[0.9375rem]">
                  {(locale === "ar" ? plan.featuresAr : plan.features).map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </ClosedRow>
      </ClosedRows>
    </section>
  );
}

function PlanState({ plan, subscription, onAsk }: Readonly<{
  plan: Plan;
  subscription: Subscription;
  onAsk: (choices: Plan[]) => void;
}>) {
  const { t } = useLanguage();
  const stopped = isStopped(subscription);
  if (plan.id === subscription.plan)
    return stopped ? (
      <Mark className="text-(--show-amber-text)">{t(`BillState_${subscription.status}`)}</Mark>
    ) : (
      <Mark className="text-[#2c664c] dark:text-[#93d3b2]">{t("BillNow")}</Mark>
    );
  const ask = (
    <button type="button" onClick={() => onAsk([plan])} className={cn(outlineButton, "justify-self-start whitespace-nowrap")}>
      {t("BillAsk")}
      <span className="sr-only">: {interpolate(t("BillPlanName"), { plan: planName(t, plan.id) })}</span>
    </button>
  );
  // While their own plan is stopped, a dealer has the limits of this one, but the recorded plan is
  // still the paid one: they can ask to be moved here for good.
  if (stopped && plan.id === subscription.planDetails.id)
    return (
      <div className="flex flex-col items-start gap-2">
        <Mark className="min-h-0 text-[#2c664c] dark:text-[#93d3b2]">{t("BillWorksNow")}</Mark>
        {ask}
      </div>
    );
  return ask;
}

function Mark({ className, children }: Readonly<{ className: string; children: string }>) {
  return (
    <p className={cn("flex min-h-11 items-center gap-2 text-[0.9375rem] font-semibold", className)}>
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-current" />
      {children}
    </p>
  );
}

/** By the month, then what a month costs when a whole year is billed at once. */
function PlanPrice({ plan }: Readonly<{ plan: Plan }>) {
  const { t, locale } = useLanguage();
  if (plan.priceJod === 0) return <p className="text-end text-lg font-extrabold @min-[600px]:text-start">{t("BillFree")}</p>;
  const [before, after] = t("BillYearly").split("{price}");
  return (
    <p className="max-w-[10.5rem] justify-self-end text-balance text-end @min-[600px]:justify-self-start @min-[600px]:text-start">
      <span className="block text-lg font-extrabold">
        <bdi>{formatMoneyDisplay(plan.priceJod, PRICE_CURRENCY, locale)}</bdi>
      </span>
      <span className="block text-sm leading-snug text-muted-foreground">
        {before}
        <bdi className="whitespace-nowrap">{formatMoneyDisplay(plan.annualPriceJod, PRICE_CURRENCY, locale)}</bdi>
        {after}
      </span>
    </p>
  );
}

export function PlanEmail() {
  return (
    <a
      href={`mailto:${PLAN_EMAIL}`}
      className="rounded font-semibold text-(--show-accent-text) underline underline-offset-4 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)"
    >
      <bdi>{PLAN_EMAIL}</bdi>
    </a>
  );
}
