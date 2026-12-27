import { v, ConvexError } from "convex/values";
import { query } from "./_generated/server";
import { mutation } from "./functions";
import { requestedSalePrice, sameSnapshot, pendingPriceDetails } from "./utils/approvalPriceDetails";
import { canReadVehicleCost } from "./utils/vehicleCostVisibility";
import { cashPriceEnabled } from "./utils/cashPricePolicy";
import { cashIntent, cashTerms, checkCashDecision, sameCashTerms } from "./utils/cashPriceApproval";
import { requireOwnedRow, requireTenantAuth } from "./utils/tenancy";
import { AppErrorCode, type AppErrorData, throwAppError } from "./utils/errors";
import { PERMISSIONS } from "./utils/permissions";
import { notifyManagers, notifyUser, getActorName } from "./utils/notifications";
import { getOrgCurrency } from "./accounting/workflowHooks";
import { fromMinorUnits } from "./utils/money";
import { independentPriceActor, priceApproved, profitDecision, requestMatchesTerms, requestsForTerms } from "./utils/profitApproval";
import { assertVehicleNotDeleted, isVehicleDeleted } from "./utils/vehicleLiveness";

// Exported so requestProfitApprovalArgs.test.ts can assert it still matches
// `profitApprovalRequests.wizardSnapshot` in convex/schema.ts. Accepting a field
// here that the table schema does not declare throws an "extra field" mismatch
// at ctx.db.insert, which rolls the whole mutation back — the salesperson's
// approval request silently never persists.
export const wizardSnapshotValidator = v.optional(v.object({
  paymentType: v.string(),
  vehiclePrice: v.number(),
  desiredProfit: v.number(),
  downPayment: v.number(),
  termMonths: v.number(),
  selectedCompanyId: v.optional(v.string()),
  manualProfitRate: v.optional(v.number()),
  manualInsuranceRate: v.optional(v.number()),
  manualExecutionCommission: v.optional(v.number()),
  manualExecutionFees: v.optional(v.number()),
  manualIncludesCommissionInDebt: v.optional(v.boolean()),
}));

export const requestProfitApproval = mutation({
  args: {
    orgId: v.id("organizations"),
    vehicleId: v.id("vehicles"),
    // SCRUM-260: the price to approve. `requestedProfit`/`minimumProfit` remain
    // accepted for clients released before it, but are never authority — the
    // server computes both from the price and the vehicle.
    salePrice: v.optional(v.number()),
    requestedProfit: v.optional(v.number()),
    minimumProfit: v.optional(v.number()),
    wizardSnapshot: wizardSnapshotValidator,
    cashIntent: v.optional(cashIntent),
  },
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]);

    // Verify the vehicle belongs to this org
    const vehicle = await requireOwnedRow(ctx, args.orgId, "vehicles", args.vehicleId, "Vehicle not found in this organization.");
    // SCRUM-641 (D-35): no new approval authority for a deleted car.
    assertVehicleNotDeleted(vehicle);

    const currency = await getOrgCurrency(ctx, args.orgId);
    const decision = profitDecision(vehicle, requestedSalePrice(args, vehicle.sellingPrice), currency);
    if (!decision.required) {
      throw new ConvexError("This price already meets the vehicle's minimum profit, so it needs no approval.");
    }

    if (args.cashIntent && (args.wizardSnapshot || args.salePrice === undefined)) {
      throw new ConvexError("Request a cash price for one vehicle.");
    }
    const cash = args.cashIntent ? await cashTerms(ctx, vehicle, args.cashIntent, decision) : undefined;
    // Match only this tenant, salesperson and intent. Never edit terms a manager may already have seen.
    const candidates = (
      await ctx.db
        .query("profitApprovalRequests")
        .withIndex("by_cash_line", (q) =>
          q.eq("orgId", args.orgId).eq("vehicleId", args.vehicleId).eq("salespersonId", user._id).eq("cash.lineKey", cash?.lineKey)
        )
        .collect()
    ).filter(request => request.status === "PENDING" ||
      (cash && request.cash && !request.cash.quoteId && !request.cash.saleId && priceApproved(request)));

    const identical = candidates.find(
      (request) => sameCashTerms(request.cash, cash) && requestMatchesTerms(request, decision) && sameSnapshot(request.wizardSnapshot, args.wizardSnapshot)
    );
    if (identical) return identical._id;

    const now = Date.now();
    for (const request of candidates) {
      await ctx.db.patch(request._id, { ...(request.status === "PENDING" ? { status: "REJECTED" as const } : {}), supersededAt: now });
    }

    const actorName = await getActorName(ctx);
    const saleLabel = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;

    const requestId = await ctx.db.insert("profitApprovalRequests", {
      orgId: args.orgId,
      vehicleId: args.vehicleId,
      requestedProfit: fromMinorUnits(decision.marginMinor, currency),
      minimumProfit: fromMinorUnits(decision.minimumProfitMinor, currency),
      salePriceMinor: decision.salePriceMinor,
      listPriceMinor: decision.listPriceMinor,
      minimumProfitMinor: decision.minimumProfitMinor,
      currency,
      salespersonId: user._id,
      status: "PENDING",
      cash,
      createdAt: now,
      wizardSnapshot: args.wizardSnapshot,
    });

    await notifyManagers(
      ctx,
      args.orgId,
      "approval.requested",
      { actorName, saleLabel },
      { link: `/${args.orgId}/approvals`, relatedRequestId: requestId }
    );

    return requestId;
  },
});

