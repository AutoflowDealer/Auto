/** SCRUM-1206: the deal page's frame, head, steps, sections and Options menu, each by its role and its words. */
import type { ComponentProps, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { UnwindStatusView } from "../UnwindDealDialog";
import { Amount, Row } from "../SectionRows";
import { wordsIn, type Language } from "./__fixtures__/renderNowPanel";
import { financedDeal, inJod, stagesAt } from "./__fixtures__/testDeals";
import { dealCorrections } from "./dealCorrections";
import { DealOptionsMenu } from "./DealOptionsMenu";
import { DealPageDialogs } from "./DealPageDialogs";
import { DealPageHead } from "./DealPageHead";
import { dealJourney } from "./dealPageJourney";
import { DealPageBoundary, DealPageLoading, DealPageNotFound, DealPartBoundary } from "./DealPageStates";
import { DealSection } from "./DealSection";
import { DealSteps } from "./DealSteps";

const app = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => (dictionaries[app.locale] as Readonly<Record<string, string>>)[key] ?? key,
    isRtl: app.locale === "ar",
    locale: app.locale,
  }),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("convex/react", () => ({ useQuery: () => undefined, useQueries: () => ({}), useMutation: () => vi.fn() }));

beforeEach(() => {
  app.locale = "en";
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const en = wordsIn("en");

describe("the head", () => {
  const head = (language: Language, deal = financedDeal(), number: string | null = "101") =>
    render(<DealPageHead deal={deal} number={number} backHref="/deals" menu={null} locale={language} t={wordsIn(language)} />);

  test.each([
    ["en", "Deals", /العميل ج.*, financed by .*شركة تمويل.*, deal 101$/],
    ["ar", "الصفقات", /العميل ج.*، تمويل .*شركة تمويل.*، صفقة 101$/],
  ] as const)("names the car, the buyer, who pays, and the number (%s)", (language, back, people) => {
    head(language);
    const heading = screen.getByRole("heading", { level: 1, name: "Kia Sportage 2023" });
    expect(heading.nextElementSibling?.textContent).toMatch(people);
    expect(screen.getByRole("link", { name: back }).getAttribute("href")).toBe("/deals");
  });

  test("a deal with no number yet shows none, and never the record's own id", () => {
    const { container } = head("en", financedDeal(), null);
    expect(screen.queryByTestId("deal-title-number")).toBeNull();
    expect(container.innerHTML).not.toContain("app_101");
  });
});

describe("the steps", () => {
  const steps = (language: Language, deal: ReturnType<typeof financedDeal>) => {
    render(<DealSteps steps={dealJourney(deal)} t={wordsIn(language)} />);
    const list = screen.getByRole("list", { name: wordsIn(language)("DealPageSteps") });
    return within(list).getAllByRole("listitem");
  };

  test.each([
    ["en", ["ApprovalDone", "HandoverNow", "ClosingLater", "CollectionLater"]],
    ["ar", ["الموافقةخلصت", "التسليمهلأ", "الإغلاقبعدين", "القبضبعدين"]],
  ] as const)("each says its state in a word, and the one it is on is marked (%s)", (language, words) => {
    const items = steps(language, financedDeal());
    expect(items.map((item) => item.textContent)).toEqual(words);
    expect(items.map((item) => item.getAttribute("aria-current"))).toEqual([null, "step", null, null]);
  });

  test("on a stopped deal the steps after it will not happen, and none is the one it is on", () => {
    const items = steps("en", financedDeal({ status: "REJECTED", stages: stagesAt("CREDIT_DECISION", "STOPPED") }));
    expect(items.map((item) => item.dataset.state)).toEqual(["STOPPED", "NEVER", "NEVER", "NEVER"]);
    expect(items[1]?.textContent).toBe("HandoverWill not happen");
    expect(items.some((item) => item.hasAttribute("aria-current"))).toBe(false);
  });
});

describe("a closed section", () => {
  const section = (open: boolean, onToggle = vi.fn()) => (
    <DealSection section="costs" title="Costs" summary={{ text: "No costs yet" }} open={open} onToggle={onToggle}>
      <input aria-label="Amount" />
    </DealSection>
  );

  test("its button says what is inside; closing it hides a half-filled form and does not lose it", () => {
    const onToggle = vi.fn();
    const { rerender } = render(section(false, onToggle));
    // A browser puts a space between the two, which the test's page has no layout for.
    const button = screen.getByRole("button", { name: /^Costs\s?No costs yet$/, expanded: false });
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledOnce();

    rerender(section(true));
    expect(document.getElementById(button.getAttribute("aria-controls") ?? "")?.contains(screen.getByRole("textbox"))).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "120" } });
    rerender(section(false));
    rerender(section(true));
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("120");
  });
});

