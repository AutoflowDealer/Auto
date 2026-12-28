/**
 * The expenses screen for the fake pages of the browser attacks: the screen as it was before its new design, as it is
 * after it, and one with neither set of words (SCRUM-1207). Names are matched as Playwright matches them, and a control
 * the shown screen does not have answers with a timeout, so an attack that cannot find its control is seen to fail.
 */
import type { Page, WebSocketRoute } from "@playwright/test";
import { beforeEach, describe } from "vitest";

export type ExpenseScreenShown = "before" | "after" | "neither";

const WORDS = {
  before: {
    open: "Record Expense",
    submit: "Record Expense",
    cancel: "Cancel",
    save: "Save Changes",
    what: "Title / Description",
    amount: "Amount (JOD)",
    search: "Search expenses...",
    remove: "Delete Permanently",
    reverse: "Reverse & Delete",
  },
  after: {
    open: "Record an expense",
    submit: "Record it",
    cancel: "Go back",
    save: "Save",
    what: "What was it for?",
    amount: "How much? (JOD)",
    search: "Search by name, car, kind or who was paid",
    remove: "Delete it",
    reverse: "Undo it",
  },
  neither: {
    open: "Add a cost",
    submit: "Add it",
    cancel: "Leave",
    save: "Keep it",
    what: "Name",
    amount: "Sum (JOD)",
    search: "Find a cost",
    remove: "Take it out",
    reverse: "Take it back",
  },
} as const;

export type ExpenseControl = keyof (typeof WORDS)["before"];

/** The buttons of a row, in their order. The old ones have no name; the others stand under the row's summary. */
const ROW_BUTTONS = {
  before: { edit: undefined, remove: undefined },
  after: { pay: "Pay it", edit: "Edit", remove: "Delete" },
  neither: { edit: "Alter", remove: "Take out" },
} as const;

let shown: ExpenseScreenShown | null = null;

export function showExpenseScreen(screen: ExpenseScreenShown): void {
  shown = screen;
}

export function expenseScreenShown(): ExpenseScreenShown {
  if (shown === null) throw new Error("the test did not say which expenses screen its page shows");
  return shown;
}

/** Runs the same tests on the screen as it was and on the screen as it is after its new design. */
export function describeBothScreens(title: string, tests: () => void): void {
  describe.each(["before", "after"] as const)(`${title} (expenses screen %s its new design)`, (screen) => {
    beforeEach(() => showExpenseScreen(screen));
    tests();
  });
}

export function timeout(what: string): Error {
  const error = new Error(`Timeout 20000ms exceeded: ${what}`);
  error.name = "TimeoutError";
  return error;
}

type Name = string | RegExp | undefined;
type Named = Readonly<{ name?: string | RegExp; exact?: boolean }>;

function isNamed(text: string, name: Name, exact = false): boolean {
  if (name === undefined) return true;
  if (typeof name !== "string") return name.test(text);
  return exact ? text === name : text.toLowerCase().includes(name.toLowerCase());
}

/** The control among `there` that has this name on the screen shown; null when none has it, and an error when two do. */
export function controlNamed<Control extends ExpenseControl>(
  there: readonly Control[],
  name: Name,
  exact = false,
): Control | null {
  const words = WORDS[expenseScreenShown()];
  const found = there.filter((control) => isNamed(words[control], name, exact));
  if (found.length > 1) throw new Error(`strict mode violation: ${String(name)} resolved to ${found.join(", ")}`);
  return found[0] ?? null;
}

/** What a locator does when nothing on the page matches it. */
export function nowhere(what: string) {
  const late = async (): Promise<never> => {
    throw timeout(what);
  };
  return {
    waitFor: late,
    click: late,
    fill: late,
    inputValue: late,
    isEnabled: late,
    count: async () => 0,
    isVisible: async () => false,
    or: <Other>(other: Other) => ({ first: () => other }),
  };
}

/** The page's own button that opens the window for a new expense. */
export function openButton(role: string, options: Named | undefined, isShown: () => boolean, press: () => void) {
  if (role !== "button" || controlNamed(["open"], options?.name, options?.exact) === null) {
    return nowhere(`${role} ${String(options?.name)} on the page`);
  }
  const look = () => {
    if (!isShown()) throw timeout("the button that opens the window for a new expense");
  };
  return {
    waitFor: async () => look(),
    click: async () => {
      look();
      press();
    },
    count: async () => (isShown() ? 1 : 0),
    isVisible: async () => isShown(),
  };
}

export interface ExpenseRowHooks {
  isListed(): boolean;
  edit?(): void;
  remove?(): void;
  /** A row that is no table row and has no summary either: its buttons stand open, "Pay it" first among them. */
  hasNoSummary?: boolean;
}

/** One expense in the list. On the screen after, its buttons can be pressed only while its summary is open. */
export function expenseRow(hooks: ExpenseRowHooks) {
  const isTableRow = expenseScreenShown() === "before";
  const folds = !isTableRow && !hooks.hasNoSummary;
  const names: Readonly<Record<string, string | undefined>> = ROW_BUTTONS[expenseScreenShown()];
  let isOpen = false;
  const button = (which: string | undefined) => {
    if (which === undefined) return nowhere("the button of the row");
    return {
      click: async () => {
        if (!hooks.isListed() || (folds && !isOpen)) throw timeout(`the ${which} button of the row`);
        const press = which === "edit" ? hooks.edit : which === "remove" ? hooks.remove : undefined;
        if (!press) throw new Error(`the ${which} button of the row opened a window the attack does not want`);
        press();
      },
    };
  };
  return {
    waitFor: async () => {
      if (!hooks.isListed()) throw timeout("the row of the expense");
    },
    isVisible: async () => hooks.isListed(),
    locator: (selector: string) => {
      if (selector === "td") return { count: async () => (isTableRow ? 6 : 0) };
      if (selector === "details[open]") return { count: async () => (isOpen ? 1 : 0) };
      if (selector !== "summary") throw new Error(`unexpected selector in a row: ${selector}`);
      return {
        click: async () => {
          if (!folds) throw timeout("the summary of the row");
          isOpen = !isOpen;
        },
      };
    },
    getByRole: (role: string, options?: Named) => {
      const found =
        role === "button" ? Object.keys(names).filter((which) => isNamed(names[which] ?? "", options?.name, options?.exact)) : [];
      const one = () => {
        if (found.length > 1) throw new Error(`strict mode violation: ${found.length} buttons of the row`);
        return button(found[0]);
      };
      return { first: () => button(found[0]), last: () => button(found.at(-1)), click: async () => one().click() };
    },
  };
}