export const checkPendingApproval = query({
  args: {
    orgId: v.id("organizations"),
    vehicleId: v.id("vehicles"),
  },
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]);

    // Verify the vehicle belongs to this org
    const vehicle = await ctx.db.get(args.vehicleId);
    if (!vehicle || vehicle.orgId !== args.orgId) {
      return null;
    }

    // The vehicle and the approval must independently belong to the requesting org.
    const requests = await ctx.db
      .query("profitApprovalRequests")
      .withIndex("by_org_vehicle_salesperson", (q) =>
        q.eq("orgId", args.orgId).eq("vehicleId", args.vehicleId).eq("salespersonId", user._id)
      )
      .collect();

    if (requests.length === 0) return null;

    // Sort by createdAt desc to get the most recent one
    requests.sort((a, b) => b.createdAt - a.createdAt);
    const latest = requests.find(row => !row.cash);
    if (!latest) return null;
    return latest.status === "APPROVED" && !priceApproved(latest) ? null : latest;
  },
});

/**
 * SCRUM-260: the server's verdict on selling a vehicle at a price, for the
 * screens that gate on it — computed by the same helper the mutations enforce
 * with, so a screen cannot call a price approved that a save would refuse.
 * Never throws: an amount that is not a valid price reads as INVALID.
 */
