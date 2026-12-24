import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { DealReason, DealWaitingOn } from "@/lib/deals/applicationReason";

export type { DealReason, DealWaitingOn };

export type DealKind = "CASH" | "FINANCED";

/** One deal, made from served list facts only (`dealRows.ts`). */
export type DealRow = {
  key: string;
  href: string;
  kind: DealKind;
  customerName: string;
  vehicleDesc: string;
  /** Translated already, or null on a cash deal. */
  financierLabel: string | null;
  statusLabel: string;
  statusTone: "active" | "done" | "stopped" | "neutral";
  reason: DealReason | null;
  waitingOn: DealWaitingOn;
  /** The deal belongs to a finance application the server did not serve with it: whose turn it is cannot be said. */
  applicationUnread?: boolean;
  /** The one date the lists serve for the row, and what that date is. It never says how long a deal has waited. */
  since: number;
  sinceKind: "UPDATED" | "CREATED" | "SALE_DATE";
  salespersonName: string;
  /** The selling price the LIST serves (a sale's price), formatted; null where the cockpit serves it instead. */
  amountLabel: string | null;
  /** SCRUM-808: the issued per-organization deal number; absent on a deal the backfill has not reached. */
  dealNumber?: number;
  /** The record the deal page is keyed by: what the row's cockpit facts are read for. */
  source: { kind: "APPLICATION" | "SALE"; id: string };
};

export type ServedFigures = NonNullable<FunctionReturnType<typeof api.dealListRow.figures>>;

/** A row's cockpit facts: `undefined` while loading, `null` when the server served none. */
export type RowFigures = ServedFigures | null | undefined;

/** Turns a cockpit minor amount into display text; the page supplies the organization's formatter. */
export type FormatMinor = (amountMinor: number, currency: string) => string;

export type Translate = (key: string) => string;
