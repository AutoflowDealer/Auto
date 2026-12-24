import { dayAndMonth } from "@/components/dashboard/showroom/wording";
import type { Fact } from "@/components/vehicles/list/lotView";
import { isolated } from "@/components/vehicles/list/lotWords";
import type { LotAccess, LotSaid, Read } from "@/components/vehicles/list/useLotReads";
import type { Id } from "@/convex/_generated/dataModel";
import { PERMISSIONS as P } from "@/lib/permissions";
import type { CarHolds, CarParts, CarRelations, CarRow } from "./useCarReads";

/** What this person may see and do here. Each is checked again by the server. */
export function carAccess(has: (permission: string) => boolean) {
  const cost = has(P.VIEW_COST_PRICE);
  return {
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
    info: has(P.VIEW_VEHICLE_INFO),
    leads: has(P.VIEW_VEHICLE_LEADS),
    drives: has(P.VIEW_VEHICLE_TEST_DRIVES),
    tasks: has(P.VIEW_VEHICLE_TASKS),
    orders: has(P.VIEW_VEHICLE_WORK_ORDERS),
    expenses: has(P.VIEW_VEHICLE_EXPENSES),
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

export const ready = <T>(read: Read<T>): T | null => (read.state === "ready" ? read.data : null);
export const live = <T extends { isDeleted?: boolean }>(rows: readonly T[] | undefined): T[] => (rows ?? []).filter((row) => !row.isDeleted);

/** The sale this car is in, or was sold with: the newest that was not cancelled. */
export const saleOf = (relations: CarRelations | null) => relations?.sales?.find((sale) => sale.status !== "CANCELLED") ?? null;
export const holdOf = (holds: CarHolds | null) => holds?.find((hold) => hold.status === "ACTIVE") ?? null;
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
