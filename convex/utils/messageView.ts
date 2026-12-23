/** What one reader is handed for each team message: its read receipt, and the record it points at. */
import type { Infer } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { messageRecordValidator } from "../schema/internalMessaging.schema";
import { PERMISSIONS, isSystemOwnerRole, type Permission } from "./permissions";
import { requireTenantAuth } from "./tenancy";

type MessageRecord = Infer<typeof messageRecordValidator>;
/** A deal is named by its number only: the customer's name needs a permission of its own. */
export type NamedRecord = MessageRecord & { label?: string; dealNumber?: number };

/** What it takes to see each kind of record, as its own screen requires. */
const READ: Record<MessageRecord["kind"], Permission> = {
  vehicle: PERMISSIONS.VIEW_VEHICLES,
  customer: PERMISSIONS.VIEW_CUSTOMERS,
  sale: PERMISSIONS.VIEW_SALES,
  application: PERMISSIONS.VIEW_SALES,
};

const maySee = (role: Doc<"roles">, record: MessageRecord) =>
  isSystemOwnerRole(role) || role.permissions.includes(READ[record.kind]);

/** The record with its name, or null when it is gone, removed or another organization's. */
async function named(ctx: QueryCtx, orgId: Id<"organizations">, record: MessageRecord): Promise<NamedRecord | null> {
  const doc = await ctx.db.get(record.id);
  if (!doc || doc.orgId !== orgId || ("isDeleted" in doc && doc.isDeleted)) return null;
  if ("make" in doc) return { ...record, label: `${doc.year} ${doc.make} ${doc.model}` };
  if ("firstName" in doc) return { ...record, label: `${doc.firstName} ${doc.lastName}`.trim() };
  return { ...record, dealNumber: "dealNumber" in doc ? doc.dealNumber : undefined };
}

/** Refuses a record the sender may not see or that is not this organization's. */
export async function assertAttachableRecord(ctx: QueryCtx, orgId: Id<"organizations">, record: MessageRecord) {
  const { role } = await requireTenantAuth(ctx, orgId, [READ[record.kind]]);
  if (!maySee(role, record) || !(await named(ctx, orgId, record))) {
    throw new Error("This record cannot be attached.");
  }
}

/**
 * The page's messages with `record` named for this reader, and without the field, id included, when the
 * reader may not see it. A conversation can outlive a membership, so a reader who is no longer a member
 * keeps the text and gets no record. Each distinct record on the page is read once.
 */
export async function withVisibleRecords<T extends { record?: MessageRecord }>(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  messages: T[]
): Promise<Array<Omit<T, "record"> & { record?: NamedRecord }>> {
  let role: Doc<"roles"> | null = null;
  if (messages.some((message) => message.record)) {
    try {
      role = (await requireTenantAuth(ctx, orgId)).role;
    } catch (error) {
      console.error(error);
    }
  }
  const reads = new Map<string, Promise<NamedRecord | null>>();
  return await Promise.all(
    messages.map(async ({ record, ...message }) => {
      if (!record || !role || !maySee(role, record)) return message;
      const read = reads.get(record.id) ?? named(ctx, orgId, record);
      reads.set(record.id, read);
      const found = await read;
      return found ? { ...message, record: found } : message;
    })
  );
}

/** A reader of the conversation, as far as receipts need. */
export interface ReceiptState {
  userId: Id<"users">;
  lastDeliveredAt: number;
  lastReadAt: number;
  name: string;
  imageUrl?: string;
}

/** Adds "sent / delivered / seen" and who has seen it to the reader's own messages. */
export function withReceipts<T extends { senderId: Id<"users">; _creationTime: number }>(
  messages: T[],
  readerId: Id<"users">,
  states: ReceiptState[]
) {
  const otherStates = states.filter((s) => s.userId !== readerId);
  return messages.map((msg) => {
    if (msg.senderId !== readerId)
      return {
        ...msg,
        status: "received" as const,
        seenBy: [] as { userId: Id<"users">; name: string; imageUrl?: string }[],
      };

    const msgTime = msg._creationTime;
    const seenBy = otherStates
      .filter((s) => s.lastReadAt >= msgTime)
      .map((s) => ({ userId: s.userId, name: s.name, imageUrl: s.imageUrl }));
    const deliveredBy = otherStates.filter((s) => s.lastDeliveredAt >= msgTime);

    const allSeen = otherStates.length > 0 && seenBy.length === otherStates.length;
    const status = allSeen
      ? ("seen" as const)
      : deliveredBy.length > 0
        ? ("delivered" as const)
        : ("sent" as const);

    return { ...msg, status, seenBy };
  });
}
