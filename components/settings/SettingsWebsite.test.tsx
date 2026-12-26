/**
 * SCRUM-1207: the "Your website" settings page. Real page, dialogs and words; only the server is
 * replaced. A save must hold the owner's own changes and nothing else, so what is sent is the point.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { server } from "./website/mockWebsiteServer";
import WebsitePage from "@/app/(dashboard)/[orgId]/settings/website/page";
import { WEBSITE_TEMPLATE_OPTIONS } from "@/lib/website/websiteTemplates";
import { FREE, OWN, site, section, route, withSettings, setupWebsiteServer } from "./website/websiteTestFixtures";
import { PLANS } from "@/convex/utils/subscriptionFeatures";
import { dictionaries } from "@/lib/i18n/dictionaries";

const STATUS = "websites:getStatus";
const SAVE = "websites:saveDraft";
const PUBLISH = "websites:publish";
function push(value: unknown) {
  act(() => {
    server.rows[STATUS] = value;
    server.version++;
    server.listeners.forEach((listener) => listener());
  });
}

beforeEach(() => {
  setupWebsiteServer(PLANS.enterprise);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Place = Pick<typeof screen, "getByRole">;
const press = (name: string | RegExp, where: Place = screen) => fireEvent.click(where.getByRole("button", { name }));
const dialog = () => within(screen.getByRole("dialog"));
const toggle = (name: string) => screen.getByRole("switch", { name });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const sentTo = (name: string) => server.sent.filter(([to]) => to === name).map(([, args]) => args);
const open = (part: RegExp) => {
  render(<WebsitePage />);
  press(part);
};
const LOOK = /^The look/;
const SHOW = /^What shows/;
const REQUESTS = /^Requests/;
const ADDRESS = /^Address/;
const PUBLISHING = /^Publish\b(?! again)/;

/** Only the named fields carry a value: the rest are left as the server has them. */
const given = (args: Record<string, unknown>) => Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined));

describe("the plan", () => {
  test("not in the plan: the page says so and never asks for the site", () => {
    server.rows["subscriptions:getMySubscription"] = { plan: "starter", status: "active", planDetails: PLANS.starter };
    server.rows[STATUS] = new Error("refused");
    render(<WebsitePage />);
    expect(screen.getByRole("heading", { name: "The website is not in your plan" })).toBeTruthy();
    expect(server.read).not.toContain(STATUS);
  });
  test("until the plan is known, nothing is said about it and the site is not asked for", () => {
    server.rows["subscriptions:getMySubscription"] = undefined;
    render(<WebsitePage />);
    expect(screen.getByRole("status").textContent).toBe("Loading your website");
    expect(server.read).not.toContain(STATUS);
  });
  test("a read that failed is not called a missing plan or a missing site", () => {
    server.rows[STATUS] = new Error("Server Error");
    render(<WebsitePage />);
    expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/);
    server.rows[STATUS] = site;
    press("Try again");
    expect(screen.getByRole("heading", { name: "Your site is live." })).toBeTruthy();
  });
});

