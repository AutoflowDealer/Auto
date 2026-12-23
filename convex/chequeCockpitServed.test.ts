/**
 * SCRUM-974 D1: what the deal page is served about its cheque, for each mix of the permissions that decide it
 * (docs/adr/2026-12-22-scrum974-cheque-identity.md). The commands themselves are in chequeReviewedState.test.ts.
 */
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { PERMS, reviewedChequeFixture } from "../test-utils/reviewedChequeFixture";

const MODULES = import.meta.glob("./**/*.ts");
const { dealCheque, insertCopy } = reviewedChequeFixture(MODULES);
type DealCheque = Awaited<ReturnType<typeof dealCheque>>;
/** The cockpit's two answers about the deal's cheque: the live one, and the one an attestation would name. */
const served = async (d: DealCheque, as = d.owner.as) =>
  (await as.query(api.applications.dealCockpit, { orgId: d.orgId, applicationId: d.applicationId }))!.fcCheque;
/** A deal whose live cheque is a legacy one with no recorded face. */
async function legacyDeal(tag: string) {
  const d = await dealCheque(tag, false);
  await d.t.run((ctx) => ctx.db.patch(d.first._id, { amountMinor: undefined, currency: undefined }));
  return d;
}

describe("what each mix of permissions is served about the cheque", () => {
  type Seen = "none" | "paper" | "face";
  // [who, live cheque, attestation target]. "paper" = id, status, bank and number with the face not shown.
  test.each([
    ["viewer", "none", "none"],
    ["confirmer", "paper", "none"],
    ["blindManager", "paper", "paper"],
    ["financeViewer", "face", "none"],
    ["blindBoth", "paper", "paper"],
    ["financeManager", "face", "face"],
    ["financeConfirmer", "face", "none"],
    ["reviewer", "face", "face"],
  ] as const)("%s: live %s, attestation target %s", async (who, liveSeen, targetSeen) => {
    const d = await legacyDeal(`mix-${who.toLowerCase()}`);
    const paper = { id: d.first._id, status: "HELD", bank: "Arab Bank", chequeNumber: `mix-${who.toLowerCase()}-1` };
    const shape = (seen: Seen) => ({ ...paper, face: seen === "face" ? null : "NOT_SHOWN" });
    const answer = await served(d, d.actors[who].as);
    expect(answer.live).toEqual(liveSeen === "none" ? { kind: "HIDDEN" } : { kind: "ONE", ...shape(liveSeen) });
    expect(answer.attestTarget).toEqual(targetSeen === "none" ? null : shape(targetSeen));
  });

  test("with two live cheques the target is still served, and its holder without finance access can attest it", async () => {
    const d = await legacyDeal("target-two");
    await insertCopy(d, { amountMinor: 100_000, currency: "JOD" });
    const { live, attestTarget } = await served(d, d.actors.blindManager.as);
    expect(live).toEqual({ kind: "MANY" });
    expect(attestTarget).toEqual({
      id: d.first._id, status: "HELD", bank: "Arab Bank", chequeNumber: "target-two-1", face: "NOT_SHOWN",
    });
    await d.actors.blindManager.as.mutation(api.applications.attestChequeFace, {
      orgId: d.orgId, chequeId: attestTarget!.id, faceAmount: "1", note: "read", expectedStatus: attestTarget!.status,
    });
    expect((await d.cheque(d.first._id))!.amountMinor).toBe(1000);
  });

  test("a finance manager without finance access is served the cheque while only correct is available", async () => {
    const d = await dealCheque("correct-only", false);
    expect(await served(d, d.actors.blindManager.as)).toEqual({
      live: { kind: "ONE", id: d.first._id, status: "HELD", bank: "Arab Bank", chequeNumber: "correct-only-1", face: "NOT_SHOWN" },
      attestTarget: null,
    });
    await d.t.run(async (ctx) => {
      await ctx.db.patch(d.first._id, { status: "CANCELLED" });
    });
    expect((await served(d, d.actors.blindManager.as)).live).toEqual({ kind: "NONE" });
  });

  test("a finance manager without finance access is served nothing while neither attest nor correct is available", async () => {
    const two = await dealCheque("neither-two", false);
    await insertCopy(two);
    const hidden = { live: { kind: "HIDDEN" }, attestTarget: null };
    expect(await served(two, two.actors.blindManager.as)).toEqual(hidden);
    expect((await served(two, two.actors.confirmer.as)).live).toEqual({ kind: "MANY" });
    // A cleared, unconfirmed cheque waits for accounting review: the screen offers neither action.
    const cleared = await dealCheque("neither-cleared", false);
    await cleared.t.run((ctx) => ctx.db.patch(cleared.first._id, { status: "CLEARED" }));
    expect(await served(cleared, cleared.actors.blindManager.as)).toEqual(hidden);
  });

  test("a system owner without an explicit manage:finance is still served the attestation target", async () => {
    const d = await legacyDeal("target-owner");
    await d.t.run(async (ctx) => {
      for (const role of (await ctx.db.query("roles").collect()).filter((row) => row.name === "OWNER")) {
        await ctx.db.patch(role._id, { permissions: role.permissions.filter((permission) => permission !== "manage:finance") });
      }
    });
    expect((await served(d)).attestTarget).toMatchObject({ id: d.first._id, face: null });
  });

  test("a held and a deposited cheque leave only correct, and its manager without finance access is told there are two", async () => {
    const d = await dealCheque("held-deposited", false);
    await insertCopy(d, { status: "DEPOSITED" });
    const view = (await d.actors.blindManager.as.query(api.applications.dealCockpit, {
      orgId: d.orgId, applicationId: d.applicationId,
    }))!;
    expect(view.expectedPaymentCorrectable).toBe(true);
    // MANY is what the correct window refuses to send from (dealChequeReviewedFields.test.tsx).
    expect(view.fcCheque).toEqual({ live: { kind: "MANY" }, attestTarget: null });
  });

  test("another organization's member is served nothing about the deal", async () => {
    const d = await legacyDeal("target-foreign");
    const orgId = await d.t.run(async (ctx) => {
      const orgId = await ctx.db.insert("organizations", { name: "Other Dealer", createdAt: Date.now() });
      const userId = await ctx.db.insert("users", { clerkId: "other", email: "other@example.com", name: "other" });
      const roleId = await ctx.db.insert("roles", { orgId, name: "OTHER", permissions: PERMS });
      await ctx.db.insert("memberships", { orgId, userId, roleId });
      return orgId;
    });
    const outsider = d.t.withIdentity({ subject: "other", clerkId: "other" });
    expect(await outsider.query(api.applications.dealCockpit, { orgId, applicationId: d.applicationId })).toBeNull();
    await expect(outsider.query(api.applications.dealCockpit, { orgId: d.orgId, applicationId: d.applicationId }))
      .rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
  });
});