export interface ExpenseReversalHooks {
  /** "confirm": it asks whether to delete. "reversal": the server refused that, and it asks why the expense is undone. */
  phase(): "closed" | "confirm" | "reversal";
  remove(): void | Promise<void>;
  reverse(): void | Promise<void>;
  type(reason: string): void;
  isArmed?(): boolean;
}

/** The window that deletes an expense, and undoes one that the books already have. */
export function expenseReversalWindow(hooks: ExpenseReversalHooks) {
  const during = (phase: "confirm" | "reversal", what: string) => {
    if (hooks.phase() !== phase) throw timeout(what);
  };
  const reasonField = {
    waitFor: async () => during("reversal", "the reason field"),
    fill: async (reason: string) => {
      during("reversal", "the reason field");
      hooks.type(reason);
    },
  };
  const press = (control: "remove" | "reverse") => {
    const phase = control === "remove" ? "confirm" : "reversal";
    return {
      click: async () => {
        during(phase, `the ${control} button`);
        await hooks[control]();
      },
      isVisible: async () => hooks.phase() === phase,
      isEnabled: async () => {
        during(phase, `the ${control} button`);
        return hooks.isArmed?.() ?? true;
      },
    };
  };
  return {
    getByRole: (role: string, options?: Named) => {
      if (role === "textbox") return reasonField;
      const control = role === "button" ? controlNamed(["remove", "reverse"], options?.name, options?.exact) : null;
      return control ? press(control) : nowhere(`${role} ${String(options?.name)} in the window`);
    },
    waitFor: async (options?: { state?: string }) => {
      if ((options?.state === "hidden") !== (hooks.phase() === "closed")) throw timeout("the window");
    },
    isVisible: async () => hooks.phase() !== "closed",
  };
}

/** A scripted client with a window for a new expense, as the economic attacks drive it. */
export interface NewExpenseClient {
  readonly dialogOpen: boolean;
  routeWebSocket(matcher: unknown, handler: (socket: WebSocketRoute) => void): Promise<void>;
  clickTrigger(): void;
  clickSubmit(): void;
  cancel(): void;
  fill(field: "title" | "amount", value: string): void;
  inputValue(field: "title" | "amount"): string;
  waitHidden(timeoutMs: number): Promise<void>;
  /** The form submitted by itself, without its button. */
  submit?(): void;
}

function newExpenseWindow(client: NewExpenseClient) {
  const field = (control: "what" | "amount") => {
    const name = control === "what" ? "title" : "amount";
    return {
      fill: async (value: string) => client.fill(name, value),
      inputValue: async () => {
        const value = client.inputValue(name);
        // An untouched amount is an empty field on the screen after, and a zero on the one before.
        return control === "amount" && value === "0" && expenseScreenShown() === "after" ? "" : value;
      },
    };
  };
  return {
    isVisible: async () => client.dialogOpen,
    waitFor: async (options?: { state?: string; timeout?: number }) => {
      if (options?.state === "hidden") return client.waitHidden(options.timeout ?? 30_000);
      if (!client.dialogOpen) throw timeout("the window for a new expense");
    },
    getByRole: (role: string, options?: Named) => {
      const missing = nowhere(`${role} ${String(options?.name)} in the window for a new expense`);
      if (role === "heading") {
        const heading = controlNamed(["open"], options?.name, options?.exact);
        return heading && client.dialogOpen ? { waitFor: async () => undefined } : missing;
      }
      const control = role === "button" ? controlNamed(["submit", "cancel"], options?.name, options?.exact) : null;
      if (control === null) return missing;
      return { click: async () => (control === "submit" ? client.clickSubmit() : client.cancel()) };
    },
    getByLabel: (label: string | RegExp) => {
      const control = controlNamed(["what", "amount"], label);
      return control ? field(control) : nowhere(`the field ${String(label)}`);
    },
    locator: (selector: string) => {
      if (selector !== "form") throw new Error(`unexpected selector in the window for a new expense: ${selector}`);
      return {
        evaluate: async (submitting: (form: { requestSubmit(): void }) => void) => {
          if (!client.submit) throw new Error("this client has no form that submits by itself");
          const submit = client.submit.bind(client);
          submitting({ requestSubmit: submit });
        },
      };
    },
  };
}

/** The expenses page of a client that records new expenses. */
export function newExpensePage(client: NewExpenseClient): Page {
  // Under an open window the page's own button is hidden. Before, the window's submit had the same name and answered for
  // it, which the client records; after, nothing does.
  const isShown = () => !client.dialogOpen || expenseScreenShown() === "before";
  return {
    routeWebSocket: (matcher: unknown, handler: (socket: WebSocketRoute) => void) => client.routeWebSocket(matcher, handler),
    goto: async () => null,
    getByRole: (role: string, options?: Named) =>
      role === "dialog" ? newExpenseWindow(client) : openButton(role, options, isShown, () => client.clickTrigger()),
  } as unknown as Page;
}
