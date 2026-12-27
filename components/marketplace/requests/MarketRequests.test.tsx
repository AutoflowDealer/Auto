import { describe, expect, test } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { REQUESTS, TRADES, CARS, PROFILE, server, words, NOW, DAY, request, tradeIn, car, cars, may, said, open, dialog, press, field, write, choose, reply, offer, review, send, settle, closes, onlySanad } from "./marketTestFixture";
import { MarketplaceRequestsClient } from "@/app/(dashboard)/[orgId]/marketplace/requests/client";

describe("what is sent", () => {
  test("a trade-in offer shows the exact amount and owner before sending, and can be edited", async () => {
    onlySanad();
    open();
    offer();
    write(words.SoukOfferAmount, "8249.999");
    press(dialog(), "Review before sending");
    await settle();
    expect(server.sent).toEqual([]);
    expect(dialog().getByText("Sanad")).toBeTruthy();
    expect(dialog().getByText("120,000 km")).toBeTruthy();
    expect(dialog().getByText(/8,249\.999/)).toBeTruthy();
    press(dialog(), "Edit answer");
    expect(field(words.SoukOfferAmount).value).toBe("8249.999");
    write(words.SoukOfferAmount, "9000");
    press(dialog(), "Review before sending");
    await settle();
    expect(server.sent).toEqual([]);
    press(dialog(), words.SoukSendOffer);
    await closes();
    expect(server.sent).toEqual([["marketplaceTradeIns:makeOffer", { orgId: "org-a", tradeInRequestId: "t1", offerAmountJod: 9000 }]]);
  });

  test("the selected car must still be available after reviewing a price", async () => {
    const page = open();
    reply();
    write(words.SoukWhichCar, "v1");
    write(words.SoukPrice, "16900.555");
    press(dialog(), "Review before sending");
    await settle();
    expect(server.sent).toEqual([]);
    expect(dialog().getByText("2019 Kia Sorento")).toBeTruthy();
    expect(dialog().getByText(/16,900\.555/)).toBeTruthy();
    cars();
    page.rerender(<MarketplaceRequestsClient />);
    press(dialog(), words.SoukSend);
    await settle();
    expect(server.sent).toEqual([]);
    expect(dialog().getByText(words.SoukCarGone)).toBeTruthy();
  });

  test.each(["ACCEPTED", "COMPLETED"])("a request marked %s cannot be answered from a closed row or an open draft", async (status) => {
    const page = open();
    reply();
    server.rows[REQUESTS] = [request({ status })];
    page.rerender(<MarketplaceRequestsClient />);
    expect(dialog().getByRole("alert").textContent).toBe(words.SoukNo_closed);
    press(dialog(), words.WorkBack);
    fireEvent.click(document.querySelector("summary")!);
    await screen.findByText(words.SoukPay);
    expect(screen.queryByRole("button", { name: words.SoukReply })).toBeNull();
    expect(screen.queryByRole("button", { name: words.SoukPass })).toBeNull();
    expect(server.sent).toEqual([]);
  });

  test.each([
    ["a reply", () => {}, () => { reply(); choose(words.SoukKind_HAVE_SIMILAR); }, words.SoukSend],
    ["an offer", onlySanad, () => { offer(); write(words.SoukOfferAmount, "7000"); }, words.SoukSendOffer],
  ])("%s pressed twice at once is sent once", async (_, given, fill, ok) => {
    given();
    let finish!: (value: unknown) => void;
    server.answer = () => new Promise((resolve) => { finish = resolve; });
    open();
    fill();
    review();
    await settle();
    expect(dialog().getByRole("button", { name: ok })).toBeTruthy();
    expect(server.sent).toEqual([]);
    const form = screen.getByRole("dialog").querySelector("form")!;
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(server.sent).toHaveLength(1);
    await act(async () => finish(null));
    await closes();
  });

  test("the four answers each send their own facts and nothing else", async () => {
    const facts: [string, () => void, object][] = [
      [words.SoukKind_HAVE_MATCH, () => write(words.SoukWhichCar, "v1"), { kind: "HAVE_MATCH", vehicleId: "v1", offerPriceJod: 16900.5, note: "Come and see it" }],
      [words.SoukKind_HAVE_SIMILAR, () => write(words.SoukWhichCar, "v1"), { kind: "HAVE_SIMILAR", vehicleId: "v1", offerPriceJod: 16900.5, note: "Come and see it" }],
      [words.SoukKind_CAN_SOURCE, () => { write(words.SoukLowest, "15000"); write(words.SoukHighest, "17000"); write(words.SoukDays, "٣۰"); },
        { kind: "CAN_SOURCE", sourcingRange: { minJod: 15000, maxJod: 17000, etaDays: 30 }, note: "Come and see it" }],
      [words.SoukKind_NOT_AVAILABLE, () => {}, { kind: "NOT_AVAILABLE" }],
    ];
    for (const [kind, more, expected] of facts) {
      server.sent = [];
      open();
      reply();
      choose(words.SoukKind_HAVE_SIMILAR);
      write(words.SoukPrice, "16900.5");
      if (kind !== words.SoukKind_NOT_AVAILABLE) write(words.SoukWord, "  Come and see it ");
      choose(kind);
      more();
      if (kind === words.SoukKind_NOT_AVAILABLE) press(dialog(), words.SoukSavePass);
      else await send();
      await closes();
      expect(server.sent).toEqual([["marketplaceResponses:respond", { orgId: "org-a", requestId: "r1", ...expected }]]);
      cleanup();
    }
  });

  test("not available sends no car and no price, even when both were given first", async () => {
    open();
    reply();
    choose(words.SoukKind_HAVE_MATCH);
    write(words.SoukWhichCar, "v1");
    write(words.SoukPrice, "16900");
    choose(words.SoukKind_NOT_AVAILABLE);
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    await closes();
    expect(server.sent[0][1]).toMatchObject({ kind: "NOT_AVAILABLE" });
    expect(server.sent[0][1].vehicleId).toBeUndefined();
    expect(server.sent[0][1].offerPriceJod).toBeUndefined();
  });

  test.each(["0", "-5", "12,000", "abc", "1.2345"])("the price %s is refused in words and not sent", async (typed) => {
    open();
    reply();
    choose(words.SoukKind_HAVE_SIMILAR);
    write(words.SoukPrice, typed);
    review();
    await settle();
    expect(server.sent).toEqual([]);
    expect(field(words.SoukPrice).getAttribute("aria-invalid")).toBe("true");
    expect(field(words.SoukPrice).value).toBe(typed);
  });

  test.each(["", "0", "-5", "abc", "1.2345"])("an offer of '%s' is refused in words and not sent", async (typed) => {
    onlySanad();
    open();
    offer();
    write(words.SoukOfferAmount, typed);
    review();
    await settle();
    expect(server.sent).toEqual([]);
    expect(field(words.SoukOfferAmount).getAttribute("aria-invalid")).toBe("true");
  });

  test.each([
    ["no price", "", "17000", "30", words.SoukLowest],
    ["the highest below the lowest", "18000", "17000", "30", words.SoukHighest],
    ...["0", "1e2", "0x10", "2.5", "١٫٠", "+2"].map(days => [`invalid ETA ${days}`, "15000", "17000", days, words.SoukDays]),
  ])("a car we would get, with %s, is not sent", async (_, lowest, highest, days, wrong) => {
    open();
    reply();
    choose(words.SoukKind_CAN_SOURCE);
    write(words.SoukLowest, lowest);
    write(words.SoukHighest, highest);
    write(words.SoukDays, days);
    review();
    await settle();
    expect(server.sent).toEqual([]);
    expect(field(wrong).getAttribute("aria-invalid")).toBe("true");
  });

  test("a car that is sold while the dialog is open is not sent", async () => {
    const page = open();
    reply();
    choose(words.SoukKind_HAVE_MATCH);
    write(words.SoukWhichCar, "v1");
    cars(car({ _id: "v2", year: 2020 }));
    page.rerender(<MarketplaceRequestsClient />);
    review();
    await settle();
    expect(server.sent).toEqual([]);
    expect(dialog().getByText(words.SoukCarGone)).toBeTruthy();
  });

  test.each([
    ["failed", new Error("Server Error")],
    ["is still being read", undefined],
  ])("when the car list %s, the chosen car is kept, nothing is sent, and it works again when the list is back", async (_, unread) => {
    const page = open();
    reply();
    choose(words.SoukKind_HAVE_SIMILAR);
    write(words.SoukWhichCar, "v1");
    server.rows[CARS] = unread;
    page.rerender(<MarketplaceRequestsClient />);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      review();
      await settle();
      expect(server.sent).toEqual([]);
      expect(dialog().getByText(words.SoukCarsUnread)).toBeTruthy();
      expect(field(words.SoukWhichCar).value).toBe("v1");
    }
    cars(car());
    page.rerender(<MarketplaceRequestsClient />);
    // Retry detaches the failed subscription before asking for the cars again.
    await waitFor(() => expect(dialog().queryByText(words.SoukCarsWait)).toBeNull());
    expect(dialog().queryByText(words.SoukCarsUnread)).toBeNull();
    await send();
    await closes();
    expect(server.sent).toHaveLength(1);
    expect(server.sent[0][1]).toMatchObject({ kind: "HAVE_SIMILAR", vehicleId: "v1" });
  });

  test("sending while the car list has failed asks for that list again", async () => {
    server.rows[CARS] = new Error("Server Error");
    open();
    reply();
    choose(words.SoukKind_HAVE_MATCH);
    expect(dialog().getByText(words.SoukCarsFailed)).toBeTruthy();
    review();
    expect(await dialog().findByText(words.SoukCarsWait)).toBeTruthy();
    expect(await dialog().findByText(words.SoukCarsFailed)).toBeTruthy();
    const report = ["market-requests-cars", new Error("Market read failed")];
    expect(server.report.mock.calls).toEqual([report, report]);
    expect(server.sent).toEqual([]);
  });

  test("a car taken off on purpose while the list has failed does not stop the reply", async () => {
    const page = open();
    reply();
    choose(words.SoukKind_HAVE_SIMILAR);
    write(words.SoukWhichCar, "v1");
    server.rows[CARS] = new Error("Server Error");
    page.rerender(<MarketplaceRequestsClient />);
    write(words.SoukWhichCar, "");
    await send();
    await closes();
    expect(server.sent[0][1].vehicleId).toBeUndefined();
  });

  // As a number this one is a fils more: 8796093022208.002.
  test.each(["8796093022208.001", "8999999999999.029", "99999999999999999"])("%s cannot be sent as typed, so it is refused in words everywhere", async (typed) => {
    server.rows[TRADES] = [tradeIn()];
    open();
    reply();
    choose(words.SoukKind_HAVE_SIMILAR);
    write(words.SoukPrice, typed);
    review();
    await settle();
    expect(dialog().getByText(words.SoukTooLarge)).toBeTruthy();
    choose(words.SoukKind_CAN_SOURCE);
    write(words.SoukLowest, typed);
    write(words.SoukHighest, typed);
    write(words.SoukDays, "1");
    review();
    await settle();
    expect(server.sent).toEqual([]);
    expect(dialog().getAllByText(words.SoukTooLarge)).toHaveLength(2);
    press(dialog(), words.WorkBack);
    fireEvent.click(screen.getByText("Sanad", { selector: "summary bdi" }));
    fireEvent.click(await screen.findByRole("button", { name: words.SoukOffer }));
    write(words.SoukOfferAmount, typed);
    review();
    await settle();
    expect(server.sent).toEqual([]);
    expect(dialog().getByText(words.SoukTooLarge)).toBeTruthy();
  });

  test.each([["0.001", 0.001], ["16900.555", 16900.555], ["8249.999", 8249.999]])("an ordinary offer of %s is sent as typed", async (typed, value) => {
    onlySanad();
    open();
    offer();
    write(words.SoukOfferAmount, typed);
    review();
    await settle();
    expect(server.sent).toEqual([]);
    press(dialog(), words.SoukSendOffer);
    await closes();
    expect(server.sent[0][1].offerAmountJod).toBe(value);
  });

  test("before 'not available' is saved, it is said that it uses a reply of a limited package", () => {
    open();
    reply();
    expect(dialog().queryByText(/limited number of replies/)).toBeNull();
    choose(words.SoukKind_NOT_AVAILABLE);
    expect(dialog().getByText(/if your market package has a limited number of replies/i)).toBeTruthy();
  });
});

