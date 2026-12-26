import { expect, test } from "vitest";
import { snapshotSectionMap } from "./templateAccess";

test("only boolean section switches survive snapshot parsing", () => {
  for (const snapshot of [null, "invalid", [], {}, { sections: [] }, { sections: "off" }]) {
    expect(snapshotSectionMap(snapshot)).toEqual({});
  }
  expect(snapshotSectionMap({ sections: {
    "forms.contact": false, "forms.testDrive": true, "vehicle.price": "yes", "inventory": {},
  } })).toEqual({ "forms.contact": false, "forms.testDrive": true });
});
