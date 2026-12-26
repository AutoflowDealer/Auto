/**
 * SCRUM-1207: what reaches the "Your website" page while a save is on its way: a text emptied during its
 * first save, and an address that changed before publishing. Real page and words; only the server is replaced.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { server } from "./website/mockWebsiteServer";
import WebsitePage from "@/app/(dashboard)/[orgId]/settings/website/page";
import { PLANS } from "@/convex/utils/subscriptionFeatures";
import { dictionaries } from "@/lib/i18n/dictionaries";

const STATUS = "websites:getStatus";
const SAVE = "websites:saveDraft";
const PUBLISH = "websites:publish";
const FREE = { _id: "d1", domain: "example.autoflowdealer.com", type: "platform_subdomain", status: "active", isPrimary: true, publishedSnapshotId: "n1" };
const settings = {
  _id: "w1", orgId: "org-a", enabled: true, status: "active", templateId: "kinetic-sales", defaultLanguage: "ar", supportedLanguages: ["en", "ar"],
  primaryColor: "#0f172a", secondaryColor: "#f97316", publishedSnapshotId: "n1",
  publishedAt: new Date(2026, 11, 20, 10).getTime(), updatedAt: new Date(2026, 11, 20, 10).getTime(),
};
const site = { settings, primaryDomain: FREE, domains: [FREE], sections: [], routing: [] };
const other = { ...site, primaryDomain: { ...FREE, _id: "d9", domain: "other.autoflowdealer.com" } };
const withSettings = (change: object) => ({ ...site, settings: { ...settings, ...change } });

/** The server's newest answer, on an open page. */
function push(value: unknown) {
  act(() => {
    server.rows[STATUS] = value;
    server.version++;
    server.listeners.forEach((listener) => listener());
  });
}

/** The next save stays on its way until it is done or refused; the ones after it are answered at once. */
function heldSave() {
  const end = { done: () => {}, refuse: () => {} };
  server.answers[SAVE] = () => {
    delete server.answers[SAVE];
    return new Promise((resolve, reject) => {
      end.done = () => resolve(null);
      end.refuse = () => reject(new Error("lost"));
    });
  };
  return end;
}

