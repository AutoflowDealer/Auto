import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createElement } from "react";
import { act, render, cleanup } from "@testing-library/react";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { applyScreenReview, screenCommand } from "./screenCommands";

import { assistantNavigation } from "./assistantNavigation";
const access = assistantNavigation("shop", ["view:tasks"], false);
beforeEach(() => {
  window.history.replaceState(null, "", "/shop/tasks");
  document.body.innerHTML =
    '<main><button>Save</button><label>Name<input></label><a href="/other/customers" aria-label="Customers"></a></main>';
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([
    new DOMRect(0, 0, 160, 50),
  ] as unknown as DOMRectList);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  window.history.replaceState(null, "", "/");
});
test.each(["main", "dialog"])("a reused %s with a different record loses its list and review", (kind) => {
  document.body.innerHTML = kind === "main"
    ? '<main data-id="a"><button>Save</button></main>'
    : '<main><section role="dialog" data-id="a"><button>Save</button></section></main>';
  const listing = screenCommand("controls", access, false).listing;
  const plan = screenCommand("use 1", access, false, listing).review;
  if (!plan) throw Error("Missing review");
  document.querySelector("[data-id]")!.setAttribute("data-id", "b");
  expect(screenCommand("use 1", access, false, listing).review).toBeUndefined();
  expect(applyScreenReview(plan, access)).toBe(false);
});
test("unregistered financial buttons cannot be activated even with a matching label", () => {
  history.replaceState(null, "", "/shop/accounting/manual");
  const finance = assistantNavigation("shop", ["view:finance", "manage:finance"], false);
  const main = document.querySelector("main")!;
  main.innerHTML = '<input aria-label="Amount"><button role="checkbox">Settle</button><button>Approve</button><button data-assistant-decision="journal-approve">Approve</button><button data-assistant-open>Details</button>';
  const result = screenCommand("controls", finance, false);
  expect(result.text).toContain("Details");
  expect(result.text).not.toMatch(/Approve|Amount|Settle/);
  expect(screenCommand("fill Amount with 19", finance, false).review).toBeUndefined();
  const field = main.querySelector("input")!;
  field.setAttribute("data-assistant-fields", "");
  const bound = screenCommand("fill Amount with 19", finance, false).review;
  if (!bound) throw Error("Missing registered field");
  field.removeAttribute("data-assistant-fields");
  expect(applyScreenReview(bound, finance)).toBe(false);
  expect(field.value).toBe("");
  expect(screenCommand("use Approve", finance, false, result.listing).review).toBeUndefined();
});
test.each(["team", "suppliers", "settings/lead-sources", "settings/valuation-companies", "settings/branches", "settings/custom-fields"])(
  "ordinary buttons are not eligible for consequential work on %s", (route) => {
    history.replaceState(null, "", "/shop/" + route);
    const owner = assistantNavigation("shop", ["view:users", "view:finance", "manage:finance"], true);
    expect(owner.allowsPath(location.pathname)).toBe(true);
    document.querySelector("main")!.innerHTML =
      '<button data-assistant-open>Open form</button><button>Change role</button><form><input aria-label="Commission"><button type="submit">Save</button></form>';
    const result = screenCommand("controls", owner, false);
    expect(result.text).toContain("Open form");
    expect(result.text).not.toMatch(/Save|Change role|Commission/);
  },
);
test("only one visible field, bound to its original page and value, can be filled", () => {
  const field = document.querySelector("input")!;
  const plan = screenCommand("fill Name = Ali", access, false).review;
  if (!plan) throw Error("No field found");
  expect(field.value).toBe("");
  field.value = "Mohammad";
  expect(applyScreenReview(plan, access)).toBe(false);
  expect(field.value).toBe("Mohammad");
  const next = screenCommand("عبّي Name = علي", access, true).review;
  if (!next) throw Error("No Arabic action");
  expect(applyScreenReview(next, access)).toBe(true);
  expect(field.value).toBe("علي");
  expect(applyScreenReview(next, access)).toBe(false);
  document.querySelector("main")?.insertAdjacentHTML("beforeend", "<input aria-label='Name'>");
  expect(screenCommand("fill Name = Omar", access, false).review).toBeUndefined();
});
test("arbitrary buttons, sensitive fields and external dealership links are unavailable", () => {
  document.querySelector("main")?.insertAdjacentHTML("beforeend", "<label>Secret<input></label>");
  for (const input of ["press Save", "open Save", "fill Secret = ABC", "open Customers"]) {
    expect(screenCommand(input, access, false).review).toBeUndefined();
  }
  expect(
    screenCommand("fill Name = Ali", assistantNavigation("other", ["view:tasks"], false), false).review,
  ).toBeUndefined();
});
test("a numbered action requires both the displayed list and a fresh review of the same page", () => {
  const main = document.querySelector("main")!;
  main.innerHTML =
    '<h1>Customers</h1><p id="recipient">Ali</p><label>Name<input value="Ali"></label><button aria-label="Save">Save</button>';
  const button = main.querySelector("button")!;
  const click = vi.fn();
  button.addEventListener("click", click);
  expect(screenCommand("use 2", access, false).review).toBeUndefined();
  const before = screenCommand("controls", access, false);
  expect(before.text).toContain("Save");
  const stale = screenCommand("use 2", access, false, before.listing).review;
  if (!stale) throw Error("Expected activation preview");
  expect(click).not.toHaveBeenCalled();
  main.querySelector("#recipient")!.textContent = "Omar";
  expect(applyScreenReview(stale, access)).toBe(false);
  expect(screenCommand("use 2", access, false, before.listing).review).toBeUndefined();
  const now = screenCommand("الأزرار", access, true);
  const next = screenCommand("اختر ٢", access, true, now.listing).review;
  if (!next) throw Error("Expected Arabic review");
  expect(applyScreenReview(next, access)).toBe(true);
  expect(applyScreenReview(next, access)).toBe(false);
  expect(click).toHaveBeenCalledTimes(1);
});
test("hidden actions, disabled ancestors and changed native selections fail closed", () => {
  const main = document.querySelector("main")!;
  main.innerHTML =
    '<div hidden><button aria-label="Hidden"></button></div><div aria-disabled="true"><button aria-label="Disabled"></button></div><select aria-label="Status"><option>Open</option><option value="A">Done</option></select>';
  const listing = screenCommand("controls", access, false);
  expect(listing.text).not.toContain("Hidden");
  expect(listing.text).not.toContain("Disabled");
  const review = screenCommand("fill Status = Done", access, false).review;
  if (!review) throw Error("Expected select review");
  main.querySelectorAll("option")[1].value = "B";
  expect(applyScreenReview(review, access)).toBe(false);
});
test("the effective submit form and hidden record id must survive confirmation", () => {
  const main = document.querySelector("main")!;
  main.innerHTML =
    '<form id="one"><input type="hidden" name="record" value="A"></form><form id="two"></form><button type="submit" form="one" aria-label="Save">Save</button>';
  const submit = vi.fn((e: Event) => e.preventDefault());
  main.addEventListener("submit", submit);
  function start() {
    const list = screenCommand("controls", access, false).listing;
    const review = screenCommand("use 1", access, false, list).review;
    if (!review) throw Error("expected a bound form");
    return review;
  }
  const a = start();
  main.querySelector("input")!.value = "B";
  expect(applyScreenReview(a, access)).toBe(false);
  const b = start();
  main.querySelector("button")!.setAttribute("form", "two");
  expect(applyScreenReview(b, access)).toBe(false);
  const c = start();
  main.querySelector("form#two")?.setAttribute("action", "https://other.invalid/");
  expect(applyScreenReview(c, access)).toBe(false);
  expect(submit).not.toHaveBeenCalled();
});
test("a shared action name resolves only with visible section context across all groups", () => {
  const main = document.querySelector("main")!;
  main.innerHTML =
    '<section aria-labelledby="ig"><h2 id="ig">Instagram</h2><button aria-label="Replies"></button></section>' +
    Array.from({ length: 7 }, (_, i) => '<button aria-label="Other ' + i + '"></button>').join("") +
    '<section aria-labelledby="fb"><h2 id="fb">Facebook</h2><button aria-label="Replies"></button></section>';
  const first = screenCommand("controls", access, false);
  expect(first.text).toContain("Instagram");
  expect(screenCommand("use Replies", access, false, first.listing).review).toBeUndefined();
  expect(screenCommand("use 1", access, false, first.listing).review?.description).toContain("Instagram");
  const last = screenCommand("more", access, false, first.listing);
  expect(screenCommand("use 1", access, false, last.listing).review?.description).toContain("Facebook");
  main.querySelector("h2#fb")!.textContent = "Instagram";
  const duplicate = screenCommand("controls", access, false);
  expect(screenCommand("use 1", access, false, duplicate.listing).review).toBeUndefined();
});