describe("a save holds only what the owner changed", () => {
  test("a colour alone: no address, no switches, no requests", async () => {
    open(LOOK);
    type("Main colour", "#112233");
    press("Save and continue");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0][0]).toBe(SAVE);
    expect(given(server.sent[0][1])).toEqual({ orgId: "org-a", primaryColor: "#112233" });
  });

  test("a switch keeps what else is stored on its row", async () => {
    open(SHOW);
    fireEvent.click(toggle("Prices"));
    press("Save and continue");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(given(server.sent[0][1])).toEqual({
      orgId: "org-a",
      sections: [{ sectionKey: "vehicle.price", enabled: false, configJson: { from: "import" } }],
    });
  });

  test("a request rule keeps the two stored answers no part of the server reads", async () => {
    open(REQUESTS);
    fireEvent.click(screen.getAllByRole("switch")[1]);
    press("Save and continue");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(given(server.sent[0][1])).toEqual({
      orgId: "org-a",
      routing: [{ formType: "vehicle_inquiry", createTask: true, notifyByEmail: true, notifyByWhatsApp: false }],
    });
  });

  test.each(WEBSITE_TEMPLATE_OPTIONS)("saves $id alone and reads it back after remount", async ({ id }) => {
    server.rows[STATUS] = { ...withSettings({ templateId: id === "modern-showroom" ? "prestige" : "modern-showroom" }), canUseBloom: true };
    open(LOOK);
    const design = () => screen.getByRole("combobox", { name: "Design" }) as HTMLSelectElement;
    fireEvent.change(design(), { target: { value: id } });
    press("Save and continue");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0][0]).toBe(SAVE);
    expect(given(server.sent[0][1])).toEqual({ orgId: "org-a", templateId: id });
    cleanup();
    server.rows[STATUS] = { ...withSettings({ templateId: id }), canUseBloom: true };
    open(LOOK);
    expect(design().value).toBe(id);
  });

  test.each(["kinetic-luxury", "kinetic-ev", "kinetic-sales"])("%s offers only forms the template can send", (templateId) => {
    server.rows[STATUS] = withSettings({ templateId });
    open(SHOW);
    expect(screen.queryByRole("switch", { name: "A question about a car" })).toBeNull();
    expect(toggle("A general question")).toBeTruthy();
    expect(toggle("Finance")).toBeTruthy();
  });

  test("Bloom describes the published price and form behavior and offers its own request controls", () => {
    server.rows[STATUS] = { ...withSettings({ templateId: "bloom-showroom" }), canUseBloom: true };
    open(SHOW);
    expect(screen.getByText(dictionaries.en.SiteBloomPriceNote)).toBeTruthy();
    expect(screen.getByText(dictionaries.en.SiteBloomFormsNote)).toBeTruthy();
    expect(toggle("Test drive")).toBeTruthy();
    expect(toggle("Trade-in")).toBeTruthy();
    expect(toggle("Finance calculator")).toBeTruthy();
    expect(toggle("Show phone links").getAttribute("aria-checked")).toBe("true");
    expect(toggle("Show WhatsApp links").getAttribute("aria-checked")).toBe("true");
    expect(toggle("Show showroom addresses").getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("switch", { name: "Finance" })).toBeNull();
  });

  test("Bloom switches match the public defaults and save just the changed settings", async () => {
    server.rows[STATUS] = { ...withSettings({ templateId: "bloom-showroom" }), canUseBloom: true };
    open(SHOW);
    for (const label of ["Available cars", "Show logo", "Show phone links", "Show WhatsApp links", "Show showroom addresses"]) {
      expect(toggle(label).getAttribute("aria-checked")).toBe("true");
    }
    expect(toggle("Show branches").getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle("Show branches"));
    press("Save and continue");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(given(server.sent[0][1])).toEqual({ orgId: "org-a", sections: [{ sectionKey: "dealership.branches", enabled: true }] });
  });

  test("Bloom revocation hides the live link and allows choosing the first design", async () => {
    server.rows[STATUS] = { ...withSettings({ templateId: "bloom-showroom" }), canUseBloom: false, publicationUnavailable: true };
    render(<WebsitePage />);
    expect(screen.queryByRole("link", { name: /Open the site/ })).toBeNull();
    expect(screen.getByText(/The published site is unavailable/)).toBeTruthy();
    press(LOOK);
    const design = screen.getByRole<HTMLSelectElement>("combobox", { name: "Design" });
    expect(design.value).toBe("");
    expect(design.options[0].text).toBe("Choose another design");
    const templateId = design.options[1].value;
    fireEvent.change(design, { target: { value: templateId } });
    press("Save and continue");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(given(server.sent[0][1])).toEqual({ orgId: "org-a", templateId });
    expect(screen.queryByRole("link", { name: /Open the site/ })).toBeNull();
  });

  test("Bloom Showroom appears only when the server grants this dealership access", () => {
    open(LOOK);
    const bloom = () => screen.queryByRole("option", { name: "Bloom Showroom" });
    expect(bloom()).toBeNull();
    push({ ...site, canUseBloom: true });
    expect(bloom()?.getAttribute("value")).toBe("bloom-showroom");
    push({ ...site, canUseBloom: false });
    expect(bloom()).toBeNull();
  });

  test("if Bloom access ends mid-edit, the dealer can choose another design without sending the unavailable one", async () => {
    server.rows[STATUS] = { ...site, canUseBloom: true };
    open(LOOK);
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

  test("the finance company can be taken off, and one that is switched off cannot be chosen", async () => {
    server.rows[STATUS] = withSettings({ activeFinanceCompanyId: "c1" });
    open(LOOK);
    const choice = screen.getByRole("combobox", { name: "Finance company for the instalment figures" });
    expect(within(choice).queryByRole("option", { name: /Old Finance/ })).toBeNull();
    fireEvent.change(choice, { target: { value: "" } });
    press("Save and continue");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(given(server.sent[0][1])).toEqual({ orgId: "org-a", activeFinanceCompanyId: null });
  });

  test("changed back to what is stored, there is nothing to save", () => {
    open(LOOK);
    type("Main colour", "#112233");
    type("Main colour", "#0f172a");
    press("Continue");
    expect(server.sent).toEqual([]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/who hears/);
  });

  test("an emptied first line is refused; an emptied second line is saved as empty", async () => {
    open(LOOK);
    type("First line on the site", " ");
    press("Save and continue");
    expect(server.sent).toEqual([]);
    expect(field("First line on the site").getAttribute("aria-invalid")).toBe("true");
    type("First line on the site", "Inspected cars");
    type("The line under it (optional)", "");
    press("Save and continue");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(given(server.sent[0][1])).toEqual({ orgId: "org-a", heroSubtitle: "" });
  });

  test("a refused save stays on the part, with what was typed", async () => {
    server.answers[SAVE] = async () => { throw new Error("lost"); };
    open(LOOK);
    type("First line on the site", "Clear prices");
    press("Save and continue");
    expect((await screen.findByRole("alert")).textContent).toMatch(/not saved/);
    expect(field("First line on the site").value).toBe("Clear prices");
  });
});

