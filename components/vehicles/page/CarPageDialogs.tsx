import { TestDriveDialog } from "@/components/test_drives/TestDriveDialog";
import { toast } from "@/components/ui/sonner";
import { CorrectAcquisitionCostDialog } from "@/components/vehicles/CorrectAcquisitionCostDialog";
import { ArchiveDialog, CarDialogs, StatusDialog } from "@/components/vehicles/list/LotDialogs";
import { GalleryDialog } from "@/components/vehicles/list/LotGallery";
import { useLotChanges } from "@/components/vehicles/list/useLotChanges";
import { WorkOrderDialog } from "@/components/work_orders/WorkOrderDialog";
import { ready, type CarAccess, type CarDialog, type CarPageProps } from "./carPage";
import type { CarParts, CarRow } from "./useCarReads";

/** An open dialog and the car as it was when the dialog opened: a form must not change under someone's hands. */
export type OpenedDialog = Readonly<{ dialog: CarDialog; car: CarRow }> | null;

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
    case "drive":
      return access.drives;
    case "order": {
      const now = ready(parts.relations)?.workOrders.find(({ _id }) => _id === dialog.workOrder?._id);
      // The form holds the amounts, so it closes for someone the server stopped sending them to.
      return access.orders && !(now && now.totalCost === undefined);
    }
    case "history":
      return true;
  }
}

/**
 * The page's dialogs. They sit beside the part that is replaced when the car's read fails, so what is typed stays. Those
 * that hold the key of an attempt stay mounted while closed.
 */
export function CarPageDialogs({ orgId, access, said, car, parts, opened, setOpened, archived }: Omit<CarPageProps, "open" | "fact" | "waitingUnsure"> &
  Readonly<{
    opened: OpenedDialog;
    setOpened: (opened: OpenedDialog) => void;
    /** Tells the page that the car is on its way out of the stock, and then whether it went. */
    archived: (state: "going" | "gone" | "stayed") => void;
  }>) {
  const { t } = said;
  const page = { orgId, access, said };
  const changes = useLotChanges(page);
  const allowed = opened && mayHave(opened.dialog, access, parts) ? opened : null;
  const dialog = allowed?.dialog ?? null;
  const close = () => setOpened(null);
  const whenClosed = (open: boolean) => {
    if (!open) close();
  };

  /** Someone may have sold or moved the car while the window was open. Then nothing is sent and the window shows it. */
  function stillSame(): boolean {
    if (!opened || opened.car.status === car.status) return true;
    toast.error(t("CarMoved"));
    setOpened({ ...opened, car });
    return false;
  }

  return (
    <>
      <CarDialogs
        access={access}
        open={{ dialog: allowed && (dialog?.kind === "edit" || dialog?.kind === "history") ? { kind: dialog.kind, car: allowed.car } : null, setDialog: close }}
      />
      {access.correctCost && <CorrectAcquisitionCostDialog vehicle={car} open={dialog?.kind === "cost"} onOpenChange={whenClosed} />}
      <TestDriveDialog open={dialog?.kind === "drive"} onOpenChange={whenClosed} vehicleId={car._id} testDrive={dialog?.kind === "drive" ? dialog.testDrive : null} />
      <WorkOrderDialog
        open={dialog?.kind === "order"}
        onOpenChange={whenClosed}
        vehicleId={car._id}
        vehicleSourceType={car.sourceType}
        workOrder={dialog?.kind === "order" ? dialog.workOrder : null}
      />
      {dialog?.kind === "gallery" && <GalleryDialog car={car} said={said} onClose={close} />}
      {allowed && dialog?.kind === "status" && (
        <StatusDialog
          cars={[allowed.car]}
          page={page}
          changes={{ setStatus: async (cars, status, notes) => (stillSame() ? changes.setStatus(cars, status, notes) : cars) }}
          onSomeFailed={() => undefined}
          onClose={close}
        />
      )}
      {allowed && dialog?.kind === "archive" && (
        <ArchiveDialog
          car={allowed.car}
          said={said}
          changes={{
            archive: async (one) => {
              if (!stillSame()) return false;
              archived("going");
              const done = await changes.archive(one);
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
