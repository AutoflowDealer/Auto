/**
 * SCRUM-1207: the "Instagram and Facebook" settings page. The real page, dialogs and words; only the
 * server and the address are replaced. What each switch sends is checked whole, because the server
 * replaces a group of settings at a time and forgets what is left out.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import IntegrationsPage from "@/app/(dashboard)/[orgId]/settings/integrations/page";
import { INSTAGRAM_ACCOUNT_IN_USE_MESSAGE } from "@/convex/socialIntegrations";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { calculateFinancingEstimate } from "@/lib/socialReplies";
import {
  account, company, dialog, FACEBOOK, facebook, flip, freshServerForEachTest, held, INSTAGRAM, instagram, isOn, open, other, plan,
  press, server, SMART, smartStored, text, write,
} from "@/test-utils/socialSettingsPage";

vi.mock("convex/react", async () => (await import("@/test-utils/socialSettingsPage")).convexReact);
vi.mock("next/navigation", async () => (await import("@/test-utils/socialSettingsPage")).nextNavigation);
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", async () => (await import("@/test-utils/socialSettingsPage")).languageProvider);

freshServerForEachTest();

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

  test("a showroom with no settings stored yet shares no leads, and one press starts it", async () => {
    server.rows["orgSettings:get"] = null;
    render(<IntegrationsPage />);
    const name = "Share new leads among the salespeople";
    expect(screen.queryAllByRole("switch", { name }).map((one) => one.getAttribute("aria-checked"))).toEqual(["false"]);
    flip(screen, name);
    await waitFor(() =>
      expect(server.sent).toEqual([["orgSettings:setGeneratedLeadAutoAssignmentEnabled", { orgId: "org-a", enabled: true }]]),
    );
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

  test.each([
    ["Instagram", true, true],
    ["Instagram", false, false],
    ["Facebook", true, false],
  ])("disconnecting %s with automatic posting stored as %s: said %s", (name, socialAutoPostEnabled, said) => {
    server.rows["orgSettings:get"] = { instagramPageName: "example.motors", facebookPageName: "Example Motors", socialAutoPostEnabled };
    render(<IntegrationsPage />);
    press(account(name), "Disconnect");
    expect(dialog().queryByText(/Automatic posting/) !== null).toBe(said);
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

  /** What is stored now, on the row both accounts share. */
  const store = (change: Record<string, unknown>) => {
    for (const read of [INSTAGRAM, FACEBOOK]) server.rows[read] = { ...(server.rows[read] as object), ...change };
  };
  const percentField = () => screen.getByLabelText<HTMLInputElement>("First payment, %");
  const companyField = () => screen.getByLabelText<HTMLSelectElement>("On which company's terms?");
  const choose = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
  const sumOf = (title: string) => screen.getByText(title, { selector: "summary *" }).closest("summary")?.textContent;

  test.each([
    ["en", "public", "dm", true],
    ["en", "dm", "public", false],
    ["ar", "public", "dm", true],
    ["ar", "dm", "public", false],
  ] as const)("%s: stored %s, %s only chosen: the public figure is announced as the save will leave it", (language, stored, typed, warned) => {
    server.language = language;
    store({ smartReplyVisibility: stored });
    const words = dictionaries[language];
    render(<IntegrationsPage />);
    open(words.SetSocRowMoney);
    fireEvent.click(open(words.SetSocRowWhere).getByRole("radio", { name: words[`SetSocWhere_${typed}`] }));
    expect(screen.queryByText(words.SetSocMoneyPublic) !== null).toBe(warned);
  });

  describe("saving the general reply", () => {
    /** A first payment and a company are typed, then the general reply is wanted after all. */
    function typeThenGeneral() {
      const page = render(<IntegrationsPage />);
      open("Instalments");
      write(percentField(), "40");
      write(companyField(), "fc2");
      choose("A general reply, no figures");
      write(text("The general reply", "In English"), "Call us");
      return page;
    }
    const sentGeneral = { ...smartStored, financingMode: "generic", customTemplatesEn: expect.stringContaining("Call us") };
    const nowGeneral = {
      smartReplyFinancingMode: "generic",
      smartReplyCustomTemplatesEn: JSON.stringify({ greeting: "Hello from us", priceAvailable: "It is {price}", financingGeneric: "Call us" }),
    };
    /** The stored first payment goes with it, never the typed one. */
    async function saved(page: ReturnType<typeof render>, defaultDownPaymentPercent = 25) {
      save();
      await waitFor(() => expect(server.sent).toEqual([[SMART, { ...sentGeneral, defaultDownPaymentPercent }]]));
      await act(async () => {});
      store(nowGeneral);
      page.rerender(<IntegrationsPage />);
    }

    test("keeps the terms that were typed and not sent, says so, and the row and its button agree", async () => {
      const page = typeThenGeneral();
      await saved(page);
      choose("Work out the instalment");
      expect([percentField().value, companyField().value]).toEqual(["40", "fc2"]);
      expect(sumOf("Instalments")).toContain("Not saved yet");
      choose("A general reply, no figures");
      // The closed row and the line beside the button.
      expect(sumOf("Instalments")).toContain("No figures");
      expect(screen.queryAllByText("Not saved yet")).toEqual([]);
      expect(screen.getByText(dictionaries.en.SetSocMoneyKept)).toBeTruthy();
      press(screen, dictionaries.en.SetSocMoneyKeptDrop);
      expect(screen.queryByText(dictionaries.en.SetSocMoneyKept)).toBeNull();
      choose("Work out the instalment");
      expect([percentField().value, companyField().value]).toEqual(["25", "fc1"]);
    });

    test("a hidden first payment that somebody else changed is still asked about when it is shown again", async () => {
      const page = typeThenGeneral();
      store({ smartReplyDefaultDownPaymentPercent: 30 });
      page.rerender(<IntegrationsPage />);
      await saved(page, 30);
      choose("Work out the instalment");
      expect(percentField().value).toBe("40");
      expect(screen.getByText(dictionaries.en.SetSocChanged)).toBeTruthy();
      press(screen, "Take what it says now");
      expect(percentField().value).toBe("30");
    });

    test("a refusal forgets nothing", async () => {
      server.answer = async () => { throw new Error("no"); };
      typeThenGeneral();
      save();
      await waitFor(() => expect(server.sent).toHaveLength(1));
      await act(async () => {});
      expect(text("The general reply", "In English").value).toBe("Call us");
      expect(sumOf("Instalments")).toContain("Not saved yet");
      choose("Work out the instalment");
      expect([percentField().value, companyField().value]).toEqual(["40", "fc2"]);
    });
  });

  describe("the first payment", () => {
    /** The monthly figure of the example car, by the function that answers customers. */
    const figureAt = (percent: number) =>
      String(calculateFinancingEstimate({
        vehicle: { sellingPrice: 9800, status: "AVAILABLE" },
        orgSettings: { smartReplyFinancingMode: "calculated", smartReplyDefaultDownPaymentPercent: percent },
        financeCompany: company,
      })?.monthlyAmount);
    const example = () => screen.getByRole("group", { name: "The reply with the figure" }).textContent;

    test("a stored one with more places than the field takes goes back exactly as it was, and the example uses it", async () => {
      store({ smartReplyDefaultDownPaymentPercent: 45.1234 });
      render(<IntegrationsPage />);
      open("Instalments");
      expect(figureAt(45.1234)).not.toBe(figureAt(20));
      expect(example()).toContain(`from ${figureAt(45.1234)} JOD`);
      write(companyField(), "fc2");
      save();
      await waitFor(() =>
        expect(server.sent).toEqual([[SMART, { ...smartStored, defaultDownPaymentPercent: 45.1234, defaultFinanceCompanyId: "fc2" }]]),
      );
    });

    test.each(["ten", "", "100", "20.1234"])("typed '%s' shows no example, instead of one on the usual first payment", (typed) => {
      render(<IntegrationsPage />);
      open("Instalments");
      write(percentField(), typed);
      expect(example()).not.toContain("JOD");
    });

    test("none stored: the server counts with 20, and so does the example", () => {
      store({ smartReplyDefaultDownPaymentPercent: undefined });
      render(<IntegrationsPage />);
      open("Instalments");
      expect(example()).toContain(`from ${figureAt(20)} JOD`);
    });

    test("0 and an Arabic decimal separator are used as they are typed", async () => {
      render(<IntegrationsPage />);
      open("Instalments");
      write(percentField(), "0");
      expect(example()).toContain(`from ${figureAt(0)} JOD`);
      write(percentField(), "٤٠٫٥");
      expect(example()).toContain(`from ${figureAt(40.5)} JOD`);
      save();
      await waitFor(() => expect(server.sent).toEqual([[SMART, { ...smartStored, defaultDownPaymentPercent: 40.5 }]]));
    });
  });

  test("while the group is being saved its choices cannot be changed, and can again afterwards", async () => {
    render(<IntegrationsPage />);
    open("Instalments");
    open("Where replies to comments show");
    const controls = () => [
      percentField(), companyField(),
      screen.getByRole("radio", { name: "Work out the instalment" }), screen.getByRole("radio", { name: "Under the post, for everyone" }),
    ];
    const locked = () => controls().map((control) => control.closest("fieldset:disabled") !== null);
    const finish = held();
    flip(account("Instagram"), "Smart reply to messages");
    expect(locked()).toEqual([true, true, true, true]);
    await finish();
    expect(locked()).toEqual([false, false, false, false]);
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

  test("without an address the example of the location is what goes out instead", () => {
    server.rows["orgSettings:get"] = { dealershipName: "Example Motors", currencySymbol: "JOD" };
    render(<IntegrationsPage />);
    open("Welcome and location");
    const question = within(screen.getByRole("group", { name: "Asked where you are" }));
    expect(question.queryByText(/Example Street/)).toBeNull();
    expect(question.getByText("Message us and we'll send you our location.")).toBeTruthy();
    write(text("Asked where you are, and no address is in the settings", "In English"), "Ask us for the map");
    expect(question.getByText("Ask us for the map")).toBeTruthy();
    expect(question.getAllByText(dictionaries.en.SetSocReadsNoAddress)).toHaveLength(2);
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