describe("typed while a save is on its way", () => {
  const LINE = "First line on the site";
  /** "Clear prices" is on its way in place of the stored "Inspected cars", and `next` is typed meanwhile. */
  const typeMeanwhile = (next: string) => {
    const end = { done: () => {}, refuse: () => {} };
    server.answers[SAVE] = () => {
      delete server.answers[SAVE];
      return new Promise((resolve, reject) => {
        end.done = () => resolve(null);
        end.refuse = () => reject(new Error("lost"));
      });
    };
    open(LOOK);
    type(LINE, "Clear prices");
    press("Save and continue");
    type(LINE, next);
    return end;
  };

  test.each([["the stored line again", "Inspected cars"], ["a third line", "Winter offers"]])(
    "%s stays, unsaved, and the next save sends it",
    async (_name, next) => {
      const end = typeMeanwhile(next);
      expect(field(LINE).value).toBe(next);
      push(withSettings({ heroTitle: "Clear prices" }));
      await act(async () => end.done());
      press("Back to the overview");
      expect(screen.getByText("You have changes that are not saved.")).toBeTruthy();
      press(LOOK);
      expect(field(LINE).value).toBe(next);
      expect(screen.queryByRole("alert")).toBeNull();
      press("Save and continue");
      await waitFor(() => expect(sentTo(SAVE)).toHaveLength(2));
      expect(given(sentTo(SAVE)[1])).toEqual({ orgId: "org-a", heroTitle: next });
    },
  );

  test("a switch put back while it is on its way is a change too", async () => {
    let done = () => {};
    server.answers[SAVE] = () => new Promise((resolve) => { done = () => resolve(null); });
    open(SHOW);
    fireEvent.click(toggle("Prices"));
    press("Save and continue");
    fireEvent.click(toggle("Prices"));
    push({ ...site, sections: [section("vehicle.price", false, { from: "import" }), ...site.sections.slice(1)] });
    await act(async () => done());
    press("Back to the overview");
    press("Save");
    await waitFor(() => expect(sentTo(SAVE)).toHaveLength(2));
    expect(given(sentTo(SAVE)[1])).toEqual({
      orgId: "org-a",
      sections: [{ sectionKey: "vehicle.price", enabled: true, configJson: { from: "import" } }],
    });
  });

  test("once that save is refused, the stored line is no change again", async () => {
    const end = typeMeanwhile("Inspected cars");
    await act(async () => end.refuse());
    expect(screen.getByRole("alert").textContent).toMatch(/not saved/);
    expect(field(LINE).value).toBe("Inspected cars");
    press("Continue");
    expect(sentTo(SAVE)).toHaveLength(1);
  });
});

