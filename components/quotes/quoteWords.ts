import type { FunctionReturnType } from "convex/server";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import type { api } from "@/convex/_generated/api";
import { interpolate } from "@/lib/i18n/interpolate";

export type Board = FunctionReturnType<typeof api.quoteBoard.open>;
export type OpenQuote = Board["rows"][number];
export type OlderPage = FunctionReturnType<typeof api.quoteBoard.older>;
export type OlderQuote = OlderPage["page"][number];
export type Step = OpenQuote["step"];
export type Scope = "mine" | "team";

/** What this person may do here. The server refuses the rest again. */
export type QuoteAccess = Readonly<{
  /** Start an application, open a deal or record a sale. */
  sell: boolean;
  vehicles: boolean;
  customers: boolean;
  /** Answer a deposit request. */
  deposits: boolean;
}>;

const DAY = 86_400_000;

/** Whole days passed, which no time zone changes. A clock behind the server's counts as none. */
export const daysSince = (at: number, now: number) => Math.max(0, Math.floor((now - at) / DAY));

/** The car, or the customer for a person who may not see cars. */
export const titleOf = ({ vehicle, customerName }: Pick<OpenQuote, "vehicle" | "customerName">, t: Wording["t"]) =>
  vehicle ?? customerName ?? t("QuoNoCustomer");

const SELLS: readonly Step[] = ["START_APPLICATION", "MAKE_DEAL", "DIRECT_SALE"];

/** Why the quote's step has no button for this person, or null when it has one. */
export function stoppedBy(quote: Pick<OpenQuote, "step" | "customerId">, access: QuoteAccess): "ROLE" | "CUSTOMER" | "DEPOSIT" | null {
  if (quote.step === "CONFIRM_DEPOSIT") return "DEPOSIT";
  if (!SELLS.includes(quote.step)) return null;
  if (!access.sell) return "ROLE";
  // The sale's screen is about a customer, and there is none to show.
  return quote.step === "DIRECT_SALE" && !quote.customerId ? "CUSTOMER" : null;
}

/** The nearest to money first. */
const rank = (step: Step) => (SELLS.includes(step) ? 0 : step === "SEND" ? 1 : 2);

/** The one quote to start with: our turn, something this person can do, the oldest of its kind. */
export function firstOf(rows: readonly OpenQuote[], access: QuoteAccess): OpenQuote | undefined {
  return rows
    .filter((row) => row.waitingOn === "US" && stoppedBy(row, access) === null)
    .sort((a, b) => rank(a.step) - rank(b.step) || a.createdAt - b.createdAt)[0];
}

export type Headline = {
  turn?: string;
  calm: boolean;
  /** For StatusPanel, with its [marks]. */
  sentence: string;
  note?: string;
};

/**
 * What the board says in one sentence. A board that was not read whole gives floors, never totals,
 * and never says that nothing is needed. `clear` is whether nothing else on the page waits either.
 */
export function headline(
  wording: Wording,
  scope: Scope,
  { counts, complete }: Pick<Board, "counts" | "complete">,
  clear: boolean,
): Headline {
  const { t } = wording;
  const whose = scope === "mine" ? "Mine" : "Team";
  if (counts.open === 0) {
    return complete
      ? { calm: false, sentence: t(`QuoHead${whose}None`), note: t("QuoNoneNote") }
      : { calm: false, turn: t("QuoTurnPartial"), sentence: t("QuoHeadNoneRead"), note: t("QuoPartialNote") };
  }
  const quotes = counted(wording, "QuoOpen", counts.open);
  const open = complete ? quotes : interpolate(t("QuoAtLeast"), { quotes });
  const ours = counts.ours > 0;
  const sentence = interpolate(t(`QuoHead${whose}${ours ? "Ours" : ""}`), {
    open,
    ours: complete ? counted(wording, "QuoOurs", counts.ours) : interpolate(t("QuoOursAtLeast"), { n: counts.ours }),
  });
  if (!complete) return { calm: false, turn: t("QuoTurnPartial"), sentence, note: t("QuoPartialNote") };
  if (ours) return { calm: false, turn: t("QuoTurnOurs"), sentence };
  return clear ? { calm: true, turn: t("QuoTurnCalm"), sentence } : { calm: false, sentence };
}
