import { describe, expect, it, vi } from "vitest";
import { setup as setupFixture } from "../test-utils/vehicleEditsFixture";
import { api, internal } from "./_generated/api";

const setup = () => setupFixture(import.meta.glob("./**/*.*s"));

describe("Vehicle equipment approval", () => {
  const payload = {
    make: "Example",
    model: "Sample",
    year: 2022,
    color: "Silver",
    mileage: 0,
    fuelType: "Electric",
    transmission: "Automatic",
    sellingPrice: 13000,
    status: "AVAILABLE",
    sourceType: "STOCK" as const,
  };
  const sunroof = { code: 12, value: "Yes" };
  const field = {
    entityType: "vehicle" as const,
    fieldName: "Sunroof",
    fieldKey: "sunroof",
    fieldType: "text" as const,
    isActive: true,
    isRequired: false,
    order: 1,
  };
  it("refuses partial matches when field definitions exceed the bounded scan", async () => {
    const { t, orgId, asSalesperson } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < 257; i++) {
        await ctx.db.insert("orgCustomFields", {
          ...field,
          orgId,
          fieldName: "Example " + i,
          fieldKey: "example_" + i,
        });
      }
    });
    const targets = await asSalesperson.query(api.vehicleAssist.targets, {
      orgId,
    });
    expect(
      targets.find((target) => target.code === sunroof.code)?.blocked,
    ).toBe(true);
    await expect(
      asSalesperson.mutation(api.vehicleEdits.requestCreate, {
        orgId,
        payload,
        intake: [sunroof],
        idempotencyKey: "oversized-field-definitions",
      }),
    ).rejects.toThrow();
    expect(
      await t.run((ctx) => ctx.db.query("vehicleEdits").first()),
    ).toBeNull();
  });
  it("blocks photo provider access in a configured pilot preview", async () => {
    const { t, orgId, salespersonId, asSalesperson } = await setup();
    await t.run(async (ctx) => {
      const settings = {
        draftsEnabled: true,
        updatedAt: Date.now(),
        updatedBy: salespersonId,
      };
      await ctx.db.insert("aiSettings", settings);
      await ctx.db.insert("aiOrgSettings", { orgId, ...settings });
      await ctx.db.insert("aiProviderKeys", {
        provider: "anthropic",
        ciphertext: "sealed",
        iv: "iv",
        last4: "test",
        keyVersion: 1,
        setAt: Date.now(),
        setBy: salespersonId,
      });
    });
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);
    vi.stubEnv("VEHICLE_PHOTO_PILOT_ORG_IDS", orgId);
    vi.stubEnv("AUTOFLOW_DEPLOYMENT_CLASS", "preview");
    vi.stubEnv(
      "CONVEX_CLOUD_URL",
      "https://synthetic-intake-preview.convex.cloud",
    );
    try {
      expect(
        await asSalesperson.query(api.vehicleAssist.photoAvailable, { orgId }),
      ).toBe(false);
      expect(
        await asSalesperson.mutation(internal.vehicleAssist.preparePhoto, {
          orgId,
        }),
      ).toBeNull();
      expect(
        await asSalesperson.action(api.vehicleAssist.identify, {
          orgId,
          jpeg: "/9j/" + "A".repeat(128),
          carPhotoConfirmed: true,
        }),
      ).toBeNull();
      expect(providerFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it("keeps photo processing off outside the pilot while allowing catalog lookup", async () => {
    const { orgId, asSalesperson } = await setup();
    expect(
      await asSalesperson.query(api.vehicleAssist.photoAvailable, { orgId }),
    ).toBe(false);
    expect(
      await asSalesperson.action(api.vehicleAssist.identify, {
        orgId,
        jpeg: "/9j/" + "A".repeat(128),
        carPhotoConfirmed: true,
      }),
    ).toBeNull();
    const versions = await asSalesperson.query(api.vehicleAssist.catalog, {
      orgId,
      make: "Changan",
      model: "e-star",
      year: 2022,
      confirmed: true,
    });
    expect(versions.length).toBeGreaterThan(1);
  });
  it("redacts a departed requester and refuses approval while leaving rejection available", async () => {
    const { t, orgId, asManager, asSalesperson, salespersonId, managerRoleId } =
      await setup();
    const requestId = await asSalesperson.mutation(
      api.vehicleEdits.requestCreate,
      { orgId, payload },
    );
    await t.run(async (ctx) => {
      await ctx.db.patch(managerRoleId, {
        permissions: ["view:vehicles", "edit:vehicles", "create:vehicles"],
      });
      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_org_user", (q) =>
          q.eq("orgId", orgId).eq("userId", salespersonId),
        )
        .unique();
      if (!membership) throw new Error("Missing test membership");
      await ctx.db.delete(membership._id);
    });
    expect(
      (await asManager.query(api.vehicleEdits.listPending, { orgId }))[0]?.user,
    ).toBeNull();
    await expect(
      asManager.mutation(api.vehicleEdits.resolve, {
        orgId,
        requestId,
        status: "APPROVED",
        reviewedIntake: true,
      }),
    ).rejects.toThrow("The requester is no longer a member");
    expect((await t.run((ctx) => ctx.db.get(requestId)))?.status).toBe(
      "PENDING",
    );
    await asManager.mutation(api.vehicleEdits.resolve, {
      orgId,
      requestId,
      status: "REJECTED",
    });
    expect((await t.run((ctx) => ctx.db.get(requestId)))?.status).toBe(
      "REJECTED",
    );
  });
  it("redacts foreign names in vehicle history", async () => {
    const { t, orgId, asManager, vehicleId } = await setup();
    await t.run(async (ctx) => {
      const foreign = await ctx.db.insert("users", {
        name: "Foreign",
        clerkId: "elsewhere",
        email: "test@example.com",
      });
      await ctx.db.insert("vehicleEdits", {
        orgId,
        vehicleId,
        type: "UPDATE",
        requestedBy: foreign,
        resolvedBy: foreign,
        status: "APPROVED",
        payload: { make: "Example" },
        createdAt: Date.now(),
      });
    });
    const [edit] = await asManager.query(api.vehicleEdits.getHistory, {
      orgId,
      vehicleId,
    });
    expect(edit?.requestedByName).toBe("Unknown");
    expect(edit?.resolvedByName).toBeUndefined();
  });
  it("refuses a linked foreign manager role for photo access and approval", async () => {
    const { t, orgId, asSalesperson, asManager, managerRoleId } = await setup();
    const requestId = await asSalesperson.mutation(
      api.vehicleEdits.requestCreate,
      {
        orgId,
        payload,
        intake: [sunroof],
        idempotencyKey: "bad-role",
      },
    );
    const other = await t.run((ctx) =>
      ctx.db.insert("organizations", { name: "Other", createdAt: Date.now() }),
    );
    await t.run((ctx) =>
      ctx.db.patch(managerRoleId, {
        orgId: other,
        permissions: ["view:vehicles", "edit:vehicles", "create:vehicles"],
      }),
    );
    await expect(
      asManager.mutation(api.vehicleEdits.resolve, {
        orgId,
        requestId,
        status: "APPROVED",
        reviewedIntake: true,
      }),
    ).rejects.toThrow();
    await expect(
      asManager.query(api.vehicleAssist.photoAvailable, { orgId }),
    ).rejects.toThrow();
    expect((await t.run((ctx) => ctx.db.get(requestId)))?.status).toBe(
      "PENDING",
    );
  });
  it("refuses a deleting organization consistently for photo availability and preparation", async () => {
    const { t, orgId, asSalesperson } = await setup();
    await t.run((ctx) =>
      ctx.db.patch(orgId, { deletionRequestedAt: Date.now() }),
    );
    expect(
      await asSalesperson.query(api.vehicleAssist.photoAvailable, { orgId }),
    ).toBe(false);
    expect(
      await asSalesperson.mutation(internal.vehicleAssist.preparePhoto, {
        orgId,
      }),
    ).toBeNull();
  });
  it("replays a lost response once and rejects a changed approval under the same key", async () => {
    const { t, orgId, asSalesperson, asManager } = await setup();
    const submit = {
      orgId,
      payload,
      intake: [sunroof],
      idempotencyKey: "review-retry-1",
    };
    const requestId = await asSalesperson.mutation(
      api.vehicleEdits.requestCreate,
      submit,
    );
    expect(
      await asSalesperson.mutation(api.vehicleEdits.requestCreate, submit),
    ).toBe(requestId);
    expect(
      await t.run((ctx) => ctx.db.query("vehicleEdits").collect()),
    ).toHaveLength(1);
    await expect(
      asSalesperson.mutation(api.vehicleEdits.requestCreate, {
        ...submit,
        intake: [{ code: 43, value: "4" }],
      }),
    ).rejects.toThrow("different request content");
    await asManager.mutation(api.vehicleEdits.resolve, {
      orgId,
      requestId,
      status: "REJECTED",
    });
    expect(
      await asSalesperson.mutation(api.vehicleEdits.requestCreate, submit),
    ).toBe(requestId);
    expect(
      await asManager.query(api.vehicleEdits.listPending, { orgId }),
    ).toHaveLength(0);
    expect(
      await asSalesperson.mutation(api.vehicleEdits.requestCreate, {
        ...submit,
        idempotencyKey: "review-new-2",
      }),
    ).not.toBe(requestId);
  });
  it(
    "approves one vehicle and its existing and new fields in one decision",
    { timeout: 20000 },
    async () => {
      const { t, orgId, asManager, asSalesperson, managerRoleId } =
        await setup();
      const fieldId = await t.run((ctx) =>
        ctx.db.insert("orgCustomFields", { ...field, orgId }),
      );
      const targets = await asSalesperson.query(api.vehicleAssist.targets, {
        orgId,
      });
      expect(targets[12]).toMatchObject({
        fieldId,
        existing: true,
        blocked: false,
      });
      const requestId = await asSalesperson.mutation(
        api.vehicleEdits.requestCreate,
        {
          orgId,
          payload,
          idempotencyKey: "review-approval",
          intake: [
            { ...sunroof, fieldId },
            { code: 45, value: "42.1" },
          ],
        },
      );
      const resolve = () =>
        asManager.mutation(api.vehicleEdits.resolve, {
          orgId,
          requestId,
          status: "APPROVED",
          reviewedIntake: true,
        });
      await expect(resolve()).rejects.toThrow("Manager approval is required.");
      expect(
        await t.run((ctx) => ctx.db.query("vehicles").collect()),
      ).toHaveLength(1);
      expect((await t.run((ctx) => ctx.db.get(requestId)))?.status).toBe(
        "PENDING",
      );
      await t.run((ctx) =>
        ctx.db.patch(managerRoleId, {
          permissions: [
            "view:vehicles",
            "edit:vehicles",
            "create:vehicles",
            "manage:users",
          ],
        }),
      );
      await expect(
        asManager.mutation(api.vehicleEdits.resolve, {
          orgId,
          requestId,
          status: "APPROVED",
        }),
      ).rejects.toThrow("Review the proposed vehicle fields");
      expect((await t.run((ctx) => ctx.db.get(requestId)))?.status).toBe(
        "PENDING",
      );
      expect(
        await t.run((ctx) => ctx.db.query("vehicles").collect()),
      ).toHaveLength(1);
      expect(
        await t.run((ctx) => ctx.db.query("orgCustomFieldValues").collect()),
      ).toHaveLength(0);
      await resolve();
      const values = await t.run((ctx) =>
        ctx.db.query("orgCustomFieldValues").collect(),
      );
      expect(values).toHaveLength(2);
      expect(values.find((v) => v.fieldId === fieldId)?.value).toBe("Yes");
      expect(new Set(values.map((v) => v.entityId)).size).toBe(1);
      expect(
        await t.run((ctx) => ctx.db.query("orgCustomFields").collect()),
      ).toHaveLength(2);
      await expect(resolve()).rejects.toThrow();
    },
  );
  it("rejects foreign IDs, duplicate and malformed values and stale new-field approvals", async () => {
    const { t, orgId, asManager, asSalesperson, managerRoleId } = await setup();
    const other = await t.run((ctx) =>
      ctx.db.insert("organizations", { name: "Other", createdAt: Date.now() }),
    );
    const fieldId = await t.run((ctx) =>
      ctx.db.insert("orgCustomFields", { ...field, orgId: other }),
    );
    for (const intake of [
      [{ ...sunroof, fieldId }],
      [sunroof, sunroof],
      [{ code: 43, value: "free text" }],
    ]) {
      await expect(
        asSalesperson.mutation(api.vehicleEdits.requestCreate, {
          orgId,
          payload,
          intake,
          idempotencyKey: "invalid",
        }),
      ).rejects.toThrow();
    }
    const requestId = await asSalesperson.mutation(
      api.vehicleEdits.requestCreate,
      { orgId, payload, intake: [sunroof], idempotencyKey: "stale" },
    );
    await t.run((ctx) =>
      ctx.db.patch(managerRoleId, {
        permissions: [
          "view:vehicles",
          "edit:vehicles",
          "create:vehicles",
          "manage:users",
        ],
      }),
    );
    await t.run((ctx) => ctx.db.insert("orgCustomFields", { ...field, orgId }));
    await expect(
      asManager.mutation(api.vehicleEdits.resolve, {
        orgId,
        requestId,
        status: "APPROVED",
        reviewedIntake: true,
      }),
    ).rejects.toThrow("review the vehicle fields");
    await asManager.mutation(api.vehicleEdits.resolve, {
      orgId,
      requestId,
      status: "REJECTED",
    });
    expect(
      await t.run((ctx) => ctx.db.query("orgCustomFieldValues").collect()),
    ).toHaveLength(0);
    expect(
      await t.run((ctx) => ctx.db.query("vehicles").collect()),
    ).toHaveLength(1);
  });
});
