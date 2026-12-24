import { expect, test } from "vitest";
import { realVin } from "./realVin";

test("a chassis number is shown only when it is one", () => {
  expect(realVin(" KNADE221700000001 ")).toBe("KNADE221700000001");
  for (const standIn of ["SOURCING-1766000000000", "sourcing-1", "IMPORT-1766000000000-a1b2c3", "N/A", "", "  ", null, undefined])
    expect(realVin(standIn)).toBeNull();
});
