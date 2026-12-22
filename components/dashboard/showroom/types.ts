import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

type Reads = typeof api.dashboardShowroom;

export type SoldCarsData = FunctionReturnType<Reads["soldCars"]>;
export type SoldMonth = SoldCarsData["current"];
export type SoldCar = SoldMonth["cars"][number];
export type WaitingDealsData = FunctionReturnType<Reads["waitingDeals"]>;
export type Payout = WaitingDealsData["payouts"]["items"][number];
export type Delivery = WaitingDealsData["deliveries"]["items"][number];
export type QuietLeadsData = FunctionReturnType<Reads["quietLeads"]>;
export type AgingStockData = FunctionReturnType<Reads["agingStock"]>;
export type PaymentsData = FunctionReturnType<typeof api.dashboard.todayForRole>;

/** One dashboard read. `off` means the person may not see it, which is not the same as empty. */
export type Read<T> =
  | { state: "off" }
  | { state: "loading" }
  | { state: "failed"; error: Error; retry: () => void }
  | { state: "ready"; data: T };
