/**
 * SCRUM-1207: recording, editing, paying, deleting and undoing an expense, through the page's real address. Each sends
 * what the old screen sent. The rules are in docs/adr/2026-12-28-scrum1207-expenses.md.
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ACCOUNTANT, BANKS, BRAKES, CARS, day, NOW, POWER, RENT, ROWS, SENIOR, server, TEAM, usualDay, without, type Args,
} from "./__fixtures__/expensesServer";
import {
  button, dialog, field, fill, main, openPage, openRow, openWindow, pick, press, settled, unfold, waiting, windowGone, words,
} from "./__fixtures__/openExpenses";

const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("convex/react", async () => (await import("./__fixtures__/expensesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/expenses",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: vi.fn(),
}));

const IN_THE_BOOKS = new ConvexError("Posted expenses cannot be deleted. Use a reversal workflow instead.");
const moreDetails = () => unfold(within(dialog()).getByText("More details").closest("details")!);
/** Types part of a car's name, and takes the car once it is offered. */
const chooseCar = async (typed: string, name: string) => {
  fill("For which car?", typed);
  fireEvent.click(await within(dialog()).findByRole("button", { name: new RegExp(`^${name}`) }));
};
const sent = (name: string) => server.sent.filter((call) => call.name === name).map(({ args }) => args);
const record = async () => {
  openPage();
  await settled();
  return openWindow(main(), "Record an expense");
};
const open = async (title: string, act: string) => {
  const page = openPage();
  await settled();
  await openWindow(openRow(title), act);
  return page;
};
/** Presses a button and waits until its try has ended, so a refusal has been shown. */
const tried = async (name: string) => {
  press(dialog(), name);
  await waitFor(() => expect(toast.error.mock.calls.length + within(dialog()).queryAllByRole("alert").length).toBeGreaterThan(0));
  await waitFor(() => expect(within(dialog()).getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(false));
};

/** What the old form sent for a paid expense with nothing else written. */
const PLAIN = {
  idempotencyKey: expect.stringMatching(/^create-expense:/),
  orgId: "org-a",
  taxAmount: undefined,
  category: "OTHER",
  vehicleId: undefined,
  status: "PAID",
  vendor: "",
  vendorSupplierId: undefined,
  payerId: undefined,
  paymentMethod: "CASH",
  bankAccountId: undefined,
  notes: "",
  isPrepaid: false,
  amortizationMonths: undefined,
  amortizationStartDate: undefined,
  costBearer: undefined,
};
/** What the old form sent for an edit of `BRAKES` in which nothing was changed. */
const SAME_BRAKES = {
  orgId: "org-a",
  expenseId: "brakes",
  title: "Brake pads",
  amount: 316.854,
  taxAmount: 43.704,
  date: undefined,
  category: "REPAIR",
  vehicleId: undefined,
  status: "PAID",
  vendor: "Al-Aman garage",
  vendorSupplierId: undefined,
  payerId: "user-2",
  paymentMethod: undefined,
  bankAccountId: undefined,
  notes: "Front wheels only",
  isPrepaid: false,
  amortizationMonths: undefined,
  amortizationStartDate: undefined,
  costBearer: undefined,
};

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualDay();
  toast.success.mockClear();
  toast.error.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("recording", () => {
  test("recording sends what the old form sent", async () => {
    await record();
    fill("What was it for?", "New tyres");
    fill("How much? (JOD)", "316.854");
    fill("Which day?", "2026-12-20");
    fill("What kind?", "REPAIR");
    fill("Who was paid?", "Tyre shop");
    fill("Note", "Four of them");
    await chooseCar("sport", "2021 Kia Sportage");
    moreDetails();
    fill("Tax included in it", "43.704");
    fill("Who paid", "user-3");
    // What it will do is said before it is pressed.
    expect(words(dialog())).toContain("316.854 JOD leaves the cash box.");
    press(dialog(), "Record it");
    await windowGone();
    expect(sent("expenses:create")).toEqual([
      {
        ...PLAIN, title: "New tyres", amount: 316.854, taxAmount: 43.704, date: day(12, 20), category: "REPAIR",
        vehicleId: "car-1", vendor: "Tyre shop", notes: "Four of them", payerId: "user-3",
      },
    ]);
    expect(server.sent).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledWith("The expense is recorded.");
  });

  test("an expense not paid yet is recorded with no method and no bank", async () => {
    await record();
    fill("What was it for?", "Water");
    fill("How much? (JOD)", "12");
    pick("Not paid yet");
    expect(words(dialog())).toContain("12.000 JOD is written down as not paid yet. Nothing leaves now.");
    press(dialog(), "Record it");
    await windowGone();
    expect(sent("expenses:create")).toEqual([{ ...PLAIN, title: "Water", amount: 12, date: day(12, 24), status: "PENDING", paymentMethod: undefined }]);
  });

  test("a bank payment names its bank, and is not sent without one", async () => {
    await record();
    fill("What was it for?", "Ads");
    fill("How much? (JOD)", "50");
    pick("Bank transfer");
    await tried("Record it");
    expect(words(within(dialog()).getByRole("alert"))).toBe("Choose the bank it was paid from.");
    expect(server.sent).toEqual([]);
    fill("Which bank?", "bank-2");
    expect(within(dialog()).queryByRole("alert")).toBeNull();
    press(dialog(), "Record it");
    await windowGone();
    expect(sent("expenses:create")).toEqual([
      { ...PLAIN, title: "Ads", amount: 50, date: day(12, 24), paymentMethod: "BANK_TRANSFER", bankAccountId: "bank-2" },
    ]);
  });

  test("no bank to pay from, and banks still being read, are each said", async () => {
    server.answers[BANKS] = undefined;
    const page = openPage();
    await settled();
    await openWindow(main(), "Record an expense");
    pick("Card");
    expect(words(dialog())).toContain("Reading the banks…");
    expect(words(dialog())).not.toContain("There is no bank to pay from yet");
    page.changed(() => (server.answers[BANKS] = { banks: [], truncated: false }));
    expect(words(within(dialog()).getByRole("alert"))).toBe("There is no bank to pay from yet. Add one on the accounts page first.");
    page.changed(() => (server.answers[BANKS] = { banks: [], truncated: true }));
    expect(words(within(dialog()).getByRole("alert"))).toContain("There are too many open banks to choose from.");
  });

  test("months are asked for when a cost covers several, and sent", async () => {
    await record();
    fill("What was it for?", "Insurance");
    fill("How much? (JOD)", "1,200.000");
    moreDetails();
    fireEvent.click(within(dialog()).getByRole("checkbox"));
    await tried("Record it");
    expect(words(within(dialog()).getByRole("alert"))).toBe("Write how many months, from 1 to 600.");
    fill("How many months?", "12");
    fill("Starting when?", "2026-11-30");
    toast.error.mockClear();
    press(dialog(), "Record it");
    expect(words(await within(dialog()).findByRole("alert"))).toBe("It cannot start before the month of the expense.");
    expect(server.sent).toEqual([]);
    fill("Starting when?", "2027-01-01");
    press(dialog(), "Record it");
    await windowGone();
    expect(sent("expenses:create")).toEqual([
      {
        ...PLAIN, title: "Insurance", amount: 1_200, date: day(12, 24), isPrepaid: true, amortizationMonths: 12,
        amortizationStartDate: Date.UTC(2027, 0, 1),
      },
    ]);
  });

  test("a supplier's car can have its cost borne by the supplier, without tax", async () => {
    await record();
    fill("What was it for?", "Customs papers");
    fill("How much? (JOD)", "70");
    moreDetails();
    fill("Tax included in it", "5");
    await chooseCar("camry", "2023 Toyota Camry");
    pick("The supplier");
    expect(words(dialog())).toContain("70.000 JOD leaves the cash box. Once it is paid, the car's supplier owes it back to us.");
    expect(words(dialog())).toContain("Car Supplier");
    press(dialog(), "Record it");
    await windowGone();
    expect(sent("expenses:create")).toEqual([
      { ...PLAIN, title: "Customs papers", amount: 70, date: day(12, 24), vehicleId: "car-9", costBearer: "SUPPLIER" },
    ]);
  });

  test("amounts are read in either digits, at the currency's scale", async () => {
    await record();
    fill("What was it for?", "Fuel");
    for (const [typed, problem] of [
      ["", "Write an amount above zero."],
      ["0", "Write an amount above zero."],
      ["-5", "Write an amount above zero."],
      ["abc", "Write an amount above zero."],
      ["1.2345", "This is finer than the currency allows."],
      // A comma that sets no three digits apart is no number.
      ["1,25", "Write an amount above zero."],
    ] as const) {
      fill("How much? (JOD)", typed);
      expect(words(dialog()), typed).not.toContain("leaves the cash box");
      press(dialog(), "Record it");
      expect(words(await within(dialog()).findByRole("alert")), typed).toBe(problem);
      await waitFor(() => expect(document.activeElement).toBe(field("How much? (JOD)")));
    }
    expect(server.sent).toEqual([]);
    fill("How much? (JOD)", "٣١٦٫٨٥٤");
    expect(words(dialog())).toContain("316.854 JOD leaves the cash box.");
    press(dialog(), "Record it");
    await windowGone();
    expect(sent("expenses:create")[0].amount).toBe(316.854);
  });

  test("after a lost answer the same details go under the same key, and other details are not sent", async () => {
    server.command.mockRejectedValueOnce(new Error("connection lost"));
    await record();
    fill("What was it for?", "Paint");
    fill("How much? (JOD)", "30");
    await tried("Record it");
    expect(sent("expenses:create")).toHaveLength(1);
    toast.error.mockClear();
    fill("How much? (JOD)", "40");
    await tried("Record it");
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Try again with the same details, so it is not recorded twice."));
    expect(sent("expenses:create")).toHaveLength(1);
    fill("How much? (JOD)", "30");
    press(dialog(), "Record it");
    await windowGone();
    const [first, second] = sent("expenses:create");
    expect(second).toEqual(first);
  });

  test("after a refusal the corrected expense is a new command", async () => {
    server.command.mockRejectedValueOnce(new ConvexError("The selected payer is not a member of this organization."));
    await record();
    fill("What was it for?", "Paint");
    fill("How much? (JOD)", "30");
    await tried("Record it");
    expect(toast.error).toHaveBeenCalledWith("This person is not on the team any more.");
    fill("How much? (JOD)", "40");
    press(dialog(), "Record it");
    await windowGone();
    const [first, second] = sent("expenses:create");
    expect(second.amount).toBe(40);
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
  });
});

describe("editing and paying", () => {
  test("editing sends what the old form sent", async () => {
    await open("Brake pads", "Edit");
    fill("Note", "All wheels");
    press(dialog(), "Save");
    await windowGone();
    expect(sent("expenses:update")).toEqual([{ ...SAME_BRAKES, notes: "All wheels" }]);
    expect(toast.success).toHaveBeenCalledWith("The changes are saved.");
    cleanup();

    // Everything that can change is sent as a change, and what was taken away is cleared.
    server.sent = [];
    await open("Electricity", "Edit");
    fill("What was it for?", "Electricity, December");
    fill("How much? (JOD)", "99.25");
    fill("Which day?", "2026-12-06");
    fill("What kind?", "OFFICE");
    press(dialog(), "Save");
    await windowGone();
    const edited: Args = {
      ...SAME_BRAKES, expenseId: "power", title: "Electricity, December", amount: 99.25, taxAmount: 0, date: day(12, 6), category: "OFFICE",
      status: "PENDING", vendor: "Power company", payerId: null, notes: "", bankAccountId: null,
    };
    expect(sent("expenses:update")).toEqual([edited]);
  });

  test("a paid expense shows where it was paid from as text", async () => {
    await open("Showroom rent", "Edit");
    expect(words(within(dialog()).getByText("Paid from").parentElement)).toMatch(/^Paid from ?Bank transfer ?Main bank · JOD$/);
    expect(within(dialog()).queryByRole("radio", { name: "Cash box" })).toBeNull();
  });

  test("an expense paid from a bank does not go back to not paid, and nothing is sent", async () => {
    await open("Showroom rent", "Edit");
    fill("Note", "Two months");
    pick("Not paid yet");
    await tried("Save");
    expect(words(within(dialog()).getByRole("alert"))).toBe(
      "It was paid from a bank, so it cannot go back to not paid here. Nothing was changed.",
    );
    expect(server.sent).toEqual([]);
    // What was typed is still there, and with "Paid" chosen again it is saved.
    pick("Paid");
    expect(within(dialog()).queryByRole("alert")).toBeNull();
    press(dialog(), "Save");
    await windowGone();
    expect(sent("expenses:update")).toMatchObject([
      { expenseId: "rent", notes: "Two months", status: "PAID", paymentMethod: undefined, bankAccountId: undefined },
    ]);
  });

  test("an expense paid from the cash box goes back to not paid with the request of the old form", async () => {
    await open("Brake pads", "Edit");
    pick("Not paid yet");
    press(dialog(), "Save");
    await windowGone();
    expect(sent("expenses:update")).toEqual([{ ...SAME_BRAKES, status: "PENDING" }]);
  });

  test("a bank that is not in the list is said to be only that, and only when the whole list was read", async () => {
    server.answers[BANKS] = { banks: [], truncated: true };
    const page = await open("Showroom rent", "Edit");
    expect(words(dialog())).toContain("We could not read which bank.");
    page.changed(() => (server.answers[BANKS] = { banks: [], truncated: false }));
    // Why it is not there is not known: it may be closed, or its account may be.
    expect(words(dialog())).toContain("A bank that is not in the list of banks to pay from.");
    expect(words(dialog())).not.toContain("in use");
  });

  test("paying sends what the old form sent", async () => {
    openPage();
    await settled();
    const row = within(waiting()!).getAllByRole("listitem").find((one) => words(one).startsWith("Electricity"))!;
    await openWindow(row, "Pay it");
    expect(words(dialog())).toContain("Electricity");
    expect(words(dialog())).toContain("95.500 JOD");
    // Where the money comes from is asked, not assumed.
    await tried("Record the payment");
    expect(words(within(dialog()).getByRole("alert"))).toBe("Say where it was paid from.");
    expect(server.sent).toEqual([]);
    pick("Cheque");
    fill("Which bank?", "bank-1");
    fill("Which day?", "2026-12-24");
    expect(words(dialog())).toContain("A cheque for 95.500 JOD goes out");
    press(dialog(), "Record the payment");
    await windowGone();
    expect(sent("expenses:update")).toEqual([
      {
        ...SAME_BRAKES, expenseId: "power", title: "Electricity", amount: 95.5, taxAmount: 0, date: day(12, 24), category: "UTILITIES",
        vendor: "Power company", payerId: null, notes: "", paymentMethod: "CHEQUE", bankAccountId: "bank-1",
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith("The payment is recorded.");
  });
});

describe("deleting and undoing", () => {
  test("deleting sends the expense it was opened from", async () => {
    await open("Electricity", "Delete");
    expect(words(dialog())).toContain("Electricity");
    expect(words(dialog())).toContain("It is not paid, so no money is affected.");
    press(dialog(), "Delete it");
    await windowGone();
    expect(server.sent).toEqual([{ name: "expenses:remove", args: { orgId: "org-a", expenseId: "power" } }]);
    expect(toast.success).toHaveBeenCalledWith("The expense is deleted.");
  });

  // The server gives this one answer for an expense that is written in the books and for one that waits to be, where
  // undoing takes the waiting entry away. So the window promises nothing about entries.
  test("an expense in the books is reversed with a reason", async () => {
    server.command.mockRejectedValueOnce(IN_THE_BOOKS);
    await open("Brake pads", "Delete");
    expect(words(dialog())).toContain("2021 Kia Sportage");
    press(dialog(), "Delete it");
    expect(
      await within(dialog()).findByText("It was already sent to the books, so it was not deleted. Undoing it cancels it there as well, and it leaves this list."),
    ).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
    await tried("Undo it");
    expect(words(within(dialog()).getByRole("alert"))).toBe("Write why.");
    expect(server.sent).toHaveLength(1);
    fill("Why?", "  Entered twice ");
    press(dialog(), "Undo it");
    await windowGone();
    expect(server.sent[1]).toEqual({ name: "expenses:reverseExpense", args: { orgId: "org-a", expenseId: "brakes", reason: "Entered twice" } });
    expect(server.sent).toHaveLength(2);
    expect(toast.success).toHaveBeenCalledWith("The expense is undone. It is no longer in this list.");
  });

  test("without manage:finance the window says who can reverse it", async () => {
    server.permissions = without(SENIOR, "manage:finance");
    server.command.mockRejectedValueOnce(IN_THE_BOOKS);
    await open("Brake pads", "Delete");
    press(dialog(), "Delete it");
    expect(await within(dialog()).findByText(/^It was already sent to the books, .*Someone who manages the accounts can undo it\.$/)).toBeTruthy();
    expect(button("Undo it", dialog())).toBeNull();
    expect(button("Delete it", dialog())).toBeNull();
    expect(server.sent).toHaveLength(1);
  });

  test("a supplier's cost in the books is not reversed here, and the reason is said", async () => {
    server.pages = [[{ ...BRAKES, costBearer: "SUPPLIER" as const }]];
    server.command.mockRejectedValueOnce(IN_THE_BOOKS);
    await open("Brake pads", "Delete");
    press(dialog(), "Delete it");
    expect(await within(dialog()).findByText(/^It was already sent to the books, .*Undoing this kind is not open yet\. Nothing has changed\.$/)).toBeTruthy();
    expect(button("Undo it", dialog())).toBeNull();
    expect(server.sent).toHaveLength(1);
  });
});

describe("what changes while a window is open", () => {
  const PAID_SINCE = { ...POWER, status: "PAID" as const, paymentMethod: "CASH" as const };

  test("an expense that changed while its window was open is sent nothing, and that is said", async () => {
    const page = await open("Electricity", "Pay it");
    pick("Cash box");
    // Somebody else paid it meanwhile.
    page.changed(() => (server.pages = [[RENT, PAID_SINCE]]));
    await tried("Record the payment");
    expect(toast.error).toHaveBeenLastCalledWith("This expense changed after you opened it. Nothing was sent. Close this and open it again.");
    // Or deleted it.
    page.changed(() => (server.pages = [[RENT]]));
    press(dialog(), "Record the payment");
    await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith("This expense is no longer in the list. Nothing was sent."));
    // Or the list is being read again, and nothing can be said about it.
    page.changed(() => (server.pages = undefined));
    press(dialog(), "Record the payment");
    await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith("We cannot check this expense right now. Nothing was sent. Try again."));
    expect(server.sent).toEqual([]);

    // What was chosen is still there once the list is back as it was.
    page.changed(() => (server.pages = [ROWS]));
    await waitFor(() => expect(waiting()).not.toBeNull());
    press(dialog(), "Record the payment");
    await windowGone();
    expect(sent("expenses:update")).toMatchObject([{ expenseId: "power", status: "PAID", paymentMethod: "CASH" }]);
  });

  test("deleting is not sent either once the expense moved", async () => {
    const page = await open("Electricity", "Delete");
    page.changed(() => (server.pages = [[RENT, PAID_SINCE]]));
    await tried("Delete it");
    expect(server.sent).toEqual([]);
  });

  test("a window closes when its permission is withdrawn", async () => {
    for (const [title, act, gone] of [
      ["Electricity", "Edit", "edit:expenses"],
      ["Electricity", "Pay it", "edit:expenses"],
      ["Electricity", "Delete", "delete:expenses"],
      // It names a car and what was spent on it.
      ["Brake pads", "Edit", "view:cost_price"],
      ["Brake pads", "Delete", "view:cost_price"],
    ] as const) {
      server.permissions = SENIOR;
      const page = await open(title, act);
      page.changed(() => (server.permissions = without(SENIOR, gone)));
      await windowGone();
      // It does not come back with the permission.
      page.changed(() => (server.permissions = SENIOR));
      expect(screen.queryByRole("dialog"), `${act} without ${gone}`).toBeNull();
      cleanup();
    }
    server.permissions = ACCOUNTANT;
    const page = openPage();
    await settled();
    await openWindow(main(), "Record an expense");
    page.changed(() => (server.permissions = without(ACCOUNTANT, "create:expenses")));
    await windowGone();
    expect(server.sent).toEqual([]);
  });

  test("a save that ends after its window was closed leaves the next window open", async () => {
    let answer: (value: unknown) => void = () => {};
    server.command.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const page = await open("Electricity", "Delete");
    press(dialog(), "Delete it");
    page.changed(() => (server.permissions = without(SENIOR, "delete:expenses")));
    await windowGone();
    await openWindow(main(), "Record an expense");
    fill("What was it for?", "Half written");
    answer("done");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("The expense is deleted."));
    expect(field("What was it for?").value).toBe("Half written");
  });
});

describe("a list that could not be read", () => {
  test.each([
    [CARS, "We could not read the cars, so none can be chosen now."],
    [TEAM, "We could not read the team, so who paid cannot be chosen now."],
  ])("%s: the page and what was typed stay, and the rest can still be recorded", async (list, said) => {
    const answer = server.answers[list];
    const page = openPage();
    await settled();
    await openWindow(main(), "Record an expense");
    fill("What was it for?", "Water");
    fill("How much? (JOD)", "12");
    page.changed(() => (server.answers[list] = new Error("read failed")));
    expect(words(within(dialog()).getByRole("alert"))).toContain(said);
    expect(words(main())).toContain("All expenses");
    expect([field("What was it for?").value, field("How much? (JOD)").value]).toEqual(["Water", "12"]);
    // Another try reads it again, still with what was typed.
    server.answers[list] = answer;
    press(dialog(), "Try again");
    expect(within(dialog()).queryByRole("alert")).toBeNull();
    page.changed(() => (server.answers[list] = new Error("read failed")));
    press(dialog(), "Record it");
    await windowGone();
    expect(sent("expenses:create")).toEqual([{ ...PLAIN, title: "Water", amount: 12, date: day(12, 24) }]);
  });

  test("a cost the supplier bears stays the supplier's when the cars fail after the choice", async () => {
    const page = openPage();
    await settled();
    await openWindow(main(), "Record an expense");
    fill("What was it for?", "Customs papers");
    fill("How much? (JOD)", "70");
    await chooseCar("camry", "2023 Toyota Camry");
    pick("The supplier");
    page.changed(() => (server.answers[CARS] = new Error("read failed")));
    expect(words(within(dialog()).getByRole("alert"))).toContain("We could not read the cars");
    expect(words(dialog())).toContain("Once it is paid, the car's supplier owes it back to us.");
    press(dialog(), "Record it");
    await windowGone();
    expect(sent("expenses:create")).toMatchObject([{ vehicleId: "car-9", costBearer: "SUPPLIER" }]);
  });

  test("without the banks nothing is paid from one, and it does not look as if they were still being read", async () => {
    const answer = server.answers[BANKS];
    server.answers[BANKS] = new Error("read failed");
    await record();
    fill("What was it for?", "Ads");
    fill("How much? (JOD)", "50");
    pick("Card");
    expect(words(within(dialog()).getByRole("alert"))).toContain("We could not read the banks, so none can be chosen now.");
    expect(words(dialog())).not.toContain("Reading the banks…");
    press(dialog(), "Record it");
    expect(await within(dialog()).findByText("Choose the bank it was paid from.")).toBeTruthy();
    expect(server.sent).toEqual([]);
    server.answers[BANKS] = answer;
    press(dialog(), "Try again");
    fill("Which bank?", "bank-1");
    press(dialog(), "Record it");
    await windowGone();
    expect(sent("expenses:create")).toMatchObject([{ paymentMethod: "CARD", bankAccountId: "bank-1" }]);
  });

  test("without the banks, the one a paid expense came from is not said to be missing from them", async () => {
    server.answers[BANKS] = new Error("read failed");
    await open("Showroom rent", "Edit");
    expect(words(dialog())).toContain("We could not read which bank.");
  });

  test("a payment reads the cars only for an expense that has one", async () => {
    server.answers[CARS] = new Error("read failed");
    await open("Electricity", "Pay it");
    expect(within(dialog()).queryByRole("alert")).toBeNull();
    cleanup();
    await open("Tow truck", "Pay it");
    expect(words(within(dialog()).getByRole("alert"))).toContain("We could not read the cars");
  });
});

test("going back sends nothing", async () => {
  await open("Brake pads", "Edit");
  fill("Note", "Never saved");
  press(dialog(), "Go back");
  await windowGone();
  expect(server.sent).toEqual([]);
});
