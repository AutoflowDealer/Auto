import { uploadedStorageId as readUploadedStorageId } from "@autoflow/shared";
import type { Id } from "@/convex/_generated/dataModel";

/** The checked storage id of a web upload, typed for the Convex arguments that take it. */
export function uploadedStorageId(response: Response, failureMessage?: string): Promise<Id<"_storage">> {
  return readUploadedStorageId<Id<"_storage">>(response, failureMessage);
}
