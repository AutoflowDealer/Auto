// @vitest-environment node
import { describe, expect, test } from "vitest";
import { parseLeadReading } from "./leadReading";

const TODAY = "2026-12-22";
const EMPTY = { intents: ["greeting"], customerName: null, phone: null, preferredDate: null, preferredTime: null };
const read = (overrides: Record<string, unknown>) => parseLeadReading(JSON.stringify({ ...EMPTY, ...overrides }), { today: TODAY });

describe("parseLeadReading refuses", () => {
  test.each([
    ["invalid JSON", "not json"],
    ["an array", "[]"],
    ["null", "null"],
    ["an unknown key", JSON.stringify({ ...EMPTY, text: "half price" })],
    ["a missing key", JSON.stringify({ intents: ["greeting"], customerName: null, phone: null, preferredDate: null })],
    ["an unknown intent", JSON.stringify({ ...EMPTY, intents: ["greeting", "send_money"] })],
    ["empty intents", JSON.stringify({ ...EMPTY, intents: [] })],
    ["intents that are not an array", JSON.stringify({ ...EMPTY, intents: "greeting" })],
  ])("%s", (_label, text) => {
    expect(parseLeadReading(text, { today: TODAY })).toBeNull();
  });
});

describe("parseLeadReading fields", () => {
  test("removes duplicate intents", () => {
    expect(read({ intents: ["price", "specs", "price"] })?.intents).toEqual(["price", "specs"]);
  });

  test.each([
    ["today", "2026-12-22", "2026-12-22"],
    ["sixty days ahead", "2027-02-20", "2027-02-20"],
    ["sixty-one days ahead", "2027-02-21", null],
    ["yesterday", "2026-12-21", null],
    ["a day that does not exist", "2027-02-30", null],
    ["another format", "23/12/2026", null],
    ["a number", 20261223, null],
  ])("date: %s", (_label, preferredDate, expected) => {
    expect(read({ preferredDate })).toEqual({ ...EMPTY, preferredDate: expected });
  });

  test.each([
    ["00:00", "00:00"],
    ["23:59", "23:59"],
    ["24:00", null],
    ["9:30", null],
    ["5pm", null],
  ])("time %s", (preferredTime, expected) => {
    expect(read({ preferredTime })?.preferredTime).toBe(expected);
  });

  test("normalises a Jordanian number and empties an unusable one", () => {
    expect(read({ phone: "٠٧٩ ٠٠٠ ٠٠٠٠" })?.phone).toBe("0790000000");
    expect(read({ phone: "call me later" })?.phone).toBeNull();
    expect(read({ phone: 790000000 })?.phone).toBeNull();
  });

  test("trims, caps and cleans the name", () => {
    expect(read({ customerName: "  Test\nCustomer " })?.customerName).toBe("Test Customer");
    expect(read({ customerName: "a".repeat(200) })?.customerName).toBe("a".repeat(80));
    expect(read({ customerName: "   " })?.customerName).toBeNull();
    expect(read({ customerName: ["x"] })?.customerName).toBeNull();
  });
});
