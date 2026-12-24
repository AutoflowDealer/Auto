import type { Dispatch, SetStateAction } from "react";
import { TestDriveDialog, type TestDriveFormValues } from "@/components/test_drives/TestDriveDialog";
import { toast } from "@/components/ui/sonner";
import { CorrectAcquisitionCostDialog } from "@/components/vehicles/CorrectAcquisitionCostDialog";
import { ArchiveDialog, CarDialogs, NO_STATUS, StatusDialog } from "@/components/vehicles/list/LotDialogs";
import { GalleryDialog } from "@/components/vehicles/list/LotGallery";
import { STATUS_CHOICES } from "@/components/vehicles/list/lotView";
import { useLotChanges, type LotChanges } from "@/components/vehicles/list/useLotChanges";
import type { WorkOrderFormValues } from "@/components/work_orders/work_order.schema";
import { WorkOrderDialog } from "@/components/work_orders/WorkOrderDialog";
import { useCarForm, useKept } from "./CarAttempts";
import { COMMITTED, ready, type CarAccess, type CarDialog, type CarPageProps } from "./carPage";
import type { CarParts, CarRelations, CarRow } from "./useCarReads";

/** An open dialog and the car as it was when the dialog opened: a form must not change under someone's hands. */
export type OpenedDialog = Readonly<{ dialog: CarDialog; car: CarRow }> | null;

/** Only a car that is still out on its test drive can come back from it. */
const isOut = (drives: CarRelations["testDrives"], id: string) => drives.some((drive) => drive._id === id && !drive.isDeleted && !drive.endTime);

/** The two states that only a hold or a sale may give a car are not offered. */
const OFFERED = STATUS_CHOICES.filter((status) => !COMMITTED.has(status));

/** Whether this person may still have the dialog open. A permission can be taken away while it is. */
function mayHave(dialog: CarDialog, access: CarAccess, parts: CarParts): boolean {
  switch (dialog.kind) {
    case "edit":
    case "status":
      return access.edit || access.askEdit;
    case "archive":
      return access.remove;
    case "cost":
      return access.correctCost;
    case "gallery":
      return access.info;
    case "drive": {
      const drives = ready(parts.relations)?.testDrives;
      return access.drives && !(dialog.testDrive && drives && !isOut(drives, dialog.testDrive._id));
    }
    case "order": {
      if (!dialog.workOrder) return access.orders;
      const now = ready(parts.relations)?.workOrders.find(({ _id }) => _id === dialog.workOrder?._id);
      // The form of a saved order holds its amounts, whatever the page can read at this moment.
      return access.orders && access.cost && !(now && now.totalCost === undefined);
    }
    case "history":
      return true;
  }
}

/**
 * The page's dialogs. They sit beside the part that is replaced when the car's read fails, so what is typed stays. Those
 * that hold the key of an attempt stay mounted while closed.
 */
export function CarPageDialogs({ orgId, access, said, car, fresh, parts, opened, setOpened, archived }: Omit<CarPageProps, "open" | "fact" | "waitingUnsure"> &
  Readonly<{
    /** Whether `car` is what the server answers now. */
    fresh: boolean;
    opened: OpenedDialog;
    setOpened: Dispatch<SetStateAction<OpenedDialog>>;
    /** Tells the page that the car is on its way out of the stock, and then whether it went. */
    archived: (state: "going" | "gone" | "stayed") => void;
  }>) {
  const { t } = said;
  const page = { orgId, access, said };
  const changes = useLotChanges(page);
  const allowed = opened && mayHave(opened.dialog, access, parts) ? opened : null;
  const dialog = allowed?.dialog ?? null;
  const close = () => setOpened(null);
  /** An answer that comes late closes its own window, not another one opened since. */
  const whenClosed = (kind: CarDialog["kind"]) => (open: boolean) => {
    if (!open) setOpened((now) => (now?.dialog.kind === kind ? null : now));
  };
  const drive = dialog?.kind === "drive" ? dialog.testDrive : null;
  const keptDrive = useCarForm<TestDriveFormValues>(`drive/${car._id}/${drive?._id ?? "new"}`);
  const keptOrder = useCarForm<WorkOrderFormValues>(`order/${car._id}`);
  const statusTyped = useKept(`status/${car._id}`, NO_STATUS);
  const [statusSending, setStatusSending] = useKept(`sending/status/${car._id}`, false);
  const [archiving, setArchiving] = useKept(`sending/archive/${car._id}`, false);

  /**
   * Someone may have sold or moved the car while the window was open. Then nothing is sent, and the window shows the car
   * as it is, or closes when it can no longer be changed here.
   */
  function stillSame(): boolean {
    if (!fresh) {
      toast.error(t("CarNotChecked"));
      return false;
    }
    if (!opened || opened.car.status === car.status) return true;
    toast.error(t("CarMoved"));
    setOpened(COMMITTED.has(car.status) ? null : { ...opened, car });
    return false;
  }

  /** The reason a test drive cannot be finished now, or null. */
  function whyNotComplete(): string | null {
    const drives = ready(parts.relations)?.testDrives;
    if (!drives) return t("CarNotChecked");
    return drive && isOut(drives, drive._id) ? null : t("CarDriveBack");
  }

  const setStatus: LotChanges["setStatus"] = async (cars, status, notes) => {
    if (statusSending) toast.error(t("CarStillSending"));
    if (statusSending || !stillSame()) return cars;
    setStatusSending(true);
    const failed = await changes.setStatus(cars, status, notes);
    setStatusSending(false);
    if (failed.length === 0) statusTyped[1](NO_STATUS);
    return failed;
  };

  return (
    <>
      <CarDialogs
        access={access}
        open={{ dialog: allowed && (dialog?.kind === "edit" || dialog?.kind === "history") ? { kind: dialog.kind, car: allowed.car } : null, setDialog: close }}
      />
      {access.correctCost && <CorrectAcquisitionCostDialog vehicle={car} open={dialog?.kind === "cost"} onOpenChange={whenClosed("cost")} />}
      <TestDriveDialog
        open={dialog?.kind === "drive"}
        onOpenChange={whenClosed("drive")}
        vehicleId={car._id}
        testDrive={drive}
        kept={keptDrive}
        whyNotComplete={whyNotComplete}
      />
      <WorkOrderDialog
        kept={dialog?.kind === "order" && dialog.workOrder ? undefined : keptOrder}
        currency={said.currency}
        open={dialog?.kind === "order"}
        onOpenChange={whenClosed("order")}
        vehicleId={car._id}
        vehicleSourceType={car.sourceType}
        workOrder={dialog?.kind === "order" ? dialog.workOrder : null}
      />
      {dialog?.kind === "gallery" && <GalleryDialog car={car} said={said} onClose={close} />}
      {allowed && dialog?.kind === "status" && (
        <StatusDialog
          cars={[allowed.car]}
          page={page}
          changes={{ setStatus }}
          kept={statusTyped}
          offered={OFFERED}
          onSomeFailed={() => undefined}
          onClose={() => whenClosed("status")(false)}
        />
      )}
      {allowed && dialog?.kind === "archive" && (
        <ArchiveDialog
          car={allowed.car}
          said={said}
          changes={{
            archive: async (one) => {
              if (archiving) toast.error(t("CarStillSending"));
              if (archiving || !stillSame()) return false;
              setArchiving(true);
              archived("going");
              const done = await changes.archive(one);
              setArchiving(false);
              archived(done ? "gone" : "stayed");
              return done;
            },
          }}
          onClose={close}
        />
      )}
    </>
  );
}
