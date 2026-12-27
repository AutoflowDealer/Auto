import { describe, expect, it } from "vitest";
import { lookup, parsePhoto } from "./lookup.shared";

describe("review-only vehicle intake", () => {
  it("requires exact year and model, keeps distinct E-Star batteries separate", () => {
    const cars = lookup("CHANGAN", "E-star", 2022);
    expect(cars.length).toBeGreaterThan(1);
    expect(
      new Set(cars.map((c) => c.facts.find((f) => f.code === 45)?.value)).size,
    ).toBeGreaterThan(1);
    expect(lookup("CHANGAN", "E", 2022)).toEqual([]);
    expect(lookup("CHANGAN", "E-star", 2028)).toEqual([]);
    expect(lookup("Kia", "EV5 GT", 2023)).toEqual([]);
    expect(
      cars.every((c) => c.standard.every((n) => !c.optional.includes(n))),
    ).toBe(true);
  });
  it("reads a fenced JSON response and deduplicates visible equipment", () => {
    const fence = String.fromCharCode(96).repeat(3);
    const response = JSON.stringify({
      make: "  Kia  ",
      model: "unknown",
      features: [18, 18, -1],
    });
    expect(parsePhoto(fence + "json\n" + response + "\n" + fence)).toEqual({
      make: "Kia",
      fields: [{ code: 18, value: "Yes" }],
    });
  });
  it("does not propose money, identity documents, arbitrary keys or empty answers", () => {
    expect(
      parsePhoto(
        '{"make":"Kia","sellingPrice":25000,"vin":"X","features":[18,18,44,-1,99]}',
      ),
    ).toEqual({ make: "Kia", fields: [{ code: 18, value: "Yes" }] });
    expect(
      parsePhoto('{"year":1900,"color":"https://bad.example"}'),
    ).toBeNull();
  });
});
