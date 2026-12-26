import { ConvexError, v, type Infer } from "convex/values";
import { isCurrentMember } from "../utils/tenancy";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import {
  assertDirectVehicleCreateStatus,
  normalizeVehicleStatus,
  trustPassportFieldValidators,
  type VehicleLifecycleStatus,
} from "../utils/vehicleStatusGuards";
import {
  acquisitionPaymentMethodValidator,
  type AcquisitionPaymentMethod,
} from "../utils/paymentMethods";
import { requireActiveBankInCurrency } from "../utils/bankAccountGuards";
import { getOrgCurrency } from "../accounting/workflowHooks";
import {
  VEHICLE_OWNERSHIP_FIELD_KEYS,
  assertVehicleIntake,
} from "../utils/vehicleSourceShape";
import { runWithIdempotency } from "../utils/idempotency";
import {
  notifyManagers,
  getActorName,
  toApprove,
} from "../utils/notifications";
import { assertVehicleCostPrecision } from "../utils/supplierPaymentAmounts";
import { assertVehicleImagesAllowed } from "../utils/storageValidation";
import {
  withServerSupplierNames,
  resolveIntakeSuppliers,
} from "../utils/vehicleSupplierIdentity";
import { prepareFields } from "./proposals.shared";
import { choice } from "./validators.shared";

export const vehicleEditValidator = v.object({
  vin: v.optional(v.string()),
  make: v.optional(v.string()),
  model: v.optional(v.string()),
  year: v.optional(v.number()),
  trim: v.optional(v.string()),
  mileage: v.optional(v.number()),
  color: v.optional(v.string()),
  fuelType: v.optional(v.string()),
  transmission: v.optional(v.string()),
  purchasePrice: v.optional(v.number()),
  purchasePaymentMethod: v.optional(acquisitionPaymentMethodValidator),
  bankAccountId: v.optional(v.id("bankAccounts")),
  purchaseSupplierName: v.optional(v.string()),
  purchaseSupplierId: v.optional(v.id("suppliers")),
  minimumProfit: v.optional(v.number()),
  sellingPrice: v.optional(v.number()),
  status: v.optional(v.string()),
  sourceType: v.optional(v.union(v.literal("STOCK"), v.literal("SOURCED"))),
  sourcedFromName: v.optional(v.string()),
  sourcedSupplierId: v.optional(v.id("suppliers")),
  sourceCost: v.optional(v.number()),
  notes: v.optional(v.string()),
  imageIds: v.optional(v.array(v.id("_storage"))),
  ...trustPassportFieldValidators,
});
/**
 * SCRUM-717 (D-45): the ownership decision an approver makes when approving a
 * CREATE request that was submitted without one (a WhatsApp intake request has no
 * sourceType). It REPLACES the request's six ownership fields wholesale, so an
 * approver can never be left holding a half-stripped shape.
 */
export const ownershipDecisionValidator = v.object({
  sourceType: v.union(v.literal("STOCK"), v.literal("SOURCED")),
  sourcedFromName: v.optional(v.string()),
  sourceCost: v.optional(v.number()),
  purchasePrice: v.optional(v.number()),
  purchasePaymentMethod: v.optional(acquisitionPaymentMethodValidator),
  bankAccountId: v.optional(v.id("bankAccounts")),
  purchaseSupplierName: v.optional(v.string()),
  /** SCRUM-868 P2: the supplier master ids; a name without its id is refused. */
  sourcedSupplierId: v.optional(v.id("suppliers")),
  purchaseSupplierId: v.optional(v.id("suppliers")),
});

export function stripOwnershipFields(
  payload: VehicleEditPayload,
): VehicleEditPayload {
  const copy: Record<string, unknown> = { ...payload };
  for (const key of VEHICLE_OWNERSHIP_FIELD_KEYS) delete copy[key];
  return copy as VehicleEditPayload;
}

export type VehicleEditPayload = {
  vin?: string;
  make?: string;
  model?: string;
  year?: number;
  trim?: string;
  mileage?: number;
  color?: string;
  fuelType?: string;
  transmission?: string;
  purchasePrice?: number;
  purchasePaymentMethod?: AcquisitionPaymentMethod;
  bankAccountId?: Id<"bankAccounts">;
  /** SCRUM-717: the creditor of an owned car bought ON_ACCOUNT; never `sourcedFromName`. */
  purchaseSupplierName?: string;
  /** SCRUM-868 P2: the creditor's supplier master id (the name above is the server snapshot). */
  purchaseSupplierId?: Id<"suppliers">;
  minimumProfit?: number;
  sellingPrice?: number;
  status?: string;
  sourceType?: "STOCK" | "SOURCED";
  sourcedFromName?: string;
  /** SCRUM-868 P2: the consignment supplier's master id (the name above is the server snapshot). */
  sourcedSupplierId?: Id<"suppliers">;
  sourceCost?: number;
  notes?: string;
  imageIds?: Id<"_storage">[];
  inspectionStatus?: "NONE" | "SELF_REPORTED";
  accidentDisclosed?: boolean;
  ownerCount?: number;
  dealerGuarantee?: boolean;
};

