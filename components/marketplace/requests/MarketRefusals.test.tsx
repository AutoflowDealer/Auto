import { describe, expect, test } from "vitest";
import { act, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";
import {
  REQUESTS, TRADES, server, words, NOW, request, tradeIn, said, open, dialog, press, field, write, choose,
  reply, offer, review, send, settle, closes, onlySanad,
} from "./marketTestFixture";
import { MarketplaceRequestsClient } from "@/app/(dashboard)/[orgId]/marketplace/requests/client";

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
    expect(server.report).not.toHaveBeenCalled();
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
    expect(server.report).not.toHaveBeenCalled();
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
