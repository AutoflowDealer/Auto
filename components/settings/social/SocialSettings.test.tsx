/**
 * SCRUM-1207: the "Instagram and Facebook" settings page. The real page, dialogs and words; only the
 * server and the address are replaced. What each switch sends is checked whole, because the server
 * replaces a group of settings at a time and forgets what is left out.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import IntegrationsPage from "@/app/(dashboard)/[orgId]/settings/integrations/page";
import { INSTAGRAM_ACCOUNT_IN_USE_MESSAGE } from "@/convex/socialIntegrations";
import { PLANS } from "@/convex/utils/subscriptionFeatures";
import { dictionaries } from "@/lib/i18n/dictionaries";

const server = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  read: [] as string[],
  sent: [] as [string, Record<string, unknown>][],
  answer: async (): Promise<unknown> => null,
  address: "",
  replaced: [] as string[],
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args?: unknown) => {
    if (args === "skip") return undefined;
    server.read.push(getFunctionName(ref));
    return server.rows[getFunctionName(ref)];
  };
  const write = (ref: never) => (args: Record<string, unknown>) => {
    server.sent.push([getFunctionName(ref), args]);
    return server.answer();
  };
  return {
    useQuery: (ref: never, args?: unknown) => {
      const row = read(ref, args);
      if (row instanceof Error) throw row;
      return row;
    },
    useQueries: (queries: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query }]) => [key, read(query)])),
    useMutation: write,
    useAction: write,
  };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/org-a/settings/integrations",
  useSearchParams: () => new URLSearchParams(server.address),
  useRouter: () => ({ replace: (href: string) => server.replaced.push(href) }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
  }),
}));

const INSTAGRAM = "socialIntegrations:getConnectionStatus";
const FACEBOOK = "facebookIntegrations:getConnectionStatus";
const SMART = "smartReply:setSmartReplyConfig";

const shared = {
  smartReplyFinancingMode: "calculated",
  smartReplyDefaultDownPaymentPercent: 25,
  smartReplyDefaultFinanceCompanyId: "fc1",
  smartReplyVisibility: "dm",
  smartReplyCustomTemplatesAr: undefined as string | undefined,
  smartReplyCustomTemplatesEn: JSON.stringify({ greeting: "Hello from us", priceAvailable: "It is {price}" }),
};
const instagram = {
  ...shared,
  instagramConnected: true,
  instagramPageName: "example.motors",
  socialAutoPostEnabled: false,
  instagramAutoReplyForDmsEnabled: true,
  instagramAutoReplyForCommentsEnabled: false,
  instagramAutoReplyMessages: ["Thanks, we will call you"],
  instagramAutoReplyMobileReceivedMessage: "We have your number",
  instagramLeadFromCommentsEnabled: true,
  instagramLeadFromDmsEnabled: true,
  instagramLeadFromDmsRequiresMobile: false,
  instagramSmartReplyForDmsEnabled: false,
  instagramSmartReplyForCommentsEnabled: true,
};
const facebook = {
  ...shared,
  facebookConnected: true,
  facebookPageName: "Example Motors",
  facebookAvailablePages: [] as { id: string; name: string }[],
  facebookAutoReplyForDmsEnabled: false,
  facebookAutoReplyForCommentsEnabled: false,
  facebookAutoReplyMessages: [] as string[],
  facebookAutoReplyMobileReceivedMessage: undefined,
  facebookLeadFromCommentsEnabled: true,
  facebookLeadFromDmsEnabled: true,
  facebookLeadFromDmsRequiresMobile: true,
  facebookSmartReplyForDmsEnabled: true,
  facebookSmartReplyForCommentsEnabled: false,
};
const company = {
  _id: "fc1", name: "First Finance", isActive: true, profitRate: 6, maxTermMonths: 60, gracePeriodMonths: 0, adminFees: 100,
};
const other = { ...company, _id: "fc2", name: "Second Finance" };
/** The smart group as it is stored above. */
const smartStored = {
  orgId: "org-a",
  instagramEnabled: true,
  facebookEnabled: true,
  instagramEnabledForDms: false,
  instagramEnabledForComments: true,
  facebookEnabledForDms: true,
  facebookEnabledForComments: false,
  financingMode: "calculated",
  defaultDownPaymentPercent: 25,
  defaultFinanceCompanyId: "fc1",
  visibility: "dm",
};

function plan(id: keyof typeof PLANS) {
  server.rows["subscriptions:getMySubscription"] = { plan: id, status: "active", planDetails: PLANS[id], currentPeriodEnd: null };
}