export const profitApprovalStatus = query({
  args: {
    orgId: v.id("organizations"),
    vehicleId: v.id("vehicles"),
    salePrice: v.number(),
    // Older clients and the pilot check liveness only. Enabled cash intents require an identified buyer.
    livenessOnly: v.optional(v.boolean()),
    cashIntent: v.optional(cashIntent),
  },
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]);
    const vehicle = await ctx.db.get(args.vehicleId);
    if (!vehicle || vehicle.orgId !== args.orgId) return null;
    // SCRUM-641: every soft-deleted car blocks, whatever its status (see vehicleLiveness.ts).
    if (isVehicleDeleted(vehicle)) return { status: "VEHICLE_DELETED" as const };

    const currency = await getOrgCurrency(ctx, args.orgId);
    let decision;
    try {
      decision = profitDecision(vehicle, args.salePrice, currency);
    } catch {
      return { status: "INVALID" as const };
    }
    const figures = args.cashIntent ? {} : {
      margin: fromMinorUnits(decision.marginMinor, currency),
      minimumProfit: fromMinorUnits(decision.minimumProfitMinor, currency),
    };
    if (!decision.required || ((args.livenessOnly || args.cashIntent) && !(args.cashIntent && cashPriceEnabled()))) return { status: "NOT_REQUIRED" as const, ...figures };

    if (args.cashIntent) {
      let terms;
      try {
        terms = await cashTerms(ctx, vehicle, args.cashIntent, decision);
      } catch (error) {
        if (!(error instanceof ConvexError)) console.error("Cash terms read failed", error);
        return { status: "INVALID" as const };
      }
      const latest = await ctx.db.query("profitApprovalRequests")
        .withIndex("by_cash_line", q => q.eq("orgId", args.orgId).eq("vehicleId", args.vehicleId)
          .eq("salespersonId", user._id).eq("cash.lineKey", terms.lineKey)).order("desc").first();
      const mine = latest && latest.supersededAt === undefined && sameCashTerms(latest.cash, terms) &&
        requestMatchesTerms(latest, decision) ? latest : null;
      if (mine && (mine.status !== "APPROVED" || priceApproved(mine))) {
        return { status: mine.status, requestId: mine._id, ...figures };
      }
      return { status: "REQUIRED" as const, ...figures };
    }
    const matching = await requestsForTerms(ctx, args.orgId, vehicle._id, decision);
    if (matching.some(priceApproved)) {
      return { status: "APPROVED" as const, ...figures };
    }
    // The caller's newest request at exactly these terms. A superseded row was
    // replaced by the caller, not refused by a manager, so it reports nothing.
    const mine = matching.find((request) => request.salespersonId === user._id && request.supersededAt === undefined);
    if (mine?.status === "PENDING") return { status: "PENDING" as const, ...figures };
    if (mine?.status === "REJECTED") return { status: "REJECTED" as const, ...figures };
    return { status: "REQUIRED" as const, ...figures };
  },
});

export const respondToApproval = mutation({
  args: {
    orgId: v.id("organizations"),
    requestId: v.id("profitApprovalRequests"),
    status: v.union(v.literal("APPROVED"), v.literal("REJECTED")),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.APPROVE_REQUESTS]);
    const request = await requireOwnedRow(
      ctx, args.orgId, "profitApprovalRequests", args.requestId, "Approval request not found in this organization."
    );

    if (request.status !== "PENDING") {
      throw new ConvexError("This approval request has already been resolved.");
    }

    // The request is proven in-org above; the vehicle it references is not.
    // Without this an approval carrying a foreign vehicle id would put that
    // car's year/make/model into a notification — the same unchecked
    // dereference the list queries now refuse, on the one path that emails the
    // result rather than merely rendering it.
    const vehicle = await ctx.db.get(request.vehicleId);
    const vehicleInOrg = vehicle && vehicle.orgId === args.orgId ? vehicle : null;

    // SCRUM-113. A request is APPROVED only while its vehicle exists in this
    // org and is not soft-deleted: an approval over a vanished car can never be
    // revisited and its resume path points at nothing. REJECTED stays allowed
    // in every one of those states - it is the manager's way to clear the row.
    if (args.status === "APPROVED" && (!vehicleInOrg || vehicleInOrg.isDeleted)) {
      throwAppError(
        AppErrorCode.APPROVAL_VEHICLE_UNAVAILABLE,
        "This vehicle is no longer available in this dealership, so the request can't be approved. Reject it instead."
      );
    }

    if (args.status === "APPROVED" && !independentPriceActor(request.salespersonId, user._id)) {
      throw new ConvexError<AppErrorData<"PRICE_APPROVAL_REQUIRES_OTHER">>({
        code: "PRICE_APPROVAL_REQUIRES_OTHER",
        message: "Someone else must approve the price you requested.",
      });
    }

    if (args.status === "APPROVED" && request.cash && vehicleInOrg) {
      await checkCashDecision(ctx, request, vehicleInOrg);
    }
    await ctx.db.patch(args.requestId, {
      status: args.status,
      approvedBy: user._id,
      notes: args.notes,
      respondedAt: Date.now(),
    });

    const saleLabel = vehicleInOrg
      ? `${vehicleInOrg.year} ${vehicleInOrg.make} ${vehicleInOrg.model}`
      : "the requested sale";
    await notifyUser(
      ctx,
      args.orgId,
      request.salespersonId,
      "approval.responded",
      { saleLabel, status: args.status === "APPROVED" ? "approved" : "rejected" },
      { link: `/${args.orgId}/sales` }
    );
  },
});

