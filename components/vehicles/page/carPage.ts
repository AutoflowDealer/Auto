import { dayAndMonth } from "@/components/dashboard/showroom/wording";
import type { Fact } from "@/components/vehicles/list/lotView";
import { isolated } from "@/components/vehicles/list/lotWords";
import type { LotAccess, LotSaid } from "@/components/vehicles/list/useLotReads";
import type { Id } from "@/convex/_generated/dataModel";
import { PERMISSIONS as P } from "@/lib/permissions";
import type { CarHolds, CarParts, CarRelations, CarRow, PartRead } from "./useCarReads";

/** What this person may see and do here. Each is checked again by the server. */
export function carAccess(has: (permission: string) => boolean) {
  const cost = has(P.VIEW_COST_PRICE);
  const info = has(P.VIEW_VEHICLE_INFO);
  /** Who asked about the car, drove it, held it or bought it. */
  const activity = info || has(P.VIEW_VEHICLE_LEADS) || has(P.VIEW_VEHICLE_TEST_DRIVES);
  const work = has(P.VIEW_VEHICLE_TASKS) || has(P.VIEW_VEHICLE_WORK_ORDERS);
  const expenses = has(P.VIEW_VEHICLE_EXPENSES);
  return {
    holds: activity,
    relations: activity || work || expenses,
    prices: info || expenses || has(P.VIEW_VEHICLE_VALUATIONS),
    create: has(P.CREATE_VEHICLES),
    askCreate: has(P.CREATE_VEHICLES_REQUEST),
    edit: has(P.EDIT_VEHICLES),
    askEdit: has(P.EDIT_VEHICLES_REQUEST),
    remove: has(P.DELETE_VEHICLES),
    cost,
    correctCost: cost && has(P.MANAGE_FINANCE),
    customers: has(P.VIEW_CUSTOMERS),
    sales: has(P.VIEW_SALES),
    sell: has(P.VIEW_SALES) && (has(P.CREATE_SALES) || has(P.CREATE_SALES_REQUEST)),
    recordDeposit: has(P.CONFIRM_FINANCE_DISBURSEMENT),
    releaseDeposit: has(P.APPROVE_REQUESTS),
    info,
    leads: has(P.VIEW_VEHICLE_LEADS),
    drives: has(P.VIEW_VEHICLE_TEST_DRIVES),
    tasks: has(P.VIEW_VEHICLE_TASKS),
    orders: has(P.VIEW_VEHICLE_WORK_ORDERS),
    expenses,
    valuations: has(P.VIEW_VEHICLE_VALUATIONS),
  } satisfies LotAccess & Record<string, boolean>;
}
export type CarAccess = Readonly<ReturnType<typeof carAccess>>;

type Drive = CarRelations["testDrives"][number];
type WorkOrder = CarRelations["workOrders"][number];

/** Which dialog is open over the page. The car in it is always the page's own. */
export type CarDialog =
  | { kind: "edit" | "history" | "gallery" | "archive" | "cost" | "status" }
  | { kind: "drive"; testDrive: Drive | null }
  | { kind: "order"; workOrder: WorkOrder | null };

export type CarPageProps = Readonly<{
  orgId: Id<"organizations">;
  access: CarAccess;
  said: LotSaid;
  car: CarRow;
  fact: Fact;
  waitingUnsure: boolean;
  parts: CarParts;
  open: (dialog: CarDialog) => void;
}>;

export const ready = <T>(read: PartRead<T>): T | null => (read.state === "ready" ? read.data : null);
export const live = <T extends { isDeleted?: boolean }>(rows: readonly T[] | undefined): T[] => (rows ?? []).filter((row) => !row.isDeleted);

/** The most rows the server sends of each kind. A list this long may be missing some, so nothing is counted from it. */
export const MOST = { sales: 20, leads: 50, expenses: 200, tasks: 200, holds: 100, prices: 100, deposits: 50 } as const;
export const isCut = (kind: keyof typeof MOST, rows: readonly unknown[] | null | undefined) => (rows?.length ?? 0) >= MOST[kind];

/** The server sets these two itself, with a sale or a hold. Nobody can choose them or move a car out of them by hand. */
export const COMMITTED: ReadonlySet<string> = new Set(["RESERVED", "SOLD"]);

/** The sale the car was sold with, or null when it is not among those that were read. */
export const saleOf = (relations: CarRelations | null, car: CarRow) =>
  (car.soldBySaleId && relations?.sales?.find((sale) => sale._id === car.soldBySaleId)) || null;
/** A reservation past its date. A deposit holds the car for as long as it is with us, whatever its date says. */
export const isOver = (hold: CarHolds[number], now: number) =>
  hold.origin !== "DEPOSIT" && hold.expiresAt !== undefined && hold.expiresAt < now;
/** What holds the car: one that still counts, before one that is past its date. */
export function holdOf(holds: CarHolds | null, now: number) {
  const active = holds?.filter((hold) => hold.status === "ACTIVE") ?? [];
  return active.find((hold) => !isOver(hold, now)) ?? active[0] ?? null;
}

const CAN_BE_RESERVED: ReadonlySet<string> = new Set(["AVAILABLE", "SOURCING", "RESERVED"]);
/** Whether the form for reserving the car is there: "closed" when only the car's status is in the way. */
export function reserving(access: CarAccess, car: CarRow): "open" | "closed" | "refused" {
  if (!access.edit || !access.customers || !access.holds) return "refused";
  return CAN_BE_RESERVED.has(car.status) ? "open" : "closed";
}
export const isOpenOrder = (order: WorkOrder) => order.status !== "COMPLETED";

export const dealLink = (orgId: string, saleId: string) => `/${orgId}/sales/${saleId}/deal`;

/** A customer's name, for whoever may see customers. The server answers "Unknown" for one it cannot find. */
export function customerText({ t }: LotSaid, { customers }: Pick<CarAccess, "customers">, name: string | null | undefined): string {
  return customers && name && name !== "Unknown" ? isolated(name) : t("CarCustomer");
}

export const dateText = ({ locale, timeZone, now }: LotSaid, at: number) => {
  const year = (time: number) => new Intl.DateTimeFormat("en", { timeZone, year: "numeric" }).format(time);
  const day = dayAndMonth(locale, at, timeZone, "short");
  return isolated(year(at) === year(now) ? day : `${day} ${year(at)}`);
};

/** A choice from one of the forms in the reader's language, or the text as it was written when it is not one of them. */
export function choiceText({ t }: Pick<LotSaid, "t">, family: string, value: string): string {
  const key = `${family}_${value}`;
  const word = t(key);
  return word === key ? isolated(value) : word;
}

/** The word for a stored state, or the page's own "unknown" for one it has no word for. */
export function wordFor({ t }: Pick<LotSaid, "t">, family: string, state: string): string {
  const key = `${family}_${state}`;
  const word = t(key);
  return word === key ? t("Unknown") : word;
}