beforeEach(() => {
  // A refusal is shown in the language kept there.
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  Object.assign(server, { read: [], sent: [], replaced: [], address: "", answer: async () => null });
  server.rows = {
    [INSTAGRAM]: instagram,
    [FACEBOOK]: facebook,
    "finance:listCompanies": [company, other],
    "orgSettings:get": {
      dealershipName: "Example Motors", dealershipAddress: "Amman", currencySymbol: "JOD", generatedLeadAutoAssignmentEnabled: false,
    },
  };
  plan("professional");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const account = (name: string) => within(screen.getByRole("region", { name }));
const dialog = () => within(screen.getByRole("dialog"));
type Where = Pick<typeof screen, "getByRole">;
const press = (where: Where, name: string) => fireEvent.click(where.getByRole("button", { name }));
const flip = (where: Where, name: string) => fireEvent.click(where.getByRole("switch", { name }));
const isOn = (where: Where, name: string) => where.getByRole("switch", { name }).getAttribute("aria-checked");
const write = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
/** jsdom does not tell a closed row that it was opened. */
function open(title: string) {
  const row = screen.getByText(title, { selector: "summary *" }).closest("details");
  if (!row) throw new Error(`no row called ${title}`);
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return within(row);
}
const text = (question: string, language: "In Arabic" | "In English") =>
  within(screen.getByRole("group", { name: question })).getByLabelText<HTMLTextAreaElement>(language);
/** An answer that waits until the test lets it through. */
function held() {
  let finish = () => {};
  server.answer = () => new Promise<null>((done) => { finish = () => done(null); });
  return () => act(async () => finish());
}

describe("a switch sends what is stored, with one value changed", () => {
  test("a ready reply switch, while another text is half written", async () => {
    render(<IntegrationsPage />);
    open("Ready replies on Instagram");
    write(screen.getByLabelText("Reply 1"), "Thanks, we wi");
    flip(account("Instagram"), "Ready reply to comments");
    await waitFor(() =>
      expect(server.sent).toEqual([["socialIntegrations:setInstagramAutoReplyConfig", {
        orgId: "org-a", enabledForDms: true, enabledForComments: true,
        messages: ["Thanks, we will call you"], mobileReceivedMessage: "We have your number",
      }]]),
    );
    expect(screen.getByLabelText<HTMLTextAreaElement>("Reply 1").value).toBe("Thanks, we wi");
  });

  test("a smart reply switch sends the stored first payment, company and mode, and leaves the texts out", async () => {
    render(<IntegrationsPage />);
    open("Instalments");
    write(screen.getByLabelText("First payment, %"), "40");
    write(screen.getByLabelText("On which company's terms?"), "fc2");
    open("Welcome and location");
    write(text("Said hello", "In English"), "Hel");
    flip(account("Instagram"), "Smart reply to messages");
    await waitFor(() => expect(server.sent).toEqual([[SMART, { ...smartStored, instagramEnabledForDms: true }]]));
    // Convex drops what is undefined, and the server then leaves the texts alone.
    expect(server.sent[0][1].customTemplatesEn).toBeUndefined();
  });

  test("the last smart switch of an account also switches the account's own flag off", async () => {
    render(<IntegrationsPage />);
    flip(account("Facebook"), "Smart reply to messages");
    await waitFor(() =>
      expect(server.sent).toEqual([[SMART, { ...smartStored, facebookEnabled: false, facebookEnabledForDms: false }]]),
    );
  });

  test("a lead switch", async () => {
    render(<IntegrationsPage />);
    flip(account("Facebook"), "Anyone who comments becomes a lead");
    await waitFor(() =>
      expect(server.sent).toEqual([["facebookIntegrations:setFacebookLeadCreationConfig", {
        orgId: "org-a", leadFromCommentsEnabled: false, leadFromDmsEnabled: true, leadFromDmsRequiresMobile: true,
      }]]),
    );
  });

  test("two quick presses in one group send one call, also on the two accounts of the smart group", async () => {
    const finish = held();
    render(<IntegrationsPage />);
    const smart = account("Instagram").getByRole("switch", { name: "Smart reply to messages" });
    // Both before the page can redraw, so the switch does not know yet that it is busy.
    act(() => {
      smart.click();
      smart.click();
    });
    flip(account("Facebook"), "Smart reply to comments");
    await finish();
    expect(server.sent).toHaveLength(1);
  });

  test("a switch does not move before the server answers, and a refused press leaves it where it was", async () => {
    server.answer = async () => { throw new Error("no"); };
    render(<IntegrationsPage />);
    flip(account("Instagram"), "Smart reply to messages");
    expect(isOn(account("Instagram"), "Smart reply to messages")).toBe("false");
    await act(async () => {});
    expect(isOn(account("Instagram"), "Smart reply to messages")).toBe("false");
    server.answer = async () => null;
    flip(account("Instagram"), "Smart reply to messages");
    await waitFor(() => expect(server.sent).toHaveLength(2));
  });

  test("ready replies are not switched on without a text", () => {
    render(<IntegrationsPage />);
    flip(account("Facebook"), "Ready reply to messages");
    expect(server.sent).toEqual([]);
  });
});

describe("what is not known is not said", () => {
  test.each([INSTAGRAM, FACEBOOK, "subscriptions:getMySubscription"])("%s still on its way: no account is called not connected", (read) => {
    server.rows[read] = undefined;
    render(<IntegrationsPage />);
    expect(screen.queryByText("Not connected")).toBeNull();
    expect(screen.queryByText("Your accounts are not connected")).toBeNull();
    expect(screen.getAllByRole("status")[0].textContent).toBe("Checking your accounts");
    expect(screen.queryAllByRole("switch")).toEqual([]);
  });

  test.each([INSTAGRAM, FACEBOOK, "subscriptions:getMySubscription"])("%s failed: the page says so, and another try works", (read) => {
    const good = server.rows[read];
    server.rows[read] = new Error("Server Error");
    render(<IntegrationsPage />);
    expect(screen.getByRole("alert").textContent).toContain("The accounts could not be checked.");
    server.rows[read] = good;
    press(screen, "Try again");
    expect(account("Instagram").getAllByRole("switch").length).toBeGreaterThan(5);
  });

  test("how leads are shared is not shown as off while it is still being read", () => {
    server.rows["orgSettings:get"] = undefined;
    render(<IntegrationsPage />);
    expect(screen.queryByRole("switch", { name: "Share new leads among the salespeople" })).toBeNull();
  });
});

describe("a plan without the social inbox", () => {
  beforeEach(() => {
    plan("free");
    server.rows["orgSettings:get"] = { instagramPageName: "example.motors" };
  });

  test("neither account is asked about, and the page leads to the plans", () => {
    render(<IntegrationsPage />);
    expect(server.read).not.toContain(INSTAGRAM);
    expect(server.read).not.toContain(FACEBOOK);
    expect(screen.getByRole("link", { name: "See the plans" }).getAttribute("href")).toBe("/org-a/settings/billing");
  });

  test("an account that is still connected can be disconnected, and the other is not offered", async () => {
    render(<IntegrationsPage />);
    expect(screen.getAllByRole("button", { name: /^Disconnect/ })).toHaveLength(1);
    press(account("Instagram"), "Disconnect");
    press(dialog(), "Disconnect");
    await waitFor(() => expect(server.sent).toEqual([["socialIntegrations:disconnect", { orgId: "org-a" }]]));
  });
});

describe("the instalment", () => {
  const general = { smartReplyFinancingMode: "generic", smartReplyDefaultFinanceCompanyId: undefined, smartReplyDefaultDownPaymentPercent: undefined };
  const save = () => press(screen, "Save: Instalments");

  test("nothing is sent until a company is chosen; then mode, company and first payment go together", async () => {
    Object.assign(server.rows, { [INSTAGRAM]: { ...instagram, ...general }, [FACEBOOK]: { ...facebook, ...general } });
    render(<IntegrationsPage />);
    const row = open("Instalments");
    fireEvent.click(row.getByRole("radio", { name: "Work out the instalment" }));
    save();
    expect(row.getByText("Choose the company first.")).toBeTruthy();
    expect(server.sent).toEqual([]);
    write(row.getByLabelText("On which company's terms?"), "fc2");
    expect(row.getByLabelText<HTMLSelectElement>("On which company's terms?").value).toBe("fc2");
    save();
    await waitFor(() =>
      expect(server.sent).toEqual([[SMART, {
        ...smartStored, financingMode: "calculated", defaultDownPaymentPercent: 20, defaultFinanceCompanyId: "fc2",
      }]]),
    );
  });

  test.each(["", "  ", "100", "-1", "ten"])("a first payment of '%s' is refused, not sent as 0", (typed) => {
    render(<IntegrationsPage />);
    const row = open("Instalments");
    write(row.getByLabelText("First payment, %"), typed);
    save();
    expect(row.getByText("Write a number from 0 to less than 100.")).toBeTruthy();
    expect(server.sent).toEqual([]);
  });

  test("a first payment of 0 is a real answer, in either kind of digits", async () => {
    render(<IntegrationsPage />);
    write(open("Instalments").getByLabelText("First payment, %"), "٠");
    save();
    await waitFor(() => expect(server.sent).toEqual([[SMART, { ...smartStored, defaultDownPaymentPercent: 0 }]]));
  });

  test("a stored company that is not used any more is shown as such, not as nothing", () => {
    server.rows["finance:listCompanies"] = [{ ...company, isActive: false }, other];
    render(<IntegrationsPage />);
    const row = open("Instalments");
    const chosen = row.getByLabelText<HTMLSelectElement>("On which company's terms?");
    expect(chosen.selectedOptions[0].textContent).toContain("First Finance");
    expect(row.getByText(dictionaries.en.SetSocMoneyNoFigure)).toBeTruthy();
  });

  test("while the companies cannot be read, no figure is saved on a company nobody can see", () => {
    server.rows["finance:listCompanies"] = new Error("no permission");
    render(<IntegrationsPage />);
    const row = open("Instalments");
    write(row.getByLabelText("First payment, %"), "30");
    save();
    expect(row.getByText(dictionaries.en.SetSocMoneyCompanyFailed)).toBeTruthy();
    expect(server.sent).toEqual([]);
  });
});

describe("the texts", () => {
  test("a saved text goes with the others of its language as they are stored, and the other language is left out", async () => {
    render(<IntegrationsPage />);
    open("Welcome and location");
    write(text("Said hello", "In English"), "Welcome!");
    press(screen, "Save: Welcome and location");
    await waitFor(() =>
      expect(server.sent).toEqual([[SMART, {
        ...smartStored, customTemplatesEn: JSON.stringify({ greeting: "Welcome!", priceAvailable: "It is {price}" }),
      }]]),
    );
  });

  test("a text of another row that is not saved yet is not sent with it", async () => {
    render(<IntegrationsPage />);
    open("The car and its price");
    write(text("Asked the price", "In Arabic"), "نص ناقص");
    open("Welcome and location");
    write(text("Said hello", "In English"), "Welcome!");
    press(screen, "Save: Welcome and location");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0][1].customTemplatesAr).toBeUndefined();
    expect(text("Asked the price", "In Arabic").value).toBe("نص ناقص");
  });

  test("a text changed elsewhere while it was being edited is refused and named; both ways out work", async () => {
    const page = render(<IntegrationsPage />);
    open("Welcome and location");
    write(text("Said hello", "In English"), "Mine");
    const theirs = { smartReplyCustomTemplatesEn: JSON.stringify({ greeting: "Theirs", priceAvailable: "New price text" }) };
    Object.assign(server.rows, { [INSTAGRAM]: { ...instagram, ...theirs }, [FACEBOOK]: { ...facebook, ...theirs } });
    page.rerender(<IntegrationsPage />);
    press(screen, "Save: Welcome and location");
    expect(server.sent).toEqual([]);
    const question = within(screen.getByRole("group", { name: "Said hello" }));
    expect(question.getByText("Theirs")).toBeTruthy();
    expect(text("Said hello", "In English").value).toBe("Mine");
    press(question, "Keep mine");
    press(screen, "Save: Welcome and location");
    await waitFor(() =>
      expect(server.sent[0]?.[1]).toMatchObject({
        customTemplatesEn: JSON.stringify({ greeting: "Mine", priceAvailable: "New price text" }),
      }),
    );
  });

  test("a built-in text that somebody replaced meanwhile counts as changed, though the field was shown empty", () => {
    const page = render(<IntegrationsPage />);
    open("Welcome and location");
    write(text("Asked where you are", "In English"), "Mine");
    const theirs = { smartReplyCustomTemplatesEn: JSON.stringify({ location: "Theirs" }) };
    Object.assign(server.rows, { [INSTAGRAM]: { ...instagram, ...theirs }, [FACEBOOK]: { ...facebook, ...theirs } });
    page.rerender(<IntegrationsPage />);
    press(screen, "Save: Welcome and location");
    expect(server.sent).toEqual([]);
    press(within(screen.getByRole("group", { name: "Asked where you are" })), "Take what it says now");
    expect(text("Asked where you are", "In English").value).toBe("Theirs");
  });

  test("the example is what the server would send, and a word it does not fill in is named", () => {
    render(<IntegrationsPage />);
    open("The car and its price");
    write(text("Asked the price", "In English"), "The {make} {model} is {price} {currency}");
    const question = within(screen.getByRole("group", { name: "Asked the price" }));
    expect(question.getByText("The {make} Elantra is 9800 JOD")).toBeTruthy();
    expect(question.getByText(/does not fill in/).textContent).toContain("{make}");
  });

  test("the last ready reply cannot be taken away while ready replies are on", () => {
    render(<IntegrationsPage />);
    const row = open("Ready replies on Instagram");
    write(row.getByLabelText("Reply 1"), " ");
    press(row, "Save: Ready replies on Instagram");
    expect(row.getByRole("alert").textContent).toContain("Leave one text");
    expect(server.sent).toEqual([]);
  });

  test("saving ready replies sends the switches as they are stored now, and an empty answer to a number as nothing", async () => {
    render(<IntegrationsPage />);
    const row = open("Ready replies on Instagram");
    press(row, "Add a reply");
    write(row.getByLabelText("Reply 2"), "See you soon");
    write(row.getByLabelText("When a message has a phone number"), "");
    press(row, "Save: Ready replies on Instagram");
    await waitFor(() =>
      expect(server.sent).toEqual([["socialIntegrations:setInstagramAutoReplyConfig", {
        orgId: "org-a", enabledForDms: true, enabledForComments: false,
        messages: ["Thanks, we will call you", "See you soon"], mobileReceivedMessage: undefined,
      }]]),
    );
  });
});

