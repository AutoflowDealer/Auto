import { expect, test, describe, vi } from "vitest";
import type { Id } from "./_generated/dataModel";
import { type T, newT, post, seedOrg, PROD_LIKE_FB, PROD_LIKE_IG, fbDm, fbComment, igDm, igComment, snapshot } from "../test-utils/socialWebhook";

describe("SCRUM-1051: a car named in a private message is linked to it", () => {
  async function addNano(t: T, orgId: Id<"organizations">, make = "Dongfeng", model = "NanoBox") {
    return await t.run((ctx) =>
      ctx.db.insert("vehicles", {
        orgId,
        make,
        model,
        year: 2023,
        mileage: 10,
        color: "White",
        fuelType: "Electric",
        transmission: "Automatic",
        sellingPrice: 9000,
        status: "AVAILABLE",
      })
    );
  }

  const platforms = [
    ["instagram", "/instagram-webhook", PROD_LIKE_IG, igDm, "igEvents"],
    ["facebook", "/facebook-webhook", PROD_LIKE_FB, fbDm, "fbEvents"],
  ] as const;

  test.each(platforms)("%s: an Arabic name with no year", async (_p, path, settings, dm, events) => {
    const t = newT();
    const orgId = await seedOrg(t, settings);
    const nano = await addNano(t, orgId);
    await post(t, path, dm("psid_nano", "مرحبا نانو بوكس متوفرة؟"));
    expect((await snapshot(t, orgId))[events][0]?.vehicleId).toBe(nano);
  });

  test.each(platforms)("%s: a variant of the car in stock is not linked", async (_p, path, settings, dm, events) => {
    const t = newT();
    const orgId = await seedOrg(t, settings);
    await addNano(t, orgId, "BYD", "Seal");
    await post(t, path, dm("psid_variant", "BYD Seal U متوفرة؟"));
    const [event] = (await snapshot(t, orgId))[events];
    expect(event).toBeDefined();
    expect(event?.vehicleId).toBeUndefined();
  });

  test.each(platforms)("%s: a joined year that disagrees is not linked", async (_p, path, settings, dm, events) => {
    const t = newT();
    const orgId = await seedOrg(t, settings);
    await addNano(t, orgId);
    await post(t, path, dm("psid_year", "نانو موديل2022"));
    const [event] = (await snapshot(t, orgId))[events];
    expect(event).toBeDefined();
    expect(event?.vehicleId).toBeUndefined();
  });

  test.each(platforms)("%s: another organization's car is never linked",async (_p, path, settings, dm, events) => {
    const t = newT();
    const orgId = await seedOrg(t, settings);
    await addNano(t, await seedOrg(t, {}));
    await post(t, path, dm("psid_other", "نانو بوكس"));
    const [event] = (await snapshot(t, orgId))[events];
    expect(event).toBeDefined();
    expect(event?.vehicleId).toBeUndefined();
  });

  test.each(platforms)("%s: a quick reply is not typed text", async (_p, path, settings, dm, events) => {
    const t = newT();
    const orgId = await seedOrg(t, settings);
    await addNano(t, orgId);
    await post(t, path, dm("psid_quick", "نانو بوكس", { quick_reply: { payload: "X" } }));
    const [event] = (await snapshot(t, orgId))[events];
    expect(event).toBeDefined();
    expect(event?.vehicleId).toBeUndefined();
  });

  test.each([
    ["instagram", "/instagram-webhook", PROD_LIKE_IG, igComment({ id: "igu_9", username: "buyer" }, "النانو؟"), "igEvents"],
    ["facebook", "/facebook-webhook", PROD_LIKE_FB, fbComment({ id: "u_9", name: "Buyer" }, "النانو؟"), "fbEvents"],
  ] as const)("%s: a comment is not linked by name", async (_p, path, settings, payload, events) => {
    const t = newT();
    const orgId = await seedOrg(t, settings);
    await addNano(t, orgId);
    await post(t, path, payload);
    const [event] = (await snapshot(t, orgId))[events];
    expect(event).toBeDefined();
    expect(event?.vehicleId).toBeUndefined();
  });

  test("a post caption naming the car without a year is still not linked", async () => {
    const t = newT();
    const orgId = await seedOrg(t, PROD_LIKE_IG);
    await addNano(t, orgId);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ caption: "نانو بوكس" }), text: async () => "{}" })
    );
    await post(t, "/instagram-webhook", igComment({ id: "igu_10", username: "buyer" }, "price?"));
    const [event] = (await snapshot(t, orgId)).igEvents;
    expect(event).toBeDefined();
    expect(event?.vehicleId).toBeUndefined();
  });
});
