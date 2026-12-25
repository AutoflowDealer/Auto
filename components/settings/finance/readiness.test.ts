/**
 * SCRUM-1207: a company the server would refuse a quote for is never called ready and gets no figure
 * in the example. Its kinds of work are held against the check `quotes.saveQuote` itself uses.
 */
import { describe, expect, test } from "vitest";
import { assertCustomerEligibilityForCompany } from "@/convex/utils/financingEconomics";
import { exampleFor, readinessOf, type Company, type Kinds } from "./companyTerms";

const company = (more: object = {}) =>
  ({
    _id: "c1", name: "Bandar", isActive: true, acceptedStatuses: ["army"], editRevision: 1,
    profitRate: 4.5, maxTermMonths: 84, gracePeriodMonths: 0,
    adminFees: 350, defaultLtvPercent: 90, customerFirstPaymentOffsetsUnfinancedShare: true, ...more,
  }) as unknown as Company;
const shown = (...ids: string[]) => ids.map((id) => ({ id, name: id })) as unknown as Kinds;

/** The best a salesperson can do: choose every kind of work that is shown. */
function serverTakes(selectedStatusIds: string[], companyAcceptedStatusIds: string[] | undefined) {
  try {
    assertCustomerEligibilityForCompany({ selectedStatusIds, companyAcceptedStatusIds });
    return true;
  } catch {
    return false;
  }
}

describe("the kinds of work a company accepts", () => {
  test.each([
    [["army", "taxi"], ["army"], "ready"],
    [["army"], [], "ready"],
    [["army"], undefined, "ready"],
    [["taxi"], ["army", "taxi"], "ready"],
    [["taxi"], ["army"], "noMatch"],
    [[], ["army"], "noKind"],
    [[], [], "noKind"],
    [[], undefined, "noKind"],
  ] as const)("shown: %j, accepted: %j is %s, as on the server", (live, accepted, readiness) => {
    const one = company({ acceptedStatuses: accepted });
    const example = exampleFor(one, shown(...live));
    expect(readinessOf(one, shown(...live))).toBe(readiness);
    expect("financed" in example).toBe(serverTakes([...live], accepted && [...accepted]));
    if (readiness !== "ready") expect(example).toEqual({ missing: readiness });
  });

  test.each([[undefined], [null]])("while they are %s, the company is neither ready nor given a figure", (kinds) => {
    expect(readinessOf(company(), kinds)).toBe("unknown");
    expect(exampleFor(company(), kinds)).toEqual({ missing: "unknown" });
  });
});

test.each([
  ["a missing fee", { adminFees: undefined }, "noFee"],
  ["a shorter longest term", { maxTermMonths: 72 }, "term"],
  ["a grace period as long as the example", { gracePeriodMonths: 84, maxTermMonths: 96 }, "grace"],
])("%s gives no figure", (_, terms, missing) => {
  expect(exampleFor(company(terms), shown("army"))).toEqual({ missing });
});

test.each([
  ["a stored profit rate", { profitRate: 1e308 }],
  ["a stored insurance rate", { insuranceRate: 1e308 }],
])("%s too large to work out gives no figure, as the quote is refused", (_, terms) => {
  expect(exampleFor(company(terms), shown("army"))).toEqual({ missing: "noFigure" });
});

test("a missing share or answer leaves the figure: the quote is saved, the deal stops later", () => {
  const one = company({ defaultLtvPercent: undefined });
  expect(readinessOf(one, shown("army"))).toBe("stopsLater");
  expect(exampleFor(one, shown("army"))).toHaveProperty("financed");
});