beforeEach(() => {
  server.sent = [];
  server.read = [];
  server.answers = {};
  server.rows = {
    [STATUS]: site,
    "subscriptions:getMySubscription": { plan: "enterprise", status: "active", planDetails: PLANS.enterprise },
    "memberships:getMyMembership": { permissions: [], isSystemOwnerRole: true },
    "siteVisitors:getOrgVisitorOverview": { newVisitors7d: 0, pageViews7d: 0, topTrafficSources: [], topPages: [] },
    "finance:listCompanies": [],
    "orgSettings:get": { generatedLeadAutoAssignmentEnabled: false },
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const LOOK = /^The look/;
const TITLE = "First line on the site";
const UNDER = "The line under it (optional)";
const BADGE = /^The small label above the first line/;
type Place = Pick<typeof screen, "getByRole">;
const press = (name: string | RegExp, where: Place = screen) => fireEvent.click(where.getByRole("button", { name }));
const dialog = () => within(screen.getByRole("dialog"));
const write = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sentTo = (name: string) => server.sent.filter(([to]) => to === name).map(([, args]) => args);
/** Only the named fields carry a value: the rest are left as the server has them. */
const given = (args: Record<string, unknown>) => Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined));

describe("a text that was never stored, emptied during its first save", () => {
  const emptyMeanwhile = (label: string | RegExp) => {
    const end = heldSave();
    render(<WebsitePage />);
    press(LOOK);
    write(label, "Written");
    press("Save and continue");
    write(label, "");
    return end;
  };

  test("the line under it: the next save clears it", async () => {
    const end = emptyMeanwhile(UNDER);
    push(withSettings({ heroSubtitle: "Written" }));
    await act(async () => end.done());
    press(LOOK);
    expect(screen.getByLabelText<HTMLInputElement>(UNDER).value).toBe("");
    press("Save and continue");
    await waitFor(() => expect(sentTo(SAVE)).toHaveLength(2));
    expect(given(sentTo(SAVE)[1])).toEqual({ orgId: "org-a", heroSubtitle: "" });
  });

  test.each([
    ["the first line", TITLE, "heroTitle", "SiteHeadlineEmpty"],
    ["the small label", BADGE, "heroBadgeText", "SiteBadgeEmpty"],
  ] as const)("%s: the next save is refused in words", async (_name, label, key, words) => {
    const end = emptyMeanwhile(label);
    push(withSettings({ [key]: "Written" }));
    await act(async () => end.done());
    press(LOOK);
    await act(async () => press("Save and continue"));
    expect(sentTo(SAVE)).toHaveLength(1);
    expect(screen.getByText(dictionaries.en[words])).toBeTruthy();
  });

  test.each([["the first line", TITLE], ["the line under it", UNDER], ["the small label", BADGE]])(
    "%s: once that save is refused, there is nothing to save",
    async (_name, label) => {
      const end = emptyMeanwhile(label);
      await act(async () => end.refuse());
      press("Continue");
      expect(sentTo(SAVE)).toHaveLength(1);
    },
  );
});

describe("publishing goes to the address the dialog named", () => {
  /** Publishes with an unsaved colour, which is saved first. */
  const publishUnsaved = () => {
    const end = heldSave();
    render(<WebsitePage />);
    press(LOOK);
    write("Main colour", "#112233");
    press("Back to the overview");
    press("Publish again");
    press("Publish it", dialog());
    return end;
  };

  test("it changed elsewhere during the save: saved, not published, and the next press publishes", async () => {
    const end = publishUnsaved();
    // Not pushed: it can come in one message with the save's answer, before the page is drawn again.
    server.rows[STATUS] = other;
    await act(async () => end.done());
    expect(sentTo(PUBLISH)).toEqual([]);
    expect(dialog().getByRole("alert").textContent).toMatch(/changes were saved, but the site was not published.*now.*other\.autoflowdealer\.com/);
    push({ ...other, settings: { ...settings, primaryColor: "#112233" } });
    press("Publish it", dialog());
    await waitFor(() => expect(sentTo(PUBLISH)).toEqual([{ orgId: "org-a" }]));
    expect(sentTo(SAVE)).toHaveLength(1);
  });

  test("it changed elsewhere and nothing had to be saved: not published either", async () => {
    render(<WebsitePage />);
    press("Publish again");
    server.rows[STATUS] = other;
    await act(async () => press("Publish it", dialog()));
    expect(server.sent).toEqual([]);
    expect(dialog().getByRole("alert").textContent).toMatch(/^The site was not published.*now.*other\.autoflowdealer\.com/);
  });

  test("it is the same after the save: published once", async () => {
    const end = publishUnsaved();
    await act(async () => end.done());
    expect(sentTo(PUBLISH)).toEqual([{ orgId: "org-a" }]);
  });

  // The client forgets the answer once the page is left, and the save still goes on.
  test.each([
    ["is not known any more", undefined, "Try again."],
    ["is gone", { ...site, primaryDomain: null }, "Choose an address first."],
  ])("it %s: nothing is published, with a save and without", async (_name, now, words) => {
    const end = publishUnsaved();
    server.rows[STATUS] = now;
    await act(async () => end.done());
    expect.soft(sentTo(PUBLISH)).toEqual([]);
    expect.soft(screen.queryByRole("alert")?.textContent).toBe(`Your changes were saved, but the site was not published. ${words}`);

    cleanup();
    server.sent = [];
    server.rows[STATUS] = site;
    render(<WebsitePage />);
    press("Publish again");
    server.rows[STATUS] = now;
    await act(async () => press("Publish it", dialog()));
    expect.soft(server.sent).toEqual([]);
    expect.soft(screen.queryByRole("alert")?.textContent).toBe(`The site was not published. ${words}`);
  });
});

describe("a new address is written only over the one the dialog named", () => {
  const CHECK = "websites:checkSubdomain";
  const askFor = (name: string) => {
    render(<WebsitePage />);
    press(/^Address/);
    press("Change the address");
    fireEvent.change(dialog().getByRole("textbox", { name: "Site name" }), { target: { value: name } });
  };

  test.each([
    ["the page was left during the name check, so it is not known: nothing is written", true, []],
    ["it is the same after the name check: written once", false, [{ orgId: "org-a", subdomainSlug: "new-name" }]],
  ])("%s", async (_name, leave, written) => {
    let answer = () => {};
    server.answers[CHECK] = () => new Promise((resolve) => { answer = () => resolve({ available: true }); });
    askFor("new-name");
    press("Change the address", dialog());
    expect(sentTo(CHECK)).toHaveLength(1);
    if (leave) {
      cleanup();
      server.rows[STATUS] = undefined;
    }
    await act(async () => answer());
    expect(sentTo(SAVE)).toEqual(written);
  });

  test("it is not known at the press: nothing is sent, and the dialog says so", async () => {
    server.answers[CHECK] = async () => ({ available: true });
    askFor("new-name");
    server.rows[STATUS] = undefined;
    await act(async () => press("Change the address", dialog()));
    expect.soft(server.sent).toEqual([]);
    expect.soft(screen.queryByRole("alert")?.textContent).toBe("It was not saved. Try again.");
  });
});

describe("design access changes during an edit", () => {
  test("if Bloom access ends mid-edit, the dealer can choose another design without sending the unavailable one", async () => {
    server.rows[STATUS] = { ...site, canUseBloom: true };
    render(<WebsitePage />);
    press(LOOK);
    const design = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Design" });
    fireEvent.change(design(), { target: { value: "bloom-showroom" } });
    push({ ...site, canUseBloom: false });
    expect(design().value).toBe("");
    press("Save and continue");
    expect((await screen.findByRole("alert")).textContent).toContain("Choose another design");
    expect(server.sent).toHaveLength(0);
    const other = "prestige";
    fireEvent.change(design(), { target: { value: other } });
    press("Save and continue");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(given(server.sent[0][1])).toEqual({ orgId: "org-a", templateId: other });
  });

  test("a design withdrawn while editing stops publishing before any write", async () => {
    server.rows[STATUS] = { ...site, canUseBloom: true };
    render(<WebsitePage />);
    press(LOOK);
    fireEvent.change(screen.getByRole("combobox", { name: "Design" }), { target: { value: "bloom-showroom" } });
    press("Back to the overview");
    push({ ...site, canUseBloom: false });
    press("Publish again");
    press("Publish it", dialog());
    expect((await dialog().findByRole("alert")).textContent).toContain("Choose another design");
    expect(server.sent).toEqual([]);
  });
});