export const countPending = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    // Badge count — must never throw and crash the page.
    try {
      await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.APPROVE_REQUESTS]);
    } catch {
      return 0;
    }
    // SCRUM-100: bound on the index. `.filter()` runs *after* the read, so the
    // previous `by_org` + filter loaded every request the org ever created —
    // including each one's `wizardSnapshot` — to produce a single integer.
    const requests = await ctx.db
      .query("profitApprovalRequests")
      .withIndex("by_org_status", (q) => q.eq("orgId", args.orgId).eq("status", "PENDING"))
      .collect();
    return requests.length;
  },
});

export const listPendingApprovals = query({
  args: {
    orgId: v.id("organizations"),
  },
  handler: async (ctx, args) => {
    const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.APPROVE_REQUESTS]);

    // SCRUM-100: bound on the index rather than a post-read filter.
    const requests = await ctx.db
      .query("profitApprovalRequests")
      .withIndex("by_org_status", (q) => q.eq("orgId", args.orgId).eq("status", "PENDING"))
      .collect();

    const disclose = canReadVehicleCost(role);
    // Map to include salesperson details and vehicle details
    const enriched = await Promise.all(
      requests.map(async (row) => {
        const req = pendingPriceDetails(row, disclose);
        const salesperson = await ctx.db.get(req.salespersonId);
        const vehicle = await ctx.db.get(req.vehicleId);
        // A foreign vehicle is never described or actionable. Keep the pending id so the manager can refuse it.
        if (!vehicle || vehicle.orgId !== args.orgId) {
          console.error(
            `[approvals] sanitising approval ${req._id}: vehicle ${req.vehicleId} is not in org ${args.orgId}`
          );
          const { vehicleId: _foreign, ...safe } = req;
          return {
            ...safe,
            salespersonName: salesperson?.name || salesperson?.email || "Unknown",
            vehicleMakeModel: "Unknown Vehicle",
            vehicleVin: "N/A",
          };
        }
        return {
          ...req,
          salespersonName: salesperson?.name || salesperson?.email || "Unknown",
          vehicleMakeModel: `${vehicle.make} ${vehicle.model} ${vehicle.year}`,
          vehicleVin: vehicle.vin,
        };
      })
    );

    return enriched;
  },
});

// Returns the calling salesperson's own non-rejected approval requests from the last 7 days.
// Used to surface "Pending Deals" on the sales page so they can resume after approval.
export const cancelMyApproval = mutation({
  args: {
    orgId: v.id("organizations"),
    requestId: v.id("profitApprovalRequests"),
  },
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]);

    const request = await requireOwnedRow(
      ctx, args.orgId, "profitApprovalRequests", args.requestId, "Approval request not found."
    );
    if (request.salespersonId !== user._id) {
      throw new ConvexError("You can only cancel your own approval requests.");
    }
    if (request.status !== "PENDING") {
      throw new ConvexError("Only pending requests can be cancelled.");
    }

    await ctx.db.patch(args.requestId, { status: "REJECTED", ...(request.cash ? { supersededAt: Date.now() } : {}) });
  },
});

