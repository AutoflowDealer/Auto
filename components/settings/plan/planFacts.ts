import type { FunctionReturnType } from "convex/server";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import type { api } from "@/convex/_generated/api";
import { interpolate } from "@/lib/i18n/interpolate";

export type Plan = FunctionReturnType<typeof api.subscriptions.getPlans>[number];
export type PlanId = Plan["id"];
export type Usage = FunctionReturnType<typeof api.subscriptions.getUsageStats>;
export type Subscription = FunctionReturnType<typeof api.subscriptions.getMySubscription>;

export const PLAN_EMAIL = "subscriptions@autoflowdealer.com";

/** How the server says "no limit". */
const NO_LIMIT = -1;
export const isUnlimited = (max: number) => max === NO_LIMIT;

/** From this share of a limit on, the page says how little room is left. */
const NEAR = 0.9;

export type Room = "free" | "near" | "full" | "over";

/** Where a count stands against its limit. */
export function roomOf(used: number, max: number): Room {
  if (isUnlimited(max)) return "free";
  if (used > max) return "over";
  if (used === max) return "full";
  return used / max >= NEAR ? "near" : "free";
}

export const planName = (t: Wording["t"], id: PlanId) => t(`BillPlan_${id}`);
export const carsInWords = (wording: Wording, count: number) => counted(wording, "BillCars", count);
export const peopleInWords = (wording: Wording, count: number) => counted(wording, "BillPeople", count);

/** "50 cars and 5 people", or null when neither has a limit. */
export function planRoom(wording: Wording, plan: Pick<Plan, "maxVehicles" | "maxUsers">): string | null {
  if (isUnlimited(plan.maxVehicles) && isUnlimited(plan.maxUsers)) return null;
  const { t } = wording;
  return interpolate(t("BillRoom"), {
    cars: isUnlimited(plan.maxVehicles) ? t("BillNoLimit") : carsInWords(wording, plan.maxVehicles),
    people: isUnlimited(plan.maxUsers) ? t("BillNoLimit") : peopleInWords(wording, plan.maxUsers),
  });
}

/** The plans above `id`. The server lists them from the smallest to the largest. */
export function biggerPlans(plans: readonly Plan[], id: PlanId): Plan[] {
  return plans.slice(plans.findIndex((plan) => plan.id === id) + 1);
}

type Said = { sentence: string; values: Record<string, string> };

/** What matters most now, in one or two sentences with [coloured] words. */
export function planSentence(wording: Wording, subscription: Subscription, usage: Usage): Said {
  const { t } = wording;
  const plan = planName(t, subscription.plan);
  if (isStopped(subscription)) return { sentence: t(`BillStopped_${subscription.status}`), values: { plan } };

  const cars = roomOf(usage.vehicleCount, usage.maxVehicles);
  const people = roomOf(usage.memberCount, usage.maxUsers);
  const tight = [
    cars !== "free" && t({ near: "BillCarsNear", full: "BillCarsFull", over: "BillCarsOver" }[cars]),
    people !== "free" && t({ near: "BillPeopleNear", full: "BillPeopleFull", over: "BillPeopleOver" }[people]),
  ].filter(Boolean);
  if (tight.length > 0)
    return {
      sentence: tight.join(" "),
      values: {
        cars: carsInWords(wording, Math.abs(usage.maxVehicles - usage.vehicleCount)),
        people: peopleInWords(wording, Math.abs(usage.maxUsers - usage.memberCount)),
      },
    };
  const open = isUnlimited(usage.maxVehicles) && isUnlimited(usage.maxUsers);
  return { sentence: t(open ? "BillFineNoLimit" : "BillFine"), values: { plan } };
}

/**
 * A paid plan that is late, cancelled or ended. The server then gives the dealer the limits and the
 * features of the Free plan (`getOrgPlan`), and still names the plan they had.
 */
export function isStopped(subscription: Subscription): boolean {
  return subscription.status !== "active" && subscription.plan !== "free";
}
