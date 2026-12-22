/**
 * SCRUM-974 PR C - the deal page sends the server what the operator reviewed about the cheque, and nothing
 * it was not shown. The server does the comparing; these tests pin what each door sends.
 */
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useDealDisbursementActions } from "./useDealDisbursementActions";
import { useExpectedPaymentActions } from "./useExpectedPaymentActions";
import { FcChequePanel } from "./FcChequePanel";
import { DisbursementConfirmationDialog } from "../DisbursementConfirmationDialog";
import type { LiveChequeView } from "@/convex/utils/fcCheque";

type Args = Record<string, unknown>;
const mocks = vi.hoisted(() => ({
  send: vi.fn<(name: string, args: Record<string, unknown>) => Promise<void>>(async () => {}),
  toastError: vi.fn(),
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useMutation: (ref: Parameters<typeof getFunctionName>[0]) => (args: Args) => mocks.send(getFunctionName(ref), args),
    useQuery: () => ({ needsBank: false }),
  };
});
vi.mock("@/components/ui/sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn() } }));

const t = (key: string) => (key === "ServerError_CHEQUE_CHANGED_SINCE_REVIEW" ? "CHANGED_TEXT" : key);
const track = (async (run: () => Promise<unknown>) => run()) as never;
const sentTo = (name: string) => mocks.send.mock.calls.filter(([called]) => called === name).map(([, args]) => args);
const notices = () => mocks.toastError.mock.calls.map(([message]) => message);
const changed = () => new ConvexError({ code: "CHEQUE_CHANGED_SINCE_REVIEW", message: "changed" });
const lost = new Error("connection lost");

const FACE = { amountMinor: 12_500_000, currency: "JOD" };
const one = (over: Partial<Extract<LiveChequeView, { kind: "ONE" }>> = {}): LiveChequeView => ({
  kind: "ONE", id: "cheque-A" as never, status: "HELD", bank: "Arab Bank", chequeNumber: "004512", face: FACE, ...over,
});
const REVIEWED = { expectedChequeId: "cheque-A", expectedStatus: "HELD", expectedFace: FACE };
const REVIEWED_KEYS = ["expectedChequeId", "expectedStatus", "expectedFace"];
const reviewedOf = (args: Args) => Object.fromEntries(Object.entries(args).filter(([key]) => REVIEWED_KEYS.includes(key)));

beforeEach(() => {
  mocks.send.mockReset();
  mocks.send.mockImplementation(async () => {});
  mocks.toastError.mockReset();
});
afterEach(cleanup);

describe("confirm the finance company's payment", () => {
  function mount(live: LiveChequeView) {
    const view = renderHook(
      ({ live }: { live: LiveChequeView }) =>
        useDealDisbursementActions({
          orgId: "org" as never, applicationId: "app" as never, deal: { fcCheque: { live } } as never, version: 1,
          canConfirmFinanceDisbursement: true, trackRecorded: track, t,
        }),
      { initialProps: { live } },
    );
    const open = () => act(() => view.result.current.financeCompany.onOpenChange(true));
    const close = () => act(() => view.result.current.financeCompany.onOpenChange(false));
    const submit = () => act(async () => { await view.result.current.confirmFinanceReceipt(100); });
    const sent = () => sentTo("applications:confirmDisbursement");
    return { ...view, open, close, submit, sent };
  }

  const confirmSends = async (live: LiveChequeView) => {
    const d = mount(live);
    d.open();
    await d.submit();
    return d.sent().map(reviewedOf);
  };

  test("confirm sends the reviewed cheque's id, status and face", async () => {
    expect(await confirmSends(one())).toEqual([REVIEWED]);
  });

  test("confirm sends that no face was recorded", async () => {
    expect(await confirmSends(one({ face: null }))).toEqual([{ ...REVIEWED, expectedFace: null }]);
  });

  test("confirm sends no face to a viewer who was not shown it", async () => {
    expect(await confirmSends(one({ face: "NOT_SHOWN" }))).toEqual([{ expectedChequeId: "cheque-A", expectedStatus: "HELD" }]);
  });

  test("confirm says it saw no cheque", async () => {
    expect(await confirmSends({ kind: "NONE" })).toEqual([{ expectedChequeId: null }]);
  });

  test("confirm names no cheque when the deal has two or the viewer is shown none", async () => {
    expect(await confirmSends({ kind: "MANY" })).toEqual([{}]);
    mocks.send.mockClear();
    expect(await confirmSends({ kind: "HIDDEN" })).toEqual([{}]);
  });
  test("what was reviewed is what is sent, though the cheque moved under the open dialog", async () => {
    const d = mount(one());
    d.open();
    d.rerender({ live: one({ id: "cheque-B" as never }) });
    await d.submit();
    expect(d.sent()).toMatchObject([REVIEWED]);
  });

  test("a retry after a lost response is the same command", async () => {
    const d = mount(one());
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    d.rerender({ live: one({ status: "DEPOSITED" }) });
    await d.submit();
    const [first, second] = d.sent();
    expect(second).toEqual(first);
  });

  test("a different cheque reviewed on reopening is a new command, not the kept key", async () => {
    const d = mount(one());
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    d.close();
    d.rerender({ live: one({ id: "cheque-B" as never }) });
    d.open();
    await d.submit();
    const [first, second] = d.sent();
    expect(second).toMatchObject({ expectedChequeId: "cheque-B" });
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
  });

  test("a cheque that changed since review closes the dialog, says so, and the next review is a new command", async () => {
    const d = mount(one());
    d.open();
    mocks.send.mockRejectedValueOnce(changed());
    await d.submit();
    expect(d.result.current.financeCompany.confirming).toBe(false);
    expect(notices()).toEqual(["CHANGED_TEXT"]);
    d.rerender({ live: one({ status: "DEPOSITED" }) });
    d.open();
    await d.submit();
    const [first, second] = d.sent();
    expect(second).toMatchObject({ expectedStatus: "DEPOSITED" });
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
  });

  test("the dialog names the reviewed cheque by bank and number", async () => {
    const d = mount(one({ face: "NOT_SHOWN" }));
    d.open();
    expect(d.result.current.financeCompany.cheque).toEqual(one({ face: "NOT_SHOWN" }));
  });
});

describe("the confirmation dialog", () => {
  const dialog = (cheque: LiveChequeView) =>
    render(
      <DisbursementConfirmationDialog open disabled={false} submitting={false} amountLabel="100" cheque={cheque}
        t={t} onOpenChange={() => {}} onConfirm={() => {}} />,
    );

  test("names the cheque", () => {
    dialog(one());
    expect(screen.getByTestId("disbursement-cheque").textContent).toContain("Arab Bank");
    expect(screen.getByTestId("disbursement-cheque").textContent).toContain("004512");
  });

  test("with two live cheques says to return one in Collections", () => {
    dialog({ kind: "MANY" });
    expect(screen.getByTestId("disbursement-cheque").textContent).toBe("DisbursementManyCheques");
  });

  test("says nothing about a cheque when there is none or it is hidden", () => {
    dialog({ kind: "NONE" });
    dialog({ kind: "HIDDEN" });
    expect(screen.queryByTestId("disbursement-cheque")).toBeNull();
  });
});

describe("attest and correct from the cheque panel", () => {
  function Harness({ live }: Readonly<{ live: LiveChequeView }>) {
    const { cheque } = useExpectedPaymentActions({
      orgId: "org" as never, applicationId: "app" as never, chequeAllowed: true, trackRecorded: track, t,
    });
    return (
      <FcChequePanel
        canManage canRegisterPayment={false} needsCorrection={false} chequeFaceAttested={false}
        chequeFaceUnrecorded unattestedChequeId="cheque-A" expectedPaymentCorrectable chequePaymentRegistered
        needsReRegistration={false} live={live} t={t}
        onAttest={cheque.onAttest} onCorrect={cheque.onCorrect} onRegister={() => {}}
      />
    );
  }
  const type = (id: string, value: string) =>
    fireEvent.change(document.querySelector(id) as HTMLElement, { target: { value } });
  const confirm = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Confirm" })); });
  const openAttest = () => {
    fireEvent.click(screen.getByRole("button", { name: "FcAttestChequeFace" }));
    type("#fc-face", "20000");
    type("#fc-note", "read off the instrument");
  };
  const openCorrect = () => {
    fireEvent.click(screen.getByRole("button", { name: "FcCorrectExpectedPayment" }));
    type("#fc-reason", "wrong bank");
  };

  test("attest sends the reviewed status and that no face was recorded", async () => {
    render(<Harness live={one({ face: null })} />);
    openAttest();
    await confirm();
    expect(sentTo("applications:attestChequeFace").map(reviewedOf)).toEqual([{ expectedStatus: "HELD", expectedFace: null }]);
  });

  test("attest sends nothing about a cheque other than the one being attested", async () => {
    render(<Harness live={one({ id: "cheque-B" as never, face: null })} />);
    openAttest();
    await confirm();
    expect(sentTo("applications:attestChequeFace").map(reviewedOf)).toEqual([{}]);
  });

  test("correct sends what was reviewed when the dialog opened, not what arrived since", async () => {
    const view = render(<Harness live={one()} />);
    openCorrect();
    view.rerender(<Harness live={one({ id: "cheque-B" as never })} />);
    await confirm();
    expect(sentTo("applications:correctExpectedPayment").map(reviewedOf)).toEqual([REVIEWED]);
  });

  test("a cheque that changed since review closes the dialog and says so", async () => {
    render(<Harness live={one()} />);
    openCorrect();
    mocks.send.mockRejectedValueOnce(changed());
    await confirm();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notices()).toEqual(["CHANGED_TEXT"]);
  });
});