export const listMyPendingApprovals = query({
  // ⚠️ The 7-day window is derived from the SERVER clock, deliberately.
  //
  // An earlier revision let the caller pass its own clock so that identical
  // query arguments would let Convex reuse a cached result. Flooring that value
  // stopped it widening the window, but not narrowing it: a browser clock two
  // days fast produced a five-day window, and the approvals that silently
  // vanished were APPROVED ones — precisely the rows the sales page turns into
  // "Resume Deal". A skewed client clock is an ordinary condition, not an
  // attack, and losing a salesperson's resumable deal is not an acceptable
  // failure mode for a caching optimisation.
  //
  // Keeping the cutoff server-authoritative also removes the deploy-ordering
  // hazard a new required argument introduced. The caching question is real but
  // it is a separate change, to be measured on its own.
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]);

    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;

    // SCRUM-100. `orgId` leads the index because it is the tenant boundary:
    // `by_salesperson` keys on a global user id, so this previously returned the
    // approvals of every org the caller belongs to — margins, wizard snapshots
    // and the other dealership's vehicles included.
    const recentInOrg = await ctx.db
      .query("profitApprovalRequests")
      .withIndex("by_org_salesperson_createdAt", (q) =>
        q.eq("orgId", args.orgId).eq("salespersonId", user._id).gt("createdAt", cutoff)
      )
      .collect();

    // Kept in JS on purpose: the predicate is `!== "REJECTED"`, i.e. PENDING or
    // APPROVED, because APPROVED rows are what the sales page resumes from. It
    // runs over an already tenant- and week-bounded set.
    //
    // ⚠️ The sort restores the ORDER the previous implementation produced, and
    // it is not cosmetic. Convex appends `_creationTime` to every index as the
    // final ordering field, so the old `by_salesperson` read — salesperson fixed
    // by equality — returned rows in insertion order. This index fixes org and
    // salesperson and then ranges on `createdAt`, so it would otherwise return
    // them in `createdAt` order instead. `createdAt` is an application field and
    // need not agree with insertion order, and `sales/page.tsx` renders this
    // list with a bare `.map()`, so the difference is visible on screen.
    // Sorting a set already bounded to one salesperson's last seven days is
    // cheap; changing what the salesperson sees is not.
    const recent = recentInOrg
      .filter(r => !r.cash && (r.status === "PENDING" || priceApproved(r)))
      .sort((a, b) => a._creationTime - b._creationTime);

    const enriched = await Promise.all(recent.map(async (r) => {
      const vehicle = await ctx.db.get(r.vehicleId);
      // ⚠️ The approval row is proven in-org by the index range above; the
      // vehicle it points at is not. `requestProfitApproval` refuses a foreign
      // vehicle, so a malformed reference should not exist — but "should not
      // exist" is an argument about reachability, and this is a confidentiality
      // read.
      //
      // The row is DROPPED rather than described as "Unknown Vehicle", and the
      // difference is not cosmetic. An earlier version masked only the summary
      // while `...r` still spread the foreign `vehicleId` to the client, and
      // `sales/page.tsx` hands exactly that id to
      // `buildInitialDraftFromApproval` when a salesperson resumes. Masking the
      // label while leaving the identifier live hid the evidence instead of
      // closing the hole.
      //
      // Dropping loses nothing usable: there is no legitimate way to resume a
      // deal on a car this dealership does not have, so the row is unactionable
      // by definition. It is logged server-side because silently discarding a
      // row is only acceptable if someone can find out it happened.
      if (!vehicle || vehicle.orgId !== args.orgId) {
        console.error(
          `[approvals] dropping approval ${r._id}: vehicle ${r.vehicleId} is not in org ${args.orgId}`
        );
        return null;
      }
      return {
        ...r,
        vehicleSummary: `${vehicle.year} ${vehicle.make} ${vehicle.model}`,
      };
    }));

    return enriched.filter((r): r is NonNullable<typeof r> => r !== null);
  },
});
