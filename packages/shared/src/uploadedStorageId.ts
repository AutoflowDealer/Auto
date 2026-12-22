/**
 * The storage id in the answer to a file upload. An upload answer may be used
 * only when the response is ok and carries a non-empty id; anything else throws,
 * so no mutation is ever called with a missing id.
 */
export async function uploadedStorageId<TStorageId extends string = string>(
  response: { ok: boolean; status: number; json(): Promise<unknown> },
  failureMessage = `Upload failed with status ${response.status}`,
): Promise<TStorageId> {
  const body: unknown = response.ok ? await response.json().catch(() => null) : null;
  const storageId = typeof body === "object" && body !== null && "storageId" in body ? body.storageId : undefined;
  if (typeof storageId !== "string" || !storageId.trim()) throw new Error(failureMessage);
  // The one place a checked answer becomes a typed id.
  return storageId as TStorageId;
}
