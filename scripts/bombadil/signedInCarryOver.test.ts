// SCRUM-1178: what the route-guard rule may excuse on a guarded address: only
// content that was already on screen, unchanged, under an address the role may
// open. Real DOM and real MutationObserver (jsdom).
import { describe, expect, it } from "vitest";
import {
  CARRY_OVER_MS,
  readCarriedContent,
  type CarryPage,
} from "./signedInCarryOver";
import {
  addressKind,
  deniedScreenIsClean,
  guardedScreenHoldsNoContent,
  type AddressKind,
} from "./signedInRules";

const ADDRESSES: Record<string, AddressKind> = {
  "/vehicles": "permitted",
  "/leads": "guarded",
  "/payroll": "guarded",
  "/sign-in": "other",
};
const addressOf = (pathname: string): AddressKind => ADDRESSES[pathname] ?? "other";

/** One loaded document: its DOM, its address and its clock. */
function open(pathname: string, main = "") {
  const document = window.document.implementation.createHTMLDocument("t");
  document.body.innerHTML = `<main>${main}</main>`;
  let now = 1000;
  const page: CarryPage = {
    document,
    location: { pathname },
    performance: { now: () => now },
    MutationObserver: window.MutationObserver,
  };
  const content = document.querySelector("main") as HTMLElement;
  return {
    content,
    go: (next: string) => {
      page.location = { pathname: next };
    },
    wait: (ms: number) => {
      now += ms;
    },
    carried: () => readCarriedContent(page, addressOf),
  };
}

/** Lets the MutationObserver deliver, as the browser does before the next task. */
const delivered = () => new Promise((resolve) => setTimeout(resolve, 0));

const TABLE = "<table><tbody><tr><td>Corolla</td></tr></tbody></table>";

describe("content carried over from a permitted page", () => {
  it("counts what stayed on screen after the address changed", () => {
    const page = open("/vehicles", `${TABLE}<input>`);
    expect(page.carried()).toBe(0);
    page.go("/leads");
    expect(page.carried()).toBe(2);
  });

  it("remembers what rendered after the last captured state", async () => {
    const page = open("/vehicles");
    page.carried();
    page.content.innerHTML = TABLE;
    await delivered();
    page.go("/leads");
    expect(page.carried()).toBe(1);
  });

  it("excuses nothing for longer than the bound", () => {
    const page = open("/vehicles", TABLE);
    page.carried();
    page.go("/leads");
    page.carried();
    page.wait(CARRY_OVER_MS - 1);
    expect(page.carried()).toBe(1);
    page.wait(1);
    expect(page.carried()).toBe(0);
  });

  it("does not restart the bound on another guarded or an unknown address", () => {
    const page = open("/vehicles", TABLE);
    page.carried();
    page.go("/leads");
    page.carried();
    page.wait(CARRY_OVER_MS - 1);
    page.go("/sign-in");
    page.carried();
    page.go("/payroll");
    page.wait(1);
    expect(page.carried()).toBe(0);
  });

  it("starts the bound again after a permitted address", () => {
    const page = open("/vehicles", TABLE);
    page.carried();
    page.go("/leads");
    page.carried();
    page.wait(CARRY_OVER_MS);
    page.go("/vehicles");
    page.carried();
    page.go("/leads");
    expect(page.carried()).toBe(1);
  });
});

describe("the route-guard rule with leftover content", () => {
  it("lets a guarded screen hold leftovers and nothing more", () => {
    const facts = { denied: false, strayContent: 2 };
    expect(guardedScreenHoldsNoContent({ ...facts, carriedContent: 2 })).toBe(true);
    expect(guardedScreenHoldsNoContent({ ...facts, carriedContent: 1 })).toBe(false);
    expect(guardedScreenHoldsNoContent(facts)).toBe(false);
  });

  it("still does not accept a denial beside leftovers", () => {
    expect(deniedScreenIsClean({ denied: true, strayContent: 1, carriedContent: 1 })).toBe(false);
  });

  it("tells a permitted address from a guarded one and from neither", () => {
    expect(addressKind("RECEPTION", "/k17/vehicles", "k17")).toBe("permitted");
    expect(addressKind("RECEPTION", "/k17/accounting", "k17")).toBe("guarded");
    expect(addressKind("RECEPTION", "/other/vehicles", "k17")).toBe("other");
    expect(addressKind("RECEPTION", "/sign-in", "k17")).toBe("other");
  });
});

describe("content that is never excused", () => {
  it("is what a document first shows on a guarded address", () => {
    const page = open("/leads", TABLE);
    expect(page.carried()).toBe(0);
  });

  it("is what first appeared under a guarded address, also after a permitted one", () => {
    const page = open("/leads", TABLE);
    page.carried();
    page.go("/vehicles");
    page.carried();
    page.go("/leads");
    expect(page.carried()).toBe(0);
  });

  it("is a flash no state captured, still on screen on a permitted address", async () => {
    const page = open("/vehicles");
    page.carried();
    page.go("/leads");
    page.content.innerHTML = TABLE;
    await delivered();
    page.go("/vehicles");
    page.carried();
    page.go("/leads");
    expect(page.carried()).toBe(0);
  });

  it("is a new element beside carried ones", () => {
    const page = open("/vehicles", TABLE);
    page.carried();
    page.go("/leads");
    page.content.insertAdjacentHTML("beforeend", TABLE);
    expect(page.carried()).toBe(1);
  });

  it.each([
    ["new row", (main: HTMLElement) => main.querySelector("tbody")?.insertAdjacentHTML("beforeend", "<tr><td>9,000</td></tr>")],
    ["changed text", (main: HTMLElement) => ((main.querySelector("td") as HTMLElement).textContent = "9,000")],
    ["changed attribute", (main: HTMLElement) => main.querySelector("td")?.setAttribute("title", "9,000")],
  ])("is a remembered element with a %s, even once it is put back", (_name, change) => {
    const page = open("/vehicles", TABLE);
    page.carried();
    page.go("/leads");
    change(page.content);
    expect(page.carried()).toBe(0);
    page.content.innerHTML = TABLE;
    expect(page.carried()).toBe(0);
  });

  it("is a reused input holding a new value", () => {
    const page = open("/vehicles", "<input>");
    page.carried();
    page.go("/leads");
    (page.content.querySelector("input") as HTMLInputElement).value = "9,000";
    expect(page.carried()).toBe(0);
  });

  it("is a reused checkbox that changed inside a remembered form", () => {
    const page = open("/vehicles", '<form><input type="checkbox"></form>');
    page.carried();
    page.go("/leads");
    (page.content.querySelector("input") as HTMLInputElement).checked = true;
    expect(page.carried()).toBe(0);
  });

  it("is what an unknown address showed", () => {
    const page = open("/sign-in", TABLE);
    page.carried();
    page.go("/leads");
    expect(page.carried()).toBe(0);
  });
});