describe("when nothing may be sent, or the server refuses", () => {
  test("a synchronous send failure preserves the amount and requires review again before retry", async () => {
    server.answer = () => { throw new Error("internal details"); };
    onlySanad();
    open();
    offer();
    write(words.SoukOfferAmount, "8249.999");
    review();
    await settle();
    press(dialog(), words.SoukSendOffer);
    expect((await dialog().findByRole("alert")).textContent).toBe(words.SoukNo_other);
    expect(document.body.textContent).not.toContain("internal details");
    expect(document.activeElement).toBe(dialog().getByRole("alert"));
    expect(server.report.mock.calls).toEqual([["market-answer", new Error("Market answer failed")]]);
    expect(field(words.SoukOfferAmount).value).toBe("8249.999");
    server.answer = () => Promise.resolve(null);
    review();
    await settle();
    expect(server.sent).toHaveLength(1);
    press(dialog(), words.SoukSendOffer);
    await closes();
    expect(server.sent).toHaveLength(2);
  });

  test.each([
    ["Forbidden: Missing required permissions: view:vehicles", words.SoukNo_access],
    ["Upgrade required: you've used all the marketplace leads in your current package this period. Upgrade your AutoFlow plan for more.", words.SoukNo_quota],
    ["Upgrade required: your Founding Dealer window has ended. Upgrade your AutoFlow plan to keep receiving marketplace leads.", words.SoukNo_founding],
    ["Upgrade required: a reason this page does not know.", words.SoukNo_plan],
    ["Your dealership already answered this request.", words.SoukNo_answered],
    ["Vehicle not found.", words.SoukNo_car],
    ["Something the page has never heard of", words.SoukNo_other],
  ])("'%s' is said in plain words, and what was typed stays", async (raw, plain) => {
    server.answer = async () => { throw new ConvexError(raw.startsWith("Forbidden:") ? { code: "FORBIDDEN", message: raw } : raw); };
    open();
    reply();
    choose(words.SoukKind_HAVE_SIMILAR);
    write(words.SoukPrice, "16900");
    write(words.SoukWord, "Come and see it");
    await send();
    expect((await dialog().findByRole("alert")).textContent).toBe(plain);
    expect(document.body.textContent).not.toContain(raw);
    expect(document.activeElement).toBe(dialog().getByRole("alert"));
    expect(server.report.mock.calls).toEqual([["market-answer", new Error("Market answer failed")]]);
    expect(field(words.SoukPrice).value).toBe("16900");
    expect(field(words.SoukWord).value).toBe("Come and see it");
  });

  test.each([
    ["a request a colleague answered", () => {}, () => { reply(); choose(words.SoukKind_HAVE_SIMILAR); },
      () => { server.rows[REQUESTS] = [request({ latestResponse: said("HAVE_MATCH") })]; }, words.SoukSend, words.SoukNo_answered],
    ["a request that expired", () => {}, () => { reply(); choose(words.SoukKind_HAVE_SIMILAR); },
      () => { server.rows[REQUESTS] = [request({ status: "EXPIRED" })]; }, words.SoukSend, words.SoukNo_closed],
    ["a trade-in a colleague made an offer on", onlySanad, () => { offer(); write(words.SoukOfferAmount, "7000"); },
      () => { server.rows[TRADES] = [tradeIn({ status: "OFFERED", offerAmountJod: 6500, offeredAt: NOW })]; }, words.SoukSendOffer, words.SoukNo_offered],
  ])("%s while the dialog is open is said at once, and not answered over", async (_, given, fill, meanwhile, ok, why) => {
    given();
    const page = open();
    fill();
    review();
    await settle();
    expect(server.sent).toEqual([]);
    meanwhile();
    page.rerender(<MarketplaceRequestsClient />);
    expect(dialog().getByRole("alert").textContent).toBe(why);
    expect(dialog().queryByRole("button", { name: ok })).toBeNull();
    await settle();
    expect(server.sent).toEqual([]);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  test("our own reply arriving on the list before the server confirms is not called a colleague's", async () => {
    let finish!: (value: unknown) => void;
    server.answer = () => new Promise((resolve) => { finish = resolve; });
    const page = open();
    reply();
    choose(words.SoukKind_HAVE_SIMILAR);
    await send();
    server.rows[REQUESTS] = [request({ latestResponse: said("HAVE_SIMILAR") })];
    page.rerender(<MarketplaceRequestsClient />);
    expect(dialog().queryByRole("alert")).toBeNull();
    await act(async () => finish(null));
    await closes();
  });
});

describe("a list that was not read whole", () => {
  const text = () => document.body.textContent ?? "";
  const failed = new Error("[CONVEX Q(marketplace)] Server Error");

  test("while loading, it says neither 'nothing yet' nor 'nobody waits'", () => {
    server.rows[REQUESTS] = undefined;
    server.rows[TRADES] = undefined;
    open();
    expect(screen.getByRole("status").textContent).toBe(words.SoukWait);
    for (const wrong of [words.SoukEmpty, words.SoukHeadNone, words.SoukTurnCalm]) expect(text()).not.toContain(wrong);
    expect(text()).not.toMatch(/\d/);
  });

  test("when both fail, it says so, with another try and no number", () => {
    server.rows[REQUESTS] = failed;
    server.rows[TRADES] = failed;
    open();
    expect(screen.getByRole("alert").textContent).toContain(words.SoukFailAll);
    expect(server.report.mock.calls).toEqual([["market-requests", new Error("Market read failed")]]);
    expect(screen.getByRole("button", { name: words.WorkRetry })).toBeTruthy();
    for (const wrong of [words.SoukEmpty, words.SoukHeadNone, "Server Error"]) expect(text()).not.toContain(wrong);
    expect(text()).not.toMatch(/\d/);
  });

  test.each([
    ["the trade-ins", TRADES, REQUESTS, () => [request()], words.SoukFailTrades],
    ["the buyers' requests", REQUESTS, TRADES, () => [tradeIn()], words.SoukFailBuyers],
  ])("when only %s fail, the other list stands and no total is given", (_, lost, read, rows, why) => {
    server.rows[lost] = failed;
    server.rows[read] = rows();
    open();
    expect(screen.getByRole("alert").textContent).toContain(why);
    expect(screen.getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { level: 2, name: /At least 1 person/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: words.WorkAll })).toBeTruthy();
    cleanup();

    server.rows[read] = [];
    open();
    for (const wrong of [words.SoukEmpty, words.SoukHeadNone, words.SoukTurnCalm]) expect(text()).not.toContain(wrong);
  });

  test("a full list of 100 is 'at least', without an oldest or a number on any choice", () => {
    server.rows[REQUESTS] = Array.from({ length: 100 }, (_, n) => request({ requestId: `r${n}` }));
    open();
    expect(screen.getByRole("heading", { level: 2, name: "At least 100 people are waiting for your answer." })).toBeTruthy();
    expect(text()).toContain(words.SoukNewestOnly);
    for (const name of [words.WorkAll, words.SoukShow_waiting, words.SoukShow_trade, words.SoukShow_answered])
      expect(screen.getByRole("button", { name })).toBeTruthy();
    cleanup();

    server.rows[REQUESTS] = Array.from({ length: 100 }, (_, n) => request({ requestId: `r${n}`, latestResponse: said("HAVE_MATCH") }));
    open();
    for (const wrong of [words.SoukHeadNone, words.SoukTurnCalm]) expect(text()).not.toContain(wrong);
  });

  test.each([
    ["failed", () => { server.rows[TRADES] = failed; }],
    ["is being read again", () => { server.rows[TRADES] = undefined; }],
    ["stops at its newest 100", () => { server.rows[REQUESTS] = Array.from({ length: 100 }, (_, n) => request({ requestId: `r${n}` })); }],
  ])("when a list %s, an empty choice or search does not say there is nothing", (_, meanwhile) => {
    const page = open();
    meanwhile();
    page.rerender(<MarketplaceRequestsClient />);
    const saysUnread = () => {
      expect(screen.getByText(words.SoukNoneRead)).toBeTruthy();
      for (const wrong of [words.SoukNoneHere, words.WorkNoMatch]) expect(text()).not.toContain(wrong);
    };
    press(screen, words.SoukShow_trade);
    saysUnread();
    press(screen, words.WorkAll);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nobody" } });
    saysUnread();
  });

  test("both lists read whole and empty say so, and nobody waiting is calm", () => {
    server.rows[REQUESTS] = [];
    open();
    expect(screen.getByRole("heading", { name: words.SoukEmpty })).toBeTruthy();
    cleanup();
    server.rows[REQUESTS] = [request({ latestResponse: said("HAVE_MATCH") })];
    open();
    expect(screen.getByRole("heading", { level: 2, name: words.SoukHeadNone })).toBeTruthy();
    expect(screen.getByRole("button", { name: `${words.SoukShow_answered} 1` })).toBeTruthy();
  });
});

describe("who may see what", () => {
  test.each([true, false])("inventory visibility changing from %s cannot unlock a pending pass", async initial => {
    let reject!: (error: Error) => void;
    server.answer = () => new Promise((_, fail) => { reject = fail; });
    may(...(initial ? ["view:vehicles"] : []));
    const page = open();
    reply();
    choose(words.SoukKind_NOT_AVAILABLE);
    press(dialog(), words.SoukSavePass);
    may(...(initial ? [] : ["view:vehicles"]));
    page.rerender(<MarketplaceRequestsClient />);
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    expect(server.sent).toHaveLength(1);
    await act(async () => reject(new Error("unavailable")));
    expect(dialog().getByRole("alert").textContent).toBe(words.SoukNo_other);
    server.answer = async () => null;
    press(dialog(), words.SoukSavePass);
    await closes();
    expect(server.sent).toHaveLength(2);
  });

  test("a known reply limit leaves trade-ins available, and renews with the package", async () => {
    may("marketplace:settings");
    server.rows[TRADES] = [tradeIn()];
    const profile = { isOptedIn: true, tier: "LEAD_PACKAGE", leadQuota: 1, leadsUsedThisPeriod: 1, createdAt: NOW };
    server.rows[PROFILE] = profile;
    const page = open();
    fireEvent.click(screen.getByText("Basel", { selector: "summary bdi" }));
    await screen.findByText(words.SoukPay);
    expect(screen.queryByRole("button", { name: /Reply|Not available/ })).toBeNull();
    offer();
    expect(dialog().getByText("120,000 km")).toBeTruthy();
    press(dialog(), words.WorkBack);
    server.rows[PROFILE] = { ...profile, leadPeriodStartedAt: NOW - 31 * DAY };
    page.rerender(<MarketplaceRequestsClient />);
    reply();
    review();
    await settle();
    server.rows[PROFILE] = profile;
    page.rerender(<MarketplaceRequestsClient />);
    expect(dialog().getByRole("alert").textContent).toBe(words.SoukStop_quota);
    expect(dialog().queryByRole("button", { name: words.SoukSend })).toBeNull();
    press(dialog(), words.SoukShowReplies);
    expect(dialog().getByRole("button", { name: words.SoukSend })).toBeTruthy();
    expect(server.sent).toEqual([]);
  });

  test.each([
    { tier: "FREE_FOUNDING", foundingWindowEndsAt: NOW - 60000 },
    { tier: "LEAD_PACKAGE", leadQuota: 1, leadsUsedThisPeriod: 1, leadPeriodStartedAt: NOW - 30 * DAY + 60000 },
  ])("clock skew around a $tier boundary cannot prevent a server-approved reply", async profile => {
    may("marketplace:settings");
    server.rows[PROFILE] = { ...profile, isOptedIn: true, createdAt: NOW - 60 * DAY };
    open();
    press(screen, words.SoukShowReplies);
    reply();
    await send();
    await closes();
    expect(server.sent).toHaveLength(1);
  });

  test("the empty trade list cannot speak for a pending buyer list", () => {
    server.rows[REQUESTS] = undefined;
    const page = open();
    expect(screen.getByRole("status").textContent).toBe(words.SoukWait);
    expect(screen.queryByTestId("market-empty")).toBeNull();
    expect(screen.queryByText(words.SoukHeadNone)).toBeNull();
    server.rows[REQUESTS] = [request()];
    page.rerender(<MarketplaceRequestsClient />);
    expect(screen.getByRole("button", { name: "Reply to Basel" })).toBeTruthy();
  });

  test("changing inventory access clears the previous selection and requires a fresh review", async () => {
    const page = open();
    reply();
    write(words.SoukWhichCar, "v1");
    review();
    await settle();
    expect(dialog().getByText("2019 Kia Sorento")).toBeTruthy();
    may();
    page.rerender(<MarketplaceRequestsClient />);
    expect(dialog().queryByText("2019 Kia Sorento")).toBeNull();
    may("view:vehicles");
    page.rerender(<MarketplaceRequestsClient />);
    expect(field(words.SoukWhichCar).value).toBe("");
    expect(dialog().queryByRole("button", { name: words.SoukSend })).toBeNull();
    expect(server.sent).toEqual([]);
  });

  test("without the right to see cars, no car is asked for and none can be chosen", async () => {
    may();
    open();
    reply();
    expect(server.asked.has(CARS)).toBe(false);
    expect(dialog().queryByRole("combobox")).toBeNull();
    expect(dialog().queryByRole("radio", { name: words.SoukKind_HAVE_MATCH })).toBeNull();
    await send();
    await closes();
    expect(server.sent[0][1]).toMatchObject({ kind: "HAVE_SIMILAR" });
    expect(server.sent[0][1].vehicleId).toBeUndefined();
  });

  test("the market profile is asked for only with its own right, and says when replies are stopped", () => {
    open();
    expect(server.asked.has(PROFILE)).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();
    may("view:vehicles", "marketplace:settings");
    // Still being read, or not readable: nothing is known, so nothing is claimed.
    for (const unread of [undefined, new Error("Server Error")]) {
      server.rows[PROFILE] = unread;
      open();
      expect(server.asked.has(PROFILE)).toBe(true);
      expect(screen.queryByRole("alert")).toBeNull();
      cleanup();
    }
    server.rows[PROFILE] = { isOptedIn: true, tier: "FREE_FOUNDING", createdAt: NOW - 90 * DAY, leadsUsedThisPeriod: 0 };
    open();
    expect(screen.getByRole("alert").textContent).toContain(words.SoukStop_founding);
    expect(screen.getByText(words.SoukTurnPaused)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reply to Basel" })).toBeNull();
  });

  test("the owner's phone number, which the server sends with a trade-in, is never shown", async () => {
    onlySanad();
    open();
    fireEvent.click(document.querySelector("summary")!);
    await screen.findByText(words.SoukState_GOOD);
    offer();
    expect(document.body.innerHTML).not.toContain("+962790000000");
  });

  test("a dealership with another currency is told that market prices are in JOD", () => {
    server.rows["orgSettings:get"] = { currency: "USD" };
    open();
    reply();
    expect(dialog().getByText(/not in your dealership's currency \(USD\)/)).toBeTruthy();
  });
});

describe("the list", () => {
  test("whoever waits comes first, the soonest buyer before the longest wait, and answered ones cannot be answered again", async () => {
    server.rows[REQUESTS] = [
      request({ requestId: "a", buyerFirstName: "Yousef", latestResponse: said("HAVE_MATCH") }),
      request({ requestId: "b", buyerFirstName: "Maha", buyerIntent: "COLD", matchedAt: NOW - 9 * DAY }),
      request({ requestId: "c", buyerFirstName: "Basel", matchedAt: NOW - DAY }),
      request({ requestId: "d", buyerFirstName: "Laith", status: "EXPIRED" }),
    ];
    server.rows[TRADES] = [tradeIn()];
    open();
    const summaries = [...document.querySelectorAll("summary")];
    expect(summaries.map((row) => /Yousef|Maha|Basel|Laith|Sanad/.exec(row.textContent ?? "")?.[0])).toEqual(["Basel", "Sanad", "Maha", "Yousef", "Laith"]);
    summaries.forEach((row) => fireEvent.click(row));
    // The last row is open too, so all of them are.
    await waitFor(() => expect(document.querySelectorAll("dl")).toHaveLength(5));
    expect(screen.getAllByRole("button", { name: words.SoukReply })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: words.SoukOffer })).toHaveLength(1);
  });

  test("the search looks at the name and the car, and the choices narrow the list", () => {
    server.rows[TRADES] = [tradeIn()];
    open();
    const names = () => [...document.querySelectorAll("summary")].map((row) => /Basel|Sanad/.exec(row.textContent ?? "")?.[0]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "accent" } });
    expect(names()).toEqual(["Sanad"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nobody" } });
    expect(names()).toEqual([]);
    press(screen, words.WorkShowAll);
    expect(names()).toEqual(["Basel", "Sanad"]);
    press(screen, `${words.SoukShow_trade} 1`);
    expect(names()).toEqual(["Sanad"]);
  });
});
