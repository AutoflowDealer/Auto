/**
 * SCRUM-1151 step 3, part 4: one test per planned cell of one role. It proves the screen renders, or
 * refuses, for that role. It opens no dialog and takes no action.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Cell } from "../../scripts/verify/plan.mjs";
import { cellFolder, cellTitle, LOCAL_BACKEND, syncSockets } from "../../scripts/verify/results.mjs";
import { requireReadyScreen } from "../role-audit/readiness";
import { openHuntPage } from "../role-audit/runtime";
import { authenticatedConvexClient } from "../utils";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: run this through scripts/verify/cli.mjs`);
  return value;
}

const role = required("VERIFY_ROLE");
const out = required("VERIFY_OUT");
/** The seeded organization and membership, attested by the backend before this run. Never read off a page. */
const seat = JSON.parse(required("VERIFY_SEAT")) as { orgId: string; membershipId: string; roleId: string; roleName: string };
const plan = JSON.parse(readFileSync(required("VERIFY_PLAN"), "utf8")) as { cells: Cell[] };
const cells = plan.cells.filter((cell) => cell.role === role);

/** What happened on the screen, without message text: these files may be published. */
function observe(page: Page, appOrigin: string) {
  const sync = syncSockets(LOCAL_BACKEND);
  const pageErrors: string[] = [];
  const convexErrors: string[] = [];
  const consoleErrors = { count: 0 };
  const responses: { path: string; status: number }[] = [];
  page.on("websocket", (socket) => {
    const watch = sync.open(socket.url());
    if (watch) socket.on("framereceived", ({ payload }) => watch.frame(payload));
  });
  page.on("pageerror", (error) => pageErrors.push(error.name));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    consoleErrors.count += 1;
    const fn = /^\[CONVEX ([A-Z]\([\w/:]+\))\]/.exec(message.text());
    if (fn) convexErrors.push(fn[1]);
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.origin === appOrigin) responses.push({ path: url.pathname, status: response.status() });
  });
  return { sync, pageErrors, convexErrors, consoleErrors, responses };
}

/** Identity areas. The seed is synthetic; the sign-in accounts are not. */
function identity(page: Page): Locator[] {
  return [page.getByRole("banner"), page.locator("aside"), page.getByText(/\w@\w+\.\w/)];
}

// Each check is a step: its title is the reason that the public log gives for a failed cell. So a title is
// fixed text, and says what should have been true.
const { step } = test;

async function keepEvidence(page: Page, folder: string, seen: ReturnType<typeof observe>) {
  mkdirSync(folder, { recursive: true });
  const { pageErrors, convexErrors, consoleErrors, responses, sync } = seen;
  writeFileSync(
    path.join(folder, "console.json"),
    JSON.stringify({ pageErrors, convexErrors, consoleErrors: consoleErrors.count, sync: sync.seen() }, null, 2),
  );
  writeFileSync(path.join(folder, "network.json"), JSON.stringify(responses, null, 2));
  if (!new URL(page.url()).pathname.startsWith("/sign-in")) {
    await page.screenshot({ path: path.join(folder, "screen.png"), fullPage: true, animations: "disabled", mask: identity(page) });
  }
}

for (const cell of cells) {
  test(cellTitle(cell), async ({ page, baseURL }) => {
    await page.setViewportSize(cell.size);
    await page.addInitScript((language) => localStorage.setItem("autoflow-locale", language), cell.language);
    const route = cell.route.replace("[orgId]", seat.orgId);
    const lands = cell.lands.replace("[orgId]", seat.orgId);
    const [landsPath, view] = lands.split("?");
    const seen = observe(page, new URL(baseURL ?? "").origin);
    try {
      await step("the page opens on the local backend", () => openHuntPage(page, baseURL, route));
      await step("the page is in the planned language", async () => {
        await expect(page.locator("html")).toHaveAttribute("lang", cell.language);
        await expect(page.locator("html")).toHaveAttribute("dir", cell.language === "ar" ? "rtl" : "ltr");
      });

      // Positive control: the screen is judged for the attested membership, not for whoever is signed in.
      await step("the signed-in member holds the planned role", async () => {
        const client = await authenticatedConvexClient(page);
        const membership = await client.query(api.memberships.getMyMembership, { orgId: seat.orgId as Id<"organizations"> });
        expect(membership).toMatchObject({ _id: seat.membershipId, roleId: seat.roleId, roleName: cell.role });
      });

      const denied = page.getByRole("heading", {
        name: cell.language === "ar" ? "الوصول غير مسموح" : "Access Not Allowed",
        exact: true,
      });
      if (cell.expect === "ready") {
        await step("the screen is ready", () => requireReadyScreen(page, 15_000, landsPath));
        await step("access is allowed", () => expect(denied).toHaveCount(0));
      } else {
        await step("access is refused", () => expect(denied).toBeVisible());
        await step("the browser is at the expected address", () => expect(page).toHaveURL((url) => url.pathname === landsPath));
      }
      // A forward that lost its view shows another list at the same path.
      if (view) {
        await step("the forward keeps its view", () => expect(page).toHaveURL((url) => url.pathname + url.search === lands));
      }

      await step("the backend answered every query", async () => {
        await expect.poll(() => seen.sync.seen().transitions).toBeGreaterThan(0);
        await expect.poll(() => seen.sync.seen().pending).toBe(0);
        expect(seen.sync.seen()).toMatchObject({ failures: 0, unreadable: 0, foreign: 0 });
        expect(seen.convexErrors).toEqual([]);
      });
      await step("the page threw no error", async () => expect(seen.pageErrors).toEqual([]));
      await step("no response was a server error", async () => {
        expect(seen.responses.filter((response) => response.status >= 500)).toEqual([]);
      });
    } finally {
      await step("the evidence was saved", () => keepEvidence(page, path.join(out, "cells", cellFolder(cell)), seen));
    }
  });
}
