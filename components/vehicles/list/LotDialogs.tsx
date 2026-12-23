import { useState } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { VehicleDetailsDialog } from "@/components/vehicles/VehicleDetailsDialog";
import { VehicleDialog } from "@/components/vehicles/VehicleDialog";
import { VehicleHistoryDialog } from "@/components/vehicles/VehicleHistoryDialog";
import { VehicleImportDialog } from "@/components/vehicles/VehicleImportDialog";
import { interpolate } from "@/lib/i18n/interpolate";
import { GalleryDialog } from "./LotGallery";
import { ApprovalsDialog } from "./LotRequests";
import { STATUS_CHOICES, type LotCar, type StatusChoice } from "./lotView";
import { carText, stateWord } from "./lotWords";
import { useLotChanges, type LotChanges } from "./useLotChanges";
import type { LotQueue } from "./useLotQueue";
import type { LotPage } from "./useLotReads";

type StatusProps = Readonly<{
  cars: readonly LotCar[];
  page: LotPage;
  changes: LotChanges;
  /** Some were changed and these were not: only they stay chosen. */
  onSomeFailed: (failed: readonly LotCar[]) => void;
  onClose: () => void;
}>;

/** A new status for one car or several. Someone who may not change it asks the manager, and may say why. */
function StatusDialog({ cars, page, changes, onSomeFailed, onClose }: StatusProps) {
  const { access, said } = page;
  const { t } = said;
  const [status, setStatus] = useState<StatusChoice | "">("");
  const [why, setWhy] = useState("");
  const [tried, setTried] = useState(false);
  const asks = !access.edit;
  const several = cars.length > 1;
  // Only a manager may put a car back on order.
  const choices = STATUS_CHOICES.filter((one) => (access.edit || one !== "SOURCING") && (several || one !== cars[0]?.status));

  async function submit(): Promise<boolean> {
    setTried(true);
    if (!status) return false;
    const failed = await changes.setStatus(cars, status, why.trim());
    if (failed.length === cars.length) return false;
    if (several) onSomeFailed(failed);
    return true;
  }

  return (
    <WorkDialog
      title={counted(said, asks ? "LotAskStatusTitle" : "LotStatusTitle", cars.length, { cars: counted(said, "LotCars", cars.length) })}
      about={
        several ? undefined : (
          <>
            <p className="font-bold">{cars[0] && carText(said, cars[0])}</p>
            <p className="text-muted-foreground">{interpolate(t("LotStatusNow"), { status: stateWord(said, cars[0]?.status ?? "") })}</p>
          </>
        )
      }
      note={asks ? t("LotAskStatusNote") : undefined}
      ok={t(asks ? "LotSendRequest" : "LotSaveStatus")}
      onSubmit={submit}
      onClose={onClose}
    >
      <SelectField
        label={t("LotNewStatus")}
        value={status}
        onChange={(value) => setStatus(value as StatusChoice | "")}
        options={[["", t("SelectStatus")], ...choices.map((one) => [one, stateWord(said, one)] as const)]}
        error={tried && !status ? t("SelectStatus") : undefined}
        wide
      />
      {asks && <NoteField label={t("LotWhy")} value={why} onChange={setWhy} optional />}
    </WorkDialog>
  );
}

function SaveViewDialog({ q, onClose }: Readonly<{ q: LotQueue; onClose: () => void }>) {
  const { t } = q.page.said;
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  return (
    <WorkDialog
      title={t("LotSaveViewTitle")}
      note={t("LotSaveViewNote")}
      ok={t("LotSave")}
      onClose={onClose}
      onSubmit={async () => {
        setTried(true);
        return name.trim() !== "" && q.saveView(name.trim());
      }}
    >
      <TextField
        label={t("LotViewName")}
        value={name}
        onChange={setName}
        placeholder={t("SavedViewExample")}
        error={tried && !name.trim() ? t("LotViewNameNeeded") : undefined}
        wide
      />
    </WorkDialog>
  );
}

/**
 * The car's own dialogs are today's; they get their new look with the car's page. They stay mounted while closed:
 * each holds the key of an attempt that got no answer, and the next try must send that same key.
 */
function CarDialogs({ q }: Readonly<{ q: LotQueue }>) {
  const { dialog } = q;
  const { access } = q.page;
  const form = dialog?.kind === "add" || dialog?.kind === "edit";
  // The form keeps its car while it closes, so that it does not turn into the form for a new one on its way out.
  const [edited, setEdited] = useState<LotCar | null>(null);
  const car = dialog?.kind === "edit" ? dialog.car : dialog?.kind === "add" ? null : edited;
  if (car !== edited) setEdited(car);
  const whenClosed = (open: boolean) => {
    if (!open) q.setDialog(null);
  };
  return (
    <>
      <VehicleDialog
        open={form}
        onOpenChange={whenClosed}
        vehicle={car}
        canCreate={access.create}
        canEdit={access.edit}
        canViewCost={access.cost}
      />
      <VehicleDetailsDialog
        vehicle={dialog?.kind === "details" ? dialog.car : null}
        open={dialog?.kind === "details"}
        onOpenChange={whenClosed}
        canViewPurchasePrice={access.cost}
      />
      <VehicleHistoryDialog
        vehicle={dialog?.kind === "history" ? dialog.car : null}
        open={dialog?.kind === "history"}
        onOpenChange={whenClosed}
      />
    </>
  );
}

/** The one dialog that is open, beside the ones that wait closed. */
export function LotDialogs({ q }: Readonly<{ q: LotQueue }>) {
  return (
    <>
      <CarDialogs q={q} />
      <ListDialog q={q} />
    </>
  );
}

function ListDialog({ q }: Readonly<{ q: LotQueue }>) {
  const { page, dialog } = q;
  const { said } = page;
  const { t } = said;
  const changes = useLotChanges(page);
  if (!dialog) return null;
  const close = () => q.setDialog(null);
  switch (dialog.kind) {
    case "add":
    case "edit":
    case "details":
    case "history":
      return null;
    case "import":
      return <VehicleImportDialog open onOpenChange={(open) => !open && close()} />;
    case "gallery":
      return <GalleryDialog car={dialog.car} said={said} onClose={close} />;
    case "status":
      return (
        <StatusDialog
          cars={dialog.cars}
          page={page}
          changes={changes}
          onSomeFailed={(failed) => q.mark(failed.map(({ _id }) => _id))}
          onClose={close}
        />
      );
    case "archive": {
      const { car } = dialog;
      return (
        <WorkDialog
          title={t("LotArchiveTitle")}
          note={interpolate(t("ArchiveVehicleDescription"), { vehicle: carText(said, car) })}
          ok={t("LotArchive")}
          onSubmit={() => changes.archive(car)}
          onClose={close}
        />
      );
    }
    case "saveView":
      return <SaveViewDialog q={q} onClose={close} />;
    case "approvals":
      return <ApprovalsDialog q={q} changes={changes} onClose={close} />;
  }
}
