import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { isConvexError } from "@/lib/errors";
import { parsePhoneLines, phonesToText } from "@/lib/phones";

export type Branch = FunctionReturnType<typeof api.branches.list>[number];

/** What can be written about a branch, as its dialog holds it. */
export type BranchDraft = Readonly<{
  name: string;
  managerId: Id<"users"> | null;
  address: string;
  phone: string;
  /** One on each line. */
  otherPhones: string;
}>;

export const EMPTY_DRAFT: BranchDraft = { name: "", managerId: null, address: "", phone: "", otherPhones: "" };

export const draftOf = (branch: Branch): BranchDraft => ({
  name: branch.name,
  managerId: branch.managerId ?? null,
  address: branch.address ?? "",
  phone: branch.phone ?? "",
  otherPhones: phonesToText(branch.additionalPhones),
});

/** The draft as it would be saved. */
export const cleanDraft = (draft: BranchDraft): BranchDraft => ({
  name: draft.name.trim(),
  managerId: draft.managerId,
  address: draft.address.trim(),
  phone: draft.phone.trim(),
  otherPhones: phonesToText(parsePhoneLines(draft.otherPhones)),
});

/** An emptied field goes as undefined, which erases it. */
export const sentOf = (draft: BranchDraft) => {
  const otherPhones = parsePhoneLines(draft.otherPhones);
  return {
    name: draft.name.trim(),
    managerId: draft.managerId ?? undefined,
    address: draft.address.trim() || undefined,
    phone: draft.phone.trim() || undefined,
    additionalPhones: otherPhones.length > 0 ? otherPhones : undefined,
  };
};

/** A new branch as it is sent. A plain object type: the contract check cannot read a spread intersection. */
export const newRecord = (draft: BranchDraft, isActive: boolean) => ({ ...sentOf(draft), isActive });

/** `branches.update` replaces the whole record: whatever is left out is erased. So all of it goes along. */
export const wholeRecord = (branch: Branch) => ({
  id: branch._id,
  name: branch.name,
  managerId: branch.managerId,
  address: branch.address,
  phone: branch.phone,
  additionalPhones: branch.additionalPhones,
  isActive: branch.isActive,
});

export const isMapLink = (address: string) => /^https?:\/\//i.test(address);

/** The server refuses every change to a branch whose stored manager has left the team, also closing it. */
export const isManagerGone = (error: unknown): boolean => {
  if (!isConvexError(error)) return false;
  const data: unknown = error.data;
  return typeof data === "object" && data !== null && "code" in data && data.code === "ASSIGNED_USER_NOT_MEMBER";
};