export type NormalizedVehicleEditPayload = Omit<
  VehicleEditPayload,
  "status"
> & {
  status?: VehicleLifecycleStatus;
};

export function normalizeVehicleEditPayload(
  payload: VehicleEditPayload,
): NormalizedVehicleEditPayload {
  const normalizedStatus = normalizeVehicleStatus(payload.status);
  const { status: _status, ...rest } = payload;
  if (!normalizedStatus) return rest;
  return { ...rest, status: normalizedStatus };
}

export async function validateRequestedAcquisitionBank(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  payload: Pick<VehicleEditPayload, "purchasePaymentMethod" | "bankAccountId">,
) {
  const bankMethod =
    payload.purchasePaymentMethod === "BANK_TRANSFER" ||
    payload.purchasePaymentMethod === "CARD" ||
    payload.purchasePaymentMethod === "CHEQUE";
  if (bankMethod) {
    await requireActiveBankInCurrency(ctx, {
      orgId,
      bankAccountId: payload.bankAccountId,
      currency: await getOrgCurrency(ctx, orgId),
      missingMessage: "Choose the bank account used to purchase this vehicle.",
      currencySubject: "vehicle purchase",
    });
  } else if (payload.bankAccountId) {
    throw new ConvexError(
      "A bank account is only valid for a bank-funded vehicle purchase.",
    );
  }
}

// The direct vehicles.create/update mutations reject a non-integer or
// negative ownerCount via CreateVehicleSchema/UpdateVehicleSchema's zod
// validation; this request/approval path bypasses that schema entirely, so
// an approved request could otherwise persist invalid data straight onto
// the vehicle.
export function assertValidOwnerCount(ownerCount: number | undefined) {
  if (ownerCount === undefined) return;
  if (!Number.isInteger(ownerCount) || ownerCount < 0) {
    throw new ConvexError("Owner count must be a non-negative integer.");
  }
}

export async function submitVehicleRequest(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: {
    orgId: Id<"organizations">;
    payload: Infer<typeof vehicleEditValidator>;
    intake?: Infer<typeof choice>[];
    idempotencyKey?: string;
  },
) {
  const submittedPayload = normalizeVehicleEditPayload(args.payload);
  // SCRUM-868 P2: the request stores the supplier master ids and the names the SERVER read from the
  // master, so the manager approves what will be recorded, not text the requester typed.
  const payload = withServerSupplierNames(
    submittedPayload,
    await resolveIntakeSuppliers(ctx, args.orgId, submittedPayload),
  );
  assertDirectVehicleCreateStatus(payload.status);
  await assertVehicleImagesAllowed(ctx, payload.imageIds);
  assertValidOwnerCount(payload.ownerCount);

  // SCRUM-717 (D-45): the same explicit, coherent ownership decision
  // `vehicles.create` requires — refused here so it never becomes a request a
  // manager is asked to approve.
  assertVehicleIntake(payload);
  assertVehicleCostPrecision(payload, await getOrgCurrency(ctx, args.orgId));
  if (payload.sourceType === "STOCK" && (payload.purchasePrice ?? 0) > 0) {
    await validateRequestedAcquisitionBank(ctx, args.orgId, payload);
  }

  if (args.intake && !args.idempotencyKey)
    throw new ConvexError("Please reopen the vehicle form.");
  // The request only records intent. Financial entries are created on approval.
  // Store a digest so the replay record never duplicates registration details.
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([args.payload, args.intake])),
  );
  return runWithIdempotency(
    ctx,
    {
      orgId: args.orgId,
      actorId: userId,
      operation: "vehicleEdits.requestCreate",
      economic: false,
      idempotencyKey: args.idempotencyKey,
      fingerprint: Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
    },
    async () => {
      const requestId = await ctx.db.insert("vehicleEdits", {
        orgId: args.orgId,
        requestedBy: userId,
        type: "CREATE",
        ...(args.intake
          ? { intake: await prepareFields(ctx, args.orgId, args.intake) }
          : {}),
        payload,
        status: "PENDING",
        createdAt: Date.now(),
      });
      const actorName = await getActorName(ctx);
      await notifyManagers(
        ctx,
        args.orgId,
        "vehicle.create_requested",
        {
          actorName,
          vehicleLabel: `${payload.year} ${payload.make} ${payload.model}`,
        },
        toApprove(args.orgId, requestId),
      );
      return requestId;
    },
  );
}

export async function requestMember(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  userId?: Id<"users">,
) {
  if (!userId || !(await isCurrentMember(ctx, orgId, userId))) return null;
  return ctx.db.get(userId);
}

export async function assertCurrentRequester(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
) {
  if (!(await requestMember(ctx, orgId, userId))) {
    throw new ConvexError(
      "The requester is no longer a member. Reject this request and submit a new one.",
    );
  }
}
