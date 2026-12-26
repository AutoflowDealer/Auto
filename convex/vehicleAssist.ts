import { v, ConvexError } from "convex/values";
import { action, query, type QueryCtx } from "./_generated/server";
import { internalMutation } from "./functions";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireTenantAuth } from "./utils/tenancy";
import { PERMISSIONS, isSystemOwnerRole } from "./utils/permissions";
import {
  isAiDraftEnabledForOrg,
  isBeingDeleted,
  readSealedProviderKey,
  sealedProviderKeyValidator,
  openSealedKey,
  createClient,
  ANTHROPIC_LEAD_READING_MODEL,
} from "./domains/ai";
import { rateLimiter } from "./rateLimit";
import { isEgressSinkActive, sinkEgress } from "./utils/egressSink";
import { getValidatedEnv, vehiclePhotoPilotOrgs } from "./utils/env";
import {
  lookup,
  parsePhoto,
  photoInstructions,
} from "./carIntake/lookup.shared";
import { assertIntakeRole, fieldTargets } from "./carIntake/proposals.shared";
import type { CarGuess } from "../lib/carIntake/fields";

function check(
  orgId: Id<"organizations">,
  { user, role }: Awaited<ReturnType<typeof requireTenantAuth>>,
) {
  assertIntakeRole(orgId, role);
  if (
    !isSystemOwnerRole(role) &&
    !role.permissions.includes(PERMISSIONS.CREATE_VEHICLES) &&
    !role.permissions.includes(PERMISSIONS.CREATE_VEHICLES_REQUEST)
  )
    throw new ConvexError("You cannot add vehicles here.");
  return user._id;
}

const fields = v.array(v.object({ code: v.number(), value: v.string() }));
const codes = v.array(v.number());
const optionalText = v.optional(v.string());

export const catalog = query({
  returns: v.array(
    v.object({
      market: v.union(v.literal("CN"), v.literal("US")),
      trim: v.string(),
      fuelType: v.string(),
      transmission: v.string(),
      facts: fields,
      standard: codes,
      optional: codes,
      listed: codes,
    }),
  ),
  args: {
    orgId: v.id("organizations"),
    make: v.string(),
    model: v.string(),
    year: v.number(),
    confirmed: v.literal(true),
  },
  handler: async (ctx, args) => {
    check(
      args.orgId,
      await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]),
    );
    return lookup(args.make, args.model, args.year);
  },
});

export const targets = query({
  returns: v.array(
    v.object({
      code: v.number(),
      name: v.string(),
      blocked: v.boolean(),
      existing: v.boolean(),
      fieldId: v.optional(v.id("orgCustomFields")),
      yes: optionalText,
    }),
  ),
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    check(
      orgId,
      await requireTenantAuth(ctx, orgId, [PERMISSIONS.VIEW_VEHICLES]),
    );
    return fieldTargets(ctx, orgId);
  },
});

// Enabling inbox AI alone never authorizes sending vehicle pictures.
export async function canIdentifyVehiclePhoto(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
) {
  if (isEgressSinkActive()) return false;
  const pilot = vehiclePhotoPilotOrgs();
  if (!pilot.split(",").some((id) => id.trim() === orgId)) return false;
  const org = await ctx.db.get(orgId);
  return (
    !!org && !isBeingDeleted(org) && (await isAiDraftEnabledForOrg(ctx, orgId))
  );
}
export const photoAvailable = query({
  returns: v.boolean(),
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    check(
      orgId,
      await requireTenantAuth(ctx, orgId, [PERMISSIONS.VIEW_VEHICLES]),
    );
    return canIdentifyVehiclePhoto(ctx, orgId);
  },
});

export const preparePhoto = internalMutation({
  args: { orgId: v.id("organizations") },
  returns: v.union(v.null(), sealedProviderKeyValidator),
  handler: async (ctx, { orgId }) => {
    const userId = check(
      orgId,
      await requireTenantAuth(ctx, orgId, [PERMISSIONS.VIEW_VEHICLES]),
    );
    if (!(await canIdentifyVehiclePhoto(ctx, orgId))) return null;
    const user = await rateLimiter.limit(ctx, "aiDraftRequestUser", {
      key: orgId + ":" + userId,
    });
    if (
      !user.ok ||
      !(await rateLimiter.limit(ctx, "aiDraftRequest", { key: orgId })).ok
    )
      return null;
    return readSealedProviderKey(ctx, "anthropic");
  },
});

// The client confirms the crop. It cannot attest the contents of arbitrary JPEGs.
export const identify = action({
  returns: v.union(
    v.null(),
    v.object({
      make: optionalText,
      model: optionalText,
      year: v.optional(v.number()),
      trim: optionalText,
      color: optionalText,
      fuelType: optionalText,
      transmission: optionalText,
      fields,
    }),
  ),
  args: {
    orgId: v.id("organizations"),
    jpeg: v.string(),
    carPhotoConfirmed: v.literal(true),
  },
  handler: async (
    ctx,
    { orgId, jpeg },
  ): Promise<Omit<CarGuess, "vin"> | null> => {
    if (
      jpeg.length > 1500000 ||
      jpeg.length < 100 ||
      jpeg.length % 4 ||
      !jpeg.startsWith("/9j/") ||
      !/^[A-Za-z0-9+/]+=*$/.test(jpeg)
    )
      return null;
    if (sinkEgress("ai", "vehicleAssist.identify")) return null;
    try {
      const sealed = await ctx.runMutation(
        internal.vehicleAssist.preparePhoto,
        { orgId },
      );
      if (!sealed) return null;
      const secret = await openSealedKey(
        sealed,
        getValidatedEnv().AI_KEY_ENCRYPTION_KEY,
      );
      const result = await createClient(secret, 0).messages.create({
        model: ANTHROPIC_LEAD_READING_MODEL,
        max_tokens: 512,
        system: photoInstructions,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: "image/jpeg",
                  data: jpeg,
                },
              },
              { type: "text", text: "Suggest the visible car details." },
            ],
          },
        ],
      });
      return result.stop_reason === "end_turn"
        ? parsePhoto(
            result.content
              .map((p) => (p.type === "text" ? p.text : ""))
              .join(""),
          )
        : null;
    } catch {
      console.error("Vehicle photo recognition unavailable");
      return null;
    }
  },
});