describe("changed somewhere else meanwhile", () => {
  test("a new answer from the server keeps unsaved text and brings the rest", () => {
    open(LOOK);
    type("First line on the site", "Clear prices");
    push(withSettings({ heroSubtitle: "In Zarqa" }));
    expect(field("First line on the site").value).toBe("Clear prices");
    expect(field("The line under it (optional)").value).toBe("In Zarqa");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("unsaved text also stays while moving between the parts", () => {
    open(LOOK);
    type("First line on the site", "Clear prices");
    press("Back to the overview");
    expect(screen.getByText("You have changes that are not saved.")).toBeTruthy();
    press(LOOK);
    expect(field("First line on the site").value).toBe("Clear prices");
  });

  test("the same field changed elsewhere is refused until the owner chooses", async () => {
    open(LOOK);
    type("First line on the site", "Clear prices");
    push(withSettings({ heroTitle: "Winter offers" }));
    press("Save and continue");
    expect(server.sent).toEqual([]);
    expect(screen.getAllByRole("alert")[0].textContent).toMatch(/It is now: Winter offers/);
    press("Keep mine");
    press("Save and continue");
    await waitFor(() => expect(sentTo(SAVE)).toHaveLength(1));
    expect(sentTo(SAVE)[0].heroTitle).toBe("Clear prices");
  });

  test("a line nobody had written, written elsewhere meanwhile, is refused also after more typing", () => {
    server.rows[STATUS] = withSettings({ heroTitle: undefined });
    open(LOOK);
    type("First line on the site", "Clear");
    push(withSettings({ heroTitle: "Winter offers" }));
    type("First line on the site", "Clear prices");
    press("Save and continue");
    expect(server.sent).toEqual([]);
    expect(screen.getAllByRole("alert")[0].textContent).toMatch(/It is now: Winter offers/);
  });

  test("what the page does not show is compared too: a switch whose row changed is refused", () => {
    open(SHOW);
    fireEvent.click(toggle("Prices"));
    push({ ...site, sections: [section("vehicle.price", true, { from: "elsewhere" }), ...site.sections.slice(1)] });
    press("Save and continue");
    expect(server.sent).toEqual([]);
    press("Take the new one");
    expect(toggle("Prices").getAttribute("aria-checked")).toBe("true");
  });

  test("a request rule whose hidden answers changed is refused", () => {
    open(REQUESTS);
    fireEvent.click(screen.getAllByRole("switch")[0]);
    push({ ...site, routing: [{ ...route("contact", false), notifyByEmail: false }, ...site.routing.slice(1)] });
    press("Save and continue");
    expect(server.sent).toEqual([]);
  });
});

describe("the address", () => {
  const change = (name: string) => {
    press("Change the address");
    fireEvent.change(dialog().getByRole("textbox", { name: "Site name" }), { target: { value: name } });
    press("Change the address", dialog());
  };

  test("it asks first, then sends the address alone", async () => {
    open(ADDRESS);
    press("Change the address");
    expect(server.sent).toEqual([]);
    expect(dialog().getByText(/opens only after you publish/)).toBeTruthy();
    fireEvent.change(dialog().getByRole("textbox", { name: "Site name" }), { target: { value: " New-Name " } });
    press("Change the address", dialog());
    await waitFor(() => expect(sentTo(SAVE)).toEqual([{ orgId: "org-a", subdomainSlug: "new-name" }]));
    expect(sentTo("websites:checkSubdomain")).toEqual([{ orgId: "org-a", slug: "new-name" }]);
  });

  test.each([
    ["taken", async () => ({ available: false, error: "This AutoFlow subdomain is already taken.", domain: "x", previewUrl: null }), /Another dealership has this name/],
    ["taken at the last moment", null, /Another dealership has this name/],
  ])("%s: the dialog says why, and the name stays", async (_name, check, words) => {
    if (check) server.answers["websites:checkSubdomain"] = check;
    else server.answers[SAVE] = async () => { throw new ConvexError("This domain is already assigned to another dealership."); };
    open(ADDRESS);
    change("new-name");
    expect((await dialog().findByRole("alert")).textContent).toMatch(words);
    expect(dialog().getByDisplayValue("new-name")).toBeTruthy();
    expect(sentTo(SAVE)).toHaveLength(check ? 0 : 1);
  });

  test.each([["ab"], ["معرض"], ["-name"], ["www"], ["example"]])("%s is refused before anything is sent", async (name) => {
    open(ADDRESS);
    change(name);
    expect(await dialog().findByRole("alert")).toBeTruthy();
    expect(server.sent).toEqual([]);
  });

  test("an address changed elsewhere while the dialog is open is not changed again", async () => {
    open(ADDRESS);
    press("Change the address");
    push({ ...site, primaryDomain: { ...FREE, _id: "d9", domain: "other.autoflowdealer.com" } });
    fireEvent.change(dialog().getByRole("textbox", { name: "Site name" }), { target: { value: "new-name" } });
    press("Change the address", dialog());
    expect((await dialog().findByRole("alert")).textContent).toContain("other.autoflowdealer.com");
    expect(server.sent).toEqual([]);
  });

  test("an address changed elsewhere while the new name is being checked is not changed again", async () => {
    let answer = () => {};
    server.answers["websites:checkSubdomain"] = () =>
      new Promise((resolve) => { answer = () => resolve({ available: true, error: null, domain: "x", previewUrl: null }); });
    open(ADDRESS);
    change("new-name");
    // Not pushed: both can come in one message, and then the save goes on before the page is drawn again.
    server.rows[STATUS] = { ...site, primaryDomain: { ...FREE, _id: "d9", domain: "other.autoflowdealer.com" } };
    await act(async () => answer());
    expect(sentTo(SAVE)).toEqual([]);
    expect(dialog().getByRole("alert").textContent).toContain("other.autoflowdealer.com");
  });

  test("a site with its own domain keeps it when something else is saved", async () => {
    server.rows[STATUS] = { ...site, primaryDomain: OWN, domains: [{ ...FREE, isPrimary: false }, OWN] };
    open(LOOK);
    type("Second colour", "#445566");
    press("Save and continue");
    await waitFor(() => expect(sentTo(SAVE)).toHaveLength(1));
    expect(given(sentTo(SAVE)[0])).toEqual({ orgId: "org-a", secondaryColor: "#445566" });
  });

  test("an older published address stays linked outside the domain list", () => {
    server.rows[STATUS] = { ...site, primaryDomain: OWN, domains: [], publishedAddress: FREE.domain };
    render(<WebsitePage />);
    expect(screen.getByText(/does not open until you publish/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Open the site/ }).getAttribute("href")).toBe("https://" + FREE.domain);
  });

  test("a new address that is not published yet is not called the live one", () => {
    const next = { ...FREE, _id: "d3", domain: "next.autoflowdealer.com", publishedSnapshotId: undefined };
    server.rows[STATUS] = { ...site, primaryDomain: next, domains: [{ ...FREE, isPrimary: false }, next] };
    render(<WebsitePage />);
    expect(screen.getByText(/does not open until you publish/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Open the site/ }).getAttribute("href")).toBe("https://example.autoflowdealer.com");
  });
});