test("the shared customer picker supports search and one click with its enclosing form bound", () => {
  const main = document.querySelector("main")!;
  main.innerHTML = '<form><input type="hidden" value="A"><button>Submit</button><div></div></form>';
  const select = vi.fn();
  render(
    createElement(SearchableSelect, {
      value: "",
      onValueChange: select,
      ariaLabel: "Customer",
      searchPlaceholder: "Find",
      options: [
        { value: "1", label: "Ali" },
        { value: "2", label: "Omar" },
      ],
    }),
    { container: main.querySelector("div")! },
  );
  const use = (name: string) => {
    const list = screenCommand("controls " + name, access, false);
    const plan = screenCommand("use 1", access, false, list.listing).review;
    if (!plan) throw Error("No match for " + name);
    return plan;
  };
  act(() => {
    expect(applyScreenReview(use("Customer"), access)).toBe(true);
  });
  expect(screenCommand("controls", access, false).text).toContain("Find");
  expect(screenCommand("controls", access, false).text).not.toContain("Submit");
  const search = screenCommand("fill Find with Ali", access, false).review;
  if (!search) throw Error("No search");
  act(() => {
    expect(applyScreenReview(search, access)).toBe(true);
  });
  expect(screenCommand("controls", access, false).text).not.toContain("Omar");
  const old = use("Ali");
  main.querySelector("input")!.value = "B";
  expect(applyScreenReview(old, access)).toBe(false);
  act(() => {
    expect(applyScreenReview(use("Ali"), access)).toBe(true);
  });
  expect(select).toHaveBeenCalledExactlyOnceWith("1");
});
test("fill preserves words used as separators in labels and notes", () => {
  document.querySelector("main")!.innerHTML = "<label>What has to be done?<input></label>";
  const review = screenCommand("fill What has to be done? with Go to work with Ali", access, false).review;
  expect(review?.value).toBe("Go to work with Ali");
});
test("a closed picker with a different same-name record invalidates Submit", () => {
  const main = document.querySelector("main")!;
  main.innerHTML = "<form><div></div><button>Submit</button></form>";
  const picker = (value: string) =>
    createElement(SearchableSelect, {
      value,
      onValueChange: vi.fn(),
      ariaLabel: "Customer",
      options: [
        { value: "1", label: "Ali", subLabel: "East" },
        { value: "2", label: "Ali", subLabel: "West" },
      ],
    });
  const form = render(picker("1"), { container: main.querySelector("div")! });
  const listing = screenCommand("controls Submit", access, false).listing;
  const review = screenCommand("use 1", access, false, listing).review;
  if (!review) throw Error("No submit review");
  const submit = vi.fn((e: Event) => e.preventDefault());
  main.addEventListener("submit", submit);
  form.rerender(picker("2"));
  expect(applyScreenReview(review, access)).toBe(false);
  expect(submit).not.toHaveBeenCalled();
});
test("current and destination page rights are rechecked for links, owner changes and confirmation", () => {
  const main = document.querySelector("main")!;
  main.innerHTML =
    '<a href="/shop/settings/general">General</a><a href="/shop/customers/record_1">Ali</a><button>Save</button>';
  const viewer = assistantNavigation("shop", ["view:tasks", "view:customers"], false);
  expect(screenCommand("open General", viewer, false).review).toBeUndefined();
  expect(screenCommand("open Ali", access, false).review).toBeUndefined();
  const link = screenCommand("open Ali", viewer, false).review;
  if (!link) throw Error("Missing customer link");
  expect(applyScreenReview(link, access)).toBe(false);
  const listing = screenCommand("controls Save", viewer, false).listing;
  const review = screenCommand("use 1", viewer, false, listing).review;
  if (!review) throw Error("Missing Save");
  expect(applyScreenReview(review, assistantNavigation("shop", [], false))).toBe(false);
});
test("filtering for the exact Arabic submit label does not select Close by its dialog heading", () => {
  document.querySelector("main")!.innerHTML =
    '<div role="dialog"><h2>ضيف شركة تقدير</h2><button>إغلاق</button><button>ضيف شركة</button></div>';
  const result = screenCommand("الأزرار ضيف شركة", access, true);
  expect(result.listing?.shown.map((el) => el.textContent)).toEqual(["ضيف شركة"]);
});

