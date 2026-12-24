import { useState } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { VehicleDialog } from "@/components/vehicles/VehicleDialog";
import { VehicleHistoryDialog } from "@/components/vehicles/VehicleHistoryDialog";
import { VehicleImportDialog } from "@/components/vehicles/VehicleImportDialog";
import { interpolate } from "@/lib/i18n/interpolate";
import { GalleryDialog } from "./LotGallery";
import { ApprovalsDialog } from "./LotRequests";
import { STATUS_CHOICES, type LotCar, type StatusChoice } from "./lotView";
import { carText, stateWord } from "./lotWords";
import { useLotChanges, type LotChanges } from "./useLotChanges";
import type { LotQueue, OpenDialog } from "./useLotQueue";
import type { LotAccess, LotPage, LotSaid } from "./useLotReads";

type StatusProps = Readonly<{
  cars: readonly LotCar[];
  page: LotPage;
  changes: Pick<LotChanges, "setStatus">;
  /** Some were changed and these were not: only they stay chosen. */
  onSomeFailed: (failed: readonly LotCar[]) => void;
  onClose: () => void;
  /** Where the typing is kept when it must outlive the window. */
  kept?: readonly [StatusTyped, (typed: StatusTyped) => void];
  offered?: readonly StatusChoice[];
}>;
export type StatusTyped = Readonly<{ status: StatusChoice | ""; why: string }>;
export const NO_STATUS: StatusTyped = { status: "", why: "" };

/** A new status for one car or several. Someone who may not change it asks the manager, and may say why. */
export function StatusDialog({ cars, page, changes, onSomeFailed, onClose, kept, offered = STATUS_CHOICES }: StatusProps) {
  const { access, said } = page;
  const { t } = said;
  const own = useState(NO_STATUS);
  const [typed, setTyped] = kept ?? own;
  const { why } = typed;
  const [tried, setTried] = useState(false);
  const asks = !access.edit;
  const several = cars.length > 1;
  // Only a manager may put a car back on order.
  const choices = offered.filter((one) => (access.edit || one !== "SOURCING") && (several || one !== cars[0]?.status));
  const status = choices.find((one) => one === typed.status) ?? "";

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
        onChange={(value) => setTyped({ why, status: value as StatusChoice | "" })}
        options={[["", t("SelectStatus")], ...choices.map((one) => [one, stateWord(said, one)] as const)]}
        error={tried && !status ? t("SelectStatus") : undefined}
        wide
      />
      {asks && <NoteField label={t("LotWhy")} value={why} onChange={(value) => setTyped({ status, why: value })} optional />}
    </WorkDialog>
  );
}

/** Taking a car out of the stock, from the list or from the car's own page. */
export function ArchiveDialog({ car, said, changes, onClose }: Readonly<{
  car: LotCar;
  said: LotSaid;
  changes: Pick<LotChanges, "archive">;
  onClose: () => void;
}>) {
  const { t } = said;
  return (
    <WorkDialog
      title={t("LotArchiveTitle")}
      note={interpolate(t("ArchiveVehicleDescription"), { vehicle: carText(said, car) })}
      ok={t("LotArchive")}
      onSubmit={() => changes.archive(car)}
      onClose={onClose}
    />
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
 * The form of a car and the history of its changes, for the list and for the car's page. They stay mounted while closed:
 * each holds the key of an attempt that got no answer, and the next try must send that same key. They also sit
 * outside the part of the page that starts over after a failed read, so what is typed in them stays.
 */
export function CarDialogs({ access, open: { dialog, setDialog } }: Readonly<{ access: LotAccess; open: OpenDialog }>) {
  const form = dialog?.kind === "add" || dialog?.kind === "edit";
  // The form keeps its car while it closes, so that it does not turn into the form for a new one on its way out.
  const [edited, setEdited] = useState<LotCar | null>(null);
  const car = dialog?.kind === "edit" ? dialog.car : dialog?.kind === "add" ? null : edited;
  if (car !== edited) setEdited(car);
  const whenClosed = (open: boolean) => {
    if (!open) setDialog(null);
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
      <VehicleHistoryDialog
        vehicle={dialog?.kind === "history" ? dialog.car : null}
        open={dialog?.kind === "history"}
        onOpenChange={whenClosed}
      />
    </>
  );
}

/** The dialogs that work on the list itself. */
export function ListDialog({ q }: Readonly<{ q: LotQueue }>) {
  const { page, dialog } = q;
  const { said } = page;
  const changes = useLotChanges(page);
  if (!dialog) return null;
  const close = () => q.setDialog(null);
  switch (dialog.kind) {
    case "add":
    case "edit":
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
    case "archive":
      return <ArchiveDialog car={dialog.car} said={said} changes={changes} onClose={close} />;
    case "saveView":
      return <SaveViewDialog q={q} onClose={close} />;
    case "approvals":
      return <ApprovalsDialog q={q} changes={changes} onClose={close} />;
  }
}