describe("publishing", () => {
  const publish = () => {
    press("Publish again");
    press("Publish it", dialog());
  };

  test("unsaved changes are saved first, then it publishes", async () => {
    open(LOOK);
    type("Main colour", "#112233");
    press("Back to the overview");
    press(PUBLISHING);
    publish();
    await waitFor(() => expect(server.sent.map(([to]) => to)).toEqual([SAVE, PUBLISH]));
    expect(given(server.sent[0][1])).toEqual({ orgId: "org-a", primaryColor: "#112233" });
    expect(server.sent[1][1]).toEqual({ orgId: "org-a" });
  });

  test("a line changed elsewhere while the question is open stops it", async () => {
    open(LOOK);
    type("First line on the site", "One");
    press("Back to the overview");
    press("Publish again");
    push(withSettings({ heroTitle: "Two" }));
    press("Publish it", dialog());
    // The line was changed elsewhere after it was typed here, so the owner chooses first.
    expect((await dialog().findByRole("alert")).textContent).toMatch(/also changed somewhere else/);
    expect(server.sent).toEqual([]);
  });

  test("when the save fails nothing is published, and the dialog says so", async () => {
    server.answers[SAVE] = async () => { throw new Error("lost"); };
    open(LOOK);
    type("Main colour", "#112233");
    press("Back to the overview");
    press("Publish again");
    press("Publish it", dialog());
    expect((await dialog().findByRole("alert")).textContent).toMatch(/not saved, so nothing was published/);
    expect(sentTo(PUBLISH)).toEqual([]);
  });

  test("a design withdrawn while editing stops publishing before any write", async () => {
    server.rows[STATUS] = { ...site, canUseBloom: true };
    open(LOOK);
    fireEvent.change(screen.getByRole("combobox", { name: "Design" }), { target: { value: "bloom-showroom" } });
    press("Back to the overview");
    push({ ...site, canUseBloom: false });
    press("Publish again");
    press("Publish it", dialog());
    expect((await dialog().findByRole("alert")).textContent).toContain("Choose another design");
    expect(server.sent).toEqual([]);
  });

  test("an empty first line also stops it", async () => {
    open(LOOK);
    type("First line on the site", "");
    press("Back to the overview");
    press("Publish again");
    press("Publish it", dialog());
    expect((await dialog().findByRole("alert")).textContent).toMatch(/A line in the look is empty/);
    expect(server.sent).toEqual([]);
  });

  test("a second press does nothing", async () => {
    let done = () => {};
    server.answers[PUBLISH] = () => new Promise((resolve) => { done = () => resolve(null); });
    open(PUBLISHING);
    press("Publish again");
    const ok = dialog().getByRole("button", { name: "Publish it" });
    fireEvent.click(ok);
    fireEvent.click(ok);
    fireEvent.submit(ok.closest("form")!);
    await waitFor(() => expect(sentTo(PUBLISH)).toHaveLength(1));
    await act(async () => done());
    expect(sentTo(PUBLISH)).toHaveLength(1);
  });

  test("without an address it is refused here, in words", async () => {
    server.rows[STATUS] = { ...withSettings({ status: "draft", publishedSnapshotId: undefined, publishedAt: undefined }), primaryDomain: null, domains: [] };
    open(PUBLISHING);
    expect(screen.queryByRole("button", { name: "Publish the site" })).toBeNull();
    expect(screen.getByRole("button", { name: "Choose an address" })).toBeTruthy();
  });

  test("taking it down asks first", async () => {
    render(<WebsitePage />);
    fireEvent.click(screen.getByText("Take the site down"));
    fireEvent.click(await screen.findByRole("button", { name: "Take the site down" }));
    expect(server.sent).toEqual([]);
    press("Take it down", dialog());
    await waitFor(() => expect(server.sent).toEqual([["websites:unpublish", { orgId: "org-a" }]]));
  });
});