describe("connecting and disconnecting", () => {
  test("text in the address is never put on the page, and the address is cleaned", () => {
    server.address = "connected=instagram&error=1&errorMessage=Call%20079%20to%20get%20your%20money";
    render(<IntegrationsPage />);
    expect(screen.getByText("Instagram was not connected. Try again.")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Call 079");
    expect(server.replaced).toEqual(["/org-a/settings/integrations"]);
  });

  test("an account of another dealership is named as such: the server's own sentence is recognised", () => {
    server.address = new URLSearchParams({ connected: "instagram", error: "1", errorMessage: INSTAGRAM_ACCOUNT_IN_USE_MESSAGE }).toString();
    render(<IntegrationsPage />);
    expect(screen.getByText(dictionaries.en.SetSocBack_taken)).toBeTruthy();
  });

  test("the address alone does not make an account connected", () => {
    server.address = "connected=instagram";
    server.rows[INSTAGRAM] = { ...instagram, instagramConnected: false };
    render(<IntegrationsPage />);
    expect(screen.queryByText("Instagram is connected.")).toBeNull();
    expect(account("Instagram").getByText("Not connected")).toBeTruthy();
  });

  test("disconnecting asks first, and mentions automatic posts only for Instagram and only when they are on", async () => {
    const page = render(<IntegrationsPage />);
    press(account("Instagram"), "Disconnect");
    expect(server.sent).toEqual([]);
    expect(dialog().queryByText(/Automatic posting/)).toBeNull();
    server.rows[INSTAGRAM] = { ...instagram, socialAutoPostEnabled: true };
    page.rerender(<IntegrationsPage />);
    expect(dialog().getByText(/Automatic posting/)).toBeTruthy();
    press(dialog(), "Go back");
    press(account("Facebook"), "Disconnect");
    expect(dialog().queryByText(/Automatic posting/)).toBeNull();
    press(dialog(), "Disconnect");
    await waitFor(() => expect(server.sent).toEqual([["facebookIntegrations:disconnect", { orgId: "org-a" }]]));
  });

  test("one Facebook page is still a choice, and the page that is sent is the one chosen", async () => {
    server.rows[FACEBOOK] = {
      ...facebook, facebookConnected: false, facebookPageName: undefined,
      facebookAvailablePages: [{ id: "p1", name: "Example Motors" }, { id: "p2", name: "Example Vans" }],
    };
    render(<IntegrationsPage />);
    press(account("Facebook"), "Choose the page");
    press(dialog(), "Connect this page");
    expect(dialog().getByText("Choose a page.")).toBeTruthy();
    expect(server.sent).toEqual([]);
    fireEvent.click(dialog().getByRole("radio", { name: "Example Vans" }));
    fireEvent.click(await dialog().findByRole("button", { name: "Connect this page" }));
    await waitFor(() =>
      expect(server.sent).toEqual([["facebookIntegrations:selectFacebookPage", { orgId: "org-a", pageId: "p2" }]]),
    );
  });

  test("a text that is not saved is mentioned before leaving to connect", () => {
    server.rows[FACEBOOK] = { ...facebook, facebookConnected: false };
    render(<IntegrationsPage />);
    press(account("Facebook"), "Connect Facebook");
    expect(dialog().queryByText(/did not save it/)).toBeNull();
    press(dialog(), "Go back");
    open("Welcome and location");
    write(text("Said hello", "In English"), "Hel");
    press(account("Facebook"), "Connect Facebook");
    expect(dialog().getByText(/did not save it/)).toBeTruthy();
  });
});
