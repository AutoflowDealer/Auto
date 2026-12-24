import { expect, test, vi } from "vitest";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect }));

import SalesListPage from "./page";

test("a saved link to the old sales list opens the sold cars of the same org (SCRUM-1249)", async () => {
  await SalesListPage({ params: Promise.resolve({ orgId: "org_42" }) });
  expect(redirect).toHaveBeenCalledWith("/org_42/deals?view=sold");
});
