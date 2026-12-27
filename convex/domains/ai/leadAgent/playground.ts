import { v, type Infer } from "convex/values";
import type { Id } from "../../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../../_generated/server";
import { rateLimiter } from "../../../rateLimit";
import { inventoryTables } from "../../../schema/inventory.schema";
import { isBeingDeleted, readMasterSwitch } from "../settings";
import { requireAuth, isSuperAdminUser, requireOwnedRow, requireTenantAuth } from "../../../utils/tenancy";
import { isSystemOwnerRole, PERMISSIONS } from "../../../utils/permissions";
import { AppErrorCode, throwAppError } from "../../../utils/errors";
import { hasCurrentTenantRole } from "../../../utils/impersonationEligibility";
import { readOrgSettings } from "../../../utils/socialDmAccess";
import { requirePlanFeature } from "../../../utils/subscriptionFeatures";
import { supplierVehicleLabel } from "../../../utils/supplierNavigation";
import { dealershipToday } from "../expenseProposalRequest";
import { readSealedProviderKey } from "../keyStore";
import { decideLeadReply } from "./decideLeadReply";
import { normalizeLeadMessage } from "./leadReading";
import { leadShadowJobValidator, readCustomerMessage, vehicleFacts } from "./shadowJob";

const MAX_TEST_INPUT_LENGTH = 4000;
const failure = v.union(v.literal("unavailable"), v.literal("limit"), v.literal("failed"), v.literal("invalid"));
const refused = v.object({ ok: v.literal(false), reason: failure });

export const playgroundTurnResult = v.union(
  refused,
  v.object({ ok: v.literal(true), text: v.string(), handover: v.boolean() }),
);

export const playgroundTurnContext = v.union(
  refused,
  v.object({
    ok: v.literal(true),
    job: leadShadowJobValidator.members[1],
    vehicle: v.union(v.null(), v.object({
      make: v.string(), model: v.string(), year: v.number(), status: inventoryTables.vehicles.validator.fields.status, mileage: v.number(),
      color: v.string(), transmission: v.string(), inspectionPassed: v.boolean(),
    })),
    dealership: v.object({ name: v.string(), address: v.union(v.string(), v.null()), hours: v.null() }),
  }),
);

async function requirePlaygroundAccess(ctx: QueryCtx | MutationCtx, orgId: Id<"organizations">): Promise<boolean> {
  const user = await requireAuth(ctx);
  const org = await ctx.db.get(orgId);
  if (!org || org.suspended || isBeingDeleted(org)) {
    throwAppError(AppErrorCode.FORBIDDEN, "The test chat is unavailable for this dealership.");
  }
  if (isSuperAdminUser(user)) return true;
  const auth = await requireTenantAuth(ctx, orgId, [PERMISSIONS.EDIT_LEADS]);
  if (!await hasCurrentTenantRole(ctx, auth)) {
    throwAppError(AppErrorCode.FORBIDDEN, "The test chat is unavailable for this dealership.");
  }
  await requirePlanFeature(ctx, orgId, "socialInbox");
  const { role } = auth;
  return isSystemOwnerRole(role) || role.permissions.includes(PERMISSIONS.VIEW_VEHICLES);
}

export async function listPlaygroundCars(ctx: QueryCtx, orgId: Id<"organizations">) {
  if (!await requirePlaygroundAccess(ctx, orgId)) return [];
  const cars = await ctx.db.query("vehicles")
    .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", "AVAILABLE"))
    .order("desc")
    .take(30);
  return cars.filter((car) => !car.isDeleted).map((car) => ({ id: car._id, label: supplierVehicleLabel(car) }));
}

export async function beginPlaygroundTurn(ctx: MutationCtx, { orgId, vehicleId }: {
  orgId: Id<"organizations">;
  vehicleId?: Id<"vehicles">;
}): Promise<Infer<typeof playgroundTurnContext>> {
  const canUseCars = await requirePlaygroundAccess(ctx, orgId);
  if (!await readMasterSwitch(ctx)) return { ok: false, reason: "unavailable" };
  if (vehicleId && !canUseCars) return { ok: false, reason: "unavailable" };
  const vehicle = vehicleId ? await requireOwnedRow(ctx, orgId, "vehicles", vehicleId) : null;
  if (vehicle?.isDeleted) return { ok: false, reason: "unavailable" };
  const [sealedKey, settings, today] = await Promise.all([
    readSealedProviderKey(ctx, "anthropic"),
    readOrgSettings(ctx, orgId),
    dealershipToday(ctx, orgId, Date.now()),
  ]);
  if (!sealedKey) return { ok: false, reason: "unavailable" };
  const cap = await rateLimiter.limit(ctx, "leadAgentPlaygroundDaily", { key: orgId });
  if (!cap.ok) return { ok: false, reason: "limit" };
  return {
    ok: true,
    job: { ok: true, sealedKey, today },
    vehicle: vehicle ? vehicleFacts(vehicle) : null,
    dealership: { name: settings?.dealershipName ?? "", address: settings?.dealershipAddress ?? null, hours: null },
  };
}

/** Only a display response leaves the action. There is no customer, social event, or delivery step. */
export async function runPlaygroundTurn({ text, isFirstReply, begin }: {
  text: string;
  isFirstReply: boolean;
  begin: () => Promise<Infer<typeof playgroundTurnContext>>;
}): Promise<Infer<typeof playgroundTurnResult>> {
  if (text.length > MAX_TEST_INPUT_LENGTH) return { ok: false, reason: "invalid" };
  const message = normalizeLeadMessage(text);
  if (!message) return { ok: false, reason: "invalid" };
  try {
    const context = await begin();
    if (!context.ok) return context;
    const outcome = await readCustomerMessage({ job: context.job, text: message });
    if (outcome.status !== "read") return { ok: false, reason: "failed" };
    const result = decideLeadReply({
      reading: outcome.reading,
      locale: outcome.locale,
      vehicle: context.vehicle,
      dealership: context.dealership,
      withinHours: true,
      isFirstReply,
    });
    return { ok: true, text: result.text, handover: result.handover };
  } catch (error: unknown) {
    console.error("[leadAgent] Playground turn failed", error instanceof Error ? error.name : "unknown");
    return { ok: false, reason: "failed" };
  }
}
