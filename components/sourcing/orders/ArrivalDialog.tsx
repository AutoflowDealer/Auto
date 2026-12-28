"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { refusalText } from "./orderRefusals";
import type { Order } from "./orderRows";
import { arrivalStop, type Live } from "./orderStop";
import { customerOf, supplierOf, type Said } from "./orderWords";

/** Records that a car the dealership ordered is here. */
export function ArrivalDialog({ orgId, opened, live, said, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** The car as it was when the button was pressed. */
  opened: Order;
  live: Live<Order>;
  said: Said;
  onClose: () => void;
}>) {
  const { t } = said;
  const markArrived = useMutation(api.vehicles.markSourcedVehicleArrived);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // Our own arrival can reach the list before the server's answer does: that is not a colleague's.
  const stop = sending ? null : arrivalStop(live);
  const order = live.line ?? opened;
  const facts = [
    [t("OrdCar"), order.vehicleDesc],
    [t("OrdFactSupplier"), supplierOf(order)],
    [t("OrdFactCustomer"), customerOf(order)],
  ] as const;

  async function record(): Promise<boolean> {
    if (stop) return false;
    setProblem(null);
    setSending(true);
    try {
      await markArrived({ orgId, vehicleId: opened._id });
      toast.success(t("OrdArriveDone"));
      return true;
    } catch (error) {
      setProblem(refusalText(error, t));
      setSending(false);
      return false;
    }
  }

  return (
    <WorkDialog
      title={t("OrdArriveTitle")}
      about={<Lines lines={facts} />}
      note={stop ? undefined : t(order.isHeld ? "OrdArriveNoteHeld" : "OrdArriveNoteFree")}
      ok={t("OrdArrive")}
      onSubmit={stop ? undefined : record}
      onClose={onClose}
    >
      {stop && <p role="status" className="font-bold">{t(stop)}</p>}
      {problem && <Problem>{problem}</Problem>}
    </WorkDialog>
  );
}

/** What a window is about, a line each. A fact that is not known has no line. */
export function Lines({ lines }: Readonly<{ lines: readonly (readonly [term: string, value: string | null | undefined])[] }>) {
  return (
    <dl className="grid gap-1">
      {lines.map(
        ([term, value]) =>
          value && (
            <div key={term} className="flex flex-wrap justify-between gap-x-4">
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="min-w-0 font-bold"><bdi>{value}</bdi></dd>
            </div>
          ),
      )}
    </dl>
  );
}

export function Problem({ children }: Readonly<{ children: string }>) {
  return <p role="alert" className="font-bold text-(--show-accent-text) sm:col-span-full">{children}</p>;
}