test.each(["replaced field", "new record", "new form", "ambiguous", "unchanged"])("portalled Radix option · %s", (change) => {
  document.body.innerHTML = '<main aria-hidden="true" data-id="abc"><form data-assistant-fields><button type="button" role="combobox" aria-expanded="true" aria-controls="items">Bank</button></form></main>' +
    '<div role="listbox" id="items"><div role="option">Account A</div></div>';
  const trigger = document.querySelector("button")!;
  const row = document.querySelector("main")!;
  const form = document.querySelector("form")!;
  const listing = screenCommand("controls", access, false).listing;
  const review = screenCommand("use 1", access, false, listing).review;
  if (!review) throw Error("Missing option");
  if (change === "replaced field") trigger.replaceWith(trigger.cloneNode(true));
  if (change === "new record") row.setAttribute("data-id", "new");
  if (change === "new form") {
    const other = form.cloneNode(false) as HTMLFormElement;
    other.append(trigger);
    form.replaceWith(other);
  }
  if (change === "ambiguous") form.append(trigger.cloneNode(true));
  if (change !== "unchanged") expect(screenCommand("use 1", access, false, listing).review).toBeUndefined();
  expect(applyScreenReview(review, access)).toBe(change === "unchanged");
});

test.each(["data-id","data-record-id","data-customer-id"])("a reused row must retain its identity in %s", attr => {
  const main = document.querySelector("main")!;
  main.innerHTML = '<table><tbody><tr><td><div><button>Save</button></div></td></tr></tbody></table>';
  const row = main.querySelector("tr")!;
  row.setAttribute(attr,"old");
  const click = vi.fn();
  main.querySelector("button")!.addEventListener("click",click);
  const list = screenCommand("controls", access, false);
  const review = screenCommand("use 1", access, false, list.listing).review;
  if (!review) throw Error("Missing preview");
  row.setAttribute(attr,"new");
  expect(applyScreenReview(review,access)).toBe(false);
  expect(click).not.toHaveBeenCalled();
});

test.each(["inner", "outer"])("an unchanged control moved to a different %s owner loses its review", where => {
  const main = document.querySelector("main")!;
  const parent = document.createElement("section");
  main.replaceWith(parent);
  parent.append(main);
  main.innerHTML = '<div data-id="b"><div data-id="a"><button>Save</button></div></div>';
  const button = main.querySelector("button")!;
  const list = screenCommand("controls", access, false);
  const review = screenCommand("use 1",access,false,list.listing).review;
  if (!review) throw Error("Missing preview");
  const click = vi.fn();
  button.onclick = click;
  if (where === "inner") main.firstElementChild!.append(button);
  else {
    const next = document.createElement("section");
    parent.replaceWith(next);
    next.append(main);
  }
  expect(screenCommand("use 1",access,false,list.listing).review).toBeUndefined();
  expect(applyScreenReview(review, access)).toBe(false);
  expect(click).not.toHaveBeenCalled();
});