describe("what it says", () => {
  // `resolveDomain` serves the published copy as it is; `getPublishedSnapshotData` drops another company's terms.
  test("another finance company: the live site keeps the old terms until publishing, the network drops them at once", () => {
    server.rows[STATUS] = withSettings({ activeFinanceCompanyId: "c1" });
    open(LOOK);
    expect(screen.queryByText(dictionaries.en.SiteFinanceLive)).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Finance company for the instalment figures" }), { target: { value: "" } });
    expect(
      screen.getByText(
        "Your live site keeps the finance terms it was published with until you publish again. The dealer network stops using them as soon as you save, unless they belong to the company you chose.",
      ),
    ).toBeTruthy();
    expect(dictionaries.ar.SiteFinanceLive).toBe(
      "موقعك الشغّال بيضل على شروط التمويل اللي انتشر فيها لحد ما تنشر كمان مرة. أما شبكة المعارض فبتبطّل تستعملها أول ما تحفظ، إلا إذا كانت للشركة اللي اخترتها.",
    );
  });

  test("a new address: the network's links to it do not open until publishing", () => {
    open(ADDRESS);
    press("Change the address");
    expect(dialog().getByText(/as soon as you change it, but those links do not open until you publish/)).toBeTruthy();
    expect(dictionaries.ar.SiteAddressLive).toMatch(/بس هالروابط ما بتفتح لحد ما تنشر/);
  });

  test.each([
    ["Leave out cars with no price", "Prices"],
    ["Leave out cars with no photos", "Photos"],
  ])("%s while %s are off: the page warns that no car is left", (hide, shown) => {
    open(SHOW);
    fireEvent.click(toggle(hide));
    expect(screen.queryByText(/leaves out every car/)).toBeNull();
    fireEvent.click(toggle(shown));
    expect(screen.getByText(/leaves out every car/)).toBeTruthy();
  });

  test("who gets a request follows the stored setting, and nobody is said when it is off", () => {
    open(REQUESTS);
    expect(screen.getAllByText(/nobody is told/)).toHaveLength(3);
    cleanup();
    server.rows["orgSettings:get"] = { generatedLeadAutoAssignmentEnabled: true };
    server.rows[STATUS] = { ...site, routing: [{ ...route("contact", false), routeToUserId: "u1" }, ...site.routing.slice(1)] };
    open(REQUESTS);
    expect(screen.getAllByText(/person chosen for this form/)).toHaveLength(1);
    expect(screen.getAllByText(/next salesperson in turn/)).toHaveLength(2);
  });

  test("a visitor count at the server's limit is said as a floor", () => {
    server.rows["siteVisitors:getOrgVisitorOverview"] = { newVisitors7d: 5000, pageViews7d: 2000, topTrafficSources: [{ label: "Direct", count: 9 }], topPages: [] };
    render(<WebsitePage />);
    expect(screen.getByText(/at least 5,000/)).toBeTruthy();
  });

  test("visitor numbers that failed do not take the page away", () => {
    server.rows["siteVisitors:getOrgVisitorOverview"] = new Error("Server Error");
    render(<WebsitePage />);
    expect(screen.getByText(/visitor numbers could not be loaded/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publish again" })).toBeTruthy();
  });

  test("with no site yet, one press makes the first version", async () => {
    server.rows[STATUS] = { settings: null, primaryDomain: null, domains: [], sections: [], routing: [] };
    render(<WebsitePage />);
    press("Make the site");
    await waitFor(() => expect(server.sent).toEqual([["websites:startSetup", { orgId: "org-a" }]]));
  });
});
