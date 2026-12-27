import type { FunctionArgs } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMinorAsMajor, parseMajorToMinor } from "@/lib/financeFeeTemplateForm";
import { moneyDisplayScale } from "@/lib/moneyDisplay";

/** Every price in the market is in this currency, by the names of the server's own fields. */
export const MARKET_CURRENCY = "JOD";
/** The server cuts a longer note without saying so. */
const NOTE_LIMIT = 1000;

type ReplyArgs = FunctionArgs<typeof api.marketplaceResponses.respond>;
export type ReplyKind = ReplyArgs["kind"];

/** What is in the dialog now. It all stays when the kind of answer changes; only what that kind asks for is sent. */
export type ReplyDraft = Readonly<{
  kind: ReplyKind;
  carId: string;
  price: string;
  lowest: string;
  highest: string;
  days: string;
  note: string;
}>;
export type ReplyProblems = Partial<Record<Exclude<keyof ReplyDraft, "kind">, string>>;
export type ReplyWords = Pick<ReplyArgs, "vehicleId" | "offerPriceJod" | "sourcingRange" | "note">;

export const asksForCar = (kind: ReplyKind) => kind === "HAVE_MATCH" || kind === "HAVE_SIMILAR";

type Amount = { value: number; problem?: undefined } | { value?: undefined; problem: string };

/** A price as typed. Empty is never 0, and 0 is not a price, though the server would take it. */
export function readAmount(typed: string, t: Wording["t"]): Amount {
  if (!typed.trim()) return { problem: t("SoukNeedAmount") };
  const scale = moneyDisplayScale(MARKET_CURRENCY);
  const parsed = parseMajorToMinor(typed, scale);
  if (!parsed.ok) {
    if (parsed.problem === "TOO_PRECISE") return { problem: t("SoukTooPrecise") };
    return { problem: t(parsed.problem === "TOO_LARGE" ? "SoukTooLarge" : "SoukBadAmount") };
  }
  const { minor } = parsed;
  if (minor <= 0) return { problem: t("SoukBadAmount") };
  const value = minor / 10 ** scale;
  // The server takes a number, and a very large one cannot hold the fils: the buyer would read another price.
  // Both the transport decimal and the fixed display must round-trip to the entered fils.
  if (String(value) !== formatMinorAsMajor(minor, scale) || Number(value.toFixed(scale).replace(".", "")) !== minor) {
    return { problem: t("SoukTooLarge") };
  }
  return { value };
}

function readDays(typed: string): number | null {
  if (!/^[0-9٠-٩۰-۹]+$/.test(typed.trim())) return null;
  const days = parseMajorToMinor(typed, 0);
  return days.ok && days.minor > 0 ? days.minor : null;
}

/** A car on offer, as the live list has it at the moment of sending. */
type Cars = Readonly<{
  /** Null when the list is not there to check against. */
  ids: readonly Id<"vehicles">[] | null;
  /** This person may attach one at all. */
  seen: boolean;
}>;

function readCar(draft: ReplyDraft, cars: Cars, t: Wording["t"], problems: ReplyProblems) {
  const selected = cars.ids?.find(id => id === draft.carId);
  if (selected) return selected;
  if (!draft.carId && draft.kind !== "HAVE_MATCH") return undefined;
  // An unread list cannot tell us whether a previously selected car is gone.
  if (!cars.ids) problems.carId = t("SoukCarsUnread");
  else problems.carId = t(draft.carId ? "SoukCarGone" : "SoukNeedCar");
  return undefined;
}

function readRange(draft: ReplyDraft, t: Wording["t"], problems: ReplyProblems) {
  const lowest = readAmount(draft.lowest, t);
  const highest = readAmount(draft.highest, t);
  const days = readDays(draft.days);
  if (lowest.problem) problems.lowest = lowest.problem;
  if (highest.problem) problems.highest = highest.problem;
  if (days === null) problems.days = t("SoukNeedDays");
  if (lowest.value === undefined || highest.value === undefined || days === null) return undefined;
  if (highest.value < lowest.value) {
    problems.highest = t("SoukBelowLowest");
    return undefined;
  }
  return { minJod: lowest.value, maxJod: highest.value, etaDays: days };
}

/** What to send, or what is still missing. */
export function readReply(draft: ReplyDraft, cars: Cars, t: Wording["t"]): { send: ReplyWords } | { problems: ReplyProblems } {
  const problems: ReplyProblems = {};
  const note = draft.note.trim();
  if (note.length > NOTE_LIMIT) problems.note = interpolate(t("SoukTooLong"), { n: note.length });
  const send: ReplyWords = { note: note || undefined };

  if (asksForCar(draft.kind)) {
    if (cars.seen) send.vehicleId = readCar(draft, cars, t, problems);
    if (draft.price.trim()) {
      const { value, problem } = readAmount(draft.price, t);
      if (problem) problems.price = problem;
      else send.offerPriceJod = value;
    }
  }
  if (draft.kind === "CAN_SOURCE") send.sourcingRange = readRange(draft, t, problems);
  return Object.keys(problems).length > 0 ? { problems } : { send };
}
