import { expect, it } from "vitest";
import { suggestions } from "./localReader";
import { vehicleCells } from "./licenseGrid";

it("only offers vehicle cells and omits an uncertain VIN, an unreadable fuel and a zero engine", () => {
  const cell = (text: string, confidence = 92) => ({ text, confidence });
  const raw = {
    make: cell("CHANGAN"),
    model: cell("E-star"),
    year: cell("2022"),
    seats: cell("5"),
    engine: cell("0"),
    vin: cell("1M8GDM9AXKP042788", 10),
    fuel: cell("??"),
    owner: cell("Owner"),
    address: cell("Address"),
    expiry: cell("2027"),
  };
  expect(suggestions(raw)).toEqual({
    make: "CHANGAN",
    model: "E-star",
    year: 2022,
    fields: [{ code: 43, value: "5" }],
  });
  expect(suggestions({ ...raw, fuel: cell("كهرباء") }).fuelType).toBe(
    "Electric",
  );
  expect(suggestions({ ...raw, fuel: cell("كهزياء", 42) }).fuelType).toBe(
    "Electric",
  );
  expect(
    suggestions({ ...raw, fuel: cell("كهزياء", 0) }).fuelType,
  ).toBeUndefined();
});
it("requires the registration layout and crops below the owner rows", () => {
  const data = new Uint8ClampedArray(720 * 980 * 4);
  expect(vehicleCells({ width: 720, height: 980, data })).toBeNull();
  for (const y of [370, 393, 417, 724, 755]) {
    for (let x = 80; x <= 642; x++) data[4 * (720 * y + x) + 3] = 255;
  }
  const boxes = vehicleCells({ width: 720, height: 980, data });
  expect(boxes?.year.y).toBeGreaterThan(490);
  expect(
    Object.values(boxes ?? {}).every(
      (box) => box.y > 417 && box.y + box.h < 700,
    ),
  ).toBe(true);
});