describe("the Options menu", () => {
  type Menu = ComponentProps<typeof DealOptionsMenu>;
  const NOT_STARTED: UnwindStatusView = {
    status: null, step: null, refusals: {}, evidence: null,
    eligibility: { canStart: true, canForwardReturn: false, canFinish: false, canAbandon: false },
  };
  const unwindOf = (changes: Partial<NonNullable<Menu["unwind"]>> = {}): NonNullable<Menu["unwind"]> => ({
    status: NOT_STARTED, offered: true, open: false, submitting: false, error: null, formatMinor: String,
    onOpenChange: vi.fn(), onStart: vi.fn(), onForwardReturn: vi.fn(), onFinish: vi.fn(), onAbandon: vi.fn(), ...changes,
  });
  const cancelOf = () => ({
    isClosed: false, confirming: false, submitting: false, error: null, onOpenChange: vi.fn(), onSubmit: vi.fn(),
  });
  const forwardOf = (changes: Partial<NonNullable<Menu["forwardCorrection"]>> = {}): NonNullable<Menu["forwardCorrection"]> => ({
    canVoid: true, open: null, submitting: false, onOpen: vi.fn(), onClose: vi.fn(), onConfirm: vi.fn(), ...changes,
  });
  function openMenu({ language = "en", ...props }: Partial<Omit<Menu, "t">> & { language?: Language } = {}) {
    const t = wordsIn(language);
    render(
      <DealOptionsMenu
        number={null} corrections={[]} forwardCorrection={undefined} chequeReturn={undefined} cancel={undefined}
        cashCancel={undefined} cancelHint={undefined} unwind={undefined} t={t} {...props}
      />,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: t("DealPageOptions") }), { key: "Enter" });
    return screen.getByRole("menu");
  }
  const items = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

  test("with nothing to offer there is no button", () => {
    render(
      <DealOptionsMenu
        number={null} corrections={[]} forwardCorrection={undefined} chequeReturn={undefined} cancel={undefined}
        cashCancel={undefined} cancelHint={undefined} unwind={undefined} t={en}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  test.each([
    ["en", "Copy deal number", "Deal number copied"],
    ["ar", "انسخ رقم الصفقة", "انتسخ رقم الصفقة"],
  ] as const)("the deal's number is copied, and the result is announced (%s)", async (language, label, said) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    openMenu({ number: "101", language });
    fireEvent.click(screen.getByRole("menuitem", { name: label }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(said));
    expect(writeText).toHaveBeenCalledWith("101");
    vi.unstubAllGlobals();
  });

  test("a browser that refuses the copy still gives the number", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const writeText = vi.fn().mockRejectedValue(new Error("refused"));
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    openMenu({ number: "101" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy deal number" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Could not copy it. The deal number is 101"));
    vi.unstubAllGlobals();
  });

  describe("the copy message's timer", () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    const clipboard = (writeText: () => Promise<void>) =>
      vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const copy = async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Copy deal number" }));
      await wait(0);
    };
    /** StrictMode runs every effect twice, as the app does in development. */
    function openStrictMenu() {
      render(
        <DealOptionsMenu
          number="101" corrections={[]} forwardCorrection={undefined} chequeReturn={undefined} cancel={undefined}
          cashCancel={undefined} cancelHint={undefined} unwind={undefined} t={en}
        />,
        { reactStrictMode: true },
      );
      vi.useFakeTimers();
      reopen();
    }
    /** Lets the menu's own zero-length timers run out, far short of the message's four seconds. */
    const leave = async () => {
      cleanup();
      await wait(10);
    };
    const reopen = () => fireEvent.keyDown(screen.getByRole("button", { name: "Options" }), { key: "Enter" });
    const said = () => screen.getByRole("status").textContent;

    test("a second copy keeps its message for its own four seconds", async () => {
      clipboard(() => Promise.resolve());
      openStrictMenu();
      await copy();
      await wait(3000);
      reopen();
      await copy();
      await wait(3999);
      expect(said()).toBe("Deal number copied");
      await wait(1);
      expect(said()).toBe("");
    });

    test("leaving the page leaves no timer behind", async () => {
      clipboard(() => Promise.resolve());
      openStrictMenu();
      await copy();
      await leave();
      expect(vi.getTimerCount()).toBe(0);
    });

    test("a copy that settles after the page is left starts no timer", async () => {
      let settle = () => {};
      clipboard(() => new Promise<void>((resolve) => { settle = resolve; }));
      openStrictMenu();
      await copy();
      await leave();
      settle();
      await wait(10);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  test("corrections come first, calling the deal off last, and each opens its own", () => {
    const onOpen = vi.fn();
    const cancel = cancelOf();
    const forwardCorrection = forwardOf();
    openMenu({ corrections: [{ labelKey: "DealPageCheckAgain", onOpen }], cancel, forwardCorrection });
    expect(items()).toEqual(["Check again", "Void the payment", "Report returned by the company", "Cancel deal"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Check again" }));
    expect(onOpen).toHaveBeenCalledOnce();
    fireEvent.keyDown(screen.getByRole("button", { name: "Options" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Cancel deal" }));
    expect(cancel.onOpenChange).toHaveBeenCalledWith(true);
  });

  test("a payment settled by set-off moved no cash, so it is voided and never reported as returned", () => {
    openMenu({ forwardCorrection: forwardOf({ setOff: true }) });
    expect(items()).toEqual(["Void the set-off"]);
  });

  test("the bank returning the finance company's cheque is reported here", () => {
    const chequeReturn = { open: false, submitting: false, onOpen: vi.fn(), onClose: vi.fn(), onConfirm: vi.fn() };
    openMenu({ chequeReturn });
    fireEvent.click(screen.getByRole("menuitem", { name: "Cheque returned by bank" }));
    expect(chequeReturn.onOpen).toHaveBeenCalledOnce();
  });

  test("why a deal cannot be cancelled here describes the menu", () => {
    const menu = openMenu({ number: "101", cancelHint: "MANAGER" });
    const note = document.getElementById(menu.getAttribute("aria-describedby") ?? "");
    expect(note?.textContent).toBe(en("ManagerCancelsFinalizedDeal"));
    cleanup();
    openMenu({ number: "101", cancelHint: "FORWARD", language: "ar" });
    expect(screen.getByTestId("deal-cancel-manager-hint").textContent).toBe(wordsIn("ar")("CancelWaitsForForward"));
  });

  test("a refusal this build has no words for is said in the server's", () => {
    openMenu({ number: "101", unwind: unwindOf({ offered: false, hint: { code: "SOMETHING_NEW", message: "Not on this deal." } }) });
    expect(screen.getByTestId("deal-unwind-hint").textContent).toBe("Not on this deal.");
    expect(items()).toEqual(["Copy deal number"]);
  });

  test.each([
    ["en", "Unwind deal", "The finance company has already paid this deal. Unwinding records the return of what we sent them, refunds everything they paid, then reverses the sale."],
    ["ar", "إرجاع الصفقة", "شركة التمويل دفعت عن هالصفقة. الإرجاع بيسجّل استرداد المبلغ اللي حوّلناه إلها، وبيرجّع كل اللي دفعته، وبعدها بيلغي البيع."],
  ] as const)("unwinding a paid deal says first what will happen to the money (%s)", (language, label, words) => {
    const unwind = unwindOf();
    const menu = openMenu({ unwind, language });
    expect(document.getElementById(menu.getAttribute("aria-describedby") ?? "")?.textContent).toBe(words);
    fireEvent.click(screen.getByRole("menuitem", { name: label }));
    expect(unwind.onOpenChange).toHaveBeenCalledWith(true);
  });

  test("an unwinding that has started is continued, without the note about starting one", () => {
    openMenu({ unwind: unwindOf({ status: { ...NOT_STARTED, status: "ACTIVE", step: "AWAITING_FORWARD_RETURN" } }) });
    expect(items()).toEqual(["Continue unwinding"]);
    expect(screen.queryByTestId("deal-unwind-paid-note")).toBeNull();
  });
});

describe("what can still be corrected", () => {
  const open = {
    openRecordAppraisal: vi.fn(), openQuotationCorrection: vi.fn(), openReopenApproval: vi.fn(),
    openDeliveredApprovalCorrection: vi.fn(), openManualLetter: vi.fn(),
  };
  const correction = (stageKey: string) => ({ stageKey, labelKey: "DealPageCheckAgain", onOpen: vi.fn() });

  test("a passed step's correction is offered; the step the deal is on has none", () => {
    const passed = correction("APPRAISAL");
    const offered = (stageCorrection: ReturnType<typeof correction>) =>
      dealCorrections({ deal: financedDeal(), financeDecision: undefined, stageCorrection, open });
    expect(offered(passed)).toEqual([passed]);
    expect(offered(correction("HANDOVER"))).toEqual([]);
  });
});

describe("the page's own states", () => {
  function Broken(): ReactNode {
    throw new Error("The read failed");
  }

  test.each([
    ["en", "Loading the deal"],
    ["ar", "عم نفتح الصفقة"],
  ] as const)("loading is announced (%s)", (language, words) => {
    app.locale = language;
    render(<DealPageLoading />);
    expect(screen.getByRole("status").textContent).toBe(words);
  });

  test("a deal that cannot be read is not found, whatever the reason", () => {
    render(<DealPageNotFound />);
    expect(screen.getByText("Sale record not found or incomplete.")).toBeTruthy();
  });

  test.each([
    ["en", "We could not load this deal", "Try again"],
    ["ar", "ما قدرنا نجيب معلومات الصفقة", "جرّب مرة ثانية"],
  ] as const)("a deal that failed to load says so and offers to try again (%s)", (language, title, label) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    app.locale = language;
    render(<DealPageBoundary><Broken /></DealPageBoundary>);
    const alert = within(screen.getByRole("alert"));
    expect(alert.getByRole("heading", { level: 2, name: title })).toBeTruthy();
    expect(alert.getByRole("button", { name: label })).toBeTruthy();
  });

  test("one part that failed leaves the rest of the page", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<><p>The rest</p><DealPartBoundary><Broken /></DealPartBoundary></>);
    expect(screen.getByRole("alert").textContent).toBe("We could not load this part. The rest of the page works.");
    expect(screen.getByText("The rest")).toBeTruthy();
  });
});

describe("a row of figures", () => {
  test("its label, quiet line and value; a minus stays before its digits", () => {
    render(<dl><Row label="Fees" note="Paid" testId="row"><Amount>-200 د.أ</Amount></Row></dl>);
    expect(screen.getByRole("term").textContent).toBe("FeesPaid");
    expect(screen.getByRole("definition").textContent).toBe("-200 د.أ");
    expect(screen.getByText("-200").getAttribute("dir")).toBe("ltr");
  });
});

describe("the confirmations", () => {
  const dialogs = (props: Partial<ComponentProps<typeof DealPageDialogs>>) =>
    render(
      <DealPageDialogs
        orgId={undefined} forwardCorrection={undefined} chequeReturn={undefined} unwind={undefined} cancel={undefined}
        cashCancel={undefined} disbursement={undefined} profit={undefined} deal={financedDeal()} gapResolution={undefined}
        handover={undefined} expectedPayment={undefined} finalize={undefined} creditDecision={undefined}
        handoverEvidence={undefined} factor={1000} money={inJod} t={en} {...props}
      />,
    );
  const closed = { confirming: true, submitting: false, error: null, onOpenChange: vi.fn(), onSubmit: vi.fn() };

  test("nothing is open that no container opened", () => {
    dialogs({});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  test("cancelling an application and cancelling a cash sale ask their own question", () => {
    dialogs({ cancel: { ...closed, isClosed: false } });
    expect(screen.getByRole("dialog", { name: en("ConfirmCancelApplication") })).toBeTruthy();
    cleanup();
    dialogs({ cashCancel: { ...closed, isCompleted: false } });
    expect(screen.getByRole("alertdialog", { name: en("CancelDealTitle") })).toBeTruthy();
  });
});
