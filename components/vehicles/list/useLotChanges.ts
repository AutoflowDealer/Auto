import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "@/components/ui/sonner";
import type { OwnershipDecision } from "@/components/vehicles/ApprovalOwnershipChooser";
import { getErrorMessage, getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import type { LotCar, StatusChoice } from "./lotView";
import type { EditRequest, LotPage, StatusRequest } from "./useLotReads";

export type Answer = "APPROVED" | "REJECTED";

/** What can be changed from the list. Someone who may not change a car's status asks for it instead. */
export function useLotChanges({ orgId, access, said: { t } }: LotPage) {
  const removeVehicle = useMutation(api.vehicles.softDelete);
  const updateVehicle = useMutation(api.vehicles.update);
  const createStatusRequest = useMutation(api.vehicleRequests.create);
  const resolveStatusRequest = useMutation(api.vehicleRequests.resolve);
  const resolveEditRequest = useMutation(api.vehicleEdits.resolve);
  const [answering, setAnswering] = useState(false);

  async function saved(work: Promise<unknown>, done: string, wrong: (error: unknown) => string = getErrorMessage): Promise<boolean> {
    try {
      await work;
      toast.success(t(done));
      return true;
    } catch (error) {
      toast.error(wrong(error));
      return false;
    }
  }

  /** Changes one status or asks for it. The server decides again whether this person may. */
  async function sendStatus(vehicleId: Id<"vehicles">, status: StatusChoice, notes: string) {
    if (access.edit) {
      await updateVehicle({ orgId, vehicleId, status });
      return;
    }
    if (status === "SOURCING") throw new Error(t("VehicleManagerOnlySourcing"));
    await createStatusRequest({ orgId, vehicleId, requestedStatus: status, notes });
  }

  /** One answer at a time. This outlives the dialog, so closing it does not free the buttons of an answer on its way. */
  async function whileAnswering(work: Promise<boolean>) {
    setAnswering(true);
    await work;
    setAnswering(false);
  }

  return {
    answering,

    archive: (car: LotCar) => saved(removeVehicle({ orgId, vehicleId: car._id }), "VehicleRemoved"),

    /** Returns the cars that were not changed. With several, the ones that worked are not sent twice. */
    async setStatus(cars: readonly LotCar[], status: StatusChoice, notes: string): Promise<readonly LotCar[]> {
      const [only] = cars;
      if (only && cars.length === 1) {
        const work = sendStatus(only._id, status, notes);
        return (await saved(work, access.edit ? "VehicleStatusUpdated" : "StatusChangeRequested")) ? [] : cars;
      }
      const note = notes.trim() || t("LotSeveralNote");
      const results = await Promise.allSettled(cars.map((car) => sendStatus(car._id, status, note)));
      const failed = cars.filter((_, index) => results[index]?.status === "rejected");
      if (failed.length === 0) toast.success(t(access.edit ? "VehicleStatusesUpdated" : "VehicleStatusRequestsSubmitted"));
      else {
        const text = t(failed.length === 1 ? "VehicleBulkUpdateFailedOne" : "VehicleBulkUpdateFailedMany");
        toast.error(interpolate(text, { count: failed.length }));
      }
      return failed;
    },

    answerStatus: (request: StatusRequest, status: Answer) =>
      whileAnswering(
        saved(resolveStatusRequest({ orgId, requestId: request._id, status }), status === "APPROVED" ? "LotApproved" : "LotRejected"),
      ),

    answerEdit: (request: EditRequest, status: Answer, ownership?: OwnershipDecision) =>
      whileAnswering(
        saved(
          resolveEditRequest({
            orgId, requestId: request._id, status, ...(ownership ? { ownership } : {}),
            reviewedIntake: status === "APPROVED" && request.intake?.length ? true : undefined,
          }),
          status === "APPROVED" ? "LotApproved" : "LotRejected",
          // Some refusals carry a code with a text of its own, such as a cost that is already in the books.
          (error) => getLocalizedErrorMessage(error, t),
        ),
      ),
  };
}

export type LotChanges = ReturnType<typeof useLotChanges>;
